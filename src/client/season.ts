import type { SeasonKind } from "./season-date";

type Layer = {
  update(dt: number, t: number): void;
  draw(ctx: CanvasRenderingContext2D, t: number): void;
};

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

function glowSprite(color: string, size: number) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2,
  );
  grad.addColorStop(0, color);
  grad.addColorStop(0.25, color + "aa");
  grad.addColorStop(1, color + "00");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

function snowLayer(w: number, h: number, scale: number): Layer {
  const count = Math.round(Math.min(320, Math.max(90, (w * h) / 7000)) * scale);
  const flakes = Array.from({ length: count }, () => ({
    x: rnd(0, w),
    y: rnd(0, h),
    r: Math.random() < 0.12 ? rnd(3.6, 5.2) : rnd(1.2, 3.4),
    vy: rnd(22, 60),
    phase: rnd(0, 6.28),
    sway: rnd(8, 26),
    a: rnd(0.45, 0.95),
  }));
  return {
    update(dt, t) {
      for (const f of flakes) {
        f.y += f.vy * dt * (0.6 + f.r * 0.25);
        f.x += Math.sin(t * 0.8 + f.phase) * f.sway * dt + 6 * dt;
        if (f.y > h + 6) {
          f.y = -6;
          f.x = rnd(0, w);
        }
        if (f.x > w + 6) f.x = -6;
      }
    },
    draw(ctx) {
      ctx.fillStyle = "#fff";
      for (const f of flakes) {
        ctx.globalAlpha = f.a;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, 6.2832);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  };
}

function garlandLayer(w: number, h: number): Layer {
  const colors = ["#ff5a4d", "#ffd36a", "#5fd68a", "#6bb6ff"];
  const sprites = colors.map((c) => glowSprite(c, 48));
  const swags = Math.max(2, Math.round(w / 420));
  const bulbs: { x: number; y: number; k: number }[] = [];
  const sag = Math.min(46, h * 0.06);
  const top = 8;
  const path = new Path2D();
  const span = w / swags;
  for (let s = 0; s < swags; s++) {
    const x0 = s * span;
    const x1 = x0 + span;
    path.moveTo(x0, top);
    path.quadraticCurveTo((x0 + x1) / 2, top + sag * 2, x1, top);
    const n = Math.max(6, Math.round(span / 46));
    for (let i = 1; i < n; i++) {
      const u = i / n;
      const x = x0 + (x1 - x0) * u;
      const y = top + 2 * (1 - u) * u * sag * 2;
      bulbs.push({ x, y, k: (s * n + i) % colors.length });
    }
  }
  return {
    update() {},
    draw(ctx, t) {
      ctx.strokeStyle = "#3b6b4a";
      ctx.lineWidth = 1.6;
      ctx.stroke(path);
      bulbs.forEach((b, i) => {
        const a = 0.6 + 0.4 * Math.sin(t * 2.1 + i * 1.7);
        ctx.globalAlpha = a;
        ctx.drawImage(sprites[b.k], b.x - 28, b.y - 22, 56, 56);
        ctx.fillStyle = colors[b.k];
        ctx.beginPath();
        ctx.arc(b.x, b.y + 6, 3.4, 0, 6.2832);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
    },
  };
}

function rainLayer(w: number, h: number, scale: number): Layer {
  const count = Math.round(Math.min(260, Math.max(80, (w * h) / 7000)) * scale);
  const drops = Array.from({ length: count }, () => {
    const a = rnd(0.18, 0.42);
    return {
      x: rnd(-40, w),
      y: rnd(0, h),
      len: rnd(10, 22),
      vy: rnd(620, 980),
      a,
      // Drops share one stroke per brightness band instead of one each.
      band: a < 0.26 ? 0 : a < 0.34 ? 1 : 2,
    };
  });
  const ripples: { x: number; y: number; age: number }[] = [];
  let flash = 0;
  let nextFlash = rnd(7, 14);
  return {
    update(dt, t) {
      for (const d of drops) {
        d.y += d.vy * dt;
        d.x += d.vy * dt * 0.12;
        if (d.y > h) {
          if (ripples.length < 36 && Math.random() < 0.18) {
            ripples.push({ x: d.x, y: h - rnd(4, h * 0.16), age: 0 });
          }
          d.y = -d.len;
          d.x = rnd(-40, w);
        }
      }
      for (let i = ripples.length - 1; i >= 0; i--) {
        ripples[i].age += dt;
        if (ripples[i].age > 0.7) ripples.splice(i, 1);
      }
      if (t > nextFlash) {
        flash = 1;
        nextFlash = t + rnd(9, 18);
      }
      flash = Math.max(0, flash - dt * 1.6);
    },
    draw(ctx) {
      if (flash > 0) {
        ctx.fillStyle = `rgba(196,214,255,${0.1 * flash})`;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.lineWidth = 1.2;
      for (let band = 0; band < 3; band++) {
        ctx.strokeStyle = `rgba(170,200,240,${0.22 + band * 0.08})`;
        ctx.beginPath();
        for (const d of drops) {
          if (d.band !== band) continue;
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x - d.len * 0.12, d.y - d.len);
        }
        ctx.stroke();
      }
      for (const r of ripples) {
        const u = r.age / 0.7;
        ctx.strokeStyle = `rgba(170,200,240,${0.35 * (1 - u)})`;
        ctx.beginPath();
        ctx.ellipse(r.x, r.y, 3 + u * 16, 1 + u * 5, 0, 0, 6.2832);
        ctx.stroke();
      }
    },
  };
}

function autumnLayer(w: number, h: number, scale: number): Layer {
  const palette = ["#d9822b", "#b5452a", "#e0a526", "#8a4b1f", "#c2632a"];
  const count = Math.round(Math.min(46, Math.max(16, (w * h) / 32000)) * scale);
  const leaves = Array.from({ length: count }, () => ({
    x: rnd(0, w),
    y: rnd(0, h),
    s: rnd(6, 13),
    rot: rnd(0, 6.28),
    vr: rnd(-1.4, 1.4),
    vy: rnd(28, 58),
    phase: rnd(0, 6.28),
    sway: rnd(24, 60),
    color: palette[Math.floor(rnd(0, palette.length))],
  }));
  return {
    update(dt, t) {
      for (const l of leaves) {
        l.y += l.vy * dt;
        l.x += Math.sin(t * 0.9 + l.phase) * l.sway * dt + 10 * dt;
        l.rot += l.vr * dt;
        if (l.y > h + 14) {
          l.y = -14;
          l.x = rnd(0, w);
        }
        if (l.x > w + 14) l.x = -14;
      }
    },
    draw(ctx) {
      for (const l of leaves) {
        ctx.save();
        ctx.translate(l.x, l.y);
        ctx.rotate(l.rot);
        ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(l.rot * 0.7)));
        ctx.fillStyle = l.color;
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.moveTo(0, -l.s);
        ctx.bezierCurveTo(l.s * 0.9, -l.s * 0.5, l.s * 0.8, l.s * 0.6, 0, l.s);
        ctx.bezierCurveTo(-l.s * 0.8, l.s * 0.6, -l.s * 0.9, -l.s * 0.5, 0, -l.s);
        ctx.fill();
        ctx.strokeStyle = "#00000044";
        ctx.beginPath();
        ctx.moveTo(0, -l.s);
        ctx.lineTo(0, l.s);
        ctx.stroke();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    },
  };
}

function firefliesLayer(w: number, h: number, scale: number): Layer {
  const sprite = glowSprite("#d8ff7a", 40);
  const count = Math.round(Math.min(40, Math.max(14, (w * h) / 40000)) * scale);
  const bugs = Array.from({ length: count }, () => ({
    x: rnd(0, w),
    y: rnd(h * 0.35, h),
    vx: rnd(-14, 14),
    vy: rnd(-10, 10),
    phase: rnd(0, 6.28),
    rate: rnd(0.6, 1.5),
    size: rnd(14, 30),
  }));
  return {
    update(dt) {
      for (const b of bugs) {
        b.vx += rnd(-30, 30) * dt;
        b.vy += rnd(-30, 30) * dt;
        b.vx = Math.max(-22, Math.min(22, b.vx));
        b.vy = Math.max(-18, Math.min(18, b.vy));
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (b.x < -20) b.x = w + 20;
        if (b.x > w + 20) b.x = -20;
        if (b.y < h * 0.2) b.vy = Math.abs(b.vy);
        if (b.y > h + 20) b.vy = -Math.abs(b.vy);
      }
    },
    draw(ctx, t) {
      for (const b of bugs) {
        ctx.globalAlpha = Math.max(0, Math.sin(t * b.rate + b.phase)) ** 2;
        ctx.drawImage(sprite, b.x - b.size / 2, b.y - b.size / 2, b.size, b.size);
      }
      ctx.globalAlpha = 1;
    },
  };
}

function layersFor(kind: SeasonKind, w: number, h: number, calm: boolean): Layer[] {
  // Inside a room the page already runs a 3D fire, so the overlay uses fewer particles.
  const k = calm ? 0.45 : 1;
  switch (kind) {
    case "snow":
      return [snowLayer(w, h, k)];
    case "christmas":
      return calm ? [snowLayer(w, h, 0.3)] : [snowLayer(w, h, 0.7), garlandLayer(w, h)];
    case "rain":
      return [rainLayer(w, h, k)];
    case "autumn":
      return [autumnLayer(w, h, k)];
    case "fireflies":
      return [firefliesLayer(w, h, k)];
  }
}

/** Draws a seasonal particle overlay on `canvas`; returns a cleanup function. */
/** `calm` drops the top garland, for pages with their own header and controls. */
export function mountSeason(canvas: HTMLCanvasElement, kind: SeasonKind, calm = false) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let layers: Layer[] = [];
  let w = 0;
  let h = 0;
  let ratio = 1;

  const size = () => {
    // Calm mode draws at half resolution. Soft snow and rain read fine, and a smaller layer is cheaper to composite.
    ratio = calm ? 0.5 : Math.min(devicePixelRatio || 1, 1.5);
    w = Math.max(canvas.clientWidth, 1);
    h = Math.max(canvas.clientHeight, 1);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    layers = layersFor(kind, w, h, calm);
  };
  const render = (t: number) => {
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    for (const l of layers) l.draw(ctx, t);
  };

  size();
  const observer = new ResizeObserver(() => {
    size();
    if (reduced) render(0);
  });
  observer.observe(canvas);

  if (reduced) {
    for (let i = 0; i < 120; i++) for (const l of layers) l.update(1 / 30, i / 30);
    render(1);
    return () => observer.disconnect();
  }

  let frame = 0;
  let last = 0;
  // Safety net for weak devices: if the page itself drops under about 25fps while the
  // overlay runs inside a room, switch the overlay off rather than hurt the game.
  let gaps = 0;
  let gapSum = 0;
  let prevRaf = 0;
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    if (calm && prevRaf && now > 1500) {
      gapSum += Math.min(now - prevRaf, 200);
      if (++gaps === 90) {
        if (gapSum / gaps > 40) {
          cancelAnimationFrame(frame);
          canvas.style.display = "none";
          return;
        }
        gaps = gapSum = 0;
      }
    }
    prevRaf = now;
    const t = now / 1000;
    // Calm mode draws at about 30fps. Particles do not need more, and it frees the frame for the 3D scene.
    if (calm && last && t - last < 0.028) return;
    const dt = last ? Math.min(t - last, 0.05) : 0.016;
    last = t;
    for (const l of layers) l.update(dt, t);
    render(t);
  };
  frame = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
  };
}
