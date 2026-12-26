export type Scene = "intro" | "night" | "dawn";

const clips = new Map<Scene, Promise<AudioBuffer>>();

function loadScene(ctx: AudioContext, scene: Scene) {
  const cached = clips.get(scene);
  if (cached) return cached;
  const clip = fetch(`./assets/scene-${scene}.mp3`)
    .then(response => {
      if (!response.ok) throw new Error(`Scene audio: ${response.status}`);
      return response.arrayBuffer();
    })
    .then(data => ctx.decodeAudioData(data))
    .catch(error => {
      clips.delete(scene);
      throw error;
    });
  clips.set(scene, clip);
  return clip;
}

export function playScene(ctx: AudioContext, scene: Scene, elapsed = 0) {
  const requested = performance.now();
  let cancelled = false;
  let source: AudioBufferSourceNode | undefined;
  const gain = ctx.createGain();
  void loadScene(ctx, scene).then(buffer => {
    const offset = elapsed + (performance.now() - requested) / 1000;
    if (cancelled || ctx.state !== "running" || offset >= buffer.duration) return;
    const now = ctx.currentTime;
    source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + 0.025);
    source.start(now, offset);
  }).catch(error => console.warn("Could not load scene audio", scene, error));

  return () => {
    cancelled = true;
    if (!source || ctx.state === "closed") return;
    const now = ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(0, now, 0.008);
    source.stop(now + 0.04);
  };
}
