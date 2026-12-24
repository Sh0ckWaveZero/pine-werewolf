import type { VictorySide } from "./victory";
import type { VerdictKind } from "../shared/game";
import { sharedAudio } from "./audio-core";

let flipNoiseBuffer: AudioBuffer | null = null;

const getVerdictAudioContext = sharedAudio;

function getFlipBuffer(ctx: AudioContext): AudioBuffer {
  if (flipNoiseBuffer && flipNoiseBuffer.sampleRate === ctx.sampleRate) {
    return flipNoiseBuffer;
  }
  const length = Math.max(1, Math.ceil(ctx.sampleRate * 0.085));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    const env = Math.sin((i / length) * Math.PI);
    data[i] = (Math.random() * 2 - 1) * env;
  }
  flipNoiseBuffer = buffer;
  return buffer;
}

function autoDisconnect(
  trigger: OscillatorNode | AudioBufferSourceNode,
  nodes: AudioNode[],
) {
  trigger.onended = () => {
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {}
    }
  };
}

function scheduleNote(
  ctx: AudioContext,
  startAt: number,
  duration: number,
  freqStart: number,
  freqEnd: number,
  type: OscillatorType,
  peak: number,
  attack = 0.012,
  cutoff = 0,
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, startAt);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(
      freqEnd,
      startAt + duration * 0.78,
    );
  }
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(peak, startAt + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

  const nodes: AudioNode[] = [osc, gain];
  if (cutoff > 0) {
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(cutoff, startAt);
    lp.Q.value = 1.1;
    osc.connect(lp).connect(gain).connect(ctx.destination);
    nodes.push(lp);
  } else {
    osc.connect(gain).connect(ctx.destination);
  }

  autoDisconnect(osc, nodes);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.02);
}

export function playVerdictArrive(muted: boolean): void {
  if (muted) return;
  const ctx = getVerdictAudioContext();
  if (!ctx || ctx.state === "closed") return;
  const now = ctx.currentTime + 0.01;
  // Low D-minor forest anticipation swell (D3 + A3 soft harmonic)
  scheduleNote(ctx, now, 0.24, 146.83, 146.83, "sine", 0.045, 0.06, 480);
  scheduleNote(ctx, now + 0.02, 0.22, 220, 220, "triangle", 0.022, 0.06, 620);
}

/** Growl with a throaty tremolo, three claw slashes, then a heavy thud. */
function playWolfAttack(ctx: AudioContext, at: number) {
  const growl = (
    start: number,
    duration: number,
    from: number,
    to: number,
    peak: number,
    cutoff: number,
    rate: number,
  ) => {
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const env = ctx.createGain();
    const tremolo = ctx.createGain();
    const lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + duration * 0.9);
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(cutoff, start);
    lp.frequency.exponentialRampToValueAtTime(cutoff * 0.45, start + duration);
    lp.Q.value = 3;
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(peak, start + 0.07);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    tremolo.gain.value = 0.65;
    lfo.frequency.value = rate;
    lfoDepth.gain.value = 0.35;
    lfo.connect(lfoDepth).connect(tremolo.gain);
    osc.connect(lp).connect(env).connect(tremolo).connect(ctx.destination);
    autoDisconnect(osc, [osc, lp, env, tremolo, lfo, lfoDepth]);
    lfo.start(start);
    osc.start(start);
    osc.stop(start + duration + 0.02);
    lfo.stop(start + duration + 0.02);
  };
  growl(at, 0.62, 118, 58, 0.085, 900, 27);
  growl(at + 0.02, 0.55, 176, 84, 0.04, 1400, 33);

  // Claw slashes: short bright noise swipes that sweep downward.
  for (const [offset, level] of [[0.1, 0.06], [0.19, 0.07], [0.28, 0.085]]) {
    const src = ctx.createBufferSource();
    src.buffer = getFlipBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(5200, at + offset);
    bp.frequency.exponentialRampToValueAtTime(1500, at + offset + 0.085);
    const gain = ctx.createGain();
    gain.gain.value = level;
    src.connect(bp).connect(gain).connect(ctx.destination);
    autoDisconnect(src, [src, bp, gain]);
    src.start(at + offset);
    src.stop(at + offset + 0.09);
  }

  scheduleNote(ctx, at + 0.34, 0.5, 72, 38, "sine", 0.13, 0.01);
  scheduleNote(ctx, at + 0.34, 0.3, 140, 70, "triangle", 0.05, 0.01, 420);
}

