import type { VerdictKind } from "../shared/game";

let verdictAudioCtx: AudioContext | null = null;
let flipNoiseBuffer: AudioBuffer | null = null;

function getVerdictAudioContext(): AudioContext | null {
  if (typeof AudioContext === "undefined") return null;
  if (!verdictAudioCtx || verdictAudioCtx.state === "closed") {
    verdictAudioCtx = new AudioContext();
    flipNoiseBuffer = null;
  }
  if (verdictAudioCtx.state === "suspended") {
    void verdictAudioCtx.resume().catch(() => {});
  }
  return verdictAudioCtx;
}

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

  if (kind === "vote_exile" || kind === "dawn_kill") {
    // Deep dramatic toll: D3 -> Bb2 + dark fifth overtone & muted thud
    scheduleNote(ctx, now + 0.03, 0.42, 146.83, 116.54, "triangle", 0.095, 0.012, 650);
    scheduleNote(ctx, now + 0.03, 0.36, 98, 65.41, "sine", 0.09, 0.008);
    scheduleNote(ctx, now + 0.08, 0.55, 220, 174.61, "sine", 0.042, 0.015);
    return;
  }

  if (kind === "vote_runoff") {
    // Urgent suspended double-chime: D4 -> A4 -> Eb5
    scheduleNote(ctx, now + 0.03, 0.16, 293.66, 293.66, "triangle", 0.065, 0.01, 1600);
    scheduleNote(ctx, now + 0.12, 0.18, 440, 440, "triangle", 0.065, 0.01, 1800);
    scheduleNote(ctx, now + 0.22, 0.32, 622.25, 622.25, "sine", 0.072, 0.01);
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

/** Victory sting for the side that won; plays after the verdict card flips. */
export function playVictory(side: "villagers" | "wolves", muted: boolean): void {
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
