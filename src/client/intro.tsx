import { useEffect, useRef, useState } from "react";
import { ChevronsRight } from "lucide-react";
import { roleCountsFor } from "../shared/roles";
import "./intro.css";

const duration = 7000;
const thaiNumbers = [
  "",
  "หนึ่ง",
  "สอง",
  "สาม",
  "สี่",
  "ห้า",
  "หก",
  "เจ็ด",
  "แปด",
  "เก้า",
  "สิบ",
  "สิบเอ็ด",
  "สิบสอง",
];
function drawForest(canvas: HTMLCanvasElement, started: number) {
  const c = canvas.getContext("2d")!;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let w = 0,
    h = 0,
    frame = 0,
    last = 0;
  let seed = 1402;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const stars = Array.from({ length: 210 }, () => [rnd(), rnd(), rnd()]);
  // Cache the tree silhouettes so only the camera and light change per frame.
  const layers = Array.from({ length: 4 }, () =>
    document.createElement("canvas"),
  );
  function resize() {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    const d = Math.min(2, devicePixelRatio);
    canvas.width = w * d;
    canvas.height = h * d;
    c.setTransform(d, 0, 0, d, 0, 0);
    seed = 417;
    layers.forEach((layer, i) => {
      layer.width = w * d;
      layer.height = h * d;
      const p = layer.getContext("2d")!;
      p.scale(d, d);
      p.fillStyle = ["#374460", "#202e48", "#101e33", "#060e1c"][i];
      for (let x = -30; x < w + 60; x += 4 + i * 3 + rnd() * 8) {
        const edge = Math.pow(Math.abs(x / w - 0.5) * 2, 2);
        const y =
          h *
          (0.54 +
            i * 0.11 +
            0.035 * Math.sin((15 * x) / w + i * 3) -
            edge * 0.25);
        const size =
          h *
          (0.04 +
            i * 0.02 +
            rnd() * (0.07 + i * 0.02) +
            edge * rnd() * 0.18 * i);
        p.fillRect(x - 12, y - size * 0.07, 25, h);
        p.fillRect(x - size * 0.012, y - size * 0.78, size * 0.024, size * 0.9);
        for (let j = 0; j < 10; j++) {
          const top = y - size * (1 - j * 0.084),
            spread = size * (0.036 + j * 0.016);
          p.beginPath();
          p.moveTo(x, top);
          for (const side of [1, -1]) {
            p.lineTo(x + side * spread, top + size * (0.17 + rnd() * 0.06));
            p.lineTo(x, top + size * 0.15);
            p.lineTo(x, top);
          }
          p.fill();
        }
      }
    });
  }
  function paint(now: number) {
    if (!still && now - started < duration)
      frame = requestAnimationFrame(paint);
    if (now - last < 32 && last) return;
    last = now;
    const t = still
      ? 0.7
      : Math.min(1, Math.max(0, (now - started) / duration));
    const x = w * 0.5,
      y = h * (0.3 + 0.22 * (1 - t) ** 3),
      r = Math.min(w * 0.23, h * 0.157);
    const sky = c.createRadialGradient(x, y, 0, x, y, h * 0.82);
    sky.addColorStop(0, "#ed875e");
    sky.addColorStop(0.28, "#714859");
    sky.addColorStop(0.6, "#1c2945");
    sky.addColorStop(1, "#060b19");
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h);
    for (const [a, b, s] of stars) {
      c.fillStyle =
        "rgba(255,241,210," + (0.48 + 0.32 * Math.sin(t * 12 + s * 25)) + ")";
      c.fillRect(a * w, b * h * 0.65, s * 1.6, s * 1.6);
    }
    const disk = c.createLinearGradient(x, y - r, x, y + r);
    disk.addColorStop(0, "#fff2ca");
    disk.addColorStop(0.46, "#ffa369");
    disk.addColorStop(1, "#d94438");
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = disk;
    c.fill();
    c.save();
    c.clip();
    for (const [a, b, s] of stars) {
      c.fillStyle = "rgba(152,42,40,.055)";
      c.beginPath();
      c.arc(
        x + (a - 0.5) * r * 2,
        y + (b - 0.5) * r * 2,
        r * s * 0.16,
        0,
        Math.PI * 2,
      );
      c.fill();
    }
    c.restore();
    layers.forEach((layer, i) => {
      const z = 1 + t * (i + 1) * 0.036;
      c.drawImage(layer, (w * (1 - z)) / 2, (h * (1 - z)) / 2, w * z, h * z);
      if (i === 3) return;
      const top = h * (0.53 + i * 0.09);
      const fog = c.createLinearGradient(0, top - h * 0.12, 0, top + h * 0.1);
      fog.addColorStop(0, "#99b8db00");
      fog.addColorStop(0.62, "#a2bdd340");
      fog.addColorStop(1, "#cadaeb00");
      c.fillStyle = fog;
      c.fillRect(0, top - h * 0.12, w, h * 0.22);
    });
    const shade = c.createLinearGradient(0, h * 0.36, 0, h);
    shade.addColorStop(0, "#05091600");
    shade.addColorStop(0.46, "#060b18af");
    shade.addColorStop(1, "#030712");
    c.fillStyle = shade;
    c.fillRect(0, 0, w, h);
    for (const [a, b, s] of stars.slice(0, 54)) {
      c.fillStyle = "rgba(255,197,107," + s * 0.8 + ")";
      c.beginPath();
      c.arc(
        a * w + 12 * Math.sin(t * 6 + b * 18),
        h * (1.12 - b * 0.35 - t * 0.32 * s),
        0.5 + s * 1.35,
        0,
        Math.PI * 2,
      );
      c.fill();
    }
  }
  const init = () => {
    cancelAnimationFrame(frame);
    resize();
    last = 0;
    paint(performance.now());
  };
  init();
  window.addEventListener("resize", init);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", init);
  };
}

