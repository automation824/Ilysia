// The Chanukah feature: a brass menorah on the sill of a night window (glass left empty: the view behind is HTML).
// Eight twisted candles + the shamash (its own picture, it can be picked up). Light is rendered per candle:
// window.shoot('base') → the scene with only the shamash burning (over white + over black → alpha);
// window.shoot('light-k') → over black, the same + candle k burning (the page uses lit − base, screen-blended);
// window.shoot('shamash') / ('shamash-front') → the shamash candle / the front half of its cup.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.localClippingEnabled = true;
document.body.append(renderer.domElement);
const pmrem = new THREE.PMREMGenerator(renderer);
// a night room: dark, a cool window glow behind, warm hints in front (for the brass)
const nightEnv = (() => {
  const sc = new THREE.Scene();
  sc.add(new THREE.Mesh(new THREE.BoxGeometry(200, 200, 200), new THREE.MeshBasicMaterial({ color: '#0d0c18', side: THREE.BackSide })));
  const pane = (w, h, pos, col, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide })); m.position.copy(pos); m.lookAt(0, 0, 0); sc.add(m); };
  pane(60, 70, V(0, 20, -95), '#5e6fd0', 1.0);      // the window, behind
  pane(80, 30, V(-30, 60, 80), '#ffcf96', 0.5);     // warm room light, front-left above
  pane(40, 40, V(70, 10, 60), '#ff9e6a', 0.25);
  return pmrem.fromScene(sc, 0.04).texture;
})();
const mkc = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const tex = (c, srgb = true) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const phys = (o) => new THREE.MeshPhysicalMaterial({ ...o });
const mesh = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; return o; };
const at = (o, x, y, z) => { o.position.set(x, y, z); return o; };
const box = (w, h, d, m, x, y, z, r = 0.25) => at(mesh(new RoundedBoxGeometry(w, h, d, 3, r), m), x, y, z);

/* ------------------------------------------------------------------ layout (cm): sill top y = 0, glass at z = −14 */
const TOP = 27;                                   // the cups' bottoms
const CUPS = [-17.6, -13.2, -8.8, -4.4, 4.4, 8.8, 13.2, 17.6];   // left → right; night 1 is the rightmost
const CANDLE_H = 10, CANDLE_Y = TOP + 0.6;
const SHAM = { y: TOP + 5, h: 11.2 };
const COLORS = ['#7fa6e8', '#f3efe6', '#e98aa8', '#f2c56a', '#a993e0', '#f3efe6', '#7fa6e8', '#e98aa8'];
const wick = (k) => (k < 0 ? V(0.06, SHAM.y + 0.6 + SHAM.h + 0.75, 0.02) : V(CUPS[k] + 0.06, CANDLE_Y + CANDLE_H + 0.75, 0.02));

function oakTex() {
  const c = mkc(1024, 256), g = c.getContext('2d'); g.fillStyle = '#9a6a3c'; g.fillRect(0, 0, 1024, 256);
  const r = rng(12);
  for (let i = 0; i < 160; i++) { const y0 = r() * 270 - 7, a = 2 + r() * 8, f = 0.003 + r() * 0.01, ph = r() * 6; g.strokeStyle = r() < 0.5 ? `rgba(70,40,18,${0.1 + r() * 0.25})` : `rgba(200,150,95,${0.08 + r() * 0.15})`; g.lineWidth = 0.6 + r() * 2.4; g.beginPath(); for (let x = 0; x <= 1024; x += 8) { const y = y0 + a * Math.sin(x * f + ph); if (x === 0) g.moveTo(x, y); else g.lineTo(x, y); } g.stroke(); }
  const t = tex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function plasterTex() {
  const c = mkc(256, 256), g = c.getContext('2d'); g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
  const r = rng(5); for (let i = 0; i < 5000; i++) { const v = 110 + r() * 40; g.fillStyle = `rgba(${v},${v},${v},0.3)`; g.fillRect(r() * 256, r() * 256, 1 + r() * 3, 1 + r() * 3); }
  const t = tex(c, false); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 6); return t;
}

