import * as T from "three";

const VOLUMETRIC_FIRE_VERT = /* glsl */ `
varying vec3 vWorldPos;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const VOLUMETRIC_FIRE_FRAG = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uAmount;
uniform mat4 uInvModelMatrix;
uniform vec3 uHalfExt;

varying vec3 vWorldPos;

vec4 permute(vec4 x) {
  return mod(((x * 34.0) + 1.0) * x, 289.0);
}

vec4 taylorInvSqrt(vec4 r) {
  return 1.79284291400159 - 0.85373472095314 * r;
}

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod(i, 289.0);
  vec4 p = permute(
    permute(
      permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) +
        i.y +
        vec4(0.0, i1.y, i2.y, 1.0)
    ) +
      i.x +
      vec4(0.0, i1.x, i2.x, 1.0)
  );
  float n_ = 1.0 / 7.0;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(
    vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3))
  );
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;
  vec4 m = max(
    0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)),
    0.0
  );
  m = m * m;
  return (
    42.0 *
    dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)))
  );
}

float fbmFire(vec3 p) {
  float v = 0.0;
  float a = 0.54;
  vec3 shift = vec3(17.3, 31.7, 11.1);
  for (int i = 0; i < 4; i++) {
    float n = snoise(p);
    v += a * mix(n * 0.5 + 0.5, 1.0 - abs(n), 0.36);
    p = p * 2.04 + shift;
    a *= 0.48;
  }
  return v;
}

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float sampleHeat(vec3 pos) {
  float h = (pos.y + 1.50) / (2.65 * mix(0.42, 1.0, uAmount));
  if (h <= -0.10 || h >= 1.12) return 0.0;

  float hc = clamp(h, 0.0, 1.0);
  float bottomFade = smoothstep(-0.10, 0.14, h);
  float topFade = 1.0 - smoothstep(0.66, 1.04, h);
  float swayStrength = smoothstep(0.0, 0.85, hc);

  float breezeX =
    (sin(uTime * 1.15 + pos.y * 1.05) * 0.09 +
      sin(uTime * 2.35 - pos.y * 1.75) * 0.04) *
    swayStrength;
  float breezeZ = cos(uTime * 0.92 + pos.y * 0.88) * 0.06 * swayStrength;
  vec3 p = pos - vec3(breezeX, 0.0, breezeZ);

  float baseRadius =
    mix(0.66, 0.11, smoothstep(0.0, 0.95, hc)) *
    (0.86 + 0.24 * sin(hc * 3.14159));
  float rXZ = length(p.xz);
  // Largest outward push of tongueWarp + lobe is below 0.6, so past this
  // radius radialShape is 0 and heat clamps to 0: skip both fbm calls.
  if (rXZ > baseRadius * 1.05 + 0.6) return 0.0;

  vec3 advect = vec3(0.0, -uTime * 1.48, 0.0);
  float turbLow = fbmFire(p * vec3(1.18, 0.86, 1.18) + advect);
  float turbHigh = fbmFire(
    p * vec3(2.22, 1.48, 2.22) + advect * 1.48 + vec3(3.1, 0.0, -2.7)
  );

  float angle = rXZ > 1e-4 ? atan(p.z, p.x) : 0.0;
  float tongueWarp =
    (turbLow - 0.52) * (0.28 + 0.42 * swayStrength) +
    (turbHigh - 0.50) * (0.11 + 0.26 * swayStrength);
  float lobe =
    0.08 * sin(angle * 3.0 + turbLow * 3.4 + uTime * 0.65) * (1.0 - 0.5 * swayStrength);
  float r = rXZ - tongueWarp - lobe;
  float radialShape = 1.0 - smoothstep(baseRadius * 0.18, baseRadius * 1.05, r);

  float carve = mix(0.18, 0.66, swayStrength);
  float heat = radialShape * bottomFade * topFade;
  heat = clamp(
    heat * (1.08 + 0.44 * (1.0 - swayStrength)) -
      (1.0 - turbHigh) * carve * (1.0 - radialShape * 0.55),
    0.0,
    1.25
  );
  return heat * smoothstep(0.02, 0.55, uAmount);
}

vec3 heatToColor(float heat) {
  vec3 cSmoke = vec3(0.24, 0.09, 0.05);
  vec3 cRed = vec3(0.95, 0.21, 0.03);
  vec3 cAmber = vec3(1.00, 0.56, 0.10);
  vec3 cGold = vec3(1.00, 0.85, 0.35);
  vec3 cCore = vec3(1.00, 0.97, 0.84);

  vec3 col = mix(cSmoke, cRed, smoothstep(0.02, 0.24, heat));
  col = mix(col, cAmber, smoothstep(0.24, 0.52, heat));
  col = mix(col, cGold, smoothstep(0.52, 0.78, heat));
  col = mix(col, cCore, smoothstep(0.78, 1.04, heat));
  return col;
}

void main() {
  vec3 ro = (uInvModelMatrix * vec4(cameraPosition, 1.0)).xyz;
  vec3 hitPos = (uInvModelMatrix * vec4(vWorldPos, 1.0)).xyz;
  vec3 rd = normalize(hitPos - ro);

  vec3 safeRd = vec3(
    abs(rd.x) < 1e-5 ? 1e-5 : rd.x,
    abs(rd.y) < 1e-5 ? 1e-5 : rd.y,
    abs(rd.z) < 1e-5 ? 1e-5 : rd.z
  );
  vec3 invRd = 1.0 / safeRd;
  vec3 t0 = (-uHalfExt - ro) * invRd;
  vec3 t1 = (uHalfExt - ro) * invRd;
  vec3 tMinV = min(t0, t1);
  vec3 tMaxV = max(t0, t1);
  float tEnter = max(max(tMinV.x, tMinV.y), max(tMinV.z, 0.0));
  float tExit = min(min(tMaxV.x, tMaxV.y), tMaxV.z);
  if (tExit <= tEnter) discard;

  const int STEPS = FIRE_STEPS;
  float marchLen = tExit - tEnter;
  float stepSize = marchLen / float(STEPS);
  float t = tEnter + stepSize * 0.65 * ign(gl_FragCoord.xy);

  vec3 accCol = vec3(0.0);
  float accAlpha = 0.0;

  for (int i = 0; i < STEPS; i++) {
    if (accAlpha > 0.985) break;
    vec3 pos = ro + rd * t;
    float heat = sampleHeat(pos);
    if (heat > 0.025) {
      vec3 sampleCol = heatToColor(heat);
      float sigma = smoothstep(0.025, 0.17, heat) * (0.52 + 1.95 * heat);
      float sampleAlpha = 1.0 - exp(-sigma * stepSize * 2.15);
      float remain = 1.0 - accAlpha;
      accCol += remain * sampleCol * sampleAlpha;
      accAlpha += remain * sampleAlpha;
    }
    t += stepSize;
  }

  if (accAlpha < 0.004) discard;
  gl_FragColor = vec4(accCol / max(accAlpha, 0.001), clamp(accAlpha, 0.0, 1.0));
}
`;

