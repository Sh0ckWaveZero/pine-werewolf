import { sharedAudio } from "./audio-core";
import { createRevealBus } from "./reveal-audio";

const chords: Record<string, number[]> = {
  lobby: [73.42, 110, 174.61, 220],
  intro: [73.42, 110, 146.83],
  deal: [73.42, 110, 155.56],
  night: [73.42, 110, 146.83, 155.56],
  dawn: [98, 146.83, 196, 246.94],
  day: [87.31, 130.81, 174.61, 220],
  vote: [73.42, 110, 155.56],
  hunt: [55, 82.41, 110, 116.54],
};

let wind: AudioBuffer | undefined;
function noise(ctx: AudioContext) {
  if (!wind || wind.sampleRate !== ctx.sampleRate) {
    wind = ctx.createBuffer(1, ctx.sampleRate * 5, ctx.sampleRate);
    const data = wind.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const source = ctx.createBufferSource();
  source.buffer = wind;
  return source;
}

export function startAmbience(phase: string) {
  const ctx = sharedAudio();
  if (!ctx || phase === "end") return;
  const now = ctx.currentTime;
  const bus = ctx.createGain();
  bus.connect(ctx.destination);
  const quiet = ["intro", "deal", "dawn"].includes(phase);
  bus.gain.setValueAtTime(0, now);
  bus.gain.linearRampToValueAtTime(quiet ? 0.38 : 1, now + 1.6);
  const sources: AudioScheduledSourceNode[] = [];
  const tense = phase === "vote" || phase === "hunt";
  const notes = chords[phase] ?? chords.lobby;

  // Stagger the bows so the chord breathes instead of holding a single pitch.
  for (const side of [-1, 1]) {
    const pan = ctx.createStereoPanner();
    pan.pan.value = side * 0.54;
    pan.connect(bus);
    const body = ctx.createBiquadFilter();
    body.frequency.value = tense ? 540 : 380;
    body.connect(pan);
    notes.forEach((hz, i) => {
      const tone = ctx.createOscillator();
      tone.type = "sawtooth";
      tone.frequency.value = hz;
      tone.detune.value = side * (4 + i * 1.7);
      const bow = ctx.createOscillator();
      bow.frequency.value = tense ? 0.31 + i * 0.095 : 0.072 + i * 0.027;
      const depth = ctx.createGain();
      const level = ctx.createGain();
      level.gain.value = 0.009 / (1 + i * 0.28);
      depth.gain.value = level.gain.value;
      bow.connect(depth).connect(level.gain);
      tone.connect(level).connect(body);
      sources.push(tone, bow);
    });
  }

  const air = noise(ctx);
  air.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = phase === "day" || phase === "dawn" ? 950 : 460;
  const gust = ctx.createOscillator();
  const range = ctx.createGain();
  range.gain.value = 240;
  gust.frequency.value = 0.087;
  gust.connect(range).connect(filter.frequency);
  const breeze = ctx.createGain();
  breeze.gain.value = phase === "night" ? 0.052 : 0.032;
  air.connect(filter).connect(breeze).connect(bus);
  sources.push(air, gust);
  sources.forEach((source) => source.start(now));
  return () => {
    if (ctx.state === "closed") return;
    const t = ctx.currentTime;
    const level = bus.gain.value;
    bus.gain.cancelScheduledValues(t);
    bus.gain.setValueAtTime(level, t);
    bus.gain.linearRampToValueAtTime(0, t + 0.65);
    air.onended = () => bus.disconnect();
    sources.forEach((source) => source.stop(t + 0.66));
  };
}

const finales: Record<string, number[]> = {
  wolves: [73.42, 110, 146.83, 174.61],
  vampires: [73.42, 110, 138.59, 174.61],
  lovers: [130.81, 196, 246.94, 329.63],
  cult: [55, 110, 155.56, 220],
  tanner: [98, 146.83, 233.08, 293.66],
  villagers: [73.42, 110, 184.99, 293.66],
};

export function playPhaseCue(ctx: AudioContext, phase: string, winner: string) {
  const finale = phase === "end";
  const strike = phase === "vote" || phase === "hunt";
  if (!finale && !strike && !["night", "day", "dawn"].includes(phase)) return;
  const bus = createRevealBus(ctx);
  const start = ctx.currentTime + 0.035;
  function voice(
    hz: number,
    offset: number,
    attack: number,
    length: number,
    volume: number,
    endHz = hz,
    wave: OscillatorType = "sine"
  ) {
    const at = start + offset;
    const tone = ctx.createOscillator();
    tone.type = wave;
    tone.frequency.setValueAtTime(hz, at);
    tone.frequency.exponentialRampToValueAtTime(endHz, at + 0.105);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(volume, at + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    tone.connect(env);
    env.connect(bus.dry);
    env.connect(bus.wet);
    tone.start(at);
    tone.stop(at + length);
  }

  function drum(offset: number, weight: number) {
    voice(117, offset, 0.008, 1.65, 0.18 * weight, 55);
    voice(184, offset, 0.005, 0.78, 0.089 * weight, 112, "triangle");
    const skin = noise(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = phase === "hunt" ? 1450 : 720;
    const env = ctx.createGain();
    const at = start + offset;
    env.gain.setValueAtTime(0.38 * weight, at);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.36);
    skin.connect(filter).connect(env);
    env.connect(bus.dry);
    env.connect(bus.wet);
    skin.start(at);
    skin.stop(at + 0.36);
  }

  if (strike || finale) {
    drum(0, 0.65);
    const impact = phase === "hunt" ? 0.32 : 0.58;
    if (phase === "hunt") drum(0.18, 0.42);
    drum(impact, 1);
    // Inharmonic partials of a struck iron bell.
    const root = phase === "hunt" ? 110 : 146.83;
    [1, 2.02, 2.71, 4.14, 5.42, 8.9].forEach((ratio, i) => {
      voice(root * ratio, impact, 0.009, 2.8 - i * 0.32, 0.064 / (1 + i));
    });
  }
  const chord = finale ? finales[winner] ?? finales.villagers : chords[phase];
  chord.forEach((hz, i) => {
    const at = i * (finale ? 0.14 : 0.075);
    const level = finale ? 0.055 : strike ? 0.032 : 0.022;
    voice(hz, at, 0.34, finale ? 3.8 : 2.25, level, hz, "triangle");
    voice(hz * 2.008, at, 0.46, finale ? 3.2 : 1.9, level * 0.47);
  });
  return bus.fadeOut;
}
