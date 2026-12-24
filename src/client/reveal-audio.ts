import type { Role } from "../shared/roles";
import { roleGuides } from "./role-guide";
export type DealCueKind =
  | "summon"
  | "riffle"
  | "deal"
  | "heart"
  | "ready"
  | "flip";

const impulseCache = new WeakMap<AudioContext, AudioBuffer>();

function ensureRunning(ctx: AudioContext): boolean {
  if (ctx.state === "closed") return false;
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  return true;
}

function getForestImpulse(ctx: AudioContext): AudioBuffer {
  const cached = impulseCache.get(ctx);
  if (cached) return cached;
  const length = Math.ceil(ctx.sampleRate * 1.6);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const decay = (1 - i / length) ** 2.6;
      const white = (Math.random() * 2 - 1) * decay;
      lp = lp * 0.68 + white * 0.32;
      data[i] = lp;
    }
  }
  impulseCache.set(ctx, buffer);
  return buffer;
}

function createNoiseBuffer(
  ctx: AudioContext,
  durationSec: number,
  decayPower = 0,
): AudioBuffer {
  const length = Math.max(1, Math.ceil(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    const env = decayPower > 0 ? (1 - i / length) ** decayPower : 1;
    data[i] = (Math.random() * 2 - 1) * env;
  }
  return buffer;
}

function routePan(
  ctx: AudioContext,
  target: AudioNode,
  pan: number,
): AudioNode {
  if (!pan || typeof ctx.createStereoPanner !== "function") return target;
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, pan));
  panner.connect(target);
  return panner;
}

export function createRevealBus(ctx: AudioContext, volume = 1) {
  const master = ctx.createGain();
  master.gain.value = Math.max(0, Math.min(1, volume));
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 12;
  comp.ratio.value = 4;
  comp.attack.value = 0.005;
  comp.release.value = 0.18;
  master.connect(comp).connect(ctx.destination);

  const dry = ctx.createGain();
  dry.connect(master);

  const wet = ctx.createGain();
  const send = ctx.createGain();
  send.gain.value = 0.26;
  const convolver = ctx.createConvolver();
  convolver.buffer = getForestImpulse(ctx);
  const damp = ctx.createBiquadFilter();
  damp.type = "lowpass";
  damp.frequency.value = 2200;
  wet.connect(send).connect(convolver).connect(damp).connect(master);

  return {
    dry,
    wet,
    fadeOut() {
      if (ctx.state === "closed") return;
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
      master.gain.setTargetAtTime(0.0001, now, 0.04);
    },
  };
}

export function startRitualBed(
  ctx: AudioContext,
  durationSec: number,
): () => void {
  if (!ensureRunning(ctx)) return () => {};
  const bus = createRevealBus(ctx);
  const at = ctx.currentTime;
  const len = Math.max(0.8, durationSec);
  const stoppables: AudioScheduledSourceNode[] = [];

  // Soft misty clearing wind
  const wind = ctx.createBufferSource();
  wind.buffer = createNoiseBuffer(ctx, 2.2);
  wind.loop = true;
  const windFilter = ctx.createBiquadFilter();
  windFilter.type = "bandpass";
  windFilter.Q.value = 1.4;
  windFilter.frequency.setValueAtTime(240, at);
  windFilter.frequency.linearRampToValueAtTime(480, at + len * 0.52);
  windFilter.frequency.linearRampToValueAtTime(280, at + len);
  const windGain = ctx.createGain();
  windGain.gain.setValueAtTime(0.0001, at);
  windGain.gain.linearRampToValueAtTime(0.032, at + Math.min(1.1, len * 0.25));
  windGain.gain.setValueAtTime(0.035, at + Math.max(0.2, len - 0.8));
  windGain.gain.exponentialRampToValueAtTime(0.0001, at + len);
  wind.connect(windFilter).connect(windGain);
  windGain.connect(bus.dry);
  windGain.connect(bus.wet);
  wind.start(at);
  wind.stop(at + len + 0.05);
  stoppables.push(wind);

  // Deep D2 + A2 ritual drone that builds tension toward the card lift
  const droneLowpass = ctx.createBiquadFilter();
  droneLowpass.type = "lowpass";
  droneLowpass.frequency.setValueAtTime(260, at);
  droneLowpass.frequency.linearRampToValueAtTime(340, at + len * 0.8);
  const droneGain = ctx.createGain();
  droneGain.gain.setValueAtTime(0.0001, at);
  droneGain.gain.linearRampToValueAtTime(0.034, at + Math.min(1.4, len * 0.35));
  if (len > 2.2) {
    droneGain.gain.linearRampToValueAtTime(0.048, at + len - 0.7);
  }
  droneGain.gain.exponentialRampToValueAtTime(0.0001, at + len);
  droneLowpass.connect(droneGain);
  droneGain.connect(bus.dry);
  droneGain.connect(bus.wet);

  for (const [hz, ratio] of [
    [73.42, 1],
    [110, 0.55],
  ] as const) {
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = hz;
    const g = ctx.createGain();
    g.gain.value = ratio;
    osc.connect(g).connect(droneLowpass);
    osc.start(at);
    osc.stop(at + len + 0.05);
    stoppables.push(osc);
  }

  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    bus.fadeOut();
    if (ctx.state === "closed") return;
    const halt = ctx.currentTime + 0.16;
    for (const node of stoppables) {
      try {
        node.stop(halt);
      } catch {}
    }
  };
}

