/**
 * One AudioContext for every sound effect. Mobile browsers keep a context
 * suspended until a user gesture starts it, and iOS only honours that for the
 * context created or resumed inside the gesture, so a context built later by an
 * automatic popup stays silent. Creating a single one here and resuming it on
 * every touch avoids that. iOS also mutes Web Audio while the ringer switch is
 * on silent unless the audio session is marked as playback.
 */
let shared: AudioContext | null = null;
let installed = false;

type AudioSessionNav = Navigator & { audioSession?: { type: string } };

/**
 * iOS treats a "playback" session as output only, so it refuses the microphone.
 * Use "play-and-record" while the mic is wanted, "playback" otherwise.
 */
let sessionType = "";
export function setAudioSession(type: "playback" | "play-and-record") {
  // Skip repeats: changing the session makes iOS reconfigure audio output.
  if (type === sessionType) return;
  sessionType = type;
  try {
    (navigator as AudioSessionNav).audioSession!.type = type;
  } catch {}
}

/** The shared context, created on first use and resumed if the browser suspended it. */
export function sharedAudio(): AudioContext | null {
  if (typeof AudioContext === "undefined") return null;
  if (!shared || shared.state === "closed") shared = new AudioContext();
  if (shared.state !== "running") void shared.resume().catch(() => {});
  return shared;
}

/** Start the context from a gesture and play one silent tick so iOS opens the output. */
let primed = false;
function unlock() {
  const ctx = sharedAudio();
  if (!ctx || primed) return;
  primed = ctx.state === "running";
  const tick = ctx.createBufferSource();
  tick.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
  tick.connect(ctx.destination);
  tick.start();
}

/** Call once at startup. Keeps resuming on every gesture, since iOS suspends it when the tab is hidden. */
export function installAudioUnlock() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  setAudioSession("playback");
  for (const type of ["pointerdown", "touchend", "click", "keydown"])
    window.addEventListener(type, unlock, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && shared && shared.state !== "running")
      void shared.resume().catch(() => {});
  });
}
