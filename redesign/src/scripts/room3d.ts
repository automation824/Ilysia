/**
 * The inside of the house, in real 3D (three.js, sharing the scene's WebGL2 context).
 * A timber-framed cottage room: plaster walls with oak framing and wainscot, beamed ceiling,
 * plank floor with a round rug, stone fireplace with a living fire and a menorah on the mantel,
 * candle chandelier, windows to the night, and her 12 photos in gilded frames under picture lamps.
 * Furnished with modelled pieces in physically based materials: wingback armchairs, a turned coffee
 * table with roses, books and tea, an upright piano (88 keys, music, sconces), a vintage microphone,
 * a sideboard with a turning record, a bookcase, lamps that light their corners, fig trees, a fire
 * screen, velvet curtains. Everything under a photo stays below its frame; the walk stays clear.
 * The camera walks from photo to photo.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { LOOK, lookCurve } from './look';
import { roomObjects } from '../data/roomObjects';

type Frame = { caption: string; aspect: number; uv: number[] };
type Boxes = { rects: { i: number; r: number[] }[]; piano: number[] | null; objs: { i: number; r: number[] }[] };
export type Room = {
  render(renderer: THREE.WebGLRenderer): void;
  setSize(w: number, h: number): void;
  update(t: number, walk: number, mx: number, my: number, level: number): void;
  focus(): number;
  /** which photo is under a screen point (0..1, y down), or -1 */
  pick(x: number, y: number): number;
  /** screen rectangles (0..1, y down) of the photos in view, for the recorded tour */
  photoRects(): { i: number; r: number[] }[];
  /** for the recorded tour: a cylindrical panorama around the current camera (pixel = fc per radian
   *  across, fc · tan(elevation) up), with the photos' boxes in it (0..1) */
  panorama(renderer: THREE.WebGLRenderer, pw: number, ph: number, fc: number, full?: boolean): { canvas: HTMLCanvasElement } & Boxes;
  /** the photos' and the piano's boxes in the panorama around the current camera (no rendering) */
  panoRects(pw: number, ph: number, fc: number, full?: boolean): Boxes;
  /** free turn from dragging (radians; yaw + = to the right, pitch + = up), on top of the pointer look */
  setTurn(yaw: number, pitch: number): void;
  /** a closer look at one of the room's things (index into data/roomObjects): 0 = walking, 1 = there; orbit / tilt −1…1 */
  setFocus(i: number, a: number, orbit: number, tilt: number): void;
  /** which of the room's things is under a screen point (in front of the photos), or −1 */
  objectHit(x: number, y: number): number;
  /** sit down at the piano: 0 = walking, 1 = at the keys (eased inside) */
  setPiano(a: number): void;
  /** is the piano under a screen point (0..1, y down), in front of any photo? */
  pianoHit(x: number, y: number): boolean;
  /** screen corners (0..1, y down; TL, TR, BR, BL) of the songbook spread and of the keyboard top
   *  (left edge = the lowest key, top edge = the far side), for laying the live pages and keys over them */
  pianoQuads(): { sheet: number[][]; keys: number[][] };
  /** the song shown in the songbook (index into the songs) */
  setSong(i: number): void;
  /** 4× multisampled edges (a GPU: yes; software rendering: no) */
  setAA(on: boolean): void;
  dispose(): void;
};


/* ------------------------------------------------------------------ deterministic random */
function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* ------------------------------------------------------------------ procedural textures */
function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D, r: () => number) => void, repeat?: [number, number], seed = 7) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!, rng(seed));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
const plasterTex = () => tex(512, 512, (g, r) => {
  g.fillStyle = '#f1e3cd'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 40; i++) { const x = r() * 512, y = r() * 512, s = 40 + r() * 120; const gr = g.createRadialGradient(x, y, 0, x, y, s); gr.addColorStop(0, `rgba(${r() < 0.5 ? '255,250,240' : '214,190,160'},0.18)`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - s, y - s, s * 2, s * 2); }
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '120,90,60' : '255,255,255'},${0.03 + r() * 0.05})`; g.fillRect(r() * 512, r() * 512, 1.5, 1.5); }
}, [1, 1], 11);
const woodTex = (vertical: boolean, base = '#5b3720', contrast = 1) => tex(vertical ? 128 : 512, vertical ? 512 : 128, (g, r) => {
  const W = vertical ? 128 : 512, H = vertical ? 512 : 128;
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 70; i++) {
    g.strokeStyle = `rgba(${r() < 0.5 ? '30,15,6' : '140,95,60'},${((0.12 + r() * 0.22) * contrast).toFixed(3)})`; g.lineWidth = 0.6 + r() * 1.8;
    g.beginPath();
    const o = r() * (vertical ? W : H), amp = (1 + r() * 3) * (contrast < 1 ? 0.4 : 1), fr = 0.01 + r() * 0.02;
    for (let s = 0; s <= (vertical ? H : W); s += 8) { const d = o + Math.sin(s * fr + i) * amp; vertical ? g.lineTo(d, s) : g.lineTo(s, d); }
    g.stroke();
  }
}, [1, 1], vertical ? 3 : 5);
const floorTex = () => tex(1024, 1024, (g, r) => {
  const n = 16, pw = 1024 / n;
  for (let i = 0; i < n; i++) {
    let y = -r() * 400;
    while (y < 1024) {
      const len = 260 + r() * 420, l = 0.8 + r() * 0.35;
      g.fillStyle = `rgb(${Math.round(176 * l)},${Math.round(122 * l)},${Math.round(76 * l)})`;
      g.fillRect(i * pw, y, pw, len);
      for (let k = 0; k < 7; k++) { g.strokeStyle = `rgba(80,45,20,${0.12 + r() * 0.15})`; g.lineWidth = 1; g.beginPath(); const x = i * pw + r() * pw; g.moveTo(x, y); g.bezierCurveTo(x + r() * 6 - 3, y + len / 3, x + r() * 6 - 3, y + len * 0.66, x + r() * 4 - 2, y + len); g.stroke(); }
      g.fillStyle = 'rgba(40,20,8,0.55)'; g.fillRect(i * pw, y, pw, 2);
      y += len;
    }
    g.fillStyle = 'rgba(40,20,8,0.5)'; g.fillRect(i * pw, 0, 2, 1024);
  }
}, [2, 2.6], 21);
const panelTex = () => tex(512, 256, (g) => {
  g.fillStyle = '#7b4a2b'; g.fillRect(0, 0, 512, 256);
  const p = 34;
  g.fillStyle = '#8a5734'; g.fillRect(p, p, 512 - 2 * p, 256 - 2 * p);
  g.strokeStyle = 'rgba(255,220,180,0.25)'; g.lineWidth = 4; g.strokeRect(p + 2, p + 2, 512 - 2 * p - 4, 256 - 2 * p - 4);
  g.strokeStyle = 'rgba(30,12,4,0.45)'; g.lineWidth = 6; g.beginPath(); g.moveTo(512 - p, p); g.lineTo(512 - p, 256 - p); g.lineTo(p, 256 - p); g.stroke();
  g.fillStyle = 'rgba(30,12,4,0.5)'; g.fillRect(0, 0, 3, 256);
}, [1, 1], 31);
const stoneTex = () => tex(512, 512, (g, r) => {
  g.fillStyle = '#9c8a74'; g.fillRect(0, 0, 512, 512);
  let y = 0;
  while (y < 512) {
    const h = 44 + r() * 30; let x = -r() * 60;
    while (x < 512) {
      const w = 60 + r() * 70, l = 0.75 + r() * 0.35, warm = r() * 18;
      g.fillStyle = `rgb(${Math.round(196 * l + warm)},${Math.round(178 * l + warm * 0.5)},${Math.round(150 * l)})`;
      g.beginPath(); g.roundRect(x + 3, y + 3, w - 6, h - 6, 10); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x + 6, y + 5, w - 14, 4);
      g.fillStyle = 'rgba(40,25,10,0.18)'; g.fillRect(x + 6, y + h - 9, w - 12, 4);
      x += w;
    }
    y += h;
  }
}, [1, 1], 41);
const rugTex = () => tex(1024, 1024, (g) => {
  const c = 512;
  const ring = (r0: number, col: string) => { g.fillStyle = col; g.beginPath(); g.arc(c, c, r0, 0, Math.PI * 2); g.fill(); };
  ring(512, '#e7c06c'); ring(490, '#b9466f'); ring(400, '#f3e4cf'); ring(382, '#5a3d6e'); ring(250, '#b9466f'); ring(232, '#e7c06c'); ring(214, '#f3e4cf'); ring(120, '#5a3d6e');
  g.save(); g.translate(c, c);
  for (let i = 0; i < 24; i++) { g.rotate(Math.PI / 12); g.fillStyle = '#e88aa8'; g.beginPath(); g.ellipse(0, 316, 18, 52, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#e7c06c'; g.beginPath(); g.arc(0, 440, 9, 0, Math.PI * 2); g.fill(); }
  for (let i = 0; i < 12; i++) { g.rotate(Math.PI / 6); g.fillStyle = '#f3e4cf'; g.beginPath(); g.ellipse(0, 170, 14, 40, 0, 0, Math.PI * 2); g.fill(); }
  g.restore();
}, undefined, 51);
const skyTex = () => tex(256, 512, (g, r) => {
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#1b1f5e'); gr.addColorStop(0.55, '#5b3f8c'); gr.addColorStop(0.85, '#d9819e'); gr.addColorStop(1, '#f2b37a');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(255,248,235,${0.4 + r() * 0.6})`; const s = r() < 0.15 ? 2.2 : 1.2; g.fillRect(r() * 256, r() * 300, s, s); }
  g.fillStyle = '#2b2a48'; g.beginPath(); g.moveTo(0, 470); for (let x = 0; x <= 256; x += 16) g.lineTo(x, 420 + Math.sin(x * 0.05) * 25 + r() * 12); g.lineTo(256, 512); g.lineTo(0, 512); g.fill();
}, undefined, 61);
const glowTex = () => tex(128, 128, (g) => {
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,236,200,1)'); gr.addColorStop(0.35, 'rgba(255,196,120,0.45)'); gr.addColorStop(1, 'rgba(255,170,90,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
});
const flameTex = () => tex(64, 128, (g) => {
  const gr = g.createRadialGradient(32, 104, 1, 32, 96, 70);
  gr.addColorStop(0, 'rgba(255,255,240,1)'); gr.addColorStop(0.18, 'rgba(255,228,140,0.95)'); gr.addColorStop(0.45, 'rgba(255,140,40,0.7)'); gr.addColorStop(1, 'rgba(230,60,10,0)');
  g.fillStyle = gr; g.beginPath(); g.moveTo(32, 2); g.bezierCurveTo(40, 30, 56, 62, 54, 96); g.bezierCurveTo(52, 118, 12, 118, 10, 96); g.bezierCurveTo(8, 62, 24, 30, 32, 2); g.fill();
});
const keysTex = () => tex(512, 64, (g) => {
  g.fillStyle = '#f7f2e8'; g.fillRect(0, 0, 512, 64);
  for (let i = 0; i <= 36; i++) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(i * (512 / 36), 0, 1, 64); }
  const pat = [1, 1, 0, 1, 1, 1, 0];
  for (let i = 0; i < 36; i++) if (pat[i % 7]) { g.fillStyle = '#1c1714'; g.fillRect(i * (512 / 36) + 9, 0, 9, 38); }
});