function windowParts() {
  const g = new THREE.Group();
  const paint = phys({ color: '#efe5d3', roughness: 0.45, clearcoat: 0.25, clearcoatRoughness: 0.4, envMapIntensity: 0.6 });
  const oak = phys({ color: '#ffeedd', map: oakTex(), roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.35, envMapIntensity: 0.4 });
  const plaster = phys({ color: '#d6cbbb', roughness: 0.92, bumpMap: plasterTex(), bumpScale: 0.4, envMapIntensity: 0.4 });
  // sash: stiles, bottom rail, meeting rail (the panes are empty). One-over-one, no muntins: a centre muntin
  // crossing the rails read as a cross right above the shamash, so there is no vertical bar between the stiles.
  const Z = -13.5;
  g.add(box(5, 120, 4, paint, -31.5, 60, Z), box(5, 120, 4, paint, 31.5, 60, Z));
  g.add(box(68, 7, 4, paint, 0, 3.5, Z), box(68, 4.2, 4.6, paint, 0, 54, Z + 0.3));
  // reveals (the wall's depth round the window), plaster
  for (const s of [-1, 1]) { const w = mesh(new THREE.PlaneGeometry(26, 130), plaster); w.receiveShadow = false; w.rotation.y = -s * Math.PI / 2; g.add(at(w, s * 34, 62, -3)); }
  // the sill: oak, bullnose front, horns past the casing; an apron under it
  g.add(box(90, 3.2, 34, oak, 0, -1.6, 0, 1.2));
  g.add(box(80, 9, 1.6, paint, 0, -8.6, 15.4, 0.5));
  // the casing round the opening, on the wall face
  for (const s of [-1, 1]) g.add(box(7.5, 130, 1.8, paint, s * 37.8, 65, 10.4, 0.5));
  return g;
}

function menorahParts() {
  const g = new THREE.Group();
  const brass = phys({ color: '#d2a95c', metalness: 1, roughness: 0.2, envMapIntensity: 1.1 });
  // base: stepped dome
  const prof = [[0, 0], [9, 0], [9.2, 0.5], [8.6, 1.1], [6.6, 1.5], [5.4, 2.6], [3.2, 3.4], [2.2, 4.4], [1.4, 5.2], [1.3, 6], [0, 6]].map(([x, y]) => new THREE.Vector2(x, y));
  g.add(mesh(new THREE.LatheGeometry(prof, 96), brass));
  // stem with knops, up to the shamash cup
  g.add(at(mesh(new THREE.CylinderGeometry(0.85, 1.0, SHAM.y - 5.5, 40), brass), 0, (SHAM.y + 5.5) / 2, 0));
  for (const y of [7.4, 12.4, 18.2, 23.4]) { const k = mesh(new THREE.SphereGeometry(1.55, 40, 24), brass); k.scale.y = 0.7; g.add(at(k, 0, y, 0)); }
  // arms: nested half-circles from the stem up to the cups
  CUPS.filter((x) => x > 0).forEach((r) => {
    const pts = []; for (let k = 0; k <= 64; k++) { const a = Math.PI + Math.PI * (k / 64); pts.push(V(r * Math.cos(a), TOP + r * Math.sin(a), 0)); }
    g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 0.42, 14), brass));
    for (const s of [-1, 1]) { const ring = mesh(new THREE.TorusGeometry(0.62, 0.22, 10, 28), brass); ring.rotation.x = Math.PI / 2; g.add(at(ring, s * r, TOP - 0.3, 0)); }
  });
  // cups: tulips
  const cup = new THREE.LatheGeometry([[0, 0], [0.55, 0], [0.75, 0.5], [1.15, 1.2], [1.38, 1.85], [1.48, 2.05], [1.36, 2.12], [1.22, 1.95], [0, 1.95]].map(([x, y]) => new THREE.Vector2(x, y)), 48);
  for (const x of CUPS) g.add(at(mesh(cup, brass), x, TOP - 0.2, 0));
  g.add(at(mesh(cup, brass), 0, SHAM.y - 0.2, 0));
  return { group: g, cup, brass };
}