export function Intro({
  remaining,
  players,
  skip,
  audio,
}: {
  remaining: number;
  /** Seats in the room, the GM not included. */
  players: number;
  skip?: () => void;
  audio?: AudioContext;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wolves = roleCountsFor(players).wolf;
  const [started] = useState(() => performance.now() - duration + remaining);
  const [second, setSecond] = useState(() => Math.ceil(remaining / 1000));
  useEffect(() => drawForest(canvas.current!, started), [started]);
  useEffect(() => {
    const id = setInterval(
      () =>
        setSecond(
          Math.max(
            0,
            Math.ceil((started + duration - performance.now()) / 1000),
          ),
        ),
      80,
    );
    return () => clearInterval(id);
  }, [started]);
  useEffect(() => {
    if (!audio) return;
    const master = audio.createGain();
    master.connect(audio.destination);
    const elapsed = (performance.now() - started) / 1000;
    for (const [at, pitch] of [
      [0.25, 146.83],
      [3.55, 110],
    ]) {
      if (elapsed > at) continue;
      const time = audio.currentTime + at - elapsed;
      for (const ratio of [1, 2, 2.72, 4.13]) {
        const osc = audio.createOscillator(),
          env = audio.createGain();
        osc.frequency.value = pitch * ratio;
        env.gain.setValueAtTime(0, time);
        env.gain.linearRampToValueAtTime(0.09 / ratio, time + 0.04);
        env.gain.exponentialRampToValueAtTime(0.0001, time + 4);
        osc.connect(env).connect(master);
        osc.start(time);
        osc.stop(time + 4);
      }
    }
    return () => {
      const { state, currentTime } = audio;
      if (state !== "closed") master.gain.setTargetAtTime(0, currentTime, 0.035);
    };
  }, [audio, started]);
  return (
    <section
      className="prologue"
      aria-label="บทนำ"
      style={
        { "--elapsed": remaining - duration + "ms" } as React.CSSProperties
      }
    >
      <canvas ref={canvas} aria-hidden />
      <div className="story">
        <div className="chapter">✦　WEREWOLF　✦</div>
        <h2>คืนหอนหลอนหมาป่า</h2>
        <div
          className="prophecy"
          aria-live="polite"
          key={second > 4 ? "village" : "wolves"}
        >
          {second > 4
            ? `คืนนี้ คน${thaiNumbers[players]}คนมารวมตัวกันรอบกองไฟ`
            : `แต่${thaiNumbers[wolves]}คนในวงนี้… เป็นหมาป่า`}
        </div>
      </div>
      <div className="introTime">เริ่มแจกบทใน {second} วินาที</div>
      {skip && (
        <button className="skipIntro" onClick={skip}>
          ข้ามบทนำ <ChevronsRight />
        </button>
      )}
      <div className="introProgress" />
    </section>
  );
}
