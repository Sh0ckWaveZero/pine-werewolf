import { PerspectiveCamera, Scene } from "three";
import {
  CSS3DObject,
  CSS3DRenderer,
} from "three/addons/renderers/CSS3DRenderer.js";

export function shuffle(
  node: HTMLElement,
  start: number,
  names: string[],
  mine: number,
) {
  const scene = new Scene(),
    camera = new PerspectiveCamera(40, 1, 1, 4000),
    renderer = new CSS3DRenderer();
  node.append(renderer.domElement);
  const cards = names.map((name) => {
    const el = document.createElement("div");
    el.className = "deckBack";
    const label = document.createElement("span");
    label.textContent = name;
    el.append(label);
    const obj = new CSS3DObject(el);
    scene.add(obj);
    return obj;
  });
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Eight cards fit two rows; nine or more take a third. Every row is centred, and the
  // taller spread scales down so the names under the last row stay on the stage.
  const rows = names.length > 8 ? 3 : 2,
    columns = Math.ceil(names.length / rows),
    rowGap = rows === 3 ? 262 : 282,
    stage = [850, rows === 3 ? 816 : 610];
  let frame = 0,
    w = 0,
    h = 0;
  function resize() {
    w = node.clientWidth;
    h = node.clientHeight;
    camera.aspect = w / h;
    camera.position.z = h / (2 * Math.tan(Math.PI / 9));
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(node);
  resize();
  function ease(n: number) {
    const a = Math.min(1, Math.max(0, n));
    return a * a * (3 - 2 * a);
  }
  function draw() {
    const t = (performance.now() - start) / 1000;
    const scale = Math.min(w / stage[0], h / stage[1], 1.25);
    cards.forEach((card, i) => {
      const row = Math.floor(i / columns),
        inRow = Math.min(columns, names.length - row * columns),
        column = i % columns;
      const entry = reduce ? 1 : ease((t - i * 0.13) / 0.95),
        fly = reduce ? 1 : ease((t - 5 - i * 0.1) / 1.14),
        pick = reduce ? 0 : ease((t - 7) / 1.65);
      const wave = reduce ? 0 : ease((t - 2) * 3) * ease((5 - t) * 3);
      const angle = (t - 2) * 5 + (i * Math.PI * 2) / names.length;
      const tx = (column - (inRow - 1) / 2) * 192,
        ty = ((rows - 1) / 2 - row) * rowGap;
      const lift = i === mine ? pick : 0;
      const centre = (names.length - 1) / 2;
      card.position.set(
        ((1 - entry) * (i % 2 ? 560 : -560) +
          (Math.sin(angle) * 234 * wave + (i - centre) * 3) * (1 - fly) +
          tx * fly) *
          scale *
          (1 - lift),
        ((1 - entry) * 340 + Math.cos(angle) * 49 * wave + ty * fly) *
          scale *
          (1 - lift),
        (i * 2 + Math.cos(angle) * 110 * wave) * (1 - fly) * scale +
          lift * h * 0.27,
      );
      card.rotation.set(
        0.23 * wave,
        Math.cos(angle) * 0.69 * wave,
        (1 - entry) * 2 +
          (1 - fly) * (i - centre) * 0.052 +
          wave * 0.32 * Math.sin(angle),
      );
      card.scale.setScalar(scale * (1 + lift * 0.58));
      card.element.style.opacity = String(i === mine ? 1 : 1 - pick);
      card.element.firstElementChild!.setAttribute(
        "style",
        "opacity:" + fly * (1 - pick),
      );
    });
    renderer.render(scene, camera);
    if (t < 9) frame = requestAnimationFrame(draw);
  }
  draw();
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    renderer.domElement.remove();
  };
}
