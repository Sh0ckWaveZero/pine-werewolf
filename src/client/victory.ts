type Shape = "confetti" | "ember" | "bat" | "heart" | "spark" | "leaf";
type Theme = {
  shape: Shape;
  /** Pieces rise from the bottom instead of falling from the top. */
  rise: boolean;
  colors: string[];
  /** Colour of the slow rays behind the card, as "r,g,b". */
  rays?: string;
  /** Colour of the dark edge around the screen, as "r,g,b". */
  edge?: string;
  claws?: boolean;
};
const themes = {
  villagers: {
    shape: "confetti",
    rise: false,
    colors: ["#ffd36a", "#fff1b8", "#f2a93b", "#ffffff", "#9ad1ff"],
    rays: "255,214,120",
  },
  wolves: {
    shape: "ember",
    rise: true,
    colors: ["#ffb04a", "#ff4a2a", "#ff4a2a"],
    edge: "150,16,24",
    claws: true,
  },
  vampires: {
    shape: "bat",
    rise: true,
    colors: ["#e0476e", "#a3163f", "#5e1030"],
    edge: "120,8,48",
  },
  lovers: {
    shape: "heart",
    rise: true,
    colors: ["#ff8fb4", "#ff5c8d", "#ffd3e1"],
    rays: "255,150,185",
  },
  cult: {
    shape: "spark",
    rise: true,
    colors: ["#b58cff", "#e2d1ff", "#7d4dff"],
    rays: "170,125,255",
    edge: "62,24,120",
  },
  tanner: {
    shape: "leaf",
    rise: false,
    colors: ["#d99a5b", "#a8622d", "#f0c48a", "#7a4a22"],
    edge: "80,44,14",
  },
} satisfies Record<string, Theme>;
export type VictorySide = keyof typeof themes;
/** How long the burst on the end screen lasts before only the gentle layer is left. */
const SETTLE_S = 5;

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

