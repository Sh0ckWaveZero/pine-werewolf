export type VictorySide = "villagers" | "wolves";

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

type Piece = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vr: number;
  phase: number;
  color: string;
  delay: number;
};

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.fill();
}

/** One claw slash growing from its top end to its bottom end. */
function slash(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  progress: number,
  alpha: number,
) {
  if (progress <= 0 || alpha <= 0) return;
  const steps = 26;
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  const nx = -(y1 - y0);
  const ny = x1 - x0;
  const len = Math.hypot(nx, ny) || 1;
  for (let i = 0; i <= steps; i++) {
    const u = (i / steps) * progress;
    const half = width * Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.96 + 0.02)), 0.7);
    const x = x0 + (x1 - x0) * u;
    const y = y0 + (y1 - y0) * u;
    left.push([x + (nx / len) * half, y + (ny / len) * half]);
    right.push([x - (nx / len) * half, y - (ny / len) * half]);
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, "#ff5a4a");
  g.addColorStop(1, "#8c1117");
  ctx.fillStyle = g;
  ctx.shadowColor = "#ff2a1a";
  ctx.shadowBlur = 16;
  ctx.beginPath();
  ctx.moveTo(left[0][0], left[0][1]);
  for (const [x, y] of left) ctx.lineTo(x, y);
  for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Victory overlay on `canvas`. `intense` is the reveal (rays or claw slashes
 * plus a burst); otherwise it is the gentle layer that stays for the end screen.
 */
export function mountVictory(
  canvas: HTMLCanvasElement,
  side: VictorySide,
  intense: boolean,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let w = 1;
  let h = 1;
  let ratio = 1;
  let pieces: Piece[] = [];

  const gold = ["#ffd36a", "#fff1b8", "#f2a93b", "#ffffff", "#9ad1ff"];
  const makePiece = (burst: boolean): Piece =>
    side === "villagers"
      ? {
          x: rnd(0, w),
          y: burst ? rnd(-h * 0.9, -10) : rnd(-h * 0.4, -10),
          vx: rnd(-28, 28),
          vy: rnd(90, 210),
          size: rnd(6, 12),
          rot: rnd(0, 6.28),
          vr: rnd(-5, 5),
          phase: rnd(0, 6.28),
          color: gold[Math.floor(rnd(0, gold.length))],
          delay: burst ? rnd(0, 0.9) : rnd(0, 6),
        }
      : {
          x: rnd(0, w),
          y: h + rnd(0, h * 0.4),
          vx: rnd(-20, 20),
          vy: -rnd(60, 190),
          size: rnd(1.6, 4.4),
          rot: 0,
          vr: 0,
          phase: rnd(0, 6.28),
          color: Math.random() < 0.35 ? "#ffb04a" : "#ff4a2a",
          delay: burst ? rnd(0, 0.7) : rnd(0, 5),
        };

  const size = () => {
    ratio = Math.min(devicePixelRatio || 1, 1.5);
    w = Math.max(canvas.clientWidth, 1);
    h = Math.max(canvas.clientHeight, 1);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    const base = Math.min(260, Math.max(70, (w * h) / 6500));
    const n = Math.round(intense ? base : base * 0.32);
    pieces = Array.from({ length: n }, () => makePiece(intense));
  };

  const claws = [
    { x0: 0.16, y0: -0.04, x1: 0.58, y1: 1.02, w: 10, at: 0.15 },
    { x0: 0.3, y0: -0.06, x1: 0.72, y1: 1.0, w: 13, at: 0.24 },
    { x0: 0.44, y0: -0.04, x1: 0.86, y1: 1.02, w: 10, at: 0.33 },
  ];

  const frame = (t: number, dt: number) => {
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (intense && side === "villagers") {
      // Slow sunburst behind the card.
      const fade = clamp01(t / 0.8) * (0.1 + 0.03 * Math.sin(t * 1.6));
      ctx.save();
      ctx.translate(w / 2, h * 0.46);
      ctx.rotate(t * 0.12);
      const reach = Math.hypot(w, h);
      const inner = Math.min(w, h) * 0.42;
      const burst = ctx.createRadialGradient(0, 0, inner, 0, 0, inner + Math.min(w, h) * 0.25);
      burst.addColorStop(0, "rgba(255,214,120,0)");
      burst.addColorStop(1, `rgba(255,214,120,${fade})`);
      ctx.fillStyle = burst;
      const rays = 14;
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * 6.2832;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, reach, a, a + 0.12);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    if (side === "wolves") {
      const pulse = intense ? 0.2 + 0.08 * Math.sin(t * 3.2) : 0.1;
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.6);
      g.addColorStop(0, "rgba(120,10,16,0)");
      g.addColorStop(1, `rgba(150,16,24,${pulse * clamp01(t / 0.6)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    for (const p of pieces) {
      if (t < p.delay) continue;
      p.x += (p.vx + Math.sin(t * 1.4 + p.phase) * 20) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (side === "villagers") {
        if (p.y > h + 14) {
          Object.assign(p, makePiece(false), { delay: 0, y: -12 });
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, Math.abs(Math.sin(p.rot * 1.3 + p.phase)) * 0.8 + 0.2);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
        ctx.restore();
      } else {
        if (p.y < -12) Object.assign(p, makePiece(false), { delay: 0, y: h + 10 });
        const life = clamp01(1 - (h - p.y) / (h * 1.1));
        ctx.globalAlpha = 0.35 + 0.65 * life;
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.6 + 0.4 * life), 0, 6.2832);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
      }
    }

    if (intense && side === "villagers") {
      ctx.fillStyle = "#fff6d2";
      for (let i = 0; i < 18; i++) {
        const sx = ((i * 97) % 100) / 100;
        const sy = ((i * 53) % 70) / 100;
        const a = Math.max(0, Math.sin(t * 2.4 + i * 1.9));
        ctx.globalAlpha = a * 0.9;
        star(ctx, sx * w, sy * h + 20, 5 + (i % 3) * 3 * a);
      }
      ctx.globalAlpha = 1;
    }

    if (intense && side === "wolves") {
      for (const c of claws) {
        const p = clamp01((t - c.at) / 0.42);
        const alpha = 1 - clamp01((t - 0.8) / 1.0);
        slash(ctx, c.x0 * w, c.y0 * h, c.x1 * w, c.y1 * h, c.w, p, alpha * 0.7);
      }
    }
  };

  size();
  const observer = new ResizeObserver(size);
  observer.observe(canvas);

  if (reduced) {
    for (let i = 0; i < 90; i++) frame(2.2 + i / 30, 1 / 30);
    return () => observer.disconnect();
  }

  let raf = 0;
  let start = 0;
  let last = 0;
  const loop = (now: number) => {
    if (!start) start = last = now;
    const t = (now - start) / 1000;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    frame(t, dt);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(raf);
    observer.disconnect();
  };
}