/* textures for the furnishings (all drawn here) */
const fabricTex = () => tex(256, 256, (g, r) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) { g.fillStyle = `rgba(0,0,0,${(0.035 + r() * 0.035).toFixed(3)})`; g.fillRect(0, y, 256, 1); }
  for (let x = 0; x < 256; x += 2) { g.fillStyle = `rgba(0,0,0,${(0.03 + r() * 0.03).toFixed(3)})`; g.fillRect(x, 0, 1, 256); }
  for (let i = 0; i < 1800; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${(0.04 + r() * 0.06).toFixed(3)})`; g.fillRect(r() * 256, r() * 256, 2, 1); }
}, [3, 3], 21);
const leafTex = () => tex(128, 192, (g) => {
  g.clearRect(0, 0, 128, 192);
  const grd = g.createLinearGradient(0, 0, 128, 0);
  grd.addColorStop(0, '#2c5527'); grd.addColorStop(0.5, '#5f9147'); grd.addColorStop(1, '#2c5527');
  g.fillStyle = grd;
  g.beginPath(); g.moveTo(64, 188); g.bezierCurveTo(-18, 124, 8, 34, 64, 4); g.bezierCurveTo(120, 34, 146, 124, 64, 188); g.fill();
  g.strokeStyle = 'rgba(214,238,176,0.55)'; g.lineWidth = 2.6;
  g.beginPath(); g.moveTo(64, 186); g.lineTo(64, 10); g.stroke();
  g.lineWidth = 1.2;
  for (let i = 0; i < 7; i++) { const y = 164 - i * 21; g.beginPath(); g.moveTo(64, y); g.quadraticCurveTo(42, y - 14, 22, y - 24); g.moveTo(64, y); g.quadraticCurveTo(86, y - 14, 106, y - 24); g.stroke(); }
});
const barkTex = () => tex(256, 128, (g, r) => {
  g.fillStyle = '#4a3020'; g.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '18,10,5' : '128,96,64'},${(0.2 + r() * 0.35).toFixed(2)})`; g.fillRect(r() * 256, 0, 1 + r() * 3, 128); }
}, [1, 1], 31);
// sheet music: staves with notes scattered at random (not a real score)
const sheetTex = () => tex(256, 192, (g, r) => {
  g.fillStyle = '#f6f0e2'; g.fillRect(0, 0, 256, 192);
  g.strokeStyle = 'rgba(40,30,30,0.55)'; g.lineWidth = 1;
  for (let st = 0; st < 5; st++) {
    const y0 = 22 + st * 34;
    for (let l = 0; l < 5; l++) { g.beginPath(); g.moveTo(14, y0 + l * 4); g.lineTo(242, y0 + l * 4); g.stroke(); }
    for (let n = 0; n < 14; n++) { const x = 26 + n * 16 + r() * 4, y = y0 + Math.floor(r() * 9) * 2; g.fillStyle = 'rgba(30,22,22,0.75)'; g.beginPath(); g.ellipse(x, y, 2.6, 2, -0.4, 0, 6.28); g.fill(); g.fillRect(x + 2, y - 11, 0.9, 11); }
  }
}, [1, 1], 41);
const labelTex = () => tex(256, 256, (g) => {
  const c = 128;
  g.fillStyle = '#0d0b10'; g.fillRect(0, 0, 256, 256);
  const rg = g.createRadialGradient(c, c, 10, c, c, 120); rg.addColorStop(0, '#c44a74'); rg.addColorStop(1, '#8f2f55');
  g.fillStyle = rg; g.beginPath(); g.arc(c, c, 118, 0, 6.28); g.fill();
  g.strokeStyle = 'rgba(246,211,140,0.6)'; g.lineWidth = 2; g.beginPath(); g.arc(c, c, 100, 0, 6.28); g.stroke();
  g.fillStyle = '#f6d38c'; g.textAlign = 'center';
  g.font = 'italic 42px Georgia, "Times New Roman", serif'; g.fillText('Blessed', c, 104);
  g.font = '15px Georgia, "Times New Roman", serif'; g.fillText('ILYSIA PIERCE', c, 178);
  g.fillStyle = '#0d0b10'; g.beginPath(); g.arc(c, c, 6, 0, 6.28); g.fill();
});
// a record seen from above: fine grooves, a few wider gaps between tracks, the run-out near the label
const vinylTex = () => tex(512, 512, (g, r) => {
  const c = 256;
  g.fillStyle = '#060508'; g.fillRect(0, 0, 512, 512);
  for (let rad = 250; rad > 96; rad -= 1.5) { g.strokeStyle = `rgba(255,255,255,${(0.015 + r() * 0.035).toFixed(3)})`; g.lineWidth = 0.7; g.beginPath(); g.arc(c, c, rad, 0, 6.2832); g.stroke(); }
  for (const rad of [212, 176, 141, 112]) { g.strokeStyle = 'rgba(0,0,0,0.9)'; g.lineWidth = 2.2; g.beginPath(); g.arc(c, c, rad, 0, 6.2832); g.stroke(); }
});
// the firebox lining: old bricks, sooted towards the top
const brickTex = () => tex(512, 512, (g, r) => {
  g.fillStyle = '#2a1712'; g.fillRect(0, 0, 512, 512);
  const bh = 32, bw = 96;
  for (let row = 0; row < 512 / bh; row++) {
    for (let x = row % 2 ? -bw / 2 : 0; x < 512; x += bw) {
      const l = 0.55 + r() * 0.4;
      g.fillStyle = `rgb(${Math.round(150 * l)},${Math.round(70 * l)},${Math.round(48 * l)})`;
      g.fillRect(x + 3, row * bh + 3, bw - 6, bh - 6);
      g.fillStyle = `rgba(0,0,0,${(0.1 + r() * 0.2).toFixed(2)})`; g.fillRect(x + 3, row * bh + bh - 9, bw - 6, 6);
    }
  }
  const soot = g.createLinearGradient(0, 0, 0, 512); soot.addColorStop(0, 'rgba(8,4,2,0.92)'); soot.addColorStop(0.6, 'rgba(8,4,2,0.45)'); soot.addColorStop(1, 'rgba(8,4,2,0.1)');
  g.fillStyle = soot; g.fillRect(0, 0, 512, 512);
}, [2, 2], 61);
// glowing coals under the logs
const emberTex = () => tex(256, 128, (g, r) => {
  g.clearRect(0, 0, 256, 128);
  for (let i = 0; i < 220; i++) {
    const x = r() * 256, y = 20 + r() * 88, s = 4 + r() * 12;
    const gr = g.createRadialGradient(x, y, 0, x, y, s);
    gr.addColorStop(0, `rgba(255,${Math.round(150 + r() * 90)},60,${(0.5 + r() * 0.5).toFixed(2)})`); gr.addColorStop(1, 'rgba(120,20,0,0)');
    g.fillStyle = gr; g.fillRect(x - s, y - s, s * 2, s * 2);
  }
  const fade = g.createRadialGradient(128, 64, 10, 128, 64, 128); fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = fade; g.fillRect(0, 0, 256, 128); g.globalCompositeOperation = 'source-over';
}, undefined, 71);
// a sawn log end: rings, cracks, a charred rim
const endGrainTex = () => tex(128, 128, (g, r) => {
  g.fillStyle = '#c9a074'; g.fillRect(0, 0, 128, 128);
  for (let k = 60; k > 2; k -= 3 + r() * 3) { g.strokeStyle = `rgba(110,70,40,${(0.25 + r() * 0.3).toFixed(2)})`; g.lineWidth = 1 + r(); g.beginPath(); g.arc(64 + r() * 2, 64 + r() * 2, k, 0, 6.283); g.stroke(); }
  g.strokeStyle = 'rgba(60,35,20,0.6)'; g.lineWidth = 1.2; for (let i = 0; i < 4; i++) { const a = r() * 6.283; g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.cos(a) * 50, 64 + Math.sin(a) * 50); g.stroke(); }
  g.strokeStyle = '#2a170c'; g.lineWidth = 8; g.beginPath(); g.arc(64, 64, 60, 0, 6.283); g.stroke();
}, undefined, 81);
// book spines: cloth with gilt bands and a title label (no words: too small to read)
const spineTex = (cloth: string, seed: number) => tex(64, 256, (g, r) => {
  g.fillStyle = cloth; g.fillRect(0, 0, 64, 256);
  for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(0,0,0,${(0.03 + r() * 0.05).toFixed(3)})`; g.fillRect(r() * 64, r() * 256, 2, 1); }
  g.fillStyle = '#d9b25a';
  for (const y of [18, 26, 226, 234]) g.fillRect(0, y, 64, 3);
  g.fillRect(10, 70, 44, 2); g.fillRect(10, 110, 44, 2);
  g.fillStyle = 'rgba(217,178,90,0.55)'; for (let i = 0; i < 5; i++) g.fillRect(16, 80 + i * 6, 32, 2);
}, undefined, seed);
const shadowTex = () => tex(128, 128, (g) => {
  const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  rg.addColorStop(0, 'rgba(0,0,0,0.8)'); rg.addColorStop(0.5, 'rgba(0,0,0,0.38)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
});
const meshTex = () => tex(128, 128, (g) => {
  g.clearRect(0, 0, 128, 128); g.strokeStyle = 'rgba(28,20,12,0.92)'; g.lineWidth = 1.2;
  for (let i = 0; i <= 128; i += 5) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke(); }
}, [5, 3]);
const grilleTex = () => tex(64, 64, (g) => { g.fillStyle = '#dadadf'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#26262c'; for (let y = 3; y < 64; y += 6) g.fillRect(0, y, 64, 3); });
const basketTex = () => tex(128, 64, (g) => {
  g.fillStyle = '#a27c4a'; g.fillRect(0, 0, 128, 64); g.strokeStyle = 'rgba(60,40,20,0.65)'; g.lineWidth = 1.5;
  for (let y = 0; y < 64; y += 8) for (let x = (y / 8) % 2 ? 0 : 8; x < 128; x += 16) g.strokeRect(x, y, 14, 7);
}, [3, 1]);

/* the songbook on the piano: her album, a song per spread — left page the song, right page music
   (decorative staves with notes at random, seeded by the song: not a real score) */
function drawSongbook(g: CanvasRenderingContext2D, song: { title: string; credit: string } | undefined, i: number, n: number) {
  const W = 1024, H = 676, P = W / 2;
  const paper = g.createLinearGradient(0, 0, W, 0);
  paper.addColorStop(0, '#efe4cc'); paper.addColorStop(0.47, '#f8f1e1'); paper.addColorStop(0.5, '#d9ccb0'); paper.addColorStop(0.53, '#f8f1e1'); paper.addColorStop(1, '#efe4cc');
  g.fillStyle = paper; g.fillRect(0, 0, W, H);
  g.textAlign = 'center'; g.fillStyle = '#8f2f55';
  g.font = '700 19px Georgia, "Times New Roman", serif'; g.fillText('B L E S S E D  ·  I L Y S I A   P I E R C E', P / 2, 64);
  g.fillStyle = '#b08a3e'; g.fillRect(P / 2 - 40, 92, 80, 2);
  g.fillStyle = '#6b5a48'; g.font = 'italic 30px Georgia, serif'; g.fillText(`No. ${i + 1} of ${n}`, P / 2, 130);
  g.fillStyle = '#2a1d2a';
  const title = song?.title ?? 'Blessed';
  const words = title.split(' '); const lines: string[] = []; let cur = '';
  g.font = 'italic 70px Georgia, serif';
  for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (g.measureText(t).width > P - 90 && cur) { lines.push(cur); cur = w; } else cur = t; }
  lines.push(cur);
  lines.forEach((l, k) => g.fillText(l, P / 2, 240 + k * 72 - (lines.length - 1) * 24));
  if (song?.credit) { g.fillStyle = '#6b5a48'; g.font = '26px Georgia, serif'; g.fillText(`Written by ${song.credit}`, P / 2, 250 + lines.length * 72, P - 50); }
  g.fillStyle = '#8b7a66'; g.font = '16px Georgia, serif'; g.fillText(String(i * 2 + 1), P / 2, H - 40); g.fillText(String(i * 2 + 2), P + P / 2, H - 40);
  const r = rng(101 + i * 17);
  g.strokeStyle = 'rgba(40,30,30,0.6)'; g.lineWidth = 1.2;
  g.fillStyle = '#2a1d2a'; g.font = 'italic 24px Georgia, serif'; g.fillText(title, P + P / 2, 70, P - 80);
  for (let st = 0; st < 6; st++) {
    const y0 = 120 + st * 82;
    for (let l = 0; l < 5; l++) { g.beginPath(); g.moveTo(P + 40, y0 + l * 9); g.lineTo(W - 40, y0 + l * 9); g.stroke(); }
    for (let nn = 0; nn < 12; nn++) {
      const x = P + 70 + nn * 34 + r() * 6, y = y0 + Math.floor(r() * 9) * 4.5;
      g.fillStyle = 'rgba(30,22,22,0.85)'; g.beginPath(); g.ellipse(x, y, 5.2, 3.8, -0.4, 0, 6.28); g.fill(); g.fillRect(x + 4.2, y - 24, 1.6, 24);
    }
  }
}

/* ------------------------------------------------------------------ geometry helpers */
const box = (w: number, h: number, d: number, x: number, y: number, z: number, ry = 0, rz = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
};
const plane = (w: number, h: number, x: number, y: number, z: number, ry = 0, rx = 0) => {
  const g = new THREE.PlaneGeometry(w, h);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
};
const cyl = (rt: number, rb: number, h: number, x: number, y: number, z: number, seg = 14) => { const g = new THREE.CylinderGeometry(rt, rb, h, seg); g.translate(x, y, z); return g; };
const lathe = (pts: number[][], x: number, y: number, z: number, seg = 24) => {
  const g = new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg);
  g.translate(x, y, z);
  return g;
};
const rbox = (w: number, h: number, d: number, rad: number, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) => {
  const g = new RoundedBoxGeometry(w, h, d, 3, Math.min(rad, w / 2.05, h / 2.05, d / 2.05));
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
};
/** a thin cylinder from a to b */
const rod = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1 = r0, seg = 8) => {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
};
const merge = (list: THREE.BufferGeometry[]) => {
  const norm = list.map((g) => (g.index ? g.toNonIndexed() : g));
  norm.forEach((g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); });
  return mergeGeometries(norm, false)!;
};

/* ------------------------------------------------------------------ the room */
export function buildRoom(atlasImg: HTMLImageElement, frames: Frame[], outsideImg?: HTMLImageElement, songs: { title: string; credit: string }[] = []): Room {
  const W = 8, D = 10.4, H = 3.5, X0 = -W / 2, X1 = W / 2, ZB = -D;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#2a1d17');
  scene.fog = new THREE.Fog('#4a3628', 13, 30);
  const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.05, 60);
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);

  // materials: matte textured Lambert for plaster and the rug; physically based where light should catch —
  // gilt, brass, waxed wood, stone, the iron of the fire (all lit by the room's lights + a soft environment)
  const pbr = (o: THREE.MeshStandardMaterialParameters) => keep(new THREE.MeshStandardMaterial({ envMapIntensity: 0.35, ...o }));
  const mPlaster = keep(new THREE.MeshLambertMaterial({ map: keep(plasterTex()) }));
  const mBeam = pbr({ map: keep(woodTex(false)), roughness: 0.8 });
  const mPost = pbr({ map: keep(woodTex(true)), roughness: 0.8 });
  const mFloor = pbr({ map: keep(floorTex()), roughness: 0.48, envMapIntensity: 0.45 });
  const mStone = pbr({ map: keep(stoneTex()), roughness: 0.92 });
  const mRug = keep(new THREE.MeshLambertMaterial({ map: keep(rugTex()) }));
  const mGold = pbr({ color: '#d8a94c', metalness: 0.88, roughness: 0.3, envMapIntensity: 1.15 });
  const mBrass = pbr({ color: '#c9a045', metalness: 1, roughness: 0.28, envMapIntensity: 1.1 });
  const mBulb = keep(new THREE.MeshBasicMaterial({ color: '#ffe6b0', toneMapped: false }));
  const mMat = keep(new THREE.MeshBasicMaterial({ color: '#f7f0e3' }));
  const mWood = pbr({ color: '#a8754e', map: mBeam.map, roughness: 0.6 });
  const mPeg = pbr({ color: '#3a2416', roughness: 0.7 });
  const mWoodPanel = pbr({ map: keep(woodTex(true, '#8a5734', 0.45)), roughness: 0.55 });
  const mWoodBack = pbr({ map: keep(woodTex(true, '#6e4126', 0.45)), roughness: 0.7 });
  const mMantel = pbr({ map: keep(woodTex(false, '#5a3520')), roughness: 0.42 });
  const mBrick = pbr({ map: keep(brickTex()), roughness: 0.95, envMapIntensity: 0.1 });
  const mIronF = pbr({ color: '#1d1b1e', metalness: 0.7, roughness: 0.5, envMapIntensity: 0.7 });
  const mBarkF = pbr({ map: keep(barkTex()), roughness: 0.95 });
  const mEnd = pbr({ map: keep(endGrainTex()), roughness: 0.9 });
  const mEmber = keep(new THREE.MeshBasicMaterial({ map: keep(emberTex()), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  const mCream = pbr({ color: '#f3e8d6', roughness: 0.5, emissive: '#3a2410', emissiveIntensity: 0.2 });
  const mCrystal = pbr({ color: '#f4fbff', roughness: 0.02, transparent: true, opacity: 0.55, envMapIntensity: 2.2 });
  const mSky = keep(new THREE.MeshBasicMaterial({ map: keep(skyTex()) }));
  const glow = keep(glowTex()), flame = keep(flameTex());
  const mGlow = keep(new THREE.MeshBasicMaterial({ map: glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  const mFlame = keep(new THREE.MeshBasicMaterial({ map: flame, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material) => { const m = new THREE.Mesh(geo, mat); scene.add(m); keep(geo); return m; };
  // for things that scale / turn in place: centred geometry, real position
  const addAt = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, order = 3) => { const m = add(geo, mat); m.position.set(x, y, z); m.renderOrder = order; return m; };

  /* ---------------- shell: floor, ceiling, walls (front wall has the doorway + two windows) */
  { const g = new THREE.PlaneGeometry(W, D); g.rotateX(-Math.PI / 2); g.translate(0, 0, ZB / 2); add(g, mFloor); }
  { const g = new THREE.PlaneGeometry(W, D); g.rotateX(Math.PI / 2); g.translate(0, H, ZB / 2); add(g, mPlaster); }
  const wallUV = (g: THREE.BufferGeometry, w: number, h: number) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 2.2, uv.getY(i) * h / 2.2); };
  const walls: THREE.BufferGeometry[] = [];
  const wall = (w: number, h: number, x: number, y: number, z: number, ry: number) => { const g = plane(w, h, x, y, z, ry); wallUV(g, w, h); walls.push(g); };
  wall(D, H, X0, H / 2, ZB / 2, Math.PI / 2);   // left
  wall(D, H, X1, H / 2, ZB / 2, -Math.PI / 2);  // right
  wall(W, H, 0, H / 2, ZB, 0);                  // back
  // front wall (facing -z) with doorway x∈[-.6,.6] y<2.3 and windows at x=±2.5, y∈[1.15,2.45]
  const fw = (x0: number, x1: number, y0: number, y1: number) => wall(x1 - x0, y1 - y0, (x0 + x1) / 2, (y0 + y1) / 2, 0, Math.PI);
  fw(X0, -3.15, 0, H); fw(-1.85, -0.6, 0, H); fw(0.6, 1.85, 0, H); fw(3.15, X1, 0, H);
  fw(-0.6, 0.6, 2.3, H); fw(-3.15, -1.85, 0, 1.15); fw(-3.15, -1.85, 2.45, H); fw(1.85, 3.15, 0, 1.15); fw(1.85, 3.15, 2.45, H);
  add(merge(walls), mPlaster);

  // wainscot: boarded backing, raised-and-fielded panels in each bay between the posts, a moulded chair rail with a
  // bead under it, and a skirting board with a top bead. Built per wall in wall space (x along, y up, z out).
  const PZ = [-0.15, -1.125, -2.875, -4.625, -6.375, -8.125, -9.875, ZB + 0.12];
  const wsBack: THREE.BufferGeometry[] = [], wsPanel: THREE.BufferGeometry[] = [], wsTrim: THREE.BufferGeometry[] = [];
  const along = (len: number, r0: number, x: number, y: number, z: number) => { const g = new THREE.CylinderGeometry(r0, r0, len, 8); g.rotateZ(Math.PI / 2); g.translate(x, y, z); return g; };
  const wainscot = (ry: number, ox: number, oz: number, a: number, b: number, bays: number[][]) => {
    const put = (list: THREE.BufferGeometry[], g: THREE.BufferGeometry) => { g.rotateY(ry); g.translate(ox, 0, oz); list.push(g); };
    const len = b - a, mid = (a + b) / 2;
    put(wsBack, box(len, 0.95, 0.012, mid, 0.475, 0.006));
    put(wsTrim, rbox(len, 0.055, 0.05, 0.018, mid, 0.97, 0.025)); put(wsTrim, along(len, 0.009, mid, 0.935, 0.016));
    put(wsTrim, rbox(len, 0.15, 0.024, 0.006, mid, 0.075, 0.024)); put(wsTrim, along(len, 0.007, mid, 0.152, 0.03));
    for (const [x0, x1] of bays) {
      const L = x1 - x0; if (L < 0.35) continue;
      const n = Math.max(1, Math.round(L / 0.85)), gap = 0.07, pw = (L - gap * (n + 1)) / n;
      for (let k = 0; k < n; k++) {
        const cx = x0 + gap + pw / 2 + k * (pw + gap);
        put(wsPanel, rbox(pw, 0.56, 0.022, 0.006, cx, 0.53, 0.023));
        put(wsPanel, rbox(pw - 0.09, 0.47, 0.03, 0.012, cx, 0.53, 0.026));
      }
    }
  };
  const bayL: number[][] = [], bayR: number[][] = [];
  for (let i = 0; i < PZ.length - 1; i++) { bayL.push([-PZ[i] + 0.11, -PZ[i + 1] - 0.11]); bayR.push([PZ[i + 1] + 0.11, PZ[i] - 0.11]); }
  wainscot(Math.PI / 2, X0, 0, 0, D, bayL);
  wainscot(-Math.PI / 2, X1, 0, -D, 0, bayR);
  wainscot(0, 0, ZB, X0, X1, [[X0 + 0.23, -1.71], [1.71, X1 - 0.23]]);
  add(merge(wsBack), mWoodBack); add(merge(wsPanel), mWoodPanel); add(merge(wsTrim), mWood);

  /* ---------------- timber framing: posts, top plate, braces, ceiling beams — edges eased, oak pegs at the joints */
  const timber: THREE.BufferGeometry[] = [];
  const posts: THREE.BufferGeometry[] = [];
  const pegs: THREE.BufferGeometry[] = [];
  const peg = (x: number, y: number, z: number, axis: 'x' | 'z') => { const g = new THREE.CylinderGeometry(0.014, 0.014, 0.012, 10); g.rotateZ(axis === 'x' ? Math.PI / 2 : 0); if (axis === 'z') g.rotateX(Math.PI / 2); g.translate(x, y, z); pegs.push(g); };
  for (const z of PZ) {
    posts.push(rbox(0.14, H, 0.22, 0.016, X0 + 0.07, H / 2, z), rbox(0.14, H, 0.22, 0.016, X1 - 0.07, H / 2, z));
    for (const y of [H - 0.14, 2.6]) { peg(X0 + 0.142, y, z - 0.05, 'x'); peg(X0 + 0.142, y, z + 0.05, 'x'); peg(X1 - 0.142, y, z - 0.05, 'x'); peg(X1 - 0.142, y, z + 0.05, 'x'); }
  }
  for (const x of [X0 + 0.12, -1.6, 1.6, X1 - 0.12]) { posts.push(rbox(0.22, H, 0.14, 0.016, x, H / 2, ZB + 0.07)); peg(x - 0.05, H - 0.14, ZB + 0.142, 'z'); peg(x + 0.05, H - 0.14, ZB + 0.142, 'z'); }
  for (const x of [-3.15, -1.85, -0.6, 0.6, 1.85, 3.15]) { posts.push(rbox(0.2, H, 0.14, 0.016, x, H / 2, -0.07)); peg(x, H - 0.14, -0.142, 'z'); }
  timber.push(rbox(0.16, 0.24, D, 0.016, X0 + 0.08, H - 0.12, ZB / 2), rbox(0.16, 0.24, D, 0.016, X1 - 0.08, H - 0.12, ZB / 2), rbox(W, 0.24, 0.16, 0.016, 0, H - 0.12, ZB + 0.08), rbox(W, 0.24, 0.16, 0.016, 0, H - 0.12, -0.08));
  // braces above the pictures (chevrons in each bay)
  for (let i = 0; i < PZ.length - 1; i++) {
    const za = PZ[i], zb = PZ[i + 1], mid = (za + zb) / 2, span = Math.abs(zb - za) / 2 - 0.12;
    if (span < 0.3) continue;
    for (const [x, s] of [[X0 + 0.05, 1], [X1 - 0.05, -1]] as const) {
      const len = Math.hypot(span, 0.85);
      const a = Math.atan2(0.85, span);
      const g1 = new THREE.BoxGeometry(0.1, 0.12, len); g1.rotateX(a * s); g1.translate(x, 2.88, mid + (span / 2) * -1); timber.push(g1);
      const g2 = new THREE.BoxGeometry(0.1, 0.12, len); g2.rotateX(-a * s); g2.translate(x, 2.88, mid + span / 2); timber.push(g2);
    }
  }
  for (let z = -0.8; z > ZB; z -= 1.3) { timber.push(rbox(W, 0.22, 0.2, 0.018, 0, H - 0.11, z)); peg(X0 + 0.2, H - 0.11, z, 'z'); peg(X1 - 0.2, H - 0.11, z, 'z'); }
  timber.push(rbox(0.26, 0.26, D, 0.02, 0, H - 0.13, ZB / 2));
  add(merge(timber), mBeam);
  add(merge(posts), mPost);
  add(merge(pegs), mPeg);

  /* ---------------- pictures: 5 left, 2 back (around the fireplace), 5 right — in carved gilt frames (three
     moulded bands with rounded bevels, corner rosettes, a shell crest), the mat recessed behind the lip,
     brass picture lights on curved arms */
  type Slot = { x: number; y: number; z: number; ry: number; nx: number; nz: number };
  const LZ = [-2.0, -3.75, -5.5, -7.25, -9.0];
  const slots: Slot[] = [
    ...LZ.map((z) => ({ x: X0 + 0.03, y: 1.72, z, ry: Math.PI / 2, nx: 1, nz: 0 })),
    { x: -2.75, y: 2.0, z: ZB + 0.03, ry: 0, nx: 0, nz: 1 },   // the back wall's two hang higher: the piano stands
    { x: 2.75, y: 2.0, z: ZB + 0.03, ry: 0, nx: 0, nz: 1 },    // under the right one
    ...[...LZ].reverse().map((z) => ({ x: X1 - 0.03, y: 1.72, z, ry: -Math.PI / 2, nx: -1, nz: 0 })),
  ];
  const atlas = keep(new THREE.Texture(atlasImg));
  atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = 8; atlas.needsUpdate = true;
  const mPhoto = keep(new THREE.MeshBasicMaterial({ map: atlas, toneMapped: false }));
  const photoG: THREE.BufferGeometry[] = [], frameG: THREE.BufferGeometry[] = [], matG: THREE.BufferGeometry[] = [], lampG: THREE.BufferGeometry[] = [], glowG: THREE.BufferGeometry[] = [], bulbG: THREE.BufferGeometry[] = [];
  const corners: THREE.Vector3[][] = [];
  /** a rectangular moulding: outer half-size ow × oh, opening iw × ih, extruded depth + rounded bevels (back at z = 0) */
  const ring = (ow: number, oh: number, iw: number, ih: number, depth: number, b: number) => {
    const sh = new THREE.Shape(); sh.moveTo(-ow + b, -oh + b); sh.lineTo(ow - b, -oh + b); sh.lineTo(ow - b, oh - b); sh.lineTo(-ow + b, oh - b); sh.closePath();
    const hole = new THREE.Path(); hole.moveTo(-iw - b, -ih - b); hole.lineTo(-iw - b, ih + b); hole.lineTo(iw + b, ih + b); hole.lineTo(iw + b, -ih - b); hole.closePath();
    sh.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 1 });
    g.translate(0, 0, b);
    return g;
  };
  frames.slice(0, slots.length).forEach((f, i) => {
    const s = slots[i];
    const land = f.aspect > 1.05;
    const h = land ? 0.99 : 1.15, w = h * f.aspect, hw = w / 2, hh = h / 2;
    { // outer corners of the frame, for picking rectangles
      const tx = -s.nz, tz = s.nx, ow = hw + 0.11, oh = hh + 0.11, bx = s.x + s.nx * 0.07, bz = s.z + s.nz * 0.07;
      corners.push([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => new THREE.Vector3(bx + tx * ow * a, s.y + oh * b, bz + tz * ow * a)));
    }
    // built in frame space (x along the wall, y up from the photo's centre, z out of the wall), then hung
    const hang = (g: THREE.BufferGeometry) => { g.rotateY(s.ry); g.translate(s.x, s.y, s.z); return g; };
    frameG.push(hang(ring(hw + 0.11, hh + 0.11, hw + 0.05, hh + 0.05, 0.022, 0.01)));
    frameG.push(hang(ring(hw + 0.1, hh + 0.1, hw + 0.084, hh + 0.084, 0.034, 0.007)));
    frameG.push(hang(ring(hw + 0.058, hh + 0.058, hw + 0.032, hh + 0.032, 0.04, 0.008)));
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const ro = new THREE.SphereGeometry(0.024, 14, 10); ro.scale(1, 1, 0.5); ro.translate(a * (hw + 0.08), b * (hh + 0.08), 0.046); frameG.push(hang(ro));
      const bo = new THREE.SphereGeometry(0.009, 8, 6); bo.translate(a * (hw + 0.08), b * (hh + 0.08), 0.057); frameG.push(hang(bo));
    }
    { const c = new THREE.CylinderGeometry(0.075, 0.075, 0.022, 20, 1, false, -Math.PI / 2, Math.PI); c.rotateX(-Math.PI / 2); c.translate(0, hh + 0.1, 0.03); frameG.push(hang(c)); }
    for (let k = -2; k <= 2; k++) { const fl = new THREE.SphereGeometry(0.014, 8, 6); fl.scale(0.6, 1.6, 0.6); fl.rotateZ(k * 0.45); fl.translate(Math.sin(k * 0.45) * 0.05, hh + 0.1 + Math.cos(k * 0.45) * 0.05, 0.044); frameG.push(hang(fl)); }
    matG.push(hang(plane(w + 0.08, h + 0.08, 0, 0, 0.036)));
    const pg = hang(plane(w, h, 0, 0, 0.039));
    const [u0, v0, uw, vh] = f.uv; const uv = pg.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * uw, 1 - v0 - vh + uv.getY(k) * vh);
    photoG.push(pg);
    // picture light: wall plate, curved arm, brass tube hood with domed ends, the lit strip under it
    const top = hh + 0.11;
    { const m = new THREE.CylinderGeometry(0.034, 0.04, 0.014, 20); m.rotateX(Math.PI / 2); m.translate(0, top + 0.17, 0.007); lampG.push(hang(m)); }
    lampG.push(hang(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0, top + 0.17, 0.01), V(0, top + 0.25, 0.05), V(0, top + 0.27, 0.12), V(0, top + 0.25, 0.17)]), 14, 0.009, 8)));
    { const c = new THREE.CylinderGeometry(0.034, 0.034, 0.52, 22); c.rotateZ(Math.PI / 2); c.translate(0, top + 0.24, 0.19); lampG.push(hang(c)); }
    for (const e of [-1, 1]) { const c = new THREE.SphereGeometry(0.036, 14, 10); c.scale(0.45, 1, 1); c.translate(e * 0.26, top + 0.24, 0.19); lampG.push(hang(c)); }
    bulbG.push(hang(box(0.46, 0.006, 0.02, 0, top + 0.208, 0.19)));
    glowG.push(hang(plane(w + 0.7, 1.1, 0, hh + 0.12, 0.02)));
  });
  const frameMesh = add(merge(frameG), mGold); add(merge(matG), mMat); const photoMesh = add(merge(photoG), mPhoto); add(merge(lampG), mBrass); add(merge(bulbG), mBulb);
  const raycaster = new THREE.Raycaster(); const ndc = new THREE.Vector2(); const proj = new THREE.Vector3();
  const glowMesh = add(merge(glowG), mGlow); glowMesh.renderOrder = 2;

  /* ---------------- fireplace: dressed stone surround (eased edges, plinths, impost caps, a keystone in the lintel),
     a sooty brick firebox, iron andirons with three logs on glowing coals, a moulded mantel shelf on corbels */
  add(merge([
    rbox(0.6, 2.3, 0.5, 0.025, -1.15, 1.15, ZB + 0.25), rbox(0.6, 2.3, 0.5, 0.025, 1.15, 1.15, ZB + 0.25),
    rbox(2.9, 1.0, 0.5, 0.025, 0, 1.8, ZB + 0.25), rbox(1.8, 0.14, 0.58, 0.02, 0, 1.31, ZB + 0.29),
    rbox(0.26, 0.32, 0.62, 0.025, 0, 1.34, ZB + 0.31),
    rbox(0.68, 0.18, 0.58, 0.02, -1.15, 0.19, ZB + 0.29), rbox(0.68, 0.18, 0.58, 0.02, 1.15, 0.19, ZB + 0.29),
    rbox(0.66, 0.06, 0.56, 0.02, -1.15, 1.2, ZB + 0.28), rbox(0.66, 0.06, 0.56, 0.02, 1.15, 1.2, ZB + 0.28),
  ]), mStone);
  add(rbox(3.2, 0.1, 1.0, 0.02, 0, 0.05, ZB + 0.55), mStone);              // hearth
  add(merge([plane(1.7, 1.15, 0, 0.67, ZB + 0.065), plane(0.44, 1.15, -0.845, 0.67, ZB + 0.28, Math.PI / 2), plane(0.44, 1.15, 0.845, 0.67, ZB + 0.28, -Math.PI / 2), plane(1.7, 0.5, 0, 1.237, ZB + 0.28, 0, Math.PI / 2)]), mBrick);
  {
    const iron: THREE.BufferGeometry[] = [];
    for (const sx of [-0.42, 0.42]) {
      iron.push(lathe([[0, 0], [0.05, 0], [0.04, 0.02], [0.014, 0.05], [0.012, 0.26], [0.03, 0.3], [0.03, 0.33], [0.012, 0.36], [0.022, 0.4], [0, 0.43]], sx, 0.1, ZB + 0.6, 14));
      iron.push(rod(V(sx, 0.17, ZB + 0.6), V(sx, 0.17, ZB + 0.12), 0.012), rod(V(sx, 0.17, ZB + 0.14), V(sx, 0.1, ZB + 0.12), 0.012));
    }
    add(merge(iron), mIronF);
    // logs: bark sides, sawn ends
    const logs: THREE.BufferGeometry[] = [], ends: THREE.BufferGeometry[] = [];
    const log = (r0: number, len: number, x: number, y: number, z: number, ry: number, rz: number) => {
      const fin = (g: THREE.BufferGeometry) => { g.rotateZ(rz); g.rotateY(ry); g.translate(x, y, z); return g; };
      const c = new THREE.CylinderGeometry(r0, r0 * 0.94, len, 14, 1, true); c.rotateZ(Math.PI / 2); logs.push(fin(c));
      for (const e of [-1, 1]) { const d = new THREE.CircleGeometry(r0 * (e > 0 ? 0.94 : 1), 14); d.rotateY((e * Math.PI) / 2); d.translate((e * len) / 2, 0, 0); ends.push(fin(d)); }
    };
    log(0.085, 1.0, 0, 0.27, ZB + 0.3, 0.08, 0.02);
    log(0.08, 0.95, 0.02, 0.27, ZB + 0.48, -0.06, -0.02);
    log(0.072, 0.88, -0.03, 0.41, ZB + 0.39, 0.22, 0.04);
    add(merge(logs), mBarkF); add(merge(ends), mEnd);
    addAt(plane(1.3, 0.45, 0, 0, 0, 0, -Math.PI / 2), mEmber, 0, 0.106, ZB + 0.36, 2);
  }
  add(merge([
    rbox(3.36, 0.07, 0.64, 0.025, 0, 2.39, ZB + 0.32), rbox(3.16, 0.05, 0.58, 0.018, 0, 2.33, ZB + 0.29), rbox(3.0, 0.04, 0.54, 0.012, 0, 2.285, ZB + 0.27),
    rbox(0.13, 0.24, 0.16, 0.025, -1.3, 2.15, ZB + 0.56), rbox(0.13, 0.24, 0.16, 0.025, 1.3, 2.15, ZB + 0.56),
  ]), mMantel);
  const flames: THREE.Mesh[] = [];
  for (let i = 0; i < 9; i++) { const h = 0.45 + ((i * 37) % 9) / 9 * 0.45; const g = new THREE.PlaneGeometry(0.2 + (i % 3) * 0.05, h); g.translate(0, h / 2, 0); flames.push(addAt(g, mFlame, -0.5 + i * 0.125, 0.3, ZB + 0.4 + (i % 2) * 0.06)); }
  const hg = new THREE.PlaneGeometry(3.2, 2.2); hg.rotateX(-Math.PI / 2);
  const hearthGlow = addAt(hg, mGlow, 0, 0.012, ZB + 1.3, 2);
  // menorah: stepped base, turned stem, eight branches in nested arcs, the shamash raised in the middle; cups, candles
  const MZ = ZB + 0.26;
  const men: THREE.BufferGeometry[] = [
    lathe([[0, 0], [0.15, 0], [0.15, 0.012], [0.11, 0.03], [0.06, 0.045], [0.03, 0.07], [0, 0.07]], 0, 2.425, MZ, 28),
    lathe([[0.02, 0], [0.026, 0.04], [0.018, 0.1], [0.03, 0.14], [0.016, 0.2], [0.02, 0.27], [0.032, 0.3], [0.022, 0.35], [0, 0.35]], 0, 2.495, MZ, 16),
  ];
  for (let k = 1; k <= 4; k++) {
    const r0 = k * 0.125, dip = 0.06 + k * 0.055, pts: THREE.Vector3[] = [];
    for (let t = 0; t <= 16; t++) { const a = (t / 16) * Math.PI; pts.push(V(-r0 * Math.cos(a), 2.76 - dip * Math.sin(a), MZ)); }
    men.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, 0.0085, 6));
  }
  const candles: THREE.BufferGeometry[] = [];
  const candleFlames: THREE.Mesh[] = [];
  for (let i = -4; i <= 4; i++) {
    const x = i * 0.125, top = i === 0 ? 2.98 : 2.9, cup = i === 0 ? 2.845 : 2.76;
    men.push(lathe([[0, 0], [0.014, 0], [0.024, 0.026], [0.028, 0.04], [0.02, 0.042], [0, 0.036]], x, cup, MZ, 14));
    candles.push(cyl(0.016, 0.016, top - 0.015 - (cup + 0.034), x, (top - 0.015 + cup + 0.034) / 2, MZ, 10));
    candleFlames.push(addAt(new THREE.PlaneGeometry(0.1, 0.2), mFlame, x, top + 0.08, ZB + 0.28));
    addAt(new THREE.PlaneGeometry(0.34, 0.34), mGlow, x, top + 0.07, ZB + 0.27, 2);
  }
  add(merge(men), mBrass); add(merge(candles), mCream);

  /* ---------------- chandelier: ceiling rose, chain, turned brass column, eight scrolled arms with drip pans and
     candles, a crystal drop under each arm */
  const CZ = -5.6, CY = H - 0.75;
  const ch: THREE.BufferGeometry[] = [lathe([[0, -0.05], [0.02, -0.05], [0.06, -0.04], [0.12, -0.02], [0.13, 0], [0, 0]], 0, H, CZ, 28)];
  for (let k = 0; k < 11; k++) { const l = new THREE.TorusGeometry(0.017, 0.0045, 6, 14); if (k % 2) l.rotateY(Math.PI / 2); l.translate(0, H - 0.07 - k * 0.03, CZ); ch.push(l); }
  ch.push(lathe([[0, -0.32], [0.02, -0.3], [0.045, -0.25], [0.052, -0.2], [0.03, -0.16], [0.07, -0.11], [0.078, -0.07], [0.04, -0.03], [0.022, 0.02], [0.02, 0.1], [0.036, 0.14], [0.02, 0.18], [0.015, 0.33], [0, 0.33]], 0, CY, CZ, 24));
  const tor = new THREE.TorusGeometry(0.55, 0.01, 8, 64); tor.rotateX(Math.PI / 2); tor.translate(0, CY - 0.035, CZ); ch.push(tor);
  const chCandles: THREE.BufferGeometry[] = [], drops: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, x = Math.cos(a) * 0.55, z = CZ + Math.sin(a) * 0.55;
    const at = (r0: number, y: number) => V(Math.cos(a) * r0, y, CZ + Math.sin(a) * r0);
    ch.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([at(0.05, CY - 0.06), at(0.18, CY - 0.17), at(0.36, CY - 0.14), at(0.5, CY - 0.07), at(0.55, CY - 0.035)]), 20, 0.011, 7));
    ch.push(lathe([[0, 0], [0.055, 0], [0.062, 0.008], [0.032, 0.02], [0.024, 0.045], [0, 0.045]], x, CY - 0.035, z, 18));
    chCandles.push(cyl(0.02, 0.02, 0.14, x, H - 0.65, z, 10));
    candleFlames.push(addAt(new THREE.PlaneGeometry(0.1, 0.19), mFlame, x, H - 0.5, z));
    const dp = at(0.34, CY - 0.2);
    ch.push(rod(at(0.34, CY - 0.145), dp, 0.0025));
    const d = new THREE.OctahedronGeometry(0.024, 0); d.scale(1, 1.7, 1); d.translate(dp.x, dp.y - 0.035, dp.z); drops.push(d);
  }
  add(merge(ch), mBrass); add(merge(chCandles), mCream); add(merge(drops), mCrystal);
  const chGlow = addAt(new THREE.PlaneGeometry(2.6, 2.6), mGlow, 0, H - 0.6, -5.6, 2);

  /* ---------------- furnishings: modelled pieces in physically based materials (lit by the room's lights
     and a soft environment for reflections), each grounded by a soft contact shadow */
  const std = (o: THREE.MeshStandardMaterialParameters) => keep(new THREE.MeshStandardMaterial({ envMapIntensity: 0.3, ...o }));
  const tFabric = keep(fabricTex());
  const mOak = std({ map: keep(woodTex(false, '#6e4428')), roughness: 0.55 });
  const mWalnut = std({ map: keep(woodTex(false, '#3e2416')), roughness: 0.45 });
  const mLacquer = std({ color: '#1c100c', roughness: 0.16, envMapIntensity: 0.9 });
  const mBrassS = std({ color: '#c9a045', roughness: 0.3, metalness: 1, envMapIntensity: 1.1 });
  const mChrome = std({ color: '#dcdce2', roughness: 0.16, metalness: 1, envMapIntensity: 1.3 });
  const mIron = std({ color: '#1e1c1f', roughness: 0.45, metalness: 0.7, envMapIntensity: 0.8 });
  const mVelvetRose = std({ color: '#a33d5d', map: tFabric, roughness: 0.95 });
  const mVelvetPlum = std({ color: '#5a4382', map: tFabric, roughness: 0.95 });
  const mLinen = std({ color: '#efe3cf', map: tFabric, roughness: 0.92 });
  const mCurtainS = std({ color: '#d98aa4', map: tFabric, roughness: 0.9, side: THREE.DoubleSide });
  const mGlass = std({ color: '#d8ecef', roughness: 0.04, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.5 });
  const mPorcelain = std({ color: '#f7f2ea', roughness: 0.22 });
  const mTea = std({ color: '#5a2f16', roughness: 0.1 });
  const mTerracotta = std({ color: '#b5683f', roughness: 0.85 });
  const mSoil = std({ color: '#2b1d14', roughness: 1 });
  const mLeafS = std({ map: keep(leafTex()), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.55 });
  const mStem = std({ color: '#4b5e2a', roughness: 0.7 });
  const mRoseS = std({ color: '#b3304f', roughness: 0.6, side: THREE.DoubleSide });
  const mWax = std({ color: '#f4ead8', roughness: 0.45, emissive: '#3a2410', emissiveIntensity: 0.25 });
  const mVinyl = std({ map: keep(vinylTex()), roughness: 0.5, envMapIntensity: 0.35 });
  const mLabel = std({ map: keep(labelTex()), roughness: 0.6 });
  const mPaper = std({ map: keep(sheetTex()), roughness: 0.9, side: THREE.DoubleSide });
  const mPages = std({ color: '#efe6d2', roughness: 0.9 });
  const mBark = std({ map: keep(barkTex()), roughness: 0.95 });
  const mBasket = std({ map: keep(basketTex()), roughness: 0.9, side: THREE.DoubleSide });
  const mScreen = std({ color: '#b8923f', map: keep(meshTex()), metalness: 0.8, roughness: 0.4, envMapIntensity: 0.9, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const mGrille = std({ map: keep(grilleTex()), metalness: 0.9, roughness: 0.3, envMapIntensity: 1.1 });
  const mShade = std({ color: '#f1e2c6', map: tFabric, roughness: 0.9, side: THREE.DoubleSide, emissive: '#ffcb85', emissiveIntensity: 0.55 });
  const mShadow = keep(new THREE.MeshBasicMaterial({ map: keep(shadowTex()), color: '#000000', transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  const CLOTH = ['#7b2e3f', '#2f4a6b', '#6b5a2a', '#3e5a3a', '#5a3a6b', '#8a5a2e'];
  const cloth = CLOTH.map((c) => std({ color: c, map: tFabric, roughness: 0.85 }));
  const spines = CLOTH.map((c, i) => std({ map: keep(spineTex(c, 91 + i)), roughness: 0.75 }));

  // the piano's songbook: a canvas texture redrawn per song; its corners (and the keyboard's) for the live overlay
  // the piano is built in its own space (back at z = 0, keys towards −z, the player's left = +x) and stood against the
  // back wall right of the fireplace, keys to the room: you see it as the door opens
  const PR = Math.PI, PO = V(2.9, 0, ZB + 0.06);
  const toW = (v: THREE.Vector3) => v.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), PR).add(PO);
  const pw = (g: THREE.BufferGeometry) => g.rotateY(PR).translate(PO.x, 0, PO.z);
  const SB = { w: 0.5, h: 0.33, y: 1.13, z: -0.6455, rx: -0.3 };
  const sbCanvas = document.createElement('canvas'); sbCanvas.width = 1024; sbCanvas.height = 676;
  const sbTex = keep(new THREE.CanvasTexture(sbCanvas)); sbTex.colorSpace = THREE.SRGBColorSpace; sbTex.anisotropy = 8;
  const drawSong = (i: number) => { drawSongbook(sbCanvas.getContext('2d')!, songs[i], i, Math.max(1, songs.length)); sbTex.needsUpdate = true; };
  drawSong(0);
  const mSongbook = std({ map: sbTex, roughness: 0.92, side: THREE.DoubleSide });
  const pianoBox = new THREE.Box3().setFromPoints([V(-0.8, 0, -1.0), V(0.8, 1.32, 0.02)].flatMap((a) => [a, V(-a.x, a.y, a.z)]).map(toW));
  const sbCorners = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => toW(new THREE.Vector3((a * SB.w) / 2, (b * SB.h) / 2, 0)
    .applyAxisAngle(new THREE.Vector3(1, 0, 0), SB.rx).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI).add(new THREE.Vector3(0, SB.y, SB.z))));
  const keyCorners = [[0.7, -0.625], [-0.7, -0.625], [-0.7, -0.775], [0.7, -0.775]].map(([dx, dz]) => toW(V(dx, 0.782, dz)));

  // geometry is collected per material and merged: a handful of draw calls for the whole room
  const bins = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const put = (m: THREE.Material, ...gs: THREE.BufferGeometry[]) => { const l = bins.get(m) ?? []; l.push(...gs); bins.set(m, l); };
  /** build in local space (front = +z), then turn by ry and move to (x, z) */
  const place = (gs: THREE.BufferGeometry[], x: number, z: number, ry = 0) => { gs.forEach((g) => { if (ry) g.rotateY(ry); g.translate(x, 0, z); }); return gs; };
  const toWorld = (lx: number, lz: number, x: number, z: number, ry: number) => [x + lx * Math.cos(ry) + lz * Math.sin(ry), z - lx * Math.sin(ry) + lz * Math.cos(ry)] as const;
  const shadows: THREE.BufferGeometry[] = [];
  const glows: THREE.Mesh[] = [];   // soft halos that turn to face the camera
  const shadow = (w: number, d: number, x: number, z: number, ry = 0) => shadows.push(plane(w, d, x, 0.012, z, ry, -Math.PI / 2));
  const candleAt = (x: number, y: number, z: number, h = 0.1, rad = 0.012) => {
    put(mWax, lathe([[0, 0], [rad, 0], [rad, h], [rad * 0.8, h + 0.004], [0, h + 0.002]], x, y, z, 10));
    candleFlames.push(addAt(new THREE.PlaneGeometry(0.06, 0.12), mFlame, x, y + h + 0.05, z));
    glows.push(addAt(new THREE.PlaneGeometry(0.26, 0.26), mGlow, x, y + h + 0.045, z, 2));
  };
  const r = rng(99);

  // the rug stays; the table, chairs and piano are rebuilt
  { const g = new THREE.CircleGeometry(2.3, 96); g.rotateX(-Math.PI / 2); g.translate(0, 0.012, -6.2); add(g, mRug); }
  {   // its bound edge and a cream fringe
    const e = new THREE.CylinderGeometry(2.3, 2.31, 0.012, 128, 1, true); e.translate(0, 0.006, -6.2);
    put(std({ color: '#d9b25a', map: tFabric, roughness: 0.9 }), e);
    const fr: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 260; k++) { const a = (k / 260) * Math.PI * 2 + r() * 0.01, len = 0.04 + r() * 0.025; const g = box(len, 0.003, 0.006, 0, 0.004, 0); g.translate(2.31 + len / 2, 0, 0); g.rotateY(-a + (r() - 0.5) * 0.25); g.translate(0, 0, -6.2); fr.push(g); }
    put(mLinen, ...fr);
  }

  /* wingback armchairs facing the fire */
  const armchair = (x: number, z: number, ry: number, fabric: THREE.Material) => {
    const up = [
      rbox(0.84, 0.24, 0.8, 0.06, 0, 0.32, 0),
      rbox(0.66, 0.13, 0.64, 0.06, 0, 0.5, 0.05),
      rbox(0.84, 0.86, 0.17, 0.07, 0, 0.84, -0.34, 0, -0.1),
      rbox(0.62, 0.52, 0.12, 0.055, 0, 0.82, -0.24, 0, -0.12),
      rbox(0.15, 0.3, 0.78, 0.06, -0.42, 0.56, 0),
      rbox(0.15, 0.3, 0.78, 0.06, 0.42, 0.56, 0),
      rbox(0.12, 0.46, 0.3, 0.05, -0.41, 1.02, -0.24),
      rbox(0.12, 0.46, 0.3, 0.05, 0.41, 1.02, -0.24),
    ];
    for (const sx of [-0.42, 0.42]) { const g = new THREE.CylinderGeometry(0.095, 0.095, 0.78, 18); g.rotateX(Math.PI / 2); g.translate(sx, 0.72, 0); up.push(g); }
    const legs = [[-0.36, 0.33], [0.36, 0.33], [-0.36, -0.33], [0.36, -0.33]].map(([lx, lz]) => lathe([[0, 0], [0.026, 0], [0.034, 0.05], [0.022, 0.12], [0.032, 0.2], [0, 0.2]], lx, 0, lz, 12));
    put(fabric, ...place(up, x, z, ry));
    // buttoned (tufted) back, piping along the seat cushion, a row of brass nailheads on the front rail
    const tuft: THREE.BufferGeometry[] = [];
    for (const bx of [-0.18, 0, 0.18]) for (const dy of [-0.11, 0.11]) { const b = new THREE.SphereGeometry(0.014, 8, 6); b.scale(1, 1, 0.55); b.translate(bx + (dy > 0 ? 0.09 : 0) - (bx > 0 && dy > 0 ? 0.18 : 0), dy, 0.062); b.rotateX(-0.12); b.translate(0, 0.82, -0.24); tuft.push(b); }
    tuft.push(rod(V(-0.31, 0.547, 0.352), V(0.31, 0.547, 0.352), 0.008, 0.008, 8), rod(V(-0.31, 0.453, 0.352), V(0.31, 0.453, 0.352), 0.008, 0.008, 8));
    put(fabric, ...place(tuft, x, z, ry));
    const nails: THREE.BufferGeometry[] = [];
    for (let k = 0; k <= 24; k++) { const n = new THREE.SphereGeometry(0.0065, 6, 4); n.translate(-0.36 + k * 0.03, 0.272, 0.401); nails.push(n); }
    put(mBrassS, ...place(nails, x, z, ry));
    put(mWalnut, ...place(legs, x, z, ry));
    put(mLinen, ...place([rbox(0.38, 0.34, 0.12, 0.055, 0.12, 0.72, -0.13, 0.35, -0.25)], x, z, ry));
    shadow(1.3, 1.25, x, z, ry);
  };
  armchair(-1.35, -7.7, Math.PI + 0.5, mVelvetRose);
  armchair(1.35, -7.7, Math.PI - 0.5, mVelvetPlum);

  /* round coffee table: turned pedestal, three feet; roses in a glass vase, books, tea, a candle */
  {
    const TX = 0, TZ = -6.2, top = 0.492;
    put(mOak, lathe([[0, 0.445], [0.585, 0.445], [0.605, 0.46], [0.605, 0.478], [0.588, top], [0, top]], TX, 0, TZ, 48));
    put(mOak, lathe([[0, 0.05], [0.12, 0.05], [0.13, 0.07], [0.07, 0.12], [0.05, 0.2], [0.066, 0.3], [0.045, 0.38], [0.08, 0.44], [0, 0.445]], TX, 0, TZ, 20));
    for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.3; put(mOak, rbox(0.42, 0.05, 0.07, 0.02, TX + Math.cos(a) * 0.17, 0.045, TZ + Math.sin(a) * 0.17, -a)); }
    shadow(1.6, 1.6, TX, TZ);
    // vase + roses
    const VX = 0.08, VZ = -6.28;
    put(mGlass, lathe([[0.05, top], [0.085, top + 0.06], [0.09, top + 0.13], [0.06, top + 0.21], [0.045, top + 0.25], [0.055, top + 0.28]], VX, 0, VZ, 24));
    put(mGlass, lathe([[0, top], [0.05, top]], VX, 0, VZ, 24));
    const stems: THREE.BufferGeometry[] = [], roses: THREE.BufferGeometry[] = [], rLeaves: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * 6.283 + r() * 0.5, tilt = 0.12 + r() * 0.3, len = 0.3 + r() * 0.12;
      const base = new THREE.Vector3(VX, top + 0.1, VZ);
      const dir = new THREE.Vector3(Math.sin(tilt) * Math.cos(a), Math.cos(tilt), Math.sin(tilt) * Math.sin(a));
      const tip = base.clone().addScaledVector(dir, len);
      stems.push(rod(base, tip, 0.004, 0.005, 5));
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const k = 0.85 + r() * 0.35;
      for (const pts of [[[0, 0], [0.022, 0.004], [0.036, 0.024], [0.038, 0.044], [0.028, 0.058], [0.011, 0.064], [0, 0.06]], [[0.012, 0.006], [0.044, 0.018], [0.056, 0.038], [0.05, 0.05]]]) {
        const g = new THREE.LatheGeometry(pts.map(([rr, hh]) => new THREE.Vector2(rr * k, hh * k)), 12); g.applyQuaternion(q); g.translate(tip.x, tip.y, tip.z); roses.push(g);
      }
      const mid = base.clone().addScaledVector(dir, len * 0.55);
      for (const side of [-1, 1]) { const g = new THREE.PlaneGeometry(0.05, 0.08); g.translate(0, 0.04, 0); g.rotateX(-0.7); g.rotateY(a + side * 1.4); g.translate(mid.x, mid.y, mid.z); rLeaves.push(g); }
    }
    put(mStem, ...stems); put(mRoseS, ...roses); put(mLeafS, ...rLeaves);
    // books, cloth-bound, with the page block showing
    const book = (w: number, h: number, d: number, x: number, y: number, z: number, ry: number, m: THREE.Material) => {
      const t = 0.004;
      put(m, ...place([rbox(w, t, d, 0.0015, 0, y + h / 2 - t / 2, 0), rbox(w, t, d, 0.0015, 0, y - h / 2 + t / 2, 0), box(t, h, d, -w / 2 + t / 2, y, 0)], x, z, ry));
      put(mPages, ...place([box(w - 0.01, h - 2 * t, d - 0.008, 0.002, y, 0)], x, z, ry));
    };
    book(0.26, 0.036, 0.19, -0.3, top + 0.018, -6.06, 0.3, cloth[1]);
    book(0.22, 0.03, 0.16, -0.29, top + 0.051, -6.07, 0.12, cloth[0]);
    // tea for one
    put(mPorcelain, lathe([[0, top], [0.07, top + 0.002], [0.075, top + 0.008], [0.066, top + 0.011], [0, top + 0.008]], 0.3, 0, -6.0, 24));
    put(mPorcelain, lathe([[0.001, top + 0.01], [0.03, top + 0.01], [0.042, top + 0.04], [0.046, top + 0.068]], 0.3, 0, -6.0, 20));
    { const g = new THREE.TorusGeometry(0.017, 0.004, 6, 14, Math.PI * 1.3); g.rotateZ(-0.65); g.translate(0.3 + 0.05, top + 0.045, -6.0); put(mPorcelain, g); }
    { const g = new THREE.CircleGeometry(0.04, 18); g.rotateX(-Math.PI / 2); g.translate(0.3, top + 0.058, -6.0); put(mTea, g); }
    candleAt(-0.06, top, -5.84, 0.11, 0.038);
  }

  /* the upright piano (built in its own space, set down by pw / toW): 88 keys, open fallboard, songbook, sconces, bench */
  {
    const PX = 0, Z0 = 0;
    const pput = (m: THREE.Material, ...gs: THREE.BufferGeometry[]) => put(m, ...gs.map(pw));
    pput(mLacquer,
      rbox(1.52, 1.2, 0.56, 0.025, PX, 0.62, Z0 - 0.28),
      rbox(1.56, 0.045, 0.6, 0.015, PX, 1.245, Z0 - 0.3),
      rbox(1.3, 0.34, 0.02, 0.008, PX, 1.0, Z0 - 0.565),
      rbox(1.4, 0.12, 0.025, 0.008, PX, 0.86, Z0 - 0.6),
      rbox(1.58, 0.07, 0.24, 0.012, PX, 0.725, Z0 - 0.675),
      rbox(0.07, 0.11, 0.24, 0.01, PX - 0.735, 0.8, Z0 - 0.675), rbox(0.07, 0.11, 0.24, 0.01, PX + 0.735, 0.8, Z0 - 0.675),
      rbox(1.38, 0.5, 0.02, 0.006, PX, 0.3, Z0 - 0.565),
      rbox(0.58, 0.34, 0.014, 0.008, PX - 0.33, 0.3, Z0 - 0.578), rbox(0.58, 0.34, 0.014, 0.008, PX + 0.33, 0.3, Z0 - 0.578),
      rbox(0.9, 0.03, 0.06, 0.008, PX, 0.975, Z0 - 0.66),
      rbox(0.08, 0.06, 0.42, 0.01, PX - 0.7, 0.03, Z0 - 0.6), rbox(0.08, 0.06, 0.42, 0.01, PX + 0.7, 0.03, Z0 - 0.6),
      lathe([[0, 0], [0.034, 0], [0.044, 0.06], [0.028, 0.2], [0.04, 0.45], [0.03, 0.62], [0, 0.69]], PX - 0.7, 0, Z0 - 0.75, 14),
      lathe([[0, 0], [0.034, 0], [0.044, 0.06], [0.028, 0.2], [0.04, 0.45], [0.03, 0.62], [0, 0.69]], PX + 0.7, 0, Z0 - 0.75, 14),
    );
    // keys: 52 white, 36 black (a full keyboard from A0). The player faces +z, so their left is +x: A0 sits at +x
    const kw = 1.4 / 52, white: THREE.BufferGeometry[] = [], black: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 52; i++) {
      const kx = PX + 0.7 - kw * (i + 0.5);
      white.push(box(kw - 0.0018, 0.022, 0.15, kx, 0.771, Z0 - 0.7));
      if (i < 51 && 'ACDFG'.includes('ABCDEFG'[i % 7])) black.push(box(kw * 0.56, 0.03, 0.095, kx - kw / 2, 0.786, Z0 - 0.67));
    }
    pput(mPorcelain, ...white); pput(mLacquer, ...black);
    // pedals, the music on the desk, candle sconces
    for (const dx of [-0.1, 0, 0.1]) pput(mBrassS, rbox(0.03, 0.016, 0.1, 0.005, PX + dx, 0.07, Z0 - 0.62));
    // the songbook, open on the music desk, in a cloth cover
    pput(cloth[4], rbox(0.53, 0.35, 0.006, 0.002, PX, 1.13, Z0 - 0.64, Math.PI, -0.3));
    add(pw(plane(SB.w, SB.h, PX, SB.y, SB.z, Math.PI, SB.rx)), mSongbook);
    for (const sx of [-0.62, 0.62]) {
      pput(mBrassS, rbox(0.03, 0.025, 0.16, 0.008, PX + sx, 1.05, Z0 - 0.65), lathe([[0, 0], [0.03, 0], [0.034, 0.02], [0, 0.015]], PX + sx, 1.06, Z0 - 0.72, 12));
      const cw = toW(V(PX + sx, 1.078, Z0 - 0.72)); candleAt(cw.x, cw.y, cw.z, 0.12, 0.011);
    }
    // bench with a velvet cushion
    const BZ = Z0 - 1.3;
    pput(mLacquer, rbox(0.92, 0.06, 0.36, 0.02, PX, 0.47, BZ), ...[[-0.4, -0.14], [0.4, -0.14], [-0.4, 0.14], [0.4, 0.14]].map(([lx, lz]) => lathe([[0, 0], [0.024, 0], [0.03, 0.05], [0.02, 0.3], [0.026, 0.44], [0, 0.45]], PX + lx, 0, BZ + lz, 12)));
    pput(mVelvetRose, rbox(0.88, 0.07, 0.33, 0.03, PX, 0.53, BZ));
    const s1 = toW(V(0, 0, -0.5)), s2 = toW(V(0, 0, BZ)); shadow(1.9, 1.1, s1.x, s1.z, PR); shadow(1.2, 0.7, s2.x, s2.z, PR);
  }

  /* a vintage microphone on its stand, cable down to the floor */
  {
    const MX = 1.8, MZ = -8.95;
    put(mIron, lathe([[0, 0], [0.16, 0], [0.16, 0.014], [0.12, 0.03], [0.022, 0.05], [0, 0.05]], MX, 0, MZ, 28));
    put(mChrome, cyl(0.011, 0.011, 1.35, MX, 0.72, MZ, 10), cyl(0.019, 0.019, 0.06, MX, 1.0, MZ, 12), cyl(0.014, 0.014, 0.05, MX, 1.4, MZ, 10));
    const mic = [lathe([[0, 0], [0.024, 0.002], [0.033, 0.02], [0.036, 0.04]], 0, 0, 0, 20), lathe([[0.036, 0.11], [0.034, 0.125], [0.025, 0.142], [0, 0.148]], 0, 0, 0, 20)];
    const band = new THREE.CylinderGeometry(0.0365, 0.0365, 0.07, 20, 1, true); band.translate(0, 0.075, 0);
    const tiltMic = (g: THREE.BufferGeometry) => { g.rotateX(-0.25); g.translate(MX, 1.42, MZ - 0.01); return g; };
    put(mChrome, ...mic.map(tiltMic));
    put(mGrille, tiltMic(band));
    const curve = new THREE.CatmullRomCurve3([[MX, 1.42, MZ], [MX + 0.02, 1.0, MZ + 0.01], [MX + 0.03, 0.4, MZ + 0.03], [MX + 0.06, 0.04, MZ + 0.12], [MX + 0.35, 0.012, MZ + 0.28], [MX + 0.62, 0.012, MZ + 0.04]].map(([a, b, c]) => new THREE.Vector3(a, b, c)));
    put(mIron, new THREE.TubeGeometry(curve, 48, 0.0055, 6, false));
    shadow(0.5, 0.5, MX, MZ);
  }

  /* a sideboard with a record player under the second photo on the right; records leaning against it */
  let record: THREE.Object3D | null = null;
  {
    const SX = X1 - 0.27, SZ = -3.75, SRY = -Math.PI / 2;
    const body = [rbox(1.4, 0.72, 0.44, 0.02, 0, 0.47, 0), rbox(1.46, 0.04, 0.48, 0.012, 0, 0.85, 0)];
    const legs = [[-0.66, -0.18], [0.66, -0.18], [-0.66, 0.18], [0.66, 0.18]].map(([lx, lz]) => lathe([[0, 0], [0.018, 0], [0.026, 0.11], [0, 0.11]], lx, 0, lz, 10));
    put(mOak, ...place([...body, ...legs], SX, SZ, SRY));
    put(mOak, ...place([-0.45, 0, 0.45].map((dx) => rbox(0.42, 0.56, 0.024, 0.008, dx, 0.46, 0.228)), SX, SZ, SRY));
    put(mWalnut, ...place([-0.45, 0, 0.45].map((dx) => rbox(0.3, 0.42, 0.014, 0.006, dx, 0.46, 0.244)), SX, SZ, SRY));
    put(mBrassS, ...place([-0.45, 0, 0.45].map((dx) => { const g = new THREE.SphereGeometry(0.014, 10, 8); g.translate(dx + 0.15, 0.46, 0.245); return g; }), SX, SZ, SRY));
    // the record player: plinth, platter, tonearm; the record itself turns (update)
    put(mWalnut, ...place([rbox(0.44, 0.08, 0.34, 0.015, -0.25, 0.91, 0)], SX, SZ, SRY));
    put(mChrome, ...place([cyl(0.146, 0.146, 0.02, -0.25, 0.96, 0, 40), cyl(0.02, 0.022, 0.03, -0.08, 0.965, -0.12, 12), rod(new THREE.Vector3(-0.08, 0.985, -0.12), new THREE.Vector3(-0.2, 0.98, 0.06), 0.005), rbox(0.03, 0.01, 0.05, 0.004, -0.205, 0.977, 0.075)], SX, SZ, SRY));
    const [rx, rz] = toWorld(-0.25, 0, SX, SZ, SRY);
    const disc = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.15, 0.15, 0.004, 48)), mVinyl);
    const lab = new THREE.Mesh(keep((() => { const g = new THREE.CircleGeometry(0.05, 32); g.rotateX(-Math.PI / 2); g.translate(0, 0.0025, 0); return g; })()), mLabel);
    record = new THREE.Group(); record.add(disc, lab); record.position.set(rx, 0.972, rz); scene.add(record);
    put(cloth[0], ...place([rbox(0.31, 0.31, 0.006, 0.002, 0.42, 0.17, 0.27, 0, -0.18)], SX, SZ, SRY));
    put(cloth[4], ...place([rbox(0.31, 0.31, 0.006, 0.002, 0.45, 0.17, 0.3, 0.06, -0.26)], SX, SZ, SRY));
    put(cloth[2], ...place([rbox(0.31, 0.31, 0.006, 0.002, 0.48, 0.17, 0.33, -0.05, -0.34)], SX, SZ, SRY));
    // a candle under a glass chimney
    const [hx, hz] = toWorld(0.42, 0, SX, SZ, SRY);
    put(mGlass, lathe([[0.05, 0.87], [0.064, 0.92], [0.058, 0.98], [0.046, 1.01]], hx, 0, hz, 20));
    candleAt(hx, 0.87, hz, 0.06, 0.025);
    shadow(1.7, 0.75, SX, SZ, SRY);
  }

  /* a low bookcase under the fourth photo on the left */
  {
    const BX = X0 + 0.2, BZ = -7.25, BRY = Math.PI / 2;
    const carc = [rbox(0.03, 0.9, 0.32, 0.008, -0.735, 0.45, 0), rbox(0.03, 0.9, 0.32, 0.008, 0.735, 0.45, 0), rbox(1.52, 0.035, 0.34, 0.01, 0, 0.91, 0)];
    for (const y of [0.05, 0.34, 0.62]) carc.push(rbox(1.46, 0.03, 0.3, 0.006, 0, y, 0));
    put(mOak, ...place(carc, BX, BZ, BRY));
    put(mWalnut, ...place([plane(1.46, 0.88, 0, 0.45, -0.155)], BX, BZ, BRY));
    const shelves = [0.065, 0.355, 0.635];
    shelves.forEach((y0, si) => {
      let lx = -0.71;
      while (lx < 0.69) {
        const t = 0.024 + r() * 0.03, h = 0.17 + r() * 0.08, d = 0.19 + r() * 0.05;
        if (lx + t > 0.71) break;
        if (r() < 0.07 && lx < 0.4) { lx += 0.05; continue; }   // a gap now and then
        const lean = r() < 0.08 ? 0.12 : 0;
        const m = spines[Math.floor(r() * spines.length)];
        put(m, ...place([rbox(t, h, d, 0.004, lx + t / 2, y0 + h / 2, 0.02, 0, 0, lean)], BX, BZ, BRY));
        lx += t + 0.003;
      }
      if (si === 1) put(mPages, ...place([box(0.2, 0.004, 0.16, 0.5, y0 + 0.03, 0)], BX, BZ, BRY));
    });
    // on top: a pillar candle on a brass dish, and two books lying flat
    const [cx, cz] = toWorld(-0.5, 0.02, BX, BZ, BRY);
    put(mBrassS, lathe([[0, 0], [0.06, 0], [0.065, 0.012], [0, 0.008]], cx, 0.928, cz, 20));
    candleAt(cx, 0.936, cz, 0.07, 0.03);
    const [fx, fz] = toWorld(0.42, 0.0, BX, BZ, BRY);
    put(cloth[5], rbox(0.24, 0.035, 0.17, 0.004, fx, 0.946, fz, BRY + 0.2));
    put(cloth[1], rbox(0.2, 0.03, 0.15, 0.004, fx, 0.978, fz, BRY - 0.1));
    shadow(1.7, 0.6, BX, BZ, BRY);
  }

  /* lamps: a floor lamp in the corner by the piano, a table lamp beside the plum chair (both really light
     their corner), and a side table with a candlestick by the rose chair */
  const lampLights: THREE.PointLight[] = [];
  const shadeAt = (x: number, y0: number, z: number, r0: number, r1: number, h: number, power: number) => {
    put(mShade, lathe([[r0, y0], [r0 * 0.93, y0 + h * 0.35], [r1, y0 + h], [r1 * 0.9, y0 + h + 0.01]], x, 0, z, 32));
    glows.push(addAt(new THREE.PlaneGeometry(r0 * 3.4, r0 * 3.4), mGlow, x, y0 + h * 0.4, z, 2));
    const l = new THREE.PointLight('#ffc983', power, 4.5, 2); l.position.set(x, y0 + h * 0.4, z); scene.add(l); lampLights.push(l);
  };
  {
    const LX = X0 + 0.45, LZ = -0.62;
    put(mBrassS, lathe([[0, 0], [0.14, 0], [0.14, 0.02], [0.05, 0.05], [0.02, 0.08], [0, 0.08]], LX, 0, LZ, 24), cyl(0.012, 0.012, 1.36, LX, 0.76, LZ, 10));
    shadeAt(LX, 1.36, LZ, 0.23, 0.14, 0.24, 4);
    shadow(0.6, 0.6, LX, LZ);
  }
  const sideTable = (x: number, z: number) => {
    put(mOak, lathe([[0, 0.6], [0.26, 0.6], [0.27, 0.612], [0.258, 0.625], [0, 0.625]], x, 0, z, 32), lathe([[0, 0.04], [0.08, 0.04], [0.04, 0.1], [0.03, 0.3], [0.045, 0.5], [0.03, 0.6], [0, 0.6]], x, 0, z, 16));
    for (let i = 0; i < 3; i++) { const a = i * 2.094 + 1; put(mOak, rbox(0.28, 0.04, 0.05, 0.015, x + Math.cos(a) * 0.11, 0.03, z + Math.sin(a) * 0.11, -a)); }
    shadow(0.8, 0.8, x, z);
  };
  {
    const TX = -2.9, TZ = -0.85;
    sideTable(TX, TZ);
    put(mPorcelain, lathe([[0, 0.625], [0.07, 0.625], [0.075, 0.64], [0.1, 0.72], [0.085, 0.8], [0.03, 0.83], [0.012, 0.86], [0, 0.86]], TX + 0.05, 0, TZ - 0.04, 28));
    put(mBrassS, cyl(0.006, 0.006, 0.1, TX + 0.05, 0.9, TZ - 0.04, 6));
    shadeAt(TX + 0.05, 0.86, TZ - 0.04, 0.17, 0.11, 0.19, 2.6);
    put(cloth[0], rbox(0.2, 0.03, 0.15, 0.004, TX - 0.1, 0.64, TZ + 0.1, 0.5));
  }
  {
    const TX = -2.25, TZ = -8.45;
    sideTable(TX, TZ);
    put(cloth[3], rbox(0.22, 0.03, 0.16, 0.004, TX + 0.06, 0.64, TZ, 0.4));
    put(mBrassS, lathe([[0, 0], [0.045, 0], [0.045, 0.01], [0.015, 0.03], [0.011, 0.18], [0.028, 0.19], [0, 0.195]], TX - 0.08, 0.625, TZ + 0.05, 14));
    candleAt(TX - 0.08, 0.815, TZ + 0.05, 0.16, 0.011);
  }

  /* fig trees in terracotta pots */
  const fig = (x: number, z: number, h: number) => {
    put(mTerracotta, lathe([[0, 0], [0.16, 0], [0.19, 0.3], [0.21, 0.32], [0.21, 0.36], [0.185, 0.36], [0.175, 0.34], [0, 0.34]], x, 0, z, 24));
    { const g = new THREE.CircleGeometry(0.18, 20); g.rotateX(-Math.PI / 2); g.translate(x, 0.335, z); put(mSoil, g); }
    put(mBark, rod(new THREE.Vector3(x, 0.33, z), new THREE.Vector3(x + 0.03, 0.33 + h, z - 0.02), 0.02, 0.012, 8));
    const lv: THREE.BufferGeometry[] = [];
    const n = Math.round(h * 24);
    for (let i = 0; i < n; i++) {
      const k = i / n, y = 0.6 + k * (h - 0.25), a = i * 2.4 + r() * 0.6;
      const g = new THREE.PlaneGeometry(0.2 + r() * 0.06, 0.28 + r() * 0.08);
      g.translate(0, 0.14, 0); g.rotateX(-(0.45 + r() * 0.65)); g.rotateY(a);
      g.translate(x + Math.cos(a) * 0.02, y, z + Math.sin(a) * 0.02);
      lv.push(g);
    }
    put(mLeafS, ...lv);
    shadow(0.7, 0.7, x, z);
  };
  fig(X1 - 0.5, -0.6, 1.25);
  fig(X0 + 0.38, ZB + 0.4, 0.9);

  /* by the fire: a brass screen, fire tools, a basket of logs */
  {
    const FZ = ZB + 0.68;
    put(mScreen, plane(1.46, 0.66, 0, 0.5, FZ));
    put(mBrassS, rbox(1.52, 0.03, 0.03, 0.01, 0, 0.84, FZ), rbox(1.52, 0.03, 0.03, 0.01, 0, 0.17, FZ), rbox(0.03, 0.72, 0.03, 0.01, -0.75, 0.48, FZ), rbox(0.03, 0.72, 0.03, 0.01, 0.75, 0.48, FZ),
      rbox(0.04, 0.02, 0.22, 0.008, -0.72, 0.11, FZ), rbox(0.04, 0.02, 0.22, 0.008, 0.72, 0.11, FZ));
    const TX = 1.3, TZ = ZB + 0.78;
    put(mIron, lathe([[0, 0.1], [0.1, 0.1], [0.1, 0.115], [0.02, 0.13], [0, 0.13]], TX, 0, TZ, 20), cyl(0.009, 0.009, 0.62, TX, 0.43, TZ, 8));
    { const g = new THREE.TorusGeometry(0.03, 0.006, 6, 16); g.translate(TX, 0.76, TZ); put(mBrassS, g); }
    for (const [ox, oz] of [[0.045, 0], [-0.03, 0.035], [-0.02, -0.04]]) put(mIron, rod(new THREE.Vector3(TX + ox * 0.5, 0.72, TZ + oz * 0.5), new THREE.Vector3(TX + ox, 0.16, TZ + oz), 0.005));
    put(mBrassS, box(0.07, 0.09, 0.006, TX + 0.045, 0.16, TZ));
    const KX = -1.3, KZ = ZB + 0.8;
    put(mBasket, lathe([[0.2, 0.1], [0.23, 0.4]], KX, 0, KZ, 24), lathe([[0, 0.1], [0.2, 0.1]], KX, 0, KZ, 24));
    for (let i = 0; i < 5; i++) { const g = new THREE.CylinderGeometry(0.05 + r() * 0.015, 0.05 + r() * 0.015, 0.44, 10); g.rotateZ(Math.PI / 2 + (r() - 0.5) * 0.4); g.rotateY((r() - 0.5) * 0.6); g.translate(KX + (r() - 0.5) * 0.1, 0.2 + i * 0.05, KZ + (r() - 0.5) * 0.14); put(mBark, g); }
  }

  /* windows: night sky, frame, sill; velvet curtains on brass rods, gathered by tie-backs */
  for (const x of [-2.5, 2.5]) {
    add(plane(1.3, 1.3, x, 1.8, 0.02, Math.PI), mSky);
    add(merge([box(1.36, 0.08, 0.12, x, 1.15, -0.04), box(1.36, 0.08, 0.12, x, 2.45, -0.04), box(1.3, 0.05, 0.1, x, 1.8, -0.04)]), mWood);   // a rail across, no upright: no cross
    put(std({ color: '#cfe4ea', roughness: 0.03, transparent: true, opacity: 0.16, depthWrite: false, envMapIntensity: 1.6 }), plane(1.3, 1.3, x, 1.8, -0.005, Math.PI));
    put(mBrassS, rbox(0.05, 0.03, 0.02, 0.006, x + 0.05, 1.8, -0.1), lathe([[0, 0], [0.008, 0], [0.008, 0.05], [0, 0.05]], x + 0.07, 1.785, -0.1, 8));
    put(mOak, rbox(1.46, 0.04, 0.16, 0.01, x, 1.13, -0.1));
    for (const side of [-1, 1]) {
      const g = new THREE.PlaneGeometry(0.44, 1.72, 30, 10);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const u = (pos.getX(i) + 0.22) / 0.44, v = (pos.getY(i) + 0.86) / 1.72;
        const gather = 1 - 0.5 * Math.exp(-Math.pow((v - 0.36) / 0.13, 2));
        pos.setX(i, pos.getX(i) * gather - side * (1 - gather) * 0.08);
        pos.setZ(i, Math.sin(u * Math.PI * 7) * 0.028 * (0.55 + 0.45 * v));
      }
      g.computeVertexNormals(); g.rotateY(Math.PI); g.translate(x + side * 0.8, 1.74, -0.2);
      put(mCurtainS, g);
      put(mBrassS, rbox(0.24, 0.04, 0.07, 0.015, x + side * 0.8, 1.24, -0.2));
    }
    put(mBrassS, rod(new THREE.Vector3(x - 1.0, 2.62, -0.22), new THREE.Vector3(x + 1.0, 2.62, -0.22), 0.014, 0.014, 10));
    for (const side of [-1, 1]) { const g = new THREE.SphereGeometry(0.03, 12, 10); g.translate(x + side * 1.02, 2.62, -0.22); put(mBrassS, g); }
  }
  // a little potted flower on the right sill
  put(mTerracotta, lathe([[0, 0], [0.05, 0], [0.065, 0.1], [0, 0.1]], 2.85, 1.15, -0.12, 16));
  for (let i = 0; i < 6; i++) { const g = new THREE.SphereGeometry(0.022, 8, 6); g.translate(2.85 + (r() - 0.5) * 0.07, 1.3 + r() * 0.06, -0.12 + (r() - 0.5) * 0.07); put(mRoseS, g); }

  // the open front door and the village outside
  {   // a panelled door standing open: four raised panels a side, three hinges, a brass knob on each face; threshold
    put(mWood, rbox(0.055, 2.28, 1.18, 0.008, -0.6, 1.15, -0.62));
    const pnl: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) for (const [py, ph] of [[0.6, 0.7], [1.62, 0.95]]) for (const pz of [-0.33, -0.91]) pnl.push(rbox(0.016, ph, 0.42, 0.007, -0.6 + sx * 0.033, py, pz));
    put(mOak, ...pnl);
    const hw: THREE.BufferGeometry[] = [];
    for (const y of [0.3, 1.15, 2.0]) hw.push(cyl(0.011, 0.011, 0.11, -0.6, y, -0.025, 10));
    for (const sx of [-1, 1]) { const k = new THREE.SphereGeometry(0.03, 14, 10); k.translate(-0.6 + sx * 0.085, 1.0, -1.1); hw.push(k, rod(V(-0.6, 1.0, -1.1), V(-0.6 + sx * 0.06, 1.0, -1.1), 0.009), lathe([[0, 0], [0.034, 0], [0.034, 0.006], [0, 0.008]], 0, 0, 0, 16).rotateZ(sx * -Math.PI / 2).translate(-0.6 + sx * 0.028, 1.0, -1.1)); }
    put(mBrassS, ...hw);
    put(mOak, rbox(1.2, 0.025, 0.16, 0.008, 0, 0.0125, -0.07));
  }
  bins.forEach((list, m) => add(merge(list), m));
  { const sm = add(merge(shadows), mShadow); sm.renderOrder = 1; }
  if (outsideImg) {
    const ot = keep(new THREE.Texture(outsideImg)); ot.colorSpace = THREE.SRGBColorSpace; ot.needsUpdate = true;
    const og = plane(4.2, 2.36, 0.2, 1.1, 2.2, Math.PI);
    const uv = og.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, 0.18 + uv.getX(k) * 0.42, 0.18 + uv.getY(k) * 0.42);
    add(og, keep(new THREE.MeshBasicMaterial({ map: ot, toneMapped: false })));
  } else add(plane(1.2, 2.3, 0, 1.15, 0.5, Math.PI), mSky);

  /* ---------------- light */
  scene.add(new THREE.HemisphereLight('#fff3df', '#6b4630', 1.35));
  scene.add(new THREE.AmbientLight('#ffe9cc', 0.5));
  const fireLight = new THREE.PointLight('#ff9a4a', 16, 0, 2); fireLight.position.set(0, 0.8, ZB + 1.0); scene.add(fireLight);
  const chLight = new THREE.PointLight('#ffd6a0', 20, 0, 2); chLight.position.set(0, H - 0.75, -5.6); scene.add(chLight);
  const frontLight = new THREE.PointLight('#ffe2bd', 9, 0, 2); frontLight.position.set(0, 2.6, -2.2); scene.add(frontLight);

  /* ---------------- the walk: doorway → left wall → back wall + fireplace → right wall → look back */
  const eye = 1.6;
  const keys: { pos: THREE.Vector3; look: THREE.Vector3; photo: number }[] = [];
  const view = (i: number, dist: number) => { const s = slots[i]; return { pos: new THREE.Vector3(s.x + s.nx * dist, eye, s.z + s.nz * dist), look: new THREE.Vector3(s.x, s.y - 0.05, s.z), photo: i }; };
  let dist = 2.35;
  const rebuild = () => {
    keys.length = 0;
    keys.push({ pos: new THREE.Vector3(0, eye, -0.7), look: new THREE.Vector3(0, 1.45, ZB), photo: -1 });
    for (let i = 0; i < 5; i++) keys.push(view(i, dist));
    keys.push(view(5, dist));
    keys.push({ pos: new THREE.Vector3(0, 1.55, ZB + 3.2), look: new THREE.Vector3(0, 1.45, ZB), photo: -1 });
    keys.push(view(6, dist));
    for (let i = 7; i < 12; i++) keys.push(view(i, dist));
    keys.push({ pos: new THREE.Vector3(0.3, eye, -6.6), look: new THREE.Vector3(-0.4, 1.4, 0), photo: -1 });
  };
  rebuild();
  let curve = new THREE.CatmullRomCurve3(keys.map((k) => k.pos), false, 'centripetal', 0.5);
  let focusIdx = -1;
  const tmpLook = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let envMade = false;
  let aa = false, aaRT: THREE.WebGLRenderTarget | null = null;
  const aaSize = new THREE.Vector2();
  const blit = (() => {
    const material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: { src: { value: null } },
      vertexShader: 'precision highp float;\nin vec3 position;\nvoid main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'precision highp float;\nuniform sampler2D src;\nout vec4 o;\nvoid main() { o = texelFetch(src, ivec2(gl_FragCoord.xy), 0); }',
    });
    const q = new THREE.Mesh(keep(new THREE.PlaneGeometry(2, 2)), material); q.frustumCulled = false;
    const sc = new THREE.Scene(); sc.add(q);
    return { scene: sc, camera: new THREE.Camera(), material };
  })();
  /** boxes (0..1) in a cylindrical panorama around the camera facing fwd: photos (corners + edge midpoints, since
   *  straight edges bow on a cylinder) and the piano (a grid of points through its box, the ones in front only:
   *  from the first stop it reaches out beside the camera) */
  const boxesIn = (pw: number, ph: number, fc: number, fwd: THREE.Vector3, rgt: THREE.Vector3, full = false): Boxes => {
    const d = new THREE.Vector3();
    const toPano = (c: THREE.Vector3) => {
      d.subVectors(c, camera.position);
      const lx = d.dot(rgt), lz = d.dot(fwd), hz = Math.hypot(lx, lz);
      if (full ? hz < 0.05 : lz < 0.05) return null;
      return [0.5 + (fc * Math.atan2(lx, lz)) / pw, 0.5 - (fc * d.y) / hz / ph];
    };
    const bbox = (pts: THREE.Vector3[], all: boolean) => {
      let x0 = 9, y0 = 9, x1 = -9, y1 = -9, n = 0;
      for (const c of pts) {
        const q = toPano(c);
        if (!q) { if (all) return null; continue; }
        n++; x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]);
      }
      if (full && x1 - x0 > 0.5) return null;   // straddles the seam behind
      return n && x1 > 0 && x0 < 1 && y1 > 0 && y0 < 1 ? [x0, y0, x1, y1].map((v) => +v.toFixed(4)) : null;
    };
    const gridOf = (b: THREE.Box3, nx: number, ny: number, nz: number) => {
      const g: THREE.Vector3[] = [];
      for (let a = 0; a <= nx; a++) for (let q = 0; q <= ny; q++) for (let c = 0; c <= nz; c++) g.push(V(THREE.MathUtils.lerp(b.min.x, b.max.x, a / nx), THREE.MathUtils.lerp(b.min.y, b.max.y, q / ny), THREE.MathUtils.lerp(b.min.z, b.max.z, c / nz)));
      return g;
    };
    const rects: { i: number; r: number[] }[] = [];
    corners.forEach((cs, i) => { const r = bbox(cs.flatMap((c, k) => [c, c.clone().lerp(cs[(k + 1) % 4], 0.5)]), true); if (r) rects.push({ i, r }); });
    const grid: THREE.Vector3[] = [];
    for (let a = 0; a <= 6; a++) for (let b = 0; b <= 4; b++) for (let c = 0; c <= 6; c++) {
      grid.push(new THREE.Vector3(THREE.MathUtils.lerp(pianoBox.min.x, pianoBox.max.x, a / 6), THREE.MathUtils.lerp(pianoBox.min.y, pianoBox.max.y, b / 4), THREE.MathUtils.lerp(pianoBox.min.z, pianoBox.max.z, c / 6)));
    }
    const objs: { i: number; r: number[] }[] = [];
    SPOTS.forEach((sp, i) => { const r = bbox(gridOf(sp.box, 4, 4, 4), false); if (r) objs.push({ i, r }); });
    return { rects, piano: bbox(grid, false), objs };
  };
  // at the piano: eye over the bench looking down ~24° at the keys and the songbook, far enough back that
  // the whole keyboard fits the screen width
  const piano = { a: 0, pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
  const tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3();
  const pianoPose = () => {
    const T = toW(V(0, 0.99, -0.73));
    const vh = THREE.MathUtils.degToRad(camera.fov) / 2, hh = Math.atan(Math.tan(vh) * camera.aspect);
    // landscape: the whole keyboard; portrait (phones): the songbook and the middle of the keyboard, readable
    const d = Math.max((camera.aspect < 1 ? 0.3 : 0.84) / Math.tan(hh), 0.42 / Math.tan(vh));
    piano.pos.copy(T).add(new THREE.Vector3(0, Math.sin(0.42), -Math.cos(0.42)).applyAxisAngle(new THREE.Vector3(0, 1, 0), PR).multiplyScalar(d));
    piano.quat.setFromRotationMatrix(new THREE.Matrix4().lookAt(piano.pos, T, up));
  };
  pianoPose();
  // the room's things you can look at closely (order = data/roomObjects): a box to click, the point to look at, the
  // side the camera stands (yaw: 0 = towards the door), how far, how high (radians), and how far it swings round
  type Spot = { box: THREE.Box3; target: THREE.Vector3; dir: number; dist: number; elev: number; swing: number };
  const BX = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1));
  const SPOT_BY_ID: Record<string, Spot> = {
    'table': { box: BX(-0.62, 0, -6.82, 0.62, 0.85, -5.58), target: V(0, 0.56, -6.2), dir: 0, dist: 1.35, elev: 0.55, swing: 0.75 },
    'rose-chair': { box: BX(-1.9, 0, -8.25, -0.8, 1.3, -7.15), target: V(-1.35, 0.62, -7.7), dir: Math.atan2(-0.12, -1), dist: 1.75, elev: 0.33, swing: 0.55 },
    'plum-chair': { box: BX(0.8, 0, -8.25, 1.9, 1.3, -7.15), target: V(1.35, 0.62, -7.7), dir: Math.atan2(0.12, -1), dist: 1.75, elev: 0.33, swing: 0.55 },
    'sideboard': { box: BX(3.46, 0, -4.5, 4.0, 1.05, -3.0), target: V(3.62, 0.74, -3.75), dir: -Math.PI / 2, dist: 1.45, elev: 0.42, swing: 0.7 },
    'bookcase': { box: BX(-3.98, 0, -8.03, -3.58, 1.15, -6.47), target: V(-3.72, 0.55, -7.25), dir: Math.PI / 2, dist: 1.5, elev: 0.25, swing: 0.7 },
    'fireplace': { box: BX(-1.7, 0, ZB, 1.7, 3.15, ZB + 1.05), target: V(0, 1.45, ZB + 0.45), dir: 0, dist: 3.1, elev: 0.12, swing: 0.55 },
    'chandelier': { box: BX(-0.66, H - 1.12, -6.26, 0.66, H, -4.94), target: V(0, H - 0.8, -5.6), dir: 0, dist: 1.7, elev: -0.3, swing: 0.8 },
    'microphone': { box: BX(1.6, 0, -9.15, 2.0, 1.6, -8.75), target: V(1.8, 1.2, -8.95), dir: Math.atan2(-0.35, 0.94), dist: 0.95, elev: 0.1, swing: 0.6 },
    'floor-lamp': { box: BX(-3.8, 0, -0.87, -3.3, 1.66, -0.37), target: V(-3.55, 1.05, -0.62), dir: Math.atan2(0.5, -0.87), dist: 1.45, elev: 0.12, swing: 0.45 },
    'side-table': { box: BX(-3.2, 0, -1.15, -2.6, 1.1, -0.55), target: V(-2.85, 0.75, -0.9), dir: Math.atan2(0.55, -0.83), dist: 1.15, elev: 0.5, swing: 0.4 },
  };
  const SPOTS: Spot[] = roomObjects.map((o) => SPOT_BY_ID[o.id]);
  const focus = { i: -1, a: 0, orbit: 0, tilt: 0 };
  const turn = { yaw: 0, pitch: 0 };
  const spotPos = new THREE.Vector3(), spotQuat = new THREE.Quaternion();
  const spotPose = (i: number, orbit: number, tilt: number) => {
    const sp = SPOTS[i], yaw = sp.dir + orbit * sp.swing, el = sp.elev + tilt * 0.12;
    const d = sp.dist * (camera.aspect < 1 ? 1.5 : 1);
    spotPos.set(sp.target.x + Math.sin(yaw) * Math.cos(el) * d, sp.target.y + Math.sin(el) * d, sp.target.z + Math.cos(yaw) * Math.cos(el) * d);
    spotPos.x = THREE.MathUtils.clamp(spotPos.x, X0 + 0.25, X1 - 0.25); spotPos.z = THREE.MathUtils.clamp(spotPos.z, ZB + 0.25, -0.25); spotPos.y = THREE.MathUtils.clamp(spotPos.y, 0.3, H - 0.25);
    // aim a little beside the thing so it sits clear of the card (card bottom-left: the thing right of centre;
    // portrait screens, card at the bottom: the thing above centre)
    const toT = tmpV.subVectors(sp.target, spotPos), dd = toT.length();
    const side = new THREE.Vector3().crossVectors(toT, up).normalize();
    const aim = camera.aspect < 1 ? sp.target.clone().addScaledVector(up, -0.2 * dd) : sp.target.clone().addScaledVector(side, -0.17 * dd);
    spotQuat.setFromRotationMatrix(new THREE.Matrix4().lookAt(spotPos, aim, up));
  };

  return {
    render(renderer) {
      if (!envMade) {   // a soft room environment for the reflections on lacquer, brass, chrome and glass
        envMade = true;
        const pm = new THREE.PMREMGenerator(renderer);
        scene.environment = keep(pm.fromScene(new RoomEnvironment(), 0.04).texture);
        pm.dispose();
      }
      if (!aa) { renderer.render(scene, camera); return; }
      // antialiased: render into a 4× multisampled target (flagged like an XR target so three tone-maps and
      // encodes into it exactly as for the screen), then copy it to the screen as is
      renderer.getDrawingBufferSize(aaSize);
      if (!aaRT || aaRT.width !== aaSize.x || aaRT.height !== aaSize.y) {
        aaRT?.dispose();
        aaRT = new THREE.WebGLRenderTarget(aaSize.x, aaSize.y, { samples: 4 });
        aaRT.texture.colorSpace = THREE.SRGBColorSpace; aaRT.texture.internalFormat = 'RGBA8';
        (aaRT as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
        blit.material.uniforms.src.value = aaRT.texture;
      }
      renderer.setRenderTarget(aaRT);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(blit.scene, blit.camera);
    },
    setAA(on) { aa = on; },
    setSize(w, h) {
      camera.aspect = w / h;
      camera.fov = w / h < 1 ? 70 : 58;
      camera.updateProjectionMatrix();
      const d = w / h < 1 ? 3.2 : 2.35;
      if (d !== dist) { dist = d; rebuild(); curve = new THREE.CatmullRomCurve3(keys.map((k) => k.pos), false, 'centripetal', 0.5); }
      pianoPose();
    },
    setPiano(a) { piano.a = a; },
    pianoHit(x, y) {
      ndc.set(x * 2 - 1, 1 - y * 2);
      raycaster.setFromCamera(ndc, camera);
      const hp = raycaster.ray.intersectBox(pianoBox, tmpV);
      if (!hp) return false;
      const ph = raycaster.intersectObjects([photoMesh, frameMesh], false)[0];
      return !ph || ph.distance > hp.distanceTo(raycaster.ray.origin);
    },
    pianoQuads() {
      camera.updateMatrixWorld();
      const pr = (v: THREE.Vector3) => { proj.copy(v).project(camera); return [+((proj.x + 1) / 2).toFixed(5), +((1 - proj.y) / 2).toFixed(5)]; };
      return { sheet: sbCorners.map(pr), keys: keyCorners.map(pr) };
    },
    setSong(i) { drawSong(i); },
    update(t, walk, mx, my, level) {
      const K = keys.length;
      const k = Math.min(K - 1.0001, Math.max(0, walk * (K - 1)));
      const i = Math.floor(k), f = k - i;
      const e = THREE.MathUtils.smoothstep(f, 0.18, 0.82);
      const pos = curve.getPoint((i + e) / (K - 1));
      tmpLook.lerpVectors(keys[i].look, keys[i + 1].look, e);
      focusIdx = keys[e < 0.5 ? i : i + 1].photo;
      // look around with the pointer (turn the head: yaw about the vertical, then pitch), a gentle breathing sway
      right.subVectors(tmpLook, pos).normalize().cross(up).normalize();
      pos.addScaledVector(right, Math.sin(t * 0.4) * 0.02);
      pos.y += Math.sin(t * 0.8) * 0.008;
      camera.position.copy(pos);
      camera.lookAt(tmpLook);
      camera.rotateOnWorldAxis(up, -(turn.yaw + LOOK.yaw * lookCurve((mx - 0.5) * 2)));
      camera.rotateX(THREE.MathUtils.clamp(turn.pitch - LOOK.pitch * lookCurve((my - 0.5) * 2), -0.5, 0.5));
      if (piano.a > 0) {   // sitting down at the piano / getting up again
        const e = THREE.MathUtils.smootherstep(piano.a, 0, 1);
        tmpQ.copy(camera.quaternion);
        camera.position.lerp(piano.pos, e);
        camera.quaternion.slerpQuaternions(tmpQ, piano.quat, e);
      }
      if (focus.i >= 0 && focus.a > 0) {   // gliding to / round one of the room's things
        spotPose(focus.i, focus.orbit, focus.tilt);
        const e = THREE.MathUtils.smootherstep(focus.a, 0, 1);
        tmpQ.copy(camera.quaternion);
        camera.position.lerp(spotPos, e);
        camera.quaternion.slerpQuaternions(tmpQ, spotQuat, e);
      }
      // fire and candles
      const fl = 0.86 + 0.1 * Math.sin(t * 9.1) + 0.06 * Math.sin(t * 17.3 + 1.2);
      fireLight.intensity = 16 * fl * (1 + level * 0.6);
      chLight.intensity = 20 * (0.97 + 0.03 * Math.sin(t * 7.3)) * (1 + level * 0.4);
      flames.forEach((m, j) => { m.scale.set(1 + 0.08 * Math.sin(t * 7 + j), 0.85 + 0.25 * Math.abs(Math.sin(t * (5 + j) + j * 2)), 1); });
      candleFlames.forEach((m, j) => { m.scale.y = 0.85 + 0.2 * Math.sin(t * (8 + (j % 5)) + j); m.lookAt(camera.position.x, m.position.y, camera.position.z); });
      (mGlow as THREE.MeshBasicMaterial).opacity = 0.42 + 0.06 * Math.sin(t * 6.1) + level * 0.3;
      hearthGlow.scale.setScalar(0.95 + 0.08 * fl);
      chGlow.lookAt(camera.position);
      if (record) record.rotation.y = -t * 3.49;   // 33⅓ turns a minute
      glows.forEach((m) => m.lookAt(camera.position));
    },
    focus: () => focusIdx,
    pick(x, y) {
      ndc.set(x * 2 - 1, 1 - y * 2);
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.intersectObjects([photoMesh, frameMesh], false)[0];
      if (!hit || hit.faceIndex == null) return -1;
      return Math.floor(hit.faceIndex / (hit.object === photoMesh ? 2 : 12));
    },
    panoRects(pw, ph, fc, full = false) {
      camera.updateMatrixWorld();
      const fwd = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
      return boxesIn(pw, ph, fc, fwd, new THREE.Vector3().crossVectors(fwd, up).normalize(), full);
    },
    setTurn(yaw, pitch) { turn.yaw = yaw; turn.pitch = pitch; },
    setFocus(i, a, orbit, tilt) { focus.i = i; focus.a = a; focus.orbit = orbit; focus.tilt = tilt; },
    objectHit(x, y) {
      ndc.set(x * 2 - 1, 1 - y * 2);
      raycaster.setFromCamera(ndc, camera);
      const ph = raycaster.intersectObjects([photoMesh, frameMesh], false)[0];
      let best = -1, bd = ph ? ph.distance : Infinity;
      SPOTS.forEach((sp, i) => { const hp = raycaster.ray.intersectBox(sp.box, tmpV); if (hp) { const dd = hp.distanceTo(raycaster.ray.origin); if (dd < bd) { bd = dd; best = i; } } });
      return best;
    },
    panorama(renderer, pw, ph, fc, full = false) {
      camera.updateMatrixWorld();
      const fwd = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
      const rgt = new THREE.Vector3().crossVectors(fwd, up).normalize();
      // 1. a cube map around the eye. Marked as an XR target so three tone-maps and sRGB-encodes into it
      //    exactly as it does for the screen (photos untouched, glows blended the same); stored as plain RGBA8
      const crt = new THREE.WebGLCubeRenderTarget(1536, { generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      crt.texture.colorSpace = THREE.SRGBColorSpace;
      crt.texture.internalFormat = 'RGBA8';
      (crt as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
      const cc = new THREE.CubeCamera(0.05, 60, crt);
      cc.position.copy(camera.position);
      cc.updateMatrixWorld();
      cc.update(renderer, scene);
      // 2. unwrap it onto a cylinder around the vertical
      const mat = new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
        uniforms: { cube: { value: crt.texture }, fwd: { value: fwd }, rgt: { value: rgt }, size: { value: new THREE.Vector2(pw, ph) }, fc: { value: fc } },
        vertexShader: 'precision highp float;\nin vec3 position;\nvoid main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: `precision highp float;
uniform samplerCube cube; uniform vec3 fwd; uniform vec3 rgt; uniform vec2 size; uniform float fc;
out vec4 outColor;
void main() {
  vec2 p = gl_FragCoord.xy - size * 0.5;
  float th = p.x / fc;
  vec3 d = cos(th) * fwd + sin(th) * rgt + vec3(0.0, p.y / fc, 0.0);
  outColor = vec4(texture(cube, d).rgb, 1.0);
}`,
      });
      const quadGeo = new THREE.PlaneGeometry(2, 2);
      const quad = new THREE.Mesh(quadGeo, mat); quad.frustumCulled = false;
      const qs = new THREE.Scene(); qs.add(quad);
      const rt = new THREE.WebGLRenderTarget(pw, ph, { depthBuffer: false });
      renderer.setRenderTarget(rt);
      renderer.render(qs, new THREE.Camera());
      const buf = new Uint8Array(pw * ph * 4);
      renderer.readRenderTargetPixels(rt, 0, 0, pw, ph, buf);
      renderer.setRenderTarget(null);
      [crt, rt, mat, quadGeo].forEach((d) => d.dispose());
      const canvas = document.createElement('canvas'); canvas.width = pw; canvas.height = ph;
      const g = canvas.getContext('2d')!;
      const img = g.createImageData(pw, ph);
      for (let y = 0; y < ph; y++) img.data.set(buf.subarray((ph - 1 - y) * pw * 4, (ph - y) * pw * 4), y * pw * 4);
      g.putImageData(img, 0, 0);
      return { canvas, ...boxesIn(pw, ph, fc, fwd, rgt, full) };
    },
    photoRects() {
      const out: { i: number; r: number[] }[] = [];
      camera.updateMatrixWorld();
      corners.forEach((cs, i) => {
        let x0 = 1, y0 = 1, x1 = 0, y1 = 0, behind = false;
        for (const c of cs) {
          proj.copy(c).project(camera);
          if (proj.z > 1) { behind = true; break; }
          const sx = (proj.x + 1) / 2, sy = (1 - proj.y) / 2;
          x0 = Math.min(x0, sx); y0 = Math.min(y0, sy); x1 = Math.max(x1, sx); y1 = Math.max(y1, sy);
        }
        if (behind || x1 < 0 || x0 > 1 || y1 < 0 || y0 > 1 || Math.min(1, x1) - Math.max(0, x0) < 0.02 || Math.min(1, y1) - Math.max(0, y0) < 0.02) return;
        out.push({ i, r: [x0, y0, x1, y1].map((v) => +Math.min(1, Math.max(0, v)).toFixed(3)) });
      });
      return out;
    },
    dispose() { disposables.forEach((d) => d.dispose()); aaRT?.dispose(); blit.material.dispose(); scene.clear(); },
  };
}
