import * as T from "three";
export function mount(node: HTMLElement, fire: boolean) {
  const canvas = document.createElement("canvas");
  if (!canvas.getContext("webgl2")) return;
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
  });
  node.append(canvas);
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(43, 1, 0.1, 70);
  cam.position.z = 10;
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = node;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setSize(w, h);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(node);
  resize();
  const count = fire ? 70 : 180,
    coords = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    coords[i * 3] = (Math.random() - 0.5) * (fire ? 1.7 : 30);
    coords[i * 3 + 1] = Math.random() * 12 - 6;
    coords[i * 3 + 2] = Math.random() * 4 - 2;
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.BufferAttribute(coords, 3));
  const stars = new T.Points(
    geo,
    new T.PointsMaterial({
      color: 0xffd79b,
      size: fire ? 0.055 : 0.024,
      transparent: true,
      opacity: 0.75,
    }),
  );
  scene.add(stars);
  const flames: T.Mesh[] = [];
  if (fire) {
    const group = new T.Group();
    scene.add(group);
    group.rotation.x = 0.33;
    for (let i = 0; i < 6; i++) {
      const log = new T.Mesh(
        new T.CylinderGeometry(0.24, 0.28, 3.5, 8),
        new T.MeshStandardMaterial({ color: 0x98503a }),
      );
      log.rotation.z = Math.PI / 2;
      log.rotation.y = i * 1.05;
      log.position.y = -1.35 + i * 0.1;
      group.add(log);
    }
    for (let i = 0; i < 14; i++) {
      const mesh = new T.Mesh(
        new T.OctahedronGeometry(1),
        new T.MeshBasicMaterial({
          color: [0xff6527, 0xffac32, 0xffed96][i % 3],
        }),
      );
      mesh.position.set(
        Math.sin(i * 1.8) * 0.72,
        -0.36,
        Math.cos(i * 1.8) * 0.68,
      );
      group.add(mesh);
      flames.push(mesh);
    }
    const light = new T.PointLight(0xffb56a, 13);
    light.position.set(0, 1, 2);
    scene.add(light, new T.AmbientLight(0xffe1aa, 0.5));
  }
  let last = 0;
  function draw(t: number) {
    if (t - last < 33) return;
    last = t;
    for (let i = 0; i < count; i++) {
      const j = i * 3;
      coords[j + 1] += fire ? 0.048 : 0.004;
      if (coords[j + 1] > 5) coords[j + 1] = fire ? 0 : -5;
      coords[j] += 0.002 * Math.sin(i + t * 0.001);
    }
    geo.attributes.position.needsUpdate = true;
    flames.forEach((f, i) => {
      f.scale.set(0.46, 1.05 + 0.38 * Math.sin(t * 0.006 + i * 72), 0.45);
      f.rotation.z = 0.18 * Math.sin(i + t * 0.005);
    });
    renderer.render(scene, cam);
  }
  draw(50);
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    renderer.setAnimationLoop(draw);
  return () => {
    observer.disconnect();
    renderer.setAnimationLoop(null);
    scene.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.Points) {
        o.geometry.dispose();
        o.material.dispose();
      }
    });
    renderer.dispose();
    canvas.remove();
  };
}
