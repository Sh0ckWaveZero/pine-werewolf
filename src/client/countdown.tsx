import { useEffect, useRef, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { sharedAudio } from "./audio-core";
import "./countdown.css";

function playHeartbeat(
  ctx: AudioContext,
  bus: GainNode,
  at: number,
  intensity: number,
) {
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 200;
  lp.connect(bus);
  for (const [offset, startHz, endHz, len, level] of [
    [0, 78, 38, 0.21, 0.135 * intensity],
    [0.125, 64, 35, 0.16, 0.08 * intensity],
  ] as const) {
    const t = at + offset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.setValueAtTime(startHz, t);
    osc.frequency.exponentialRampToValueAtTime(endHz, t + len);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
    osc.connect(gain).connect(lp);
    osc.start(t);
    osc.stop(t + len + 0.02);
  }
}

function playZeroBell(ctx: AudioContext) {
  const bus = ctx.createGain();
  bus.connect(ctx.destination);
  const at = ctx.currentTime;
  for (const ratio of [1, 2.01, 2.71, 4.12]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const len = 1.45;
    osc.frequency.setValueAtTime(293.66 * ratio, at);
    osc.frequency.exponentialRampToValueAtTime(292.66 * ratio, at + len);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(0.095 / ratio, at + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + len);
    osc.connect(gain).connect(bus);
    osc.start(at);
    osc.stop(at + len + 0.02);
  }
  return () => {
    if (ctx.state !== "closed") {
      bus.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.03);
    }
  };
}

/** The gap between heartbeats: shorter the closer the clock is to zero. */
function heartbeatPeriod(sec: number) {
  return sec <= 1
    ? 0.33
    : sec === 2
      ? 0.4
      : sec === 3
        ? 0.48
        : sec === 4
          ? 0.58
          : sec === 5
            ? 0.68
            : sec === 6
              ? 0.8
              : 0.92;
}

/** How urgent the clock looks. */
function countdownLevel(active: boolean, displayLeft: number) {
  if (!active || !displayLeft) return "";
  if (displayLeft <= 5) return "critical";
  if (displayLeft <= 10) return "urgent";
  return displayLeft <= 30 ? "warning" : "";
}

/** The bell that switches the game's sound and the countdown on and off. */
function SoundButton({ muted, toggle }: { muted: boolean; toggle: () => void }) {
  return (
    <button
      type="button"
      className="countSound"
      aria-pressed={!muted}
      aria-label="เสียงเกมและนับถอยหลัง"
      title={muted ? "เปิดเสียงเกมและนับถอยหลัง" : "ปิดเสียงเกมและนับถอยหลัง"}
      onClick={toggle}
    >
      {muted ? <BellOff aria-hidden="true" /> : <Bell aria-hidden="true" />}
    </button>
  );
}

/** The big digit over the board for the last ten seconds, and zero when time is up. */
function CountOverlay({ seconds }: { seconds: number | null }) {
  if (seconds === null) return null;
  return (
    <div className="countEffect" aria-hidden="true">
      {seconds > 0 && seconds <= 3 && <div className="countVignette" />}
      <div
        key={seconds}
        className={
          "countDigit" +
          (seconds === 0 ? " zero" : seconds > 5 ? " far" : "")
        }
      >
        {seconds}
      </div>
    </div>
  );
}