const COAL_VERT = /* glsl */ `
varying vec3 vLocalPos;
varying vec3 vNormalDir;

void main() {
  vLocalPos = position;
  vNormalDir = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const COAL_FRAG = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uAmount;
varying vec3 vLocalPos;
varying vec3 vNormalDir;

float hash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(hash3(i), hash3(i + vec3(1.0, 0.0, 0.0)), f.x),
      mix(hash3(i + vec3(0.0, 1.0, 0.0)), hash3(i + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    ),
    mix(
      mix(hash3(i + vec3(0.0, 0.0, 1.0)), hash3(i + vec3(1.0, 0.0, 1.0)), f.x),
      mix(hash3(i + vec3(0.0, 1.0, 1.0)), hash3(i + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    ),
    f.z
  );
}

void main() {
  float radial = length(vLocalPos.xz);
  float centerHeat = 1.0 - smoothstep(0.18, 1.02, radial);
  float n1 = noise3(vLocalPos * 5.2);
  float n2 = noise3(vLocalPos * 11.4 + vec3(2.3, 0.0, -1.7));
  float crack = 1.0 - abs(n1 * 2.0 - 1.0);
  float pulse = 0.80 + 0.20 * sin(uTime * 2.6 + n2 * 6.2831);
  float ember = clamp((pow(crack, 2.2) * 0.85 + n2 * 0.30) * centerHeat * pulse * 1.35, 0.0, 1.0) * mix(0.3, 1.0, uAmount);

  vec3 ash = vec3(0.08, 0.06, 0.07) + vec3(0.05, 0.06, 0.09) * max(vNormalDir.y, 0.0);
  vec3 redGlow = vec3(0.88, 0.17, 0.02);
  vec3 brightEmber = vec3(1.00, 0.68, 0.18);
  vec3 col = mix(ash, redGlow, smoothstep(0.12, 0.56, ember));
  col = mix(col, brightEmber, smoothstep(0.56, 0.94, ember));
  gl_FragColor = vec4(col, 1.0);
}
`;