export function playDealCue(
  ctx: AudioContext,
  kind: DealCueKind,
  index = 0,
): void {
  if (!ensureRunning(ctx)) return;
  const bus = createRevealBus(ctx);
  const at = ctx.currentTime;

  const noise = (
    delay: number,
    len: number,
    hzStart: number,
    hzEnd: number,
    q: number,
    gainVal: number,
    pan = 0,
    wetAmount = 0.25,
    decayPower = 2,
  ) => {
    const t = at + delay;
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, len, decayPower);
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = q;
    filter.frequency.setValueAtTime(hzStart, t);
    if (hzEnd !== hzStart) filter.frequency.exponentialRampToValueAtTime(hzEnd, t + len);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(gainVal, t + Math.min(0.015, len / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(filter).connect(gain);
    gain.connect(routePan(ctx, bus.dry, pan));
    if (wetAmount > 0) {
      const wg = ctx.createGain();
      wg.gain.value = wetAmount;
      gain.connect(wg).connect(routePan(ctx, bus.wet, pan));
    }
    src.start(t);
  };

  const tone = (
    type: OscillatorType,
    hzStart: number,
    hzEnd: number,
    delay: number,
    len: number,
    gainVal: number,
    pan = 0,
    wetAmount = 0.35,
  ) => {
    const t = at + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(hzStart, t);
    if (hzEnd !== hzStart) osc.frequency.exponentialRampToValueAtTime(hzEnd, t + len);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(gainVal, t + Math.min(0.018, len / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
    osc.connect(gain);
    gain.connect(routePan(ctx, bus.dry, pan));
    if (wetAmount > 0) {
      const wg = ctx.createGain();
      wg.gain.value = wetAmount;
      gain.connect(wg).connect(routePan(ctx, bus.wet, pan));
    }
    osc.start(t);
    osc.stop(t + len + 0.02);
  };

  if (kind === "summon") {
    const pan = (Math.min(7, Math.max(0, index)) / 7 - 0.5);
    const baseHz = 1400 + index * 90;
    noise(0, 0.13, baseHz, baseHz + 1200, 1.8, 0.095, pan, 0.35);
    tone("triangle", 210, 92, 0.04, 0.055, 0.05, pan, 0.25);
  } else if (kind === "riffle") {
    const pan = Math.sin(index * 0.7) * 0.45;
    const hz = 1900 + ((index * 173) % 1400);
    noise(0, 0.055, hz, hz * 1.15, 2.4, 0.095, pan, 0.2, 2.4);
  } else if (kind === "deal") {
    const pan = (Math.min(7, Math.max(0, index)) / 7 - 0.5) * 1.4;
    noise(0, 0.115, 950, 2450, 1.7, 0.105, pan, 0.35);
    tone("triangle", 155, 72, 0.06, 0.07, 0.055, pan, 0.3);
  } else if (kind === "heart") {
    const scale = 1 + Math.min(2, Math.max(0, index)) * 0.16;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 180;
    lp.connect(bus.dry);
    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.25;
    lp.connect(wetSend).connect(bus.wet);

    for (const [offset, startHz, endHz, len, level] of [
      [0, 74, 36, 0.22, 0.15 * scale],
      [0.175, 62, 34, 0.2, 0.105 * scale],
    ] as const) {
      const t = at + offset;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(startHz, t);
      osc.frequency.exponentialRampToValueAtTime(endHz, t + len);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(level, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
      osc.connect(gain).connect(lp);
      osc.start(t);
      osc.stop(t + len + 0.02);
    }
    tone("sine", 146.83, 146.83, 0.02, 0.55, 0.022 * scale, 0, 1);
  } else if (kind === "ready") {
    [293.66, 440, 587.33].forEach((hz, i) => {
      tone("sine", hz, hz, i * 0.045, 1.4, 0.036 / (i * 0.3 + 1), 0, 1);
    });
  } else if (kind === "flip") {
    const t = at;
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, 0.17, 1.5);
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(1100, t);
    filter.frequency.exponentialRampToValueAtTime(3100, t + 0.07);
    filter.frequency.exponentialRampToValueAtTime(1300, t + 0.17);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.13, t + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
    src.connect(filter).connect(gain);
    gain.connect(bus.dry);
    gain.connect(bus.wet);
    src.start(t);
    tone("triangle", 260, 110, 0.02, 0.045, 0.06, 0, 0.25);
  }
}

export function playRoleReveal(
  ctx: AudioContext,
  role: string,
  volume = 1,
): () => void {
  if (!ensureRunning(ctx)) return () => {};
  const bus = createRevealBus(ctx, volume);
  const at = ctx.currentTime;
  const stoppables: AudioScheduledSourceNode[] = [];

  const track = <T extends AudioScheduledSourceNode>(node: T): T => {
    stoppables.push(node);
    return node;
  };

  const cue = roleGuides[role as Role]?.cue;
  if (cue) {
    for (const [wave, from, to, delay, len, gain] of cue) {
      const t = at + delay;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(gain, t + Math.min(0.03, len / 4));
      env.gain.exponentialRampToValueAtTime(0.0001, t + len);
      env.connect(bus.dry);
      env.connect(bus.wet);
      if (wave === "noise") {
        const src = track(ctx.createBufferSource());
        src.buffer = createNoiseBuffer(ctx, len);
        const band = ctx.createBiquadFilter();
        band.type = "bandpass";
        band.frequency.value = from;
        src.connect(band).connect(env);
        src.start(t);
      } else {
        const osc = track(ctx.createOscillator());
        osc.type = wave;
        osc.frequency.setValueAtTime(from, t);
        osc.frequency.exponentialRampToValueAtTime(to, t + len);
        osc.connect(env);
        osc.start(t);
        osc.stop(t + len + 0.03);
      }
    }
  } else if (role === "wolf") {
    // 1) Dark sub-impact + sharp claw-slash wind tear matching .wolf .aura:after
    for (const [type, startHz, endHz, gainVal] of [
      ["sine", 96, 35, 0.18],
      ["triangle", 110, 42, 0.09],
    ] as const) {
      const osc = track(ctx.createOscillator());
      osc.type = type;
      osc.frequency.setValueAtTime(startHz, at);
      osc.frequency.exponentialRampToValueAtTime(endHz, at + 0.36);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(gainVal, at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.42);
      osc.connect(g).connect(bus.dry);
      osc.start(at);
      osc.stop(at + 0.44);
    }

    const slash = track(ctx.createBufferSource());
    slash.buffer = createNoiseBuffer(ctx, 0.38, 1.8);
    const slashFilter = ctx.createBiquadFilter();
    slashFilter.type = "bandpass";
    slashFilter.Q.value = 2.4;
    slashFilter.frequency.setValueAtTime(3400, at);
    slashFilter.frequency.exponentialRampToValueAtTime(520, at + 0.38);
    const slashGain = ctx.createGain();
    slashGain.gain.setValueAtTime(0.0001, at);
    slashGain.gain.linearRampToValueAtTime(0.16, at + 0.02);
    slashGain.gain.exponentialRampToValueAtTime(0.0001, at + 0.38);
    slash.connect(slashFilter).connect(slashGain);
    slashGain.connect(bus.dry);
    slashGain.connect(bus.wet);
    slash.start(at);

    // 2) Dark shadow chord (D2 + Ab2)
    const shadowFilter = ctx.createBiquadFilter();
    shadowFilter.type = "lowpass";
    shadowFilter.frequency.value = 280;
    const shadowGain = ctx.createGain();
    shadowGain.gain.setValueAtTime(0.0001, at);
    shadowGain.gain.linearRampToValueAtTime(0.075, at + 0.25);
    shadowGain.gain.exponentialRampToValueAtTime(0.0001, at + 2.2);
    shadowFilter.connect(shadowGain);
    shadowGain.connect(bus.dry);
    shadowGain.connect(bus.wet);
    for (const hz of [73.42, 103.83]) {
      const osc = track(ctx.createOscillator());
      osc.type = "triangle";
      osc.frequency.value = hz;
      osc.connect(shadowFilter);
      osc.start(at);
      osc.stop(at + 2.25);
    }

    // 3) Distant forest wolf howl through dual vocal-tract formants
    const howlStart = at + 0.16;
    const howlEnd = at + 2.45;
    const howlMix = ctx.createGain();
    howlMix.gain.setValueAtTime(0.0001, howlStart);
    howlMix.gain.linearRampToValueAtTime(0.16, howlStart + 0.42);
    howlMix.gain.setValueAtTime(0.14, howlStart + 1.05);
    howlMix.gain.exponentialRampToValueAtTime(0.0001, howlEnd);

    const f1 = ctx.createBiquadFilter();
    f1.type = "bandpass";
    f1.frequency.setValueAtTime(470, howlStart);
    f1.frequency.linearRampToValueAtTime(560, howlStart + 0.6);
    f1.frequency.linearRampToValueAtTime(420, howlEnd);
    f1.Q.value = 3.2;

    const f2 = ctx.createBiquadFilter();
    f2.type = "bandpass";
    f2.frequency.setValueAtTime(1120, howlStart);
    f2.frequency.linearRampToValueAtTime(1320, howlStart + 0.55);
    f2.frequency.linearRampToValueAtTime(940, howlEnd);
    f2.Q.value = 4.0;

    const f1Gain = ctx.createGain();
    f1Gain.gain.value = 0.85;
    const f2Gain = ctx.createGain();
    f2Gain.gain.value = 0.35;

    howlMix.connect(f1).connect(f1Gain);
    howlMix.connect(f2).connect(f2Gain);
    f1Gain.connect(bus.dry);
    f2Gain.connect(bus.dry);
    f1Gain.connect(bus.wet);
    f2Gain.connect(bus.wet);

    const vibrato = track(ctx.createOscillator());
    vibrato.frequency.value = 5.4;
    const vibDepth = ctx.createGain();
    vibDepth.gain.value = 5.5;
    vibrato.connect(vibDepth);
    vibrato.start(howlStart);
    vibrato.stop(howlEnd + 0.05);

    for (const [type, detune, gainVal] of [
      ["sawtooth", -4, 0.55],
      ["triangle", 5, 0.7],
    ] as const) {
      const osc = track(ctx.createOscillator());
      osc.type = type;
      osc.detune.value = detune;
      osc.frequency.setValueAtTime(146.83, howlStart);
      osc.frequency.exponentialRampToValueAtTime(220, howlStart + 0.44);
      osc.frequency.linearRampToValueAtTime(233.08, howlStart + 0.88);
      osc.frequency.linearRampToValueAtTime(196, howlStart + 1.45);
      osc.frequency.exponentialRampToValueAtTime(146.83, howlEnd);
      vibDepth.connect(osc.frequency);
      const og = ctx.createGain();
      og.gain.value = gainVal;
      osc.connect(og).connect(howlMix);
      osc.start(howlStart);
      osc.stop(howlEnd + 0.05);
    }

    const breath = track(ctx.createBufferSource());
    breath.buffer = createNoiseBuffer(ctx, 2.35, 1.3);
    const breathGain = ctx.createGain();
    breathGain.gain.value = 0.28;
    breath.connect(breathGain).connect(howlMix);
    breath.start(howlStart);
  } else if (role === "seer") {
    // 1) Misty crystalline air swell + D3 anchor
    const mist = track(ctx.createBufferSource());
    mist.buffer = createNoiseBuffer(ctx, 0.48, 1.2);
    const mistFilter = ctx.createBiquadFilter();
    mistFilter.type = "bandpass";
    mistFilter.Q.value = 4.5;
    mistFilter.frequency.setValueAtTime(1200, at);
    mistFilter.frequency.exponentialRampToValueAtTime(3600, at + 0.45);
    const mistGain = ctx.createGain();
    mistGain.gain.setValueAtTime(0.0001, at);
    mistGain.gain.linearRampToValueAtTime(0.07, at + 0.14);
    mistGain.gain.exponentialRampToValueAtTime(0.0001, at + 0.48);
    mist.connect(mistFilter).connect(mistGain);
    mistGain.connect(bus.wet);
    mist.start(at);

    const anchor = track(ctx.createOscillator());
    anchor.type = "sine";
    anchor.frequency.value = 146.83;
    const anchorGain = ctx.createGain();
    anchorGain.gain.setValueAtTime(0.0001, at);
    anchorGain.gain.linearRampToValueAtTime(0.065, at + 0.18);
    anchorGain.gain.exponentialRampToValueAtTime(0.0001, at + 2.3);
    anchor.connect(anchorGain);
    anchorGain.connect(bus.dry);
    anchorGain.connect(bus.wet);
    anchor.start(at);
    anchor.stop(at + 2.35);

    // 2) Celestial Dm9 moon-glass arpeggio with shimmer
    const shimmer = track(ctx.createOscillator());
    shimmer.frequency.value = 5.8;
    const shimDepth = ctx.createGain();
    shimDepth.gain.value = 2.4;
    shimmer.connect(shimDepth);
    shimmer.start(at);
    shimmer.stop(at + 2.5);

    [587.33, 698.46, 880, 1046.5, 1318.51].forEach((hz, i) => {
      const t = at + 0.05 + i * 0.11;
      const pan = (i - 2) * 0.25;
      for (const [ratio, level] of [
        [1, 0.055],
        [2.004, 0.022],
        [3.01, 0.01],
      ] as const) {
        const osc = track(ctx.createOscillator());
        osc.type = "sine";
        osc.frequency.value = hz * ratio;
        shimDepth.connect(osc.frequency);
        const g = ctx.createGain();
        const len = 1.85 / Math.sqrt(ratio);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(level, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + len);
        osc.connect(g);
        g.connect(routePan(ctx, bus.dry, pan));
        g.connect(routePan(ctx, bus.wet, pan));
        osc.start(t);
        osc.stop(t + len + 0.03);
      }
    });
  } else if (role === "doctor") {
    // 1) Warm hearth breath + soothing D3/A3 lantern sanctuary pad
    const breath = track(ctx.createBufferSource());
    breath.buffer = createNoiseBuffer(ctx, 0.42, 1.8);
    const breathFilter = ctx.createBiquadFilter();
    breathFilter.type = "bandpass";
    breathFilter.frequency.value = 520;
    breathFilter.Q.value = 1.5;
    const breathGain = ctx.createGain();
    breathGain.gain.setValueAtTime(0.0001, at);
    breathGain.gain.linearRampToValueAtTime(0.045, at + 0.09);
    breathGain.gain.exponentialRampToValueAtTime(0.0001, at + 0.42);
    breath.connect(breathFilter).connect(breathGain);
    breathGain.connect(bus.wet);
    breath.start(at);

    const padFilter = ctx.createBiquadFilter();
    padFilter.type = "lowpass";
    padFilter.frequency.value = 700;
    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.0001, at);
    padGain.gain.linearRampToValueAtTime(0.055, at + 0.25);
    padGain.gain.exponentialRampToValueAtTime(0.0001, at + 2.2);
    padFilter.connect(padGain);
    padGain.connect(bus.dry);
    padGain.connect(bus.wet);
    for (const hz of [146.83, 220]) {
      const osc = track(ctx.createOscillator());
      osc.type = "triangle";
      osc.frequency.value = hz;
      osc.connect(padFilter);
      osc.start(at);
      osc.stop(at + 2.25);
    }

    // 2) Gentle D-major/Dorian healing wooden-harp cadence
    [293.66, 369.99, 440, 493.88, 587.33].forEach((hz, i) => {
      const t = at + 0.06 + i * 0.12;
      const pan = (i - 2) * 0.18;
      for (const [type, ratio, level, len] of [
        ["triangle", 1, 0.072, 1.55],
        ["sine", 2, 0.025, 1.05],
      ] as const) {
        const osc = track(ctx.createOscillator());
        osc.type = type;
        osc.frequency.value = hz * ratio;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(level, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + len);
        osc.connect(g);
        g.connect(routePan(ctx, bus.dry, pan));
        g.connect(routePan(ctx, bus.wet, pan));
        osc.start(t);
        osc.stop(t + len + 0.03);
      }
    });
  } else {
    // Villager: Pine campfire hearth + sparse ember crackles + rustic Dsus2 strum
    const hearth = track(ctx.createBufferSource());
    hearth.buffer = createNoiseBuffer(ctx, 2.25, 1.2);
    const hearthLp = ctx.createBiquadFilter();
    hearthLp.type = "lowpass";
    hearthLp.frequency.value = 150;
    const hearthGain = ctx.createGain();
    hearthGain.gain.setValueAtTime(0.0001, at);
    hearthGain.gain.linearRampToValueAtTime(0.08, at + 0.18);
    hearthGain.gain.exponentialRampToValueAtTime(0.0001, at + 2.25);
    hearth.connect(hearthLp).connect(hearthGain);
    hearthGain.connect(bus.dry);
    hearthGain.connect(bus.wet);
    hearth.start(at);

    for (let i = 0; i < 12; i++) {
      const delay = 0.04 + i * 0.17 + Math.random() * 0.08;
      const len = 0.022 + Math.random() * 0.035;
      const t = at + delay;
      const crackle = track(ctx.createBufferSource());
      crackle.buffer = createNoiseBuffer(ctx, len, 2.5);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 4.2;
      bp.frequency.value = 1400 + Math.random() * 2800;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.045, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      crackle.connect(bp).connect(g);
      g.connect(routePan(ctx, bus.dry, (Math.random() - 0.5) * 0.8));
      g.connect(bus.wet);
      crackle.start(t);
    }

    // Rustic acoustic strum in Dsus2 (D3, A3, D4, E4, A4)
    [146.83, 220, 293.66, 329.63, 440].forEach((hz, i) => {
      const t = at + 0.04 + i * 0.055;
      const len = 1.65;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(1900, t);
      filter.frequency.exponentialRampToValueAtTime(360, t + len);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.052, t + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, t + len);
      filter.connect(env);
      env.connect(routePan(ctx, bus.dry, (i - 2) * 0.16));
      env.connect(bus.wet);

      for (const [type, weight] of [
        ["triangle", 0.75],
        ["sawtooth", 0.3],
      ] as const) {
        const osc = track(ctx.createOscillator());
        osc.type = type;
        osc.frequency.value = hz;
        const og = ctx.createGain();
        og.gain.value = weight;
        osc.connect(og).connect(filter);
        osc.start(t);
        osc.stop(t + len + 0.03);
      }
    });
  }

  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    bus.fadeOut();
    if (ctx.state === "closed") return;
    const halt = ctx.currentTime + 0.16;
    for (const node of stoppables) {
      try {
        node.stop(halt);
      } catch {}
    }
  };
}
