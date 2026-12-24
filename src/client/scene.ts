import * as T from "three";
import { createCampfire } from "./campfire";

const SKY_VERT = /* glsl */ `
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(24.0 / max(-mv.z, 1.0), 1.5, 8.0);
  gl_Position = projectionMatrix * mv;
}
`;

const SKY_FRAG = /* glsl */ `
precision highp float;

void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  float dist = length(d) * 2.0;
  if (dist > 1.0) discard;
  float falloff = 1.0 - dist;
  float glow = falloff * falloff;
  gl_FragColor = vec4(1.0, 0.84, 0.61, glow * 0.72);
}
`;

export function mount(node: HTMLElement, fire: boolean, lit = true) {
  const canvas = document.createElement("canvas");
  if (!canvas.getContext("webgl2")) return;

  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: devicePixelRatio <= 1,
  });
  node.append(canvas);

  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(43, 1, 0.1, 70);
  if (fire) {
    cam.position.set(0, 1.25, 6.55);
    cam.lookAt(0, 0.22, 0);
  } else {
    cam.position.set(0, 0, 10);
  }

  // Quality ladder for the flame: the loop below only steps down, never up,
  // so a slow GPU settles once instead of flapping.
  const tiers = [
    { ratio: 1.5, steps: 36 },
    { ratio: 1.25, steps: 30 },
    { ratio: 1, steps: 24 },
    { ratio: 0.75, steps: 18 },
  ];
  let tier = 0;
  const campfire = fire ? createCampfire(scene, lit) : null;
  const resize = () => {
    const w = Math.max(node.clientWidth, 1);
    const h = Math.max(node.clientHeight, 1);
    const ratio = Math.min(devicePixelRatio, tiers[tier].ratio);
    renderer.setPixelRatio(ratio);
    campfire?.setPixelRatio(ratio);
    renderer.setSize(w, h);
    cam.aspect = w / h;
    // In a narrow box, step back so the seats beside the fire do not cover the ends of the logs.
    if (fire)
      cam.fov = T.MathUtils.radToDeg(
        2 * Math.atan(Math.tan(T.MathUtils.degToRad(43 / 2)) * Math.max(1, 1.05 / cam.aspect)),
      );
    cam.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(node);
  resize();

  let skyGeo: T.BufferGeometry | null = null;
  let skyCoords: Float32Array | null = null;
  const skyCount = 180;
  if (!fire) {
    skyCoords = new Float32Array(skyCount * 3);
    for (let i = 0; i < skyCount; i++) {
      skyCoords[i * 3] = (Math.random() - 0.5) * 30;
      skyCoords[i * 3 + 1] = Math.random() * 12 - 6;
      skyCoords[i * 3 + 2] = Math.random() * 4 - 2;
    }
    skyGeo = new T.BufferGeometry();
    skyGeo.setAttribute("position", new T.BufferAttribute(skyCoords, 3));
    const skyMat = new T.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      transparent: true,
      depthWrite: false,
    });
    scene.add(new T.Points(skyGeo, skyMat));
  }

  let last = 0;
  const minInterval = fire ? 16 : 33;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Frame-time watchdog (fire scene only): average the gap between rendered
  // frames and step the quality ladder down when it stays above ~38 fps.
  let sampleCount = 0;
  let sampleSum = 0;
  let settle = 20;
  function watch(gap: number) {
    if (!fire || !campfire || tier >= tiers.length - 1) return;
    if (gap > 250) return;
    if (settle > 0) {
      settle--;
      return;
    }
    sampleSum += gap;
    if (++sampleCount < 30) return;
    const avg = sampleSum / sampleCount;
    sampleCount = 0;
    sampleSum = 0;
    if (avg > 26) {
      tier = Math.min(tier + (avg > 45 ? 2 : 1), tiers.length - 1);
      settle = 20;
      campfire.setSteps(tiers[tier].steps);
      resize();
    }
  }

  function draw(t: number) {
    if (last > 0 && t - last < minInterval) return;
    if (last > 0) watch(t - last);
    last = t;

    if (campfire) {
      campfire.update(t * 0.001);
    } else if (skyCoords && skyGeo) {
      for (let i = 0; i < skyCount; i++) {
        const j = i * 3;
        skyCoords[j + 1] += 0.004;
        if (skyCoords[j + 1] > 5) skyCoords[j + 1] = -5;
        skyCoords[j] += 0.002 * Math.sin(i + t * 0.001);
      }
      skyGeo.attributes.position.needsUpdate = true;
    }

    renderer.render(scene, cam);
  }

  // Stop rendering while the canvas cannot be seen: scrolled off screen, or
  // under a full-screen dialog (intro, deal, verdict).
  let onScreen = true;
  let running = false;
  const covered = () => {
    for (const d of document.querySelectorAll("dialog[open]")) {
      const r = d.getBoundingClientRect();
      if (r.width >= innerWidth * 0.98 && r.height >= innerHeight * 0.98) {
        return true;
      }
    }
    return false;
  };
  const sync = () => {
    if (reduced) return;
    const want = onScreen && !covered();
    if (want === running) return;
    running = want;
    if (want) {
      last = 0;
      renderer.setAnimationLoop(draw);
    } else {
      renderer.setAnimationLoop(null);
    }
  };
  const visibility = new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1].isIntersecting;
    sync();
  });
  visibility.observe(node);
  const coverTimer = window.setInterval(sync, 400);

  draw(fire ? 1400 : 50);
  sync();

  const setLit = (on: boolean) => {
    if (!campfire) return;
    campfire.setLit(on, reduced);
    if (reduced) draw(performance.now());
  };

  const stop = () => {
    observer.disconnect();
    visibility.disconnect();
    window.clearInterval(coverTimer);
    renderer.setAnimationLoop(null);
    campfire?.dispose();
    scene.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.Points) {
        o.geometry.dispose();
        if (Array.isArray(o.material)) {
          o.material.forEach((m) => m.dispose());
        } else {
          o.material.dispose();
        }
      }
    });
    renderer.dispose();
    canvas.remove();
  };
  return { stop, setLit };
}