export function useCountdown(
  left: number,
  rev: number,
  active: boolean,
  phase: string,
  winner: string,
  remainingMs?: number,
) {
  const [muted, mute] = useState(
    () => localStorage.getItem("countdown-muted") === "1",
  );
  const audio = useRef<AudioContext | null>(null);
  const [audioReady, setAudioReady] = useState(0);
  const [displayLeft, setDisplayLeft] = useState(left);
  const [zero, setZero] = useState(false);
  const endAtRef = useRef(0);
  const lastSyncRef = useRef({ rev, active });
  const zeroBellStopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (muted || !window.AudioContext) return;
    const unlock = () => {
      const created = !audio.current;
      const ctx = (audio.current ??= sharedAudio());
      if (!ctx) return;
      if (ctx.state === "suspended") {
        void ctx.resume().then(() => setAudioReady((n) => n + 1));
      } else if (created) {
        setAudioReady((n) => n + 1);
      }
    };
    window.addEventListener("click", unlock);
    return () => {
      window.removeEventListener("click", unlock);
      zeroBellStopRef.current?.();
      zeroBellStopRef.current = null;
      audio.current = null;
    };
  }, [muted]);

  useEffect(() => {
    if (muted) {
      zeroBellStopRef.current?.();
      zeroBellStopRef.current = null;
    }
  }, [muted]);

  useEffect(() => {
    if (!active || left <= 0) {
      endAtRef.current = 0;
      setDisplayLeft(left);
      lastSyncRef.current = { rev, active };
      return;
    }
    const now = performance.now();
    const serverMs = remainingMs ?? left * 1000;
    const revChanged = lastSyncRef.current.rev !== rev;
    const resumed = !lastSyncRef.current.active && active;
    lastSyncRef.current = { rev, active };
    if (
      revChanged ||
      resumed ||
      !endAtRef.current ||
      Math.abs(endAtRef.current - now - serverMs) > 450
    ) {
      endAtRef.current = now + serverMs;
    }
    setDisplayLeft(Math.max(1, Math.ceil((endAtRef.current - now) / 1000)));
  }, [rev, active, left, remainingMs]);

  useEffect(() => {
    if (!active || !endAtRef.current || displayLeft <= 1) return;
    const remaining = endAtRef.current - performance.now();
    const delay = Math.max(16, remaining - (displayLeft - 1) * 1000 + 4);
    const id = window.setTimeout(() => {
      if (!endAtRef.current) return;
      setDisplayLeft(
        Math.max(1, Math.ceil((endAtRef.current - performance.now()) / 1000)),
      );
    }, delay);
    return () => window.clearTimeout(id);
  }, [active, displayLeft, rev, left, remainingMs]);

  const displayLeftRef = useRef(displayLeft);
  const mutedRef = useRef(muted);
  const zeroTimerRef = useRef(0);
  const previous = useRef({ left: displayLeft, serverLeft: left, rev, active });
  useEffect(() => () => clearTimeout(zeroTimerRef.current), []);
  // The latest values for the effects below, written after commit so render stays pure.
  useEffect(() => {
    displayLeftRef.current = displayLeft;
    mutedRef.current = muted;
  });
  // The zero bell answers the server ending the clock or the phase, not a user
  // event, so there is no event handler to run it in.
  // eslint-disable-next-line react-doctor/no-event-handler
  useEffect(() => {
    const last = previous.current;
    previous.current = {
      left: displayLeftRef.current,
      serverLeft: left,
      rev,
      active,
    };
    if (
      last.active &&
      last.serverLeft > 0 &&
      (last.left === 1 || last.serverLeft === 1 || displayLeftRef.current === 1) &&
      (last.rev !== rev || left === 0)
    ) {
      setZero(true);
      const ctx = audio.current;
      if (!mutedRef.current && ctx && ctx.state === "running") {
        zeroBellStopRef.current?.();
        zeroBellStopRef.current = playZeroBell(ctx);
      }
      clearTimeout(zeroTimerRef.current);
      zeroTimerRef.current = window.setTimeout(() => setZero(false), 720);
    }
  }, [rev, left, active]);

  const lastPhase = useRef(phase);
  useEffect(() => {
    const before = lastPhase.current;
    lastPhase.current = phase;
    const ctx = audio.current;
    if (!before || before === phase || muted || !ctx || ctx.state !== "running")
      return;
    const notes: Record<string, number[]> = {
      night: [293.66, 220, 146.83],
      dawn: [392, 493.88, 587.33],
      day: [329.63, 392, 523.25],
      vote: [196, 196, 246.94],
      end:
        winner === "wolves"
          ? [220, 207.65, 164.81, 110]
          : [261.63, 329.63, 392, 523.25],
    };
    const melody = notes[phase];
    if (!melody) return;
    const out = ctx.createGain();
    out.connect(ctx.destination);
    melody.forEach((freq, i) => {
      const at = ctx.currentTime + 0.08 + i * (phase === "vote" ? 0.14 : 0.24);
      for (const ratio of [1, 2, 3]) {
        const osc = ctx.createOscillator(),
          gain = ctx.createGain();
        osc.frequency.value = freq * ratio;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.linearRampToValueAtTime(0.064 / (ratio * ratio), at + 0.02);
        gain.gain.exponentialRampToValueAtTime(
          0.0001,
          at + (phase === "vote" ? 0.33 : 1.25) / Math.sqrt(ratio),
        );
        osc.connect(gain).connect(out);
        osc.start(at);
        osc.stop(at + 1.3);
      }
    });
    return () => {
      if (ctx.state !== "closed") {
        out.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.02);
      }
    };
  }, [phase, winner, muted]);

  const leftRef = useRef(displayLeft);
  useEffect(() => {
    leftRef.current = displayLeft;
  });
  const heartbeatOn = !muted && active && displayLeft > 0 && displayLeft <= 10;

  useEffect(() => {
    const ctx = audio.current;
    if (!heartbeatOn || !ctx) return;
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    const bus = ctx.createGain();
    bus.connect(ctx.destination);

    let nextBeat = ctx.currentTime + 0.02;
    const schedule = () => {
      if (ctx.state !== "running") {
        nextBeat = Math.max(nextBeat, ctx.currentTime + 0.02);
        return;
      }
      const horizon = ctx.currentTime + 0.12;
      while (nextBeat <= horizon) {
        const sec = Math.max(1, Math.min(10, leftRef.current));
        const intensity = 0.8 + (10 - sec) * 0.05;
        playHeartbeat(ctx, bus, nextBeat, intensity);
        nextBeat += heartbeatPeriod(sec);
      }
    };
    schedule();
    const id = window.setInterval(schedule, 50);
    return () => {
      window.clearInterval(id);
      if (ctx.state !== "closed") {
        bus.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.03);
      }
    };
  }, [heartbeatOn, audioReady]);

  function toggle() {
    localStorage.setItem("countdown-muted", muted ? "0" : "1");
    if (muted && window.AudioContext) {
      const ctx = (audio.current ??= new AudioContext());
      if (ctx.state === "suspended") {
        void ctx.resume().then(() => setAudioReady((n) => n + 1));
      } else {
        setAudioReady((n) => n + 1);
      }
    }
    mute(!muted);
  }

  const seconds = zero
    ? 0
    : active && displayLeft > 0 && displayLeft <= 10
      ? displayLeft
      : null;

  return {
    audio,
    muted,
    displayLeft,
    level: countdownLevel(active, displayLeft),
    button: <SoundButton muted={muted} toggle={toggle} />,
    overlay: <CountOverlay seconds={seconds} />,
  };
}