/** Draws one piece around the origin. `beat` runs 0 to 1 and flaps the bats. */
function drawPiece(ctx: CanvasRenderingContext2D, shape: Shape, r: number, beat: number) {
  if (shape === "spark") return star(ctx, 0, 0, r);
  ctx.beginPath();
  if (shape === "confetti") ctx.rect(-r / 2, -r / 3, r, r * 0.66);
  else if (shape === "ember") ctx.arc(0, 0, r, 0, 6.2832);
  else if (shape === "leaf") {
    ctx.moveTo(-r, 0);
    ctx.quadraticCurveTo(0, -r * 0.8, r, 0);
    ctx.quadraticCurveTo(0, r * 0.8, -r, 0);
  } else if (shape === "heart") {
    ctx.moveTo(0, r * 0.9);
    ctx.bezierCurveTo(-r * 1.5, -r * 0.1, -r * 0.7, -r * 1.1, 0, -r * 0.35);
    ctx.bezierCurveTo(r * 0.7, -r * 1.1, r * 1.5, -r * 0.1, 0, r * 0.9);
  } else {
    const tip = -r * (0.9 - beat * 1.3);
    for (const d of [-1, 1]) {
      ctx.moveTo(0, -r * 0.25);
      ctx.quadraticCurveTo(d * r * 0.7, -r * 0.7, d * r * 1.7, tip);
      ctx.quadraticCurveTo(d * r * 1.2, r * 0.1, d * r * 0.8, r * 0.1);
      ctx.quadraticCurveTo(d * r * 0.5, 0, 0, r * 0.55);
    }
  }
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
 * With `settle` the reveal fades into the gentle layer after a few seconds.
 */
export function mountVictory(
  canvas: HTMLCanvasElement,
  side: VictorySide,
  intense: boolean,
  settle = false,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  // The room's animation button wins over the device setting, as it does for the sky.
  const choice = localStorage.getItem("ww-motion");
  const reduced =
    choice === "off" ||
    (choice !== "on" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const theme: Theme = themes[side];
  let w = 1;
  let h = 1;
  let ratio = 1;
  let pieces: Piece[] = [];
  let gentle = 0;

  const color = () => theme.colors[Math.floor(rnd(0, theme.colors.length))];
  const makePiece = (burst: boolean): Piece =>
    !theme.rise
      ? {
          x: rnd(0, w),
          y: burst ? rnd(-h * 0.9, -10) : rnd(-h * 0.4, -10),
          vx: rnd(-28, 28),
          vy: rnd(90, 210),
          size: rnd(6, 12),
          rot: rnd(0, 6.28),
          vr: rnd(-5, 5),
          phase: rnd(0, 6.28),
          color: color(),
          delay: burst ? rnd(0, 0.9) : rnd(0, 6),
        }
      : {
          x: rnd(0, w),
          y: h + rnd(0, h * 0.4),
          vx: rnd(-20, 20),
          vy: -rnd(60, 190),
          size: theme.shape === "ember" ? rnd(1.6, 4.4) : rnd(5, 12),
          rot: 0,
          vr: 0,
          phase: rnd(0, 6.28),
          color: color(),
          delay: burst ? rnd(0, 0.7) : rnd(0, 5),
        };

  const size = () => {
    ratio = Math.min(devicePixelRatio || 1, 1.5);
    w = Math.max(canvas.clientWidth, 1);
    h = Math.max(canvas.clientHeight, 1);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    const base = Math.min(260, Math.max(70, (w * h) / 6500));
    gentle = Math.round(base * 0.32);
    const n = Math.round(intense ? base : gentle);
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
    const power = !intense ? 0 : settle ? 1 - clamp01((t - SETTLE_S) / 1.5) : 1;

    if (power && theme.rays) {
      // Slow sunburst behind the card.
      const fade = power * clamp01(t / 0.8) * (0.1 + 0.03 * Math.sin(t * 1.6));
      ctx.save();
      ctx.translate(w / 2, h * 0.46);
      ctx.rotate(t * 0.12);
      const reach = Math.hypot(w, h);
      const inner = Math.min(w, h) * 0.42;
      const burst = ctx.createRadialGradient(0, 0, inner, 0, 0, inner + Math.min(w, h) * 0.25);
      burst.addColorStop(0, `rgba(${theme.rays},0)`);
      burst.addColorStop(1, `rgba(${theme.rays},${fade})`);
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

    if (theme.edge) {
      const pulse = 0.1 + power * (0.1 + 0.08 * Math.sin(t * 3.2));
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.6);
      g.addColorStop(0, `rgba(${theme.edge},0)`);
      g.addColorStop(1, `rgba(${theme.edge},${pulse * clamp01(t / 0.6)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    for (const [i, p] of pieces.entries()) {
      if (t < p.delay) continue;
      // Once the burst is over, the extra pieces leave the screen and are not replaced.
      const spare = settle && t > SETTLE_S && i >= gentle;
      p.x += (p.vx + Math.sin(t * 1.4 + p.phase) * 20) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (!theme.rise) {
        if (p.y > h + 14) {
          if (spare) continue;
          Object.assign(p, makePiece(false), { delay: 0, y: -12 });
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, Math.abs(Math.sin(p.rot * 1.3 + p.phase)) * 0.8 + 0.2);
        ctx.fillStyle = p.color;
        drawPiece(ctx, theme.shape, p.size, 0);
        ctx.restore();
      } else {
        if (p.y < -12) {
          if (spare) continue;
          Object.assign(p, makePiece(false), { delay: 0, y: h + 10 });
        }
        const life = clamp01(1 - (h - p.y) / (h * 1.1));
        ctx.globalAlpha = 0.35 + 0.65 * life;
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 8;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.sin(t * 1.4 + p.phase) * 0.25);
        drawPiece(ctx, theme.shape, p.size * (0.6 + 0.4 * life), 0.5 + 0.5 * Math.sin(t * 14 + p.phase));
        ctx.restore();
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
      }
    }

    if (power && theme.rays) {
      ctx.fillStyle = "#fff6d2";
      for (let i = 0; i < 18; i++) {
        const sx = ((i * 97) % 100) / 100;
        const sy = ((i * 53) % 70) / 100;
        const a = Math.max(0, Math.sin(t * 2.4 + i * 1.9));
        ctx.globalAlpha = a * 0.9 * power;
        star(ctx, sx * w, sy * h + 20, 5 + (i % 3) * 3 * a);
      }
      ctx.globalAlpha = 1;
    }

    if (power && theme.claws) {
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