export function playVerdictFlip(kind: VerdictKind, muted: boolean): void {
  if (muted) return;
  const ctx = getVerdictAudioContext();
  if (!ctx || ctx.state === "closed") return;
  const now = ctx.currentTime + 0.005;

  // Tactile parchment card flip swish
  const src = ctx.createBufferSource();
  src.buffer = getFlipBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.setValueAtTime(1100, now);
  bp.frequency.exponentialRampToValueAtTime(2200, now + 0.08);
  bp.Q.value = 1.5;
  const flipGain = ctx.createGain();
  flipGain.gain.setValueAtTime(0.0001, now);
  flipGain.gain.linearRampToValueAtTime(0.055, now + 0.018);
  flipGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
  src.connect(bp).connect(flipGain).connect(ctx.destination);
  autoDisconnect(src, [src, bp, flipGain]);
  src.start(now);
  src.stop(now + 0.09);

  if (kind === "dawn_kill") {
    playWolfAttack(ctx, now + 0.03);
    return;
  }

  if (kind === "vote_exile" || kind === "hunt_shot") {
    // Deep dramatic toll: D3 -> Bb2 + dark fifth overtone & muted thud
    scheduleNote(ctx, now + 0.03, 0.42, 146.83, 116.54, "triangle", 0.095, 0.012, 650);
    scheduleNote(ctx, now + 0.03, 0.36, 98, 65.41, "sine", 0.09, 0.008);
    scheduleNote(ctx, now + 0.08, 0.55, 220, 174.61, "sine", 0.042, 0.015);
    return;
  }

  // "vote_none" / "dawn_safe": warm relieving D-minor triad D4 -> F4 -> A4
  scheduleNote(ctx, now + 0.03, 0.2, 293.66, 293.66, "sine", 0.055, 0.012);
  scheduleNote(ctx, now + 0.1, 0.22, 349.23, 349.23, "sine", 0.06, 0.012);
  scheduleNote(ctx, now + 0.18, 0.32, 440, 440, "sine", 0.072, 0.014);
}

export function playSeatFlip(muted: boolean): void {
  if (muted) return;
  const ctx = getVerdictAudioContext();
  if (!ctx || ctx.state === "closed") return;
  const now = ctx.currentTime + 0.004;

  const src = ctx.createBufferSource();
  src.buffer = getFlipBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.setValueAtTime(1200, now);
  bp.frequency.exponentialRampToValueAtTime(2100, now + 0.07);
  bp.Q.value = 1.6;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.042, now + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
  src.connect(bp).connect(gain).connect(ctx.destination);
  autoDisconnect(src, [src, bp, gain]);
  src.start(now);
  src.stop(now + 0.08);
}

/** The smaller sides' stings: a melody, and a low drone for the sinister ones. */
const stings: Record<
  Exclude<VictorySide, "villagers" | "wolves">,
  { notes: number[]; step: number; hold: number; wave: OscillatorType; bass?: number }
> = {
  // Organ-like fall in D minor.
  vampires: { notes: [587.33, 554.37, 440, 349.23, 293.66], step: 0.17, hold: 1.2, wave: "sawtooth", bass: 73.42 },
  // A music box, up and gently home.
  lovers: { notes: [523.25, 659.26, 783.99, 1046.5, 987.77, 1046.5], step: 0.16, hold: 1.1, wave: "sine" },
  // A slow whole-tone chant.
  cult: { notes: [220, 246.94, 277.18, 311.13], step: 0.3, hold: 1.8, wave: "triangle", bass: 55 },
  // A crooked little jig: the tanner got the last laugh.
  tanner: { notes: [392, 466.16, 392, 311.13, 369.99, 392], step: 0.13, hold: 0.5, wave: "triangle" },
};

/** Victory sting for the side that won; plays after the verdict card flips. */
export function playVictory(side: VictorySide, muted: boolean): void {
  if (muted) return;
  const ctx = getVerdictAudioContext();
  if (!ctx || ctx.state === "closed") return;
  const now = ctx.currentTime + 0.12;

  if (side === "villagers") {
    // Rising D major fanfare, then a bright shimmer on top.
    const notes = [293.66, 369.99, 440, 587.33, 739.99];
    notes.forEach((f, i) => {
      scheduleNote(ctx, now + i * 0.11, 0.9, f, f, "triangle", 0.07, 0.015, 2600);
      scheduleNote(ctx, now + i * 0.11, 1.1, f / 2, f / 2, "sine", 0.045, 0.02);
    });
    [880, 1108.73, 1318.51].forEach((f, i) => {
      scheduleNote(ctx, now + 0.55 + i * 0.09, 1.3, f, f, "sine", 0.04, 0.01);
    });
    return;
  }

  if (side !== "wolves") {
    const { notes, step, hold, wave, bass } = stings[side];
    notes.forEach((f, i) => {
      scheduleNote(ctx, now + i * step, hold, f, f, wave, 0.06, 0.02, 2200);
      scheduleNote(ctx, now + i * step, hold, f * 2, f * 2, "sine", 0.02, 0.02);
    });
    if (bass) scheduleNote(ctx, now, 2.4, bass, bass, "sawtooth", 0.05, 0.2, 380);
    return;
  }

  // Wolves: low drone, a heavy hit, and a rising howl that sags at the end.
  scheduleNote(ctx, now, 2.4, 73.42, 69.3, "sawtooth", 0.05, 0.08, 420);
  scheduleNote(ctx, now, 0.5, 98, 49, "sine", 0.13, 0.006);
  const howl = ctx.createOscillator();
  const gain = ctx.createGain();
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 1400;
  howl.type = "sawtooth";
  const t0 = now + 0.35;
  howl.frequency.setValueAtTime(220, t0);
  howl.frequency.exponentialRampToValueAtTime(587.33, t0 + 1.1);
  howl.frequency.exponentialRampToValueAtTime(440, t0 + 2.2);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(0.06, t0 + 0.5);
  gain.gain.setValueAtTime(0.06, t0 + 1.4);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.3);
  howl.connect(lp).connect(gain).connect(ctx.destination);
  autoDisconnect(howl, [howl, lp, gain]);
  howl.start(t0);
  howl.stop(t0 + 2.4);
}