const SPARK_VERT = /* glsl */ `
attribute float aSize;
attribute float aHeat;
varying float vHeat;

void main() {
  vHeat = aHeat;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * (280.0 / max(-mv.z, 1.0)), 2.0, 26.0);
  gl_Position = projectionMatrix * mv;
}
`;

const SPARK_FRAG = /* glsl */ `
precision highp float;

varying float vHeat;

void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  float dist = length(d) * 2.0;
  if (dist > 1.0) discard;
  float glow = pow(1.0 - dist, 2.2);
  vec3 col = mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.90, 0.56), glow * vHeat);
  gl_FragColor = vec4(col, glow * vHeat);
}
`;

const SMOKE_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute float aSeed;
attribute float aWarm;
uniform float uScale;
varying float vAlpha;
varying float vSeed;
varying float vWarm;

void main() {
  vAlpha = aAlpha;
  vSeed = aSeed;
  vWarm = aWarm;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * (300.0 / max(-mv.z, 1.0)) * uScale, 2.0, 220.0);
  gl_Position = projectionMatrix * mv;
}
`;

const SMOKE_FRAG = /* glsl */ `
precision highp float;

varying float vAlpha;
varying float vSeed;
varying float vWarm;

void main() {
  vec2 d = (gl_PointCoord - vec2(0.5)) * 2.0;
  float c = cos(vSeed * 6.2831);
  float s = sin(vSeed * 6.2831);
  vec2 q = vec2(c * d.x - s * d.y, s * d.x + c * d.y);
  float r = length(d);
  if (r > 1.0) discard;
  float wisp = 0.72 + 0.28 * sin(q.x * 4.6 + vSeed * 17.0) * sin(q.y * 3.8 + vSeed * 9.0);
  float a = pow(1.0 - r, 1.7) * wisp * vAlpha;
  vec3 cool = vec3(0.60, 0.63, 0.70);
  vec3 warm = vec3(0.95, 0.52, 0.24);
  gl_FragColor = vec4(mix(cool, warm, vWarm * 0.45), a);
}
`;

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function perturbGeometry(geo: T.BufferGeometry, amount: number, freq: number, seed: number) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const angle = Math.atan2(z, x);
    const wobble =
      Math.sin(angle * 3 + y * freq + seed) * 0.55 +
      Math.cos(angle * 5 - y * (freq * 1.4) + seed * 1.7) * 0.45;
    const lenXZ = Math.hypot(x, z);
    if (lenXZ > 1e-4) {
      const k = 1 + wobble * amount;
      pos.setX(i, x * k);
      pos.setZ(i, z * k);
    }
    pos.setY(i, y + Math.cos(angle * 2 + seed) * amount * 0.25);
  }
  geo.computeVertexNormals();
}

function createLogTextures(): { map: T.CanvasTexture; emissiveMap: T.CanvasTexture } {
  const size = 256;
  const barkCanvas = document.createElement("canvas");
  barkCanvas.width = size;
  barkCanvas.height = size;
  const bctx = barkCanvas.getContext("2d")!;

  const emberCanvas = document.createElement("canvas");
  emberCanvas.width = size;
  emberCanvas.height = size;
  const ectx = emberCanvas.getContext("2d")!;

  const rand = seeded(4271);

  // Base longitudinal gradient: top (v=1, inner tip) charred charcoal -> bottom (v=0, outer) brown pine bark
  const grad = bctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0.0, "#140e0c");
  grad.addColorStop(0.32, "#221612");
  grad.addColorStop(0.58, "#3e261a");
  grad.addColorStop(1.0, "#5c3b27");
  bctx.fillStyle = grad;
  bctx.fillRect(0, 0, size, size);

  ectx.fillStyle = "#000000";
  ectx.fillRect(0, 0, size, size);

  // Vertical bark ridges
  for (let i = 0; i < 110; i++) {
    const x = rand() * size;
    const w = 1 + rand() * 3.5;
    const yStart = size * (0.28 + rand() * 0.35);
    bctx.fillStyle = rand() > 0.45 ? "rgba(22, 13, 8, 0.55)" : "rgba(116, 76, 48, 0.28)";
    bctx.fillRect(x, yStart, w, size - yStart);
  }

  // Charred blocks & glowing ember cracks near v=1 (top of canvas)
  for (let i = 0; i < 42; i++) {
    const x = rand() * size;
    const len = size * (0.16 + rand() * 0.26);
    ectx.strokeStyle = rand() > 0.35 ? "rgba(255, 92, 18, 0.85)" : "rgba(255, 195, 72, 0.92)";
    ectx.lineWidth = 0.8 + rand() * 1.9;
    ectx.beginPath();
    ectx.moveTo(x, 0);
    let cy = 0;
    let cx = x;
    while (cy < len) {
      cy += 10 + rand() * 14;
      cx += (rand() - 0.5) * 9;
      ectx.lineTo(cx, cy);
    }
    ectx.stroke();
  }

  // Soft fade on ember map so cracks die out away from fire center
  const eFade = ectx.createLinearGradient(0, 0, 0, size * 0.55);
  eFade.addColorStop(0.0, "rgba(0,0,0,0)");
  eFade.addColorStop(0.55, "rgba(0,0,0,0.45)");
  eFade.addColorStop(1.0, "rgba(0,0,0,1)");
  ectx.fillStyle = eFade;
  ectx.fillRect(0, 0, size, size);

  const map = new T.CanvasTexture(barkCanvas);
  map.wrapS = T.RepeatWrapping;
  map.colorSpace = T.SRGBColorSpace;

  const emissiveMap = new T.CanvasTexture(emberCanvas);
  emissiveMap.wrapS = T.RepeatWrapping;
  emissiveMap.colorSpace = T.SRGBColorSpace;

  return { map, emissiveMap };
}

export function createCampfire(scene: T.Scene, lit = true) {
  const disposables: { dispose(): void }[] = [];
  const rand = seeded(9187);

  // Cool forest moonlight + warm crackling firelights
  const ambient = new T.AmbientLight(0x4b6594, 0.58);
  const moonLight = new T.DirectionalLight(0x9ec0f0, 0.55);
  moonLight.position.set(-2.5, 4.5, 3.0);
  const fireLight = new T.PointLight(0xff8430, 18, 12, 1.6);
  fireLight.position.set(0, 0.45, 0.1);
  const emberLight = new T.PointLight(0xff4210, 7, 5, 2.0);
  emberLight.position.set(0, -0.35, 0.05);
  scene.add(ambient, moonLight, fireLight, emberLight);

  // Glowing ember coal mound
  const coalGeo = new T.SphereGeometry(1.02, 22, 14);
  perturbGeometry(coalGeo, 0.09, 3.2, 1.3);
  const coalMat = new T.ShaderMaterial({
    vertexShader: COAL_VERT,
    fragmentShader: COAL_FRAG,
    uniforms: { uTime: { value: 0 }, uAmount: { value: 1 } },
  });
  const coalMesh = new T.Mesh(coalGeo, coalMat);
  coalMesh.scale.set(1.0, 0.26, 1.0);
  coalMesh.position.set(0, -0.7, 0);
  coalMesh.renderOrder = 0;
  scene.add(coalMesh);
  disposables.push(coalGeo, coalMat);

  // Stone ring (10 irregular dark slate boulders)
  const stoneMat = new T.MeshStandardMaterial({
    color: 0x3b4252,
    roughness: 0.9,
    metalness: 0.05,
  });
  disposables.push(stoneMat);
  const stoneCount = 10;
  for (let i = 0; i < stoneCount; i++) {
    const a = (i / stoneCount) * Math.PI * 2 + (rand() - 0.5) * 0.14;
    const radius = 1.32 + (rand() - 0.5) * 0.1;
    const stoneGeo = new T.DodecahedronGeometry(0.25 + rand() * 0.05, 1);
    perturbGeometry(stoneGeo, 0.14, 2.8, i * 1.9);
    const stone = new T.Mesh(stoneGeo, stoneMat);
    stone.position.set(Math.cos(a) * radius, -0.78 + (rand() - 0.5) * 0.03, Math.sin(a) * radius);
    stone.scale.set(1.1 + rand() * 0.25, 0.62 + rand() * 0.18, 0.95 + rand() * 0.22);
    stone.rotation.set((rand() - 0.5) * 0.4, a + rand() * 0.8, (rand() - 0.5) * 0.4);
    stone.renderOrder = Math.sin(a) > 0.25 ? 2 : 0;
    scene.add(stone);
    disposables.push(stoneGeo);
  }

  // Split firewood logs cradling the embers
  const { map: logMap, emissiveMap: logEmissive } = createLogTextures();
  const logMat = new T.MeshStandardMaterial({
    map: logMap,
    emissiveMap: logEmissive,
    emissive: new T.Color(0xff5212),
    emissiveIntensity: 1.85,
    roughness: 0.92,
    metalness: 0.04,
  });
  disposables.push(logMap, logEmissive, logMat);

  const logConfigs = [
    // Back & side logs behind/under the main fire column
    { angle: -0.26, outerR: 1.24, innerR: 0.18, outerY: -0.78, innerY: -0.18, shift: 0.1, order: 0 },
    { angle: -1.18, outerR: 1.2, innerR: 0.16, outerY: -0.76, innerY: -0.12, shift: -0.12, order: 0 },
    { angle: -2.14, outerR: 1.22, innerR: 0.2, outerY: -0.77, innerY: -0.15, shift: 0.14, order: 0 },
    { angle: -2.96, outerR: 1.25, innerR: 0.22, outerY: -0.79, innerY: -0.22, shift: -0.09, order: 0 },
    // Two foreground rim logs framing the lower edge without blocking the hearth opening
    { angle: 0.96, outerR: 1.24, innerR: 0.34, outerY: -0.8, innerY: -0.44, shift: 0.08, order: 2 },
    { angle: 2.22, outerR: 1.22, innerR: 0.36, outerY: -0.8, innerY: -0.46, shift: -0.08, order: 2 },
  ];

  const up = new T.Vector3(0, 1, 0);
  const dir = new T.Vector3();
  const outer = new T.Vector3();
  const inner = new T.Vector3();
  for (let i = 0; i < logConfigs.length; i++) {
    const cfg = logConfigs[i];
    const cos = Math.cos(cfg.angle);
    const sin = Math.sin(cfg.angle);
    outer.set(cos * cfg.outerR, cfg.outerY, sin * cfg.outerR);
    inner.set(
      cos * cfg.innerR - sin * cfg.shift,
      cfg.innerY,
      sin * cfg.innerR + cos * cfg.shift,
    );
    const len = outer.distanceTo(inner) + 0.18;
    const logGeo = new T.CylinderGeometry(0.14 + rand() * 0.02, 0.2 + rand() * 0.02, len, 12, 5);
    perturbGeometry(logGeo, 0.11, 2.4, i * 2.7 + 0.5);
    const log = new T.Mesh(logGeo, logMat);
    log.position.copy(outer).add(inner).multiplyScalar(0.5);
    dir.copy(inner).sub(outer).normalize();
    log.quaternion.setFromUnitVectors(up, dir);
    log.rotateY(rand() * Math.PI * 2);
    log.renderOrder = cfg.order;
    scene.add(log);
    disposables.push(logGeo);
  }

  // Volumetric raymarched flame
  const invModelMatrix = new T.Matrix4();
  const fireGeo = new T.BoxGeometry(2.6, 3.6, 2.6);
  const fireMat = new T.ShaderMaterial({
    vertexShader: VOLUMETRIC_FIRE_VERT,
    fragmentShader: VOLUMETRIC_FIRE_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uAmount: { value: 1 },
      uInvModelMatrix: { value: invModelMatrix },
      uHalfExt: { value: new T.Vector3(1.3, 1.8, 1.3) },
    },
    defines: { FIRE_STEPS: 36 },
    side: T.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
  const fireMesh = new T.Mesh(fireGeo, fireMat);
  fireMesh.position.set(0, 1.05, 0);
  fireMesh.renderOrder = 1;
  fireMesh.updateMatrixWorld(true);
  invModelMatrix.copy(fireMesh.matrixWorld).invert();
  scene.add(fireMesh);
  disposables.push(fireGeo, fireMat);

  // Soft circular rising ember sparks
  const sparkCount = 64;
  const sparkPositions = new Float32Array(sparkCount * 3);
  const sparkSizes = new Float32Array(sparkCount);
  const sparkHeat = new Float32Array(sparkCount);
  const sparkMeta = Array.from({ length: sparkCount }, () => ({
    angle: rand() * Math.PI * 2,
    radius: 0.14 + rand() * 0.56,
    y: rand() * 3.1,
    speed: 0.42 + rand() * 0.65,
    swirl: (rand() - 0.5) * 1.4,
    phase: rand() * Math.PI * 2,
    baseSize: 0.24 + rand() * 0.36,
  }));

  const sparkGeo = new T.BufferGeometry();
  sparkGeo.setAttribute("position", new T.BufferAttribute(sparkPositions, 3));
  sparkGeo.setAttribute("aSize", new T.BufferAttribute(sparkSizes, 1));
  sparkGeo.setAttribute("aHeat", new T.BufferAttribute(sparkHeat, 1));
  const sparkMat = new T.ShaderMaterial({
    vertexShader: SPARK_VERT,
    fragmentShader: SPARK_FRAG,
    transparent: true,
    depthWrite: false,
  });
  const sparks = new T.Points(sparkGeo, sparkMat);
  sparks.renderOrder = 3;
  scene.add(sparks);
  disposables.push(sparkGeo, sparkMat);

  // Smoke puffs: invisible while the fire burns, rise from the embers once it dies.
  const smokeCount = 34;
  const smokePositions = new Float32Array(smokeCount * 3);
  const smokeSizes = new Float32Array(smokeCount);
  const smokeAlpha = new Float32Array(smokeCount);
  const smokeSeed = new Float32Array(smokeCount);
  const smokeWarm = new Float32Array(smokeCount);
  const smokeMeta = Array.from({ length: smokeCount }, (_, i) => {
    smokeSeed[i] = rand();
    return {
      rise: rand(),
      speed: 0.16 + rand() * 0.14,
      angle: rand() * Math.PI * 2,
      radius: 0.04 + rand() * 0.2,
      drift: 0.18 + rand() * 0.3,
      baseSize: 0.55 + rand() * 0.45,
      phase: rand() * Math.PI * 2,
    };
  });
  const smokeGeo = new T.BufferGeometry();
  smokeGeo.setAttribute("position", new T.BufferAttribute(smokePositions, 3));
  smokeGeo.setAttribute("aSize", new T.BufferAttribute(smokeSizes, 1));
  smokeGeo.setAttribute("aAlpha", new T.BufferAttribute(smokeAlpha, 1));
  smokeGeo.setAttribute("aSeed", new T.BufferAttribute(smokeSeed, 1));
  smokeGeo.setAttribute("aWarm", new T.BufferAttribute(smokeWarm, 1));
  const smokeMat = new T.ShaderMaterial({
    vertexShader: SMOKE_VERT,
    fragmentShader: SMOKE_FRAG,
    uniforms: { uScale: { value: 1 } },
    transparent: true,
    depthWrite: false,
  });
  const smoke = new T.Points(smokeGeo, smokeMat);
  smoke.renderOrder = 4;
  smoke.frustumCulled = false;
  smoke.visible = false;
  scene.add(smoke);
  disposables.push(smokeGeo, smokeMat);

  // 1 = burning, 0 = out. `amount` moves linearly, `eased` drives the visuals.
  let amount = lit ? 1 : 0;
  let target = amount;
  const ease = (x: number) => x * x * (3 - 2 * x);
  const baseAmbient = ambient.intensity;

  /** Light or put out the fire; `snap` skips the transition. */
  function setLit(on: boolean, snap = false) {
    target = on ? 1 : 0;
    if (snap) amount = target;
  }

  let prevTime = 0;

  function update(elapsedSec: number) {
    const dt = prevTime > 0 ? Math.min(elapsedSec - prevTime, 0.08) : 0.016;
    prevTime = elapsedSec;

    if (amount !== target) {
      const step = dt / (target > amount ? 1.6 : 3.2);
      amount =
        target > amount
          ? Math.min(target, amount + step)
          : Math.max(target, amount - step);
    }
    const eased = ease(amount);

    fireMat.uniforms.uTime.value = elapsedSec;
    fireMat.uniforms.uAmount.value = eased;
    coalMat.uniforms.uTime.value = elapsedSec;
    coalMat.uniforms.uAmount.value = eased;
    fireMesh.visible = eased > 0.02;
    fireMesh.updateMatrixWorld(true);
    invModelMatrix.copy(fireMesh.matrixWorld).invert();

    const flicker =
      Math.sin(elapsedSec * 7.3) * 0.11 +
      Math.sin(elapsedSec * 13.7 + 1.1) * 0.07 +
      Math.sin(elapsedSec * 23.1 + 0.4) * 0.04;
    fireLight.intensity = (17.5 + flicker * 16) * eased;
    ambient.intensity = baseAmbient * (1 + (1 - eased) * 0.45);
    fireLight.position.x = Math.sin(elapsedSec * 5.2) * 0.09;
    fireLight.position.y = 0.45 + Math.cos(elapsedSec * 6.4) * 0.06;
    emberLight.intensity = (6.8 + flicker * 4.5) * (0.2 + 0.8 * eased);
    logMat.emissiveIntensity = (1.75 + flicker * 1.1) * (0.22 + 0.78 * eased);

    sparks.visible = eased > 0.05;
    for (let i = 0; sparks.visible && i < sparkCount; i++) {
      const m = sparkMeta[i];
      m.y += m.speed * dt;
      if (m.y > 3.1) {
        m.y = -0.35 + rand() * 0.25;
        m.radius = 0.12 + rand() * 0.55;
        m.angle = rand() * Math.PI * 2;
      }
      const rise = Math.max(0, Math.min(1, (m.y + 0.35) / 3.45));
      const spiral = m.angle + elapsedSec * m.swirl + Math.sin(elapsedSec * 2.2 + m.phase) * 0.35;
      const spread = m.radius * (0.75 + rise * 0.65);
      const j = i * 3;
      sparkPositions[j] = Math.cos(spiral) * spread;
      sparkPositions[j + 1] = m.y - 0.35;
      sparkPositions[j + 2] = Math.sin(spiral) * spread;
      sparkSizes[i] = m.baseSize * (1.0 - rise * 0.45) * eased;
      sparkHeat[i] = Math.max(0, Math.sin(rise * Math.PI) * (0.65 + 0.35 * Math.sin(elapsedSec * 9.0 + m.phase)));
    }
    if (sparks.visible) {
      sparkGeo.attributes.position.needsUpdate = true;
      sparkGeo.attributes.aSize.needsUpdate = true;
      sparkGeo.attributes.aHeat.needsUpdate = true;
    }

    // Smoke grows in as the flame shrinks and is gone while it burns.
    const smokeAmt = ease(Math.min(1, Math.max(0, (1 - eased) / 0.75)));
    smoke.visible = smokeAmt > 0.01;
    if (smoke.visible) {
      for (let i = 0; i < smokeCount; i++) {
        const m = smokeMeta[i];
        m.rise += m.speed * dt * (0.45 + 0.55 * smokeAmt);
        if (m.rise > 1) {
          m.rise -= 1;
          m.angle = rand() * Math.PI * 2;
          m.radius = 0.04 + rand() * 0.2;
        }
        const r = m.rise;
        const spread = m.radius + r * m.drift;
        const swirl = m.angle + r * 2.4 + Math.sin(elapsedSec * 0.7 + m.phase) * 0.5;
        const j = i * 3;
        smokePositions[j] = Math.cos(swirl) * spread + r * r * 0.55;
        smokePositions[j + 1] = -0.25 + r * 3.1;
        smokePositions[j + 2] = Math.sin(swirl) * spread;
        smokeSizes[i] = m.baseSize * (0.5 + r * 1.7);
        const fadeIn = Math.min(1, r / 0.12);
        smokeAlpha[i] = Math.pow(Math.sin(Math.PI * r), 0.9) * fadeIn * 0.44 * smokeAmt;
        smokeWarm[i] = Math.max(0, 1 - r * 2.2) * (1 - eased);
      }
      smokeGeo.attributes.position.needsUpdate = true;
      smokeGeo.attributes.aSize.needsUpdate = true;
      smokeGeo.attributes.aAlpha.needsUpdate = true;
      smokeGeo.attributes.aWarm.needsUpdate = true;
    }
  }

  /** Point sprites are sized in framebuffer pixels, so follow the pixel ratio. */
  function setPixelRatio(ratio: number) {
    smokeMat.uniforms.uScale.value = ratio;
  }

  function dispose() {
    for (const item of disposables) item.dispose();
  }

  /** Raymarch step count; changing it recompiles the flame shader once. */
  function setSteps(steps: number) {
    if (fireMat.defines.FIRE_STEPS === steps) return;
    fireMat.defines.FIRE_STEPS = steps;
    fireMat.needsUpdate = true;
  }

  return { update, dispose, setSteps, setLit, setPixelRatio };
}
