export type ChatSoundKind = "send" | "receive" | "secret";

let chatAudioCtx: AudioContext | null = null;
let noiseTapBuffer: AudioBuffer | null = null;

function getChatAudioContext(): AudioContext | null {
  if (typeof AudioContext === "undefined") return null;
  if (!chatAudioCtx || chatAudioCtx.state === "closed") {
    chatAudioCtx = new AudioContext();
    noiseTapBuffer = null;
  }
  return chatAudioCtx;
}

export function unlockChatAudio(): void {
  const ctx = getChatAudioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => {});
  }
}

function getTapBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseTapBuffer && noiseTapBuffer.sampleRate === ctx.sampleRate) {
    return noiseTapBuffer;
  }
  const length = Math.max(1, Math.ceil(ctx.sampleRate * 0.026));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    const env = (1 - i / length) ** 2;
    data[i] = (Math.random() * 2 - 1) * env;
  }
  noiseTapBuffer = buffer;
  return buffer;
}

function autoDisconnect(
  trigger: OscillatorNode | AudioBufferSourceNode,
  nodes: AudioNode[],
) {
  trigger.onended = () => {
    for (const node of nodes) {
      try {
        node.disconnect();
      } catch {}
    }
  };
}

function playTone(
  ctx: AudioContext,
  startAt: number,
  duration: number,
  freqStart: number,
  freqEnd: number,
  type: OscillatorType,
  peak: number,
  attack = 0.008,
  cutoff = 0,
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, startAt);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(freqEnd, startAt + duration * 0.72);
  }

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(peak, startAt + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

  const nodes: AudioNode[] = [osc, gain];
  if (cutoff > 0) {
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(cutoff, startAt);
    lp.Q.value = 0.9;
    osc.connect(lp).connect(gain).connect(ctx.destination);
    nodes.push(lp);
  } else {
    osc.connect(gain).connect(ctx.destination);
  }

  autoDisconnect(osc, nodes);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.01);
}

export function playChatSound(kind: ChatSoundKind, muted: boolean): void {
  if (muted) return;
  const ctx = getChatAudioContext();
  if (!ctx || ctx.state === "closed") return;
  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime + 0.004;

  if (kind === "send") {
    // Soft parchment/wood tap + subtle rising D5 -> A5 flick
    const src = ctx.createBufferSource();
    src.buffer = getTapBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(1600, now);
    bp.Q.value = 2.2;
    const tapGain = ctx.createGain();
    tapGain.gain.setValueAtTime(0.0001, now);
    tapGain.gain.linearRampToValueAtTime(0.04, now + 0.003);
    tapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);
    src.connect(bp).connect(tapGain).connect(ctx.destination);
    autoDisconnect(src, [src, bp, tapGain]);
    src.start(now);
    src.stop(now + 0.026);

    playTone(ctx, now, 0.125, 587.33, 880, "sine", 0.045, 0.006);
    playTone(ctx, now + 0.01, 0.11, 587.33, 880, "triangle", 0.022, 0.006, 2200);
    return;
  }

  if (kind === "receive") {
    // Warm lantern two-note D-minor chime F5 -> D5 + A5 shimmer
    playTone(ctx, now, 0.135, 698.46, 698.46, "sine", 0.055, 0.008);
    playTone(ctx, now + 0.055, 0.145, 587.33, 587.33, "sine", 0.072, 0.008);
    playTone(ctx, now + 0.055, 0.145, 880, 880, "sine", 0.018, 0.01);
    return;
  }

  // "secret": hushed nocturnal wolf-chat cue A4 -> F4
  playTone(ctx, now, 0.14, 440, 440, "triangle", 0.052, 0.01, 1100);
  playTone(ctx, now + 0.07, 0.16, 349.23, 349.23, "triangle", 0.065, 0.01, 950);
}