function candle(k, lit) {
  // twisted wax with spiral grooves, a tapered top, a wick; lit = the top glows warm through the wax
  const isSham = k < 0, H = isSham ? SHAM.h : CANDLE_H, R = isSham ? 0.62 : 0.55;
  const geo = new THREE.CylinderGeometry(R, R, H, 48, 80, false), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), t = (y + H / 2) / H;
    let s = 1 + 0.085 * Math.cos(4 * a + t * H * 1.5);
    if (t > 0.97) s *= 1 - (t - 0.97) * 10;   // the rounded shoulder
    p.setX(i, x * s); p.setZ(i, z * s);
  }
  geo.computeVertexNormals();
  const glow = (() => { const c = mkc(8, 256), q = c.getContext('2d'), gr = q.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#ffb066'); gr.addColorStop(0.1, '#8a4a16'); gr.addColorStop(0.28, '#000'); gr.addColorStop(1, '#000'); q.fillStyle = gr; q.fillRect(0, 0, 8, 256); return tex(c); })();
  const uv = geo.attributes.uv; for (let i = 0; i < p.count; i++) uv.setY(i, 1 - (p.getY(i) + H / 2) / H);
  const col = isSham ? '#f6f0e2' : COLORS[k];
  const wax = phys({ color: col, roughness: 0.5, sheen: 0.4, sheenColor: new THREE.Color('#ffffff'), envMapIntensity: 0.5, emissive: '#ffffff', emissiveMap: glow, emissiveIntensity: lit ? 1.1 : 0 });
  const g = new THREE.Group();
  g.add(at(mesh(geo, wax), 0, H / 2, 0));
  const w = new THREE.CatmullRomCurve3([V(0, H - 0.3, 0), V(0.02, H + 0.35, 0), V(0.06, H + 0.75, 0.02)]);
  g.add(mesh(new THREE.TubeGeometry(w, 12, 0.05, 6), phys({ color: lit ? '#1a1210' : '#e8e0cc', roughness: 0.9 })));
  if (lit) g.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff8a3a').multiplyScalar(1.5) })), 0.06, H + 0.77, 0.02));
  g.position.set(isSham ? 0 : CUPS[k], isSham ? SHAM.y + 0.6 : CANDLE_Y, 0);
  return g;
}

/* ------------------------------------------------------------------ camera + lights */
const ASPECT = 1.05, OUT_H = +(new URLSearchParams(location.search).get('h') || 1200);
function camera() {
  const cam = new THREE.PerspectiveCamera(31, ASPECT, 1, 1000);
  cam.position.set(0, 34, 150); cam.lookAt(0, 26, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  return cam;
}
const flameLight = (pos, k) => {
  const L = new THREE.PointLight('#ffb064', k, 0, 2); L.position.copy(pos).add(V(0, 1.0, 0.4));
  L.castShadow = true; L.shadow.mapSize.set(1024, 1024); L.shadow.radius = 5; L.shadow.bias = -0.004; L.shadow.normalBias = 0.06; L.shadow.camera.near = 0.5; L.shadow.camera.far = 300;
  return L;
};

window.shoot = async (name) => {
  const scene = new THREE.Scene(); scene.environment = nightEnv; scene.environmentIntensity = 0.85;
  scene.add(new THREE.HemisphereLight('#a3a2bc', '#3a2c2a', 0.7));
  const fill = new THREE.DirectionalLight('#ffd8b0', 0.55); fill.position.set(40, 60, 130); scene.add(fill);
  const moon = new THREE.DirectionalLight('#c2ccff', 0.22); moon.position.set(-25, 70, -120); moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048); Object.assign(moon.shadow.camera, { left: -60, right: 60, top: 80, bottom: -20, near: 10, far: 400 }); moon.shadow.radius = 4; moon.shadow.bias = -0.0008;
  scene.add(moon);
  const cam = camera(), W = Math.round(OUT_H * ASPECT), H = OUT_H;
  const isBase = name === 'base' || name.startsWith('light-');
  const litK = name.startsWith('light-') ? +name.slice(6) : null;
  const shamLight = flameLight(wick(-1), 480); shamLight.castShadow = isBase; scene.add(shamLight);
  if (isBase) {
    scene.add(windowParts());
    const m = menorahParts(); scene.add(m.group);
    for (let k = 0; k < 8; k++) scene.add(candle(k, k === litK));
    if (litK !== null) scene.add(flameLight(wick(litK), 1300));
  } else if (name === 'shamash') {
    scene.add(candle(-1, true));
    // what it stands in front of, as shadow catchers only (so it reads lit like the rest)
  } else if (name === 'shamash-front') {
    const m = menorahParts(); const c = mesh(m.cup, m.brass.clone()); c.material.clippingPlanes = [new THREE.Plane(V(0, 0, 1), -0.05)];
    scene.add(at(c, 0, SHAM.y - 0.2, 0));
  }
  renderer.setSize(W, H, false);
  const px = (p) => { const q = p.clone().project(cam); return [+((q.x * 0.5 + 0.5) * W).toFixed(1), +((0.5 - q.y * 0.5) * H).toFixed(1)]; };
  const snap = (bg) => { scene.background = new THREE.Color(bg); renderer.render(scene, cam); return renderer.domElement.toDataURL('image/png'); };
  const objB = snap('#000000'), objW = litK !== null ? objB : snap('#ffffff');
  const points = {
    wicks: CUPS.map((_, k) => px(wick(k))), shamWick: px(wick(-1)),
    candleTop: CUPS.map((x) => px(V(x, CANDLE_Y + CANDLE_H, 0))), candleBase: CUPS.map((x) => px(V(x, TOP + 2, 0))),
    shamBase: px(V(0, SHAM.y + 2, 0)), shamFoot: px(V(0, SHAM.y + 0.6, 0)),
    glass: [px(V(-29, 7, -14)), px(V(29, 7, -14)), px(V(29, 52, -14)), px(V(-29, 52, -14))],
    sill: px(V(0, 0, 17)), cupsY: px(V(0, TOP, 0)),
  };
  return { objW, objB, meta: { name, W, H, points } };
};
window.ready = true;
