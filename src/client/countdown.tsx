import { useEffect, useRef, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import "./countdown.css";

function cue(ctx: AudioContext, seconds: number) {
  const bus = ctx.createGain();
  bus.connect(ctx.destination);
  function tone(
    delay: number,
    hz: number,
    endHz: number,
    length: number,
    level: number,
  ) {
    const osc = ctx.createOscillator(),
      gain = ctx.createGain(),
      at = ctx.currentTime + delay;
    osc.frequency.setValueAtTime(hz, at);
    osc.frequency.exponentialRampToValueAtTime(endHz, at + length);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(bus);
    osc.start(at);
    osc.stop(at + length);
  }
  if (seconds === 0) {
    for (const ratio of [1, 2.01, 2.71, 4.12])
      tone(0, 294 * ratio, 293 * ratio, 1.65, 0.095 / ratio);
  } else {
    const period =
      seconds === 1
        ? 0.33
        : seconds === 2
          ? 0.41
          : seconds <= 3
            ? 0.5
            : seconds <= 5
              ? 0.65
              : 0.88;
    for (let t = 0; t < 0.82; t += period) {
      tone(t, 138, 48, 0.23, 0.145);
      tone(t + 0.13, 112, 45, 0.16, 0.085);
    }
  }
  return () => {
    bus.gain.setTargetAtTime(0, ctx.currentTime, 0.012);
  };
}

export function useCountdown(
  left: number,
  rev: number,
  active: boolean,
  phase: string,
  winner: string,
) {
  const [muted, mute] = useState(
    () => localStorage.getItem("countdown-muted") === "1",
  );
  const audio = useRef<AudioContext | null>(null);
  const [zero, setZero] = useState(false);
  const previous = useRef({ left, rev, active });
  useEffect(() => {
    if (muted || !window.AudioContext) return;
    const unlock = () => {
      const ctx = (audio.current ??= new AudioContext());
      if (ctx.state === "suspended") void ctx.resume();
    };
    window.addEventListener("click", unlock);
    return () => {
      window.removeEventListener("click", unlock);
      void audio.current?.close();
      audio.current = null;
    };
  }, [muted]);
  useEffect(() => {
    const last = previous.current;
    previous.current = { left, rev, active };
    if (last.active && last.left === 1 && last.rev !== rev) {
      setZero(true);
      const timeout = setTimeout(() => setZero(false), 560);
      return () => {
        clearTimeout(timeout);
        setZero(false);
      };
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
        gain.gain.setValueAtTime(0, at);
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
      out.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
    };
  }, [phase, winner, muted]);
  const seconds = zero ? 0 : active && left > 0 && left <= 10 ? left : null;
  useEffect(() => {
    const ctx = audio.current;
    if (muted || seconds === null || !ctx || ctx.state !== "running") return;
    return cue(ctx, seconds);
  }, [seconds, muted]);
  function toggle() {
    localStorage.setItem("countdown-muted", muted ? "0" : "1");
    if (muted && window.AudioContext) audio.current ??= new AudioContext();
    mute(!muted);
  }
  return {
    audio,
    level:
      !active || !left
        ? ""
        : left <= 5
          ? "critical"
          : left <= 10
            ? "urgent"
            : left <= 30
              ? "warning"
              : "",
    button: (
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
    ),
    overlay:
      seconds !== null && seconds <= 5 ? (
        <div key={seconds} className="countEffect" aria-hidden="true">
          {seconds > 0 && seconds <= 3 && <div className="countVignette" />}
          <div className="countDigit">{seconds}</div>
        </div>
      ) : null,
  };
}
