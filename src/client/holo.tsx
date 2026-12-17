import "./holo.css";

/** The two foil layers of a holographic card. Put them first inside an element with class `holoCard`. */
export function HoloLayers() {
  return (
    <>
      <i className="holoShine" aria-hidden="true" />
      <i className="holoGlare" aria-hidden="true" />
    </>
  );
}

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (n: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, n));
const MAX_TILT = 14;

/** Point the foil at a spot on the card; px and py run 0..100 from the top left. */
function aim(card: HTMLElement, px: number, py: number, strength: number, tilt = true) {
  const dx = px - 50,
    dy = py - 50;
  const s = card.style;
  s.setProperty("--pointer-x", px.toFixed(1) + "%");
  s.setProperty("--pointer-y", py.toFixed(1) + "%");
  s.setProperty("--bgx", (30 + px * 0.4).toFixed(1) + "%");
  s.setProperty("--bgy", (30 + py * 0.4).toFixed(1) + "%");
  s.setProperty("--rx", (tilt ? -(dy / 50) * MAX_TILT : 0).toFixed(2) + "deg");
  s.setProperty("--ry", (tilt ? (dx / 50) * MAX_TILT : 0).toFixed(2) + "deg");
  s.setProperty("--from-center", clamp(Math.hypot(dx, dy) / 50, 0, 1).toFixed(3));
  s.setProperty("--holo-opacity", String(strength));
}

let installed = false;
/** Pointer-driven tilt and foil for every `.holoCard`; cards sway gently while untouched. */
export function installHolo() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  let active: HTMLElement | null = null;
  let frame = 0;
  let pending: PointerEvent | null = null;

  const follow = () => {
    frame = 0;
    if (!active || !pending) return;
    const rect = active.getBoundingClientRect();
    aim(
      active,
      clamp(((pending.clientX - rect.left) / rect.width) * 100),
      clamp(((pending.clientY - rect.top) / rect.height) * 100),
      1,
    );
  };
  const release = () => {
    active?.classList.remove("holoLive");
    active = null;
    pending = null;
  };
  document.addEventListener(
    "pointermove",
    (e) => {
      if (reduced()) return;
      const card = (e.target as Element | null)?.closest?.(".holoCard") as HTMLElement | null;
      if (active && active !== card) release();
      if (!card) return;
      active = card;
      card.classList.add("holoLive");
      pending = e;
      if (!frame) frame = requestAnimationFrame(follow);
    },
    { passive: true },
  );
  for (const type of ["pointerup", "pointercancel"])
    document.addEventListener(type, (e) => {
      if ((e as PointerEvent).pointerType === "touch") release();
    });
  document.addEventListener("pointerout", (e) => {
    if (active && !active.contains(e.relatedTarget as Node | null)) release();
  });

  // Idle sway: the foil drifts in a slow figure-eight while the card itself stays still,
  // so buttons keep a steady hit area.
  const sway = (now: number) => {
    requestAnimationFrame(sway);
    if (document.hidden) return;
    const cards = document.querySelectorAll<HTMLElement>(".holoCard:not(.holoLive)");
    if (!cards.length) return;
    if (reduced()) {
      for (const card of cards) aim(card, 50, 40, 0.35, false);
      return;
    }
    const t = now / 1000;
    for (const card of cards) aim(card, 50 + 30 * Math.sin(t / 1.15), 50 + 24 * Math.sin(t / 0.83 + 1.3), 0.6, false);
  };
  requestAnimationFrame(sway);
}
installHolo();
