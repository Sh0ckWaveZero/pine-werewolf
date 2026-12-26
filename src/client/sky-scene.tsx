import { ChevronsRight } from "lucide-react";
import { useEffect, useRef } from "react";
import "./sky-scene.css";

// Build the mist once at low resolution. Only its position changes during playback.
function paintMist(canvas: HTMLCanvasElement, seed: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 480; i++) {
    const x = random() * canvas.width;
    const y = 50 + (random() - 0.5) * 40 + Math.sin(x / 52 + seed % 3) * 15;
    const density = 0.045 + 0.04 * Math.sin(x / 38) * Math.cos(x / 77);
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, 5 + random() * 27);
    gradient.addColorStop(0, `rgba(230,211,204,${density})`);
    gradient.addColorStop(1, "rgba(230,211,204,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(x - 32, y - 32, 64, 64);
  }
}

export function SkyScene() {
  const clouds = useRef<HTMLCanvasElement>(null);
  const fog = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (clouds.current) paintMist(clouds.current, 47);
    if (fog.current) paintMist(fog.current, 91);
  }, []);
  return (
    <div className="skyScene" aria-hidden="true">
      <div className="skyVillage" />
      <canvas ref={clouds} width={768} height={100} className="skyClouds" />
      <canvas ref={fog} width={768} height={100} className="skyFog" />
      <div className="skyEmbers" />
    </div>
  );
}

export function SceneSkip({ onSkip, intro = false }: { onSkip: () => void; intro?: boolean }) {
  return (
    <button className={intro ? "sceneSkip skipIntro" : "sceneSkip"} onClick={onSkip}>
      {intro ? "ข้ามบทนำ" : "ข้าม"}
      <ChevronsRight aria-hidden="true" />
    </button>
  );
}
