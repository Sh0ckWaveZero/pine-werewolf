#!/usr/bin/env node
/**
 * Generate all 28 Thai role voice-overs locally using Capy Nano TTS (v0.2.3, Apache-2.0).
 * Reads lines & gender cast straight from src/client/role-guide.ts (single source of truth).
 *
 * Requires cache dir at ~/.cache/capy-nano-tts containing:
 *   capy.onnx, vocab.json, voices/clean_female.bin, voices/clean_male.bin, g2p/{g2p.js,dict.json}
 *   and node_modules/onnxruntime-node
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(homedir(), ".cache", "capy-nano-tts");
const OUT_DIR = join(ROOT, "public", "assets", "voices");
const SR = 24000;

const require = createRequire(join(CACHE, "package.json"));
const ort = require("onnxruntime-node");

const STATE_SPECS = [
  ["enc_kv", [4, 2, 1, 4, 60, 24], "float32"],
  ["dec_kv", [4, 2, 1, 4, 122, 40], "float32"],
  ["enc_pos", [1], "int64"],
  ["dec_pos", [1], "int64"],
  ["stem_buf", [1, 88, 3], "float32"],
  ["conv_buf", [1, 120, 90], "float32"],
  ["phase_state", [1], "float32"],
  ["ola_tail", [1, 212], "float32"],
  ["noise_pos", [1], "int64"],
];

// Keep display quotes expressive in role-guide.ts; smooth out words absent from makham-g2p dict.
const SPOKEN_OVERRIDE = {
  mason: "เงียบไว้ ความลับของสมาคม ต้องตายไปพร้อมกับเรา",
  diseased: "อึก เข้ามาสิเจ้าหมาป่า กัดฉันคำเดียว แกจะอดไปทั้งคืน",
  drunk: "เอิก ฉันเป็นใครน้า เดี๋ยวสร่างแล้วจะบอก อีกสามคืนค่อยมาถาม",
  minion: "ฮิฮิฮิ เชิญเถียงกันต่อไปเลย นายท่าน ของข้า กำลังรออยู่",
};

// Subtle character tuning: (pitchRatio, tempoRatio, ffmpegFx).
// Pitch/tempo stay near 1.0 so the neural Thai tone stays natural and clear.
const RECIPES = {
  villager:    [1.00, 0.98, "bass=g=2:f=180,aecho=0.8:0.88:35:0.10"],
  seer:        [0.97, 0.90, "treble=g=2:f=3600,apad=pad_dur=0.5,aecho=0.8:0.85:90|190:0.26|0.14"],
  mystic:      [0.88, 0.88, "equalizer=f=220:w=1.2:g=3,apad=pad_dur=0.6,aecho=0.8:0.78:95|200:0.28|0.16"],
  apprentice:  [1.04, 1.02, "treble=g=2.5:f=3200,aecho=0.8:0.88:35:0.10"],
  doctor:      [0.93, 0.95, "bass=g=2.5:f=170,aecho=0.8:0.86:40:0.11"],
  witch:       [0.95, 0.92, "equalizer=f=260:w=1.0:g=2,apad=pad_dur=0.5,aecho=0.8:0.80:75|160:0.24|0.14"],
  hunter:      [0.90, 0.94, "bass=g=3.5:f=140,equalizer=f=2200:w=1.4:g=2.5,aecho=0.8:0.86:40:0.10"],
  mason:       [0.92, 0.90, "highpass=f=120,lowpass=f=5200,bass=g=2:f=180,aecho=0.8:0.85:32:0.09"],
  lycan:       [0.94, 0.94, "bass=g=2.5:f=150,equalizer=f=3000:w=1.2:g=2,apad=pad_dur=0.4,aecho=0.8:0.84:60:0.14"],
  diseased:    [0.93, 0.90, "highpass=f=170,lowpass=f=4800,equalizer=f=1100:w=1.0:g=2.5,aecho=0.8:0.85:40:0.10"],
  prince:      [1.01, 0.96, "bass=g=2:f=160,apad=pad_dur=0.45,aecho=0.8:0.82:65|140:0.22|0.12"],
  idiot:       [1.08, 1.06, "treble=g=3:f=3500,equalizer=f=1600:w=1.2:g=2"],
  mayor:       [0.95, 0.94, "bass=g=2:f=165,apad=pad_dur=0.45,aecho=0.8:0.82:55|125:0.20|0.10"],
  tough:       [0.92, 0.96, "bass=g=3:f=170,equalizer=f=2600:w=1.5:g=2,apad=pad_dur=0.35,aecho=0.8:0.84:50:0.14"],
  spellcaster: [0.96, 0.89, "treble=g=2:f=3800,apad=pad_dur=0.65,aecho=0.8:0.85:95|195|310:0.30|0.18|0.10"],
  wolf:        [0.86, 0.88, "__WOLF__"],
  cub:         [1.09, 1.04, "treble=g=3:f=3400,apad=pad_dur=0.35,aecho=0.8:0.84:45:0.14"],
  wolfman:     [0.92, 0.94, "__WOLFMAN__"],
  minion:      [1.04, 0.94, "highpass=f=130,equalizer=f=1800:w=1.2:g=1.5,apad=pad_dur=0.35,aecho=0.8:0.85:55|110:0.20|0.09"],
  cursed:      [0.92, 0.91, "__CURSED__"],
  cupid:       [1.06, 1.00, "treble=g=3:f=4200,apad=pad_dur=0.5,aecho=0.8:0.88:70|155:0.24|0.14"],
  hag:         [0.89, 0.89, "highpass=f=110,equalizer=f=1600:w=1.1:g=3,apad=pad_dur=0.55,aecho=0.8:0.82:85|180:0.26|0.14"],
  doppel:      [0.98, 0.91, "chorus=0.6:0.9:40:0.32:0.25:2,apad=pad_dur=0.5,aecho=0.8:0.85:70|140:0.22|0.14"],
  drunk:       [0.95, 0.86, "bass=g=2.5:f=160,lowpass=f=5600,apad=pad_dur=0.4,aecho=0.8:0.82:45|95:0.18|0.10"],
  ghost:       [1.02, 0.86, "highpass=f=160,treble=g=3:f=3600,apad=pad_dur=0.8,aecho=0.8:0.88:120|250|390:0.36|0.22|0.12"],
  vampire:     [0.89, 0.89, "bass=g=3.5:f=130,equalizer=f=3200:w=1.4:g=2,apad=pad_dur=0.6,aecho=0.8:0.84:95|200:0.28|0.16"],
  cult:        [0.90, 0.86, "bass=g=2.5:f=150,chorus=0.5:0.85:50:0.28:0.25:1.5,apad=pad_dur=0.75,aecho=0.8:0.86:120|250|400:0.34|0.22|0.12"],
  tanner:      [0.94, 0.96, "bass=g=2:f=145,equalizer=f=1400:w=1.2:g=1.5"],
};

function encodeWav(samples) {
  const dataBytes = samples.length * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), 44 + i * 2);
  }
  return buf;
}

function initStates() {
  const out = {};
  for (const [name, dims, type] of STATE_SPECS) {
    const n = dims.reduce((a, b) => a * b, 1);
    const data = type === "int64" ? new BigInt64Array(n) : new Float32Array(n);
    out[name] = new ort.Tensor(type, data, dims);
  }
  return out;
}

function ffmpegArgs(pitchRatio, tempoRatio, fx) {
  const pitchTempo = `asetrate=${SR}*${pitchRatio.toFixed(4)},aresample=${SR},atempo=${(tempoRatio / pitchRatio).toFixed(4)}`;
  const pre = `highpass=f=70,${pitchTempo},acompressor=threshold=-18dB:ratio=3:attack=8:release=120`;
  const tail = "adelay=250,loudnorm=I=-16:TP=-1.5:LRA=11";
  if (fx === "__WOLF__") {
    return [
      "-filter_complex",
      `[0:a]${pre},asplit=2[d][s];[s]asetrate=${SR}*0.74,aresample=${SR},atempo=1/0.74,lowpass=f=520,volume=0.55[sub];[d]bass=g=4:f=130,equalizer=f=2400:w=1.2:g=2.5[dry];[dry][sub]amix=inputs=2:duration=first:weights=1 0.65:normalize=0,apad=pad_dur=0.55,aecho=0.8:0.78:85|175:0.28|0.15,${tail}[out]`,
      "-map", "[out]",
    ];
  }
  if (fx === "__WOLFMAN__") {
    return [
      "-filter_complex",
      `[0:a]${pre},asplit=2[d][s];[s]asetrate=${SR}*0.80,aresample=${SR},atempo=1/0.80,lowpass=f=480,volume=0.28[sub];[d][sub]amix=inputs=2:duration=first:weights=1 0.65:normalize=0,apad=pad_dur=0.4,aecho=0.8:0.80:60:0.14,${tail}[out]`,
      "-map", "[out]",
    ];
  }
  if (fx === "__CURSED__") {
    return [
      "-filter_complex",
      `[0:a]${pre},asplit=2[d][s];[s]asetrate=${SR}*0.78,aresample=${SR},atempo=1/0.78,lowpass=f=500,volume=0.35[sub];[d]bass=g=2.5:f=150[dry];[dry][sub]amix=inputs=2:duration=first:weights=1 0.65:normalize=0,apad=pad_dur=0.55,aecho=0.8:0.80:80|170:0.26|0.14,${tail}[out]`,
      "-map", "[out]",
    ];
  }
  return ["-af", `${pre},${fx},${tail}`];
}

async function synthesize(session, voiceVec, ids) {
  const states = initStates();
  let pos = 0;
  let chunk = 8;
  const chunks = [];
  let total = 0;
  while (pos < ids.length) {
    const commit = Math.min(chunk, ids.length - pos);
    const windowIds = ids.slice(pos, Math.min(ids.length, pos + commit + 8));
    const feeds = {
      phoneme_chunk: new ort.Tensor("int64", BigInt64Array.from(windowIds, (x) => BigInt(x)), [1, windowIds.length]),
      voice_vec: voiceVec,
      commit_len: new ort.Tensor("int64", BigInt64Array.from([BigInt(commit)]), [1]),
      ...states,
    };
    const out = await session.run(feeds);
    const samples = new Float32Array(out.audio_chunk.data);
    chunks.push(samples);
    total += samples.length;
    for (const [name] of STATE_SPECS) {
      if (out[`new_${name}`]) states[name] = out[`new_${name}`];
    }
    pos += commit;
    chunk += 8;
  }
  const merged = new Float32Array(total);
  let off = 0;
  for (const part of chunks) { merged.set(part, off); off += part.length; }
  return merged;
}

const only = new Set(process.argv.slice(2));
const guides = JSON.parse(
  execFileSync("bun", ["-e", "import { roleGuides } from './src/client/role-guide'; console.log(JSON.stringify(roleGuides));"], { cwd: ROOT, encoding: "utf8" }),
);
const vocab = JSON.parse(readFileSync(join(CACHE, "vocab.json"), "utf8"));
const dict = JSON.parse(readFileSync(join(CACHE, "g2p", "dict.json"), "utf8"));
const g2pMod = await import(pathToFileURL(join(CACHE, "g2p", "g2p.js")).href);
const g2p = new g2pMod.G2P(dict);

const readVec = (name) => {
  const buf = readFileSync(join(CACHE, "voices", name));
  const arr = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  return new ort.Tensor("float32", arr, [1, 224]);
};
const voiceVecs = {
  female: readVec("clean_female.bin"),
  male: readVec("clean_male.bin"),
};
const session = await ort.InferenceSession.create(join(CACHE, "capy.onnx"), {
  executionProviders: ["cpu"],
  graphOptimizationLevel: "all",
});

mkdirSync(OUT_DIR, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), "capy-voices-"));
try {
  for (const [role, guide] of Object.entries(guides)) {
    if (only.size && !only.has(role)) continue;
    const recipe = RECIPES[role];
    if (!recipe) throw new Error(`Missing recipe for ${role}`);
    const rawText = SPOKEN_OVERRIDE[role] ?? guide.line;
    const text = rawText.normalize("NFC").replace(/\.\.\.|!/g, " ").replace(/\s+/g, " ").trim();
    const phonemes = g2p.convert(text).replace(/\s+/g, " ").trim();
    const ids = [0];
    for (const ch of phonemes) if (Object.hasOwn(vocab, ch)) ids.push(vocab[ch]);
    ids.push(0);
    if (ids.length <= 2) throw new Error(`Empty phonemes for ${role}: ${text}`);
    const wavSamples = await synthesize(session, voiceVecs[guide.voice], ids);
    const wavPath = join(tmp, `${role}.wav`);
    const outPath = join(OUT_DIR, `${role}.mp3`);
    writeFileSync(wavPath, encodeWav(wavSamples));
    execFileSync(
      "ffmpeg",
      ["-y", "-hide_banner", "-loglevel", "error", "-i", wavPath, ...ffmpegArgs(...recipe), "-ar", String(SR), "-ac", "1", "-c:a", "libmp3lame", "-b:a", "48k", outPath],
      { stdio: "inherit" },
    );
    console.log(`ok ${role.padEnd(12)} ${guide.voice.padEnd(6)} ${(statSync(outPath).size / 1024).toFixed(1).padStart(5)} KB  "${phonemes.slice(0, 48)}"`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
