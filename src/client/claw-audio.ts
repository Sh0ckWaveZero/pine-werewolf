import { strikeDelay, strikeDuration } from "./claws";

// One paw, four resonances. Sweep the whole tear across the stereo field.
export function playClawStrike(ctx: AudioContext, at: number, out: AudioNode) {
  const start = at + strikeDelay;
  const end = start + strikeDuration;
  const pan = ctx.createStereoPanner();
  pan.pan.setValueAtTime(0.72, start);
  pan.pan.linearRampToValueAtTime(-0.72, end);
  pan.connect(out);
  const source = ctx.createBufferSource();
  const buffer = ctx.createBuffer(
    1,
    Math.ceil(ctx.sampleRate * strikeDuration),
    ctx.sampleRate
  );
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  source.buffer = buffer;
  for (const hz of [4900, 3150, 1700, 850]) {
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.8;
    filter.frequency.setValueAtTime(hz, start);
    filter.frequency.exponentialRampToValueAtTime(hz * 0.24, end);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.13, start + 0.035);
    gain.gain.linearRampToValueAtTime(0.095, end - 0.06);
    gain.gain.linearRampToValueAtTime(0, end);
    source.connect(filter).connect(gain).connect(pan);
  }
  source.onended = () => pan.disconnect();
  source.start(start);
  return source;
}
