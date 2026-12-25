/**
 * The street outside the house (homepage tour):
 *  · looking round the village: the pointer, a drag (or a sideways swipe) and the arrow / WASD keys turn the view;
 *    nearer things slide against farther ones (depth parallax)
 *  · music drifting out of the main house's lit windows, some of it curling down to the door
 *  · the door itself can be clicked: it opens and you walk in (slower while it swings open)
 * The view math is the scene shader's (scene.ts FS_SCENE mapUV), so the live WebGL street, the recorded frames and
 * the 2D parallax layers for browsers without WebGL (tools/street_layers.py) all line up.
 */
import STREET from '../data/street.json';

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** the tour's timings, in scroll units (see scene.ts) */
export const T = { copyOut: [0.01, 0.06], approach: [0.025, 0.25], door: [0.2, 0.29], through: [0.27, 0.355], fade: [0.3, 0.345], roomIn: [0.345, 0.39], walk: [0.388, 0.985] } as const;
export const IMG_ASP = 1672 / 941;
/** a full look: lean in by `zoom`, turn by `pan` of the room that leaves, and slide nearer things against farther ones
 *  by `px` / `py` per unit of depth */
export const LOOK3 = { zoom: 0.18, pan: 0.7, px: 0.08, py: 0.045 };
/** the recorded street can be looked round only where its frames still show the painting whole (zoom 1) */
export const SEQ_LOOK_END = 0.022;
/** the depth at the door in the shader's depth map (scene.ts reads it from maps.png; the recorded tour has no maps) */
export const DREF = 0.3882;
/** the main house's lit windows (0..1 of the painting), their depth, and how much music comes out of each */
const WINDOWS = [
  { r: [1196 / 1672, 204 / 941, 1306 / 1672, 310 / 941], d: 0.353, rate: 0.9 },
  { r: [1102 / 1672, 502 / 941, 1238 / 1672, 640 / 941], d: 0.353, rate: 1.35 },
];

export type View = { vx: number; vy: number; zoom: number; span: [number, number]; par: [number, number]; dRef: number };
export type Box = { ox: number; oy: number; dw: number; dh: number };

/** the street camera at tour position p, for a view of this aspect, before any look (scene.ts frame()) */
export function streetView(p: number, aspect: number, doorC: number[], dRef: number): View {
  const approach = smooth(T.approach[0], T.approach[1], p), through = smooth(T.through[0], T.through[1], p);
  const zoom = lerp(1, 2.8, approach) * lerp(1, 4.2, through);
  const span: [number, number] = aspect > IMG_ASP ? [1, IMG_ASP / aspect] : [aspect / IMG_ASP, 1];
  const base = aspect < 1 ? [0.735, 0.52] : [0.5, 0.5];
  const fm = smooth(0.03, 0.3, p);
  const hx = span[0] / 2 / zoom, hy = span[1] / 2 / zoom;
  return { vx: clamp(lerp(base[0], doorC[0], fm), hx, 1 - hx), vy: clamp(lerp(base[1], doorC[1], fm), hy, 1 - hy), zoom, span, par: [0, 0], dRef };
}
/** the same camera turned by a look (lx, ly in −1…1: right / down positive) */
export function looked(v: View, lx: number, ly: number): View {
  const Z = 1 + LOOK3.zoom * Math.min(1, Math.hypot(lx, ly));
  const zoom = v.zoom * Z;
  const room = (1 - 1 / Z) / v.zoom;
  const hx = v.span[0] / 2 / zoom, hy = v.span[1] / 2 / zoom;
  return {
    ...v, zoom,
    vx: clamp(v.vx + lx * LOOK3.pan * (v.span[0] / 2) * room, hx, 1 - hx),
    vy: clamp(v.vy + ly * LOOK3.pan * (v.span[1] / 2) * room, hy, 1 - hy),
    par: [v.par[0] + LOOK3.px * lx, v.par[1] + LOOK3.py * ly],
  };
}
export const zdOf = (v: View, d: number) => 1 + (v.zoom - 1) * clamp(1 + 1.3 * (d - v.dRef), 0.25, 2.4);
/** where a point of the painting (u, w at depth d) shows, 0..1 across the view: the shader's mapUV, inverted */
export function project(v: View, u: number, w: number, d: number): [number, number] {
  const zd = zdOf(v, d);
  return [(u - v.vx - v.par[0] * (d - 0.4)) * zd / v.span[0] + 0.5, (w - v.vy - v.par[1] * (d - 0.4)) * zd / v.span[1] + 0.5];
}

/* ================================================================== the look: pointer, drag, keys */
export type Look = ReturnType<typeof bindLook>;
/** opts.enabled: the street is what is on screen; opts.wake: something moved (start the frame loop) */
export function bindLook(surface: HTMLElement, opts: { enabled: () => boolean; wake: () => void; openDoor: () => void }, cleanups: Array<() => void>) {
  const fine = matchMedia('(pointer: fine)').matches;
  const SOFT = 0.3;   // how far the pointer alone turns (a drag or the keys go all the way)
  const s = { x: 0, y: 0, soft: [0, 0], off: [0, 0], keys: new Set<string>(), drag: false, moved: false, suppress: false, px: 0, py: 0, sx: 0, sy: 0, id: -1, busy: false };
  const onPointer = (e: PointerEvent) => {
    if (fine && e.pointerType === 'mouse') { s.soft = [clamp((e.clientX / innerWidth - 0.5) * 2, -1, 1) * SOFT, clamp((e.clientY / innerHeight - 0.5) * 2, -1, 1) * SOFT]; if (opts.enabled()) opts.wake(); }
    if (!s.drag || e.pointerId !== s.id) return;
    const dx = e.clientX - s.px, dy = e.clientY - s.py; s.px = e.clientX; s.py = e.clientY;
    if (!s.moved && Math.hypot(e.clientX - s.sx, e.clientY - s.sy) > 6) { s.moved = true; surface.classList.add('is-dragging'); }
    if (!s.moved) return;
    // grab the village and pull it: dragging to the right turns you to the left
    const r = surface.getBoundingClientRect();
    s.off[0] = clamp(s.off[0] - (dx / Math.max(1, r.width)) * 2.6, -1.3, 1.3);
    if (e.pointerType === 'mouse') s.off[1] = clamp(s.off[1] - (dy / Math.max(1, r.height)) * 2.6, -1.3, 1.3);
    opts.wake();
  };
  const onDown = (e: PointerEvent) => {
    if (!opts.enabled() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (e.pointerType === 'mouse') e.preventDefault();   // a drag must not select the page's text
    Object.assign(s, { drag: true, moved: false, px: e.clientX, py: e.clientY, sx: e.clientX, sy: e.clientY, id: e.pointerId });
  };
  const onUp = (e: PointerEvent) => {
    if (!s.drag || e.pointerId !== s.id) return;
    s.drag = false; surface.classList.remove('is-dragging');
    if (s.moved) { s.suppress = true; setTimeout(() => (s.suppress = false), 60); }
  };
  const onOut = (e: MouseEvent) => { if (!e.relatedTarget) { s.soft = [0, 0]; opts.wake(); } };
  const KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1] };
  const typing = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable], dialog');
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]') || !opts.enabled()) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k === 'Enter' && (e.target === document.body || e.target === surface)) { e.preventDefault(); opts.openDoor(); return; }
    const dir = KEYS[k];
    if (!dir) return;
    // looking down as far as it goes, the down arrow walks on again (the page scrolls as usual)
    if (k === 'ArrowDown' && s.soft[1] + s.off[1] >= 0.995) return;
    e.preventDefault();
    s.keys.add(k); opts.wake();
  };
  const onKeyUp = (e: KeyboardEvent) => { s.keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); };
  const onBlur = () => s.keys.clear();
  surface.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onPointer, { passive: true });
  window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
  document.addEventListener('mouseout', onOut);
  document.addEventListener('keydown', onKey); document.addEventListener('keyup', onKeyUp); window.addEventListener('blur', onBlur);
  cleanups.push(() => {
    surface.removeEventListener('pointerdown', onDown); window.removeEventListener('pointermove', onPointer);
    window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp); document.removeEventListener('mouseout', onOut);
    document.removeEventListener('keydown', onKey); document.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', onBlur);
  });
  return {
    get x() { return s.x; }, get y() { return s.y; },
    /** still turning (or a key is held) */
    get busy() { return s.busy; },
    get dragged() { return s.suppress || s.moved; },
    /** per frame: keys turn at a steady rate, the view eases to where it is asked to look */
    step(dtMs: number) {
      const dt = Math.min(0.1, dtMs / 1000);
      let kx = 0, ky = 0;
      for (const k of s.keys) { const d = KEYS[k]; if (d) { kx += d[0]; ky += d[1]; } }
      if (!opts.enabled()) s.keys.clear();
      s.off[0] = clamp(s.off[0] + kx * dt * 1.1, -1 - s.soft[0], 1 - s.soft[0]);
      s.off[1] = clamp(s.off[1] + ky * dt * 1.1, -1 - s.soft[1], 1 - s.soft[1]);
      const tx = clamp(s.soft[0] + s.off[0], -1, 1), ty = clamp(s.soft[1] + s.off[1], -1, 1);
      const e = 1 - Math.exp(-dt * (s.drag ? 14 : 6));
      s.x += (tx - s.x) * e; s.y += (ty - s.y) * e;
      if (Math.abs(tx - s.x) < 0.0004) s.x = tx;
      if (Math.abs(ty - s.y) < 0.0004) s.y = ty;
      s.busy = s.keys.size > 0 || s.x !== tx || s.y !== ty;
      return s;
    },
    /** back to straight ahead (walking in) */
    reset() { s.off = [0, 0]; s.keys.clear(); },
    /** straight ahead at once (recording the tour) */
    zero() { s.off = [0, 0]; s.soft = [0, 0]; s.keys.clear(); s.x = s.y = 0; s.busy = false; },
  };
}

/* ================================================================== the recorded street's parallax layers */
type Layer = { plane: number[]; dm: number };
const S = STREET as unknown as { fw: number; fh: number; pad: number; far: { w: number; h: number }; layers: Layer[]; sprites: number[][]; atlas: { w: number; h: number } };
/** the first recorded frame cut into depth layers (tools/street_layers.py), drawn with the view's parallax on a 2D
 *  canvas of its own over the frames (at about the frames' own resolution: they are 1280 px wide) */
export function streetLayers(canvas: HTMLCanvasElement) {
  // opaque: it covers the frames below, so the compositor can skip them
  const ctx = canvas.getContext('2d', { alpha: false });
  let far: ImageBitmap | null = null, near: ImageBitmap | null = null, started = false, on = false, q = 1, cw = 0, ch = 0;
  let want: { v: View; box: Box; W: number; H: number } | null = null, dirty = false;
  const load = (src: string) => new Promise<ImageBitmap>((res, rej) => { const im = new Image(); im.decoding = 'async'; im.onload = () => createImageBitmap(im).then(res, rej); im.onerror = rej; im.src = src; });
  const ROW = 64;
  return {
    get ready() { return !!(far && near && ctx); },
    load() {
      if (started) return; started = true;
      Promise.all([load('/scene/street/far.webp'), load('/scene/street/near.webp')]).then(([f, n]) => { far = f; near = n; }).catch(() => {});
    },
    show(v: boolean) { if (v !== on) { on = v; canvas.classList.toggle('is-on', v); } },
    get shown() { return on; },
    /** the view to show (drawn by paint(): by the music's frame loop when it runs, so one canvas changes per frame) */
    set(v: View, box: Box, W: number, H: number) { want = { v, box, W, H }; dirty = true; },
    /** draw the view set last; force: even if it has not changed (the music is drawn over it every frame) */
    paint(force = false) { if (want && (dirty || force)) { dirty = false; this.draw(want.v, want.box, want.W, want.H); } },
    get ctx() { return ctx; },
    /** canvas px per CSS px */
    get scale() { return q; },
    /** box: where the whole recorded frame lies on the canvas, in CSS px; W × H the canvas' CSS size */
    draw(v: View, box: Box, W: number, H: number) {
      if (!ctx || !far || !near) return;
      const nq = clamp(1360 / Math.max(1, box.dw), 0.5, 1);
      const nw = Math.max(1, Math.round(W * nq)), nh = Math.max(1, Math.round(H * nq));
      if (nw !== cw || nh !== ch) { cw = canvas.width = nw; ch = canvas.height = nh; }
      q = nw / W;
      const b = { ox: box.ox * q, oy: box.oy * q, dw: box.dw * q, dh: box.dh * q };
      const { fw: FW, fh: FH, pad: PAD } = S;
      const maps = (L: Layer) => {
        const [a, bb, c] = L.plane;
        const zd = zdOf(v, L.dm);
        const kx = b.dw * zd / v.span[0], ky = b.dh * zd / v.span[1];
        const [Px, Py] = v.par;
        return {
          sx: kx * (1 - Px * bb) / FW, sy: ky * (1 - Py * c) / FH,
          oy: b.oy + 0.5 * b.dh + ky * ((1 - Py * c) * (-PAD / FH) - v.vy - Py * (a - 0.4 + bb * 0.5)),
          ox0: b.ox + 0.5 * b.dw + kx * ((1 - Px * bb) * (-PAD / FW) - v.vx - Px * (a - 0.4)), oxc: -kx * Px * c,
        };
      };
      // every draw is a plain scaled rectangle (no transform), so Chrome draws it without antialiased edges and
      // the rows of a layer meet exactly
      const m0 = maps(S.layers[0]);
      for (let y = 0; y < S.far.h; y += ROW) {
        const h = Math.min(ROW, S.far.h - y), dy = m0.oy + y * m0.sy, dh = h * m0.sy;
        if (dy > ch || dy + dh < 0) continue;
        ctx.drawImage(far, 0, y, S.far.w, h, m0.ox0 + m0.oxc * ((y + h / 2 - PAD) / FH), dy, S.far.w * m0.sx, dh);
      }
      let lk = -1, m = m0;
      for (const [k, x, y, w, h, ax, ay] of S.sprites) {
        if (k !== lk) { m = maps(S.layers[k]); lk = k; }
        const dx = m.ox0 + m.oxc * ((y + h / 2 - PAD) / FH) + x * m.sx, dy = m.oy + y * m.sy, dw = w * m.sx, dh = h * m.sy;
        if (dx > cw || dy > ch || dx + dw < 0 || dy + dh < 0) continue;
        ctx.drawImage(near, ax, ay, w, h, dx, dy, dw, dh);
      }
    },
    dispose() { far?.close(); near?.close(); far = near = null; },
  };
}

/* ================================================================== walking in through the door */
/** scroll from tour position `from` to `to`, slowing while the door swings open so it is seen opening.
 *  toY: scroll offset of a tour position. Stops if the visitor scrolls, swipes or presses a key meanwhile. */
export function walkIn(from: number, to: number, toY: (p: number) => number, lenisInst: { scrollTo: (y: number, o: object) => void } | null) {
  if (to <= from + 0.002) return;
  const N = 160, ts = [0];
  const wt = (p: number) => 1 + 1.7 * smooth(T.door[0] - 0.03, T.door[0] + 0.01, p) * (1 - smooth(T.door[1] - 0.01, T.door[1] + 0.03, p));
  for (let i = 1; i <= N; i++) ts.push(ts[i - 1] + wt(from + ((i - 0.5) / N) * (to - from)) / N);
  const total = ts[N];
  const dur = clamp(0.9 + total * (to - from) * 6.4, 1, 4.4);
  const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const share = (x: number) => {   // share of the way (in progress) after this share of the time
    const tt = ease(clamp(x)) * total;
    let lo = 0, hi = N;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ts[mid] < tt) lo = mid; else hi = mid; }
    const f = (tt - ts[lo]) / Math.max(1e-9, ts[hi] - ts[lo]);
    return (lo + clamp(f)) / N;
  };
  if (lenisInst) { lenisInst.scrollTo(toY(to), { duration: dur, easing: share, force: true }); return; }
  // time moves on at most 50 ms a frame: after a stall (a busy CPU, a slow disk) the walk carries on from where it was
  // instead of jumping past the door
  const y0 = toY(from), y1 = toY(to);
  let raf = 0, el = 0, last = 0;
  const stop = () => { cancelAnimationFrame(raf); off(); };
  const off = () => { removeEventListener('wheel', stop); removeEventListener('touchstart', stop); removeEventListener('keydown', stop); };
  addEventListener('wheel', stop, { passive: true }); addEventListener('touchstart', stop, { passive: true }); addEventListener('keydown', stop);
  const step = (now: number) => {
    el += last ? Math.min(50, now - last) : 16; last = now;
    const x = el / 1000 / dur;
    window.scrollTo({ top: y0 + (y1 - y0) * share(x), behavior: 'instant' as ScrollBehavior });
    if (x < 1) raf = requestAnimationFrame(step); else off();
  };
  raf = requestAnimationFrame(step);
}

/* ================================================================== music from the windows */
export type Anchors = {
  /** a point of the painting (u, w, depth) → CSS px on the stage */
  proj: (u: number, w: number, d: number) => [number, number];
  /** CSS px per unit of painting width at depth d (how big things look) */
  unit: (d: number) => number;
  /** 0 … 1: how much of the street is still to be seen (fades as you step through the door) */
  show: number;
  /** the door: centre and size, 0..1 of the painting */
  door: { u: number; w: number; hw: number; hh: number; d: number };
};
type Note = { kind: number; tint: number; u: number; w: number; d: number; vu: number; vw: number; age: number; life: number; amp: number; om: number; ph: number; rot: number; spin: number; size: number; door: number; p0: number[]; p1: number[]; dt: number; orb: number; trail: number };
type Dust = { u: number; w: number; d: number; age: number; life: number; size: number; tint: number };
type Spark = { u: number; w: number; d: number; age: number; life: number; size: number };

const TINTS = [
  { a: '#fffaf0', b: '#ffd27a', glow: 'rgba(255,190,90,0.95)' },
  { a: '#fff4f8', b: '#ffadd0', glow: 'rgba(255,140,190,0.9)' },
  { a: '#ffffff', b: '#ffe9bd', glow: 'rgba(255,220,160,0.9)' },
];
/** the note shapes, drawn round the first note head at (0, 0), stems up; about 46 units tall */
function noteShape(g: CanvasRenderingContext2D, kind: number) {
  const head = (x: number, y: number) => { g.save(); g.translate(x, y); g.rotate(-0.38); g.beginPath(); g.ellipse(0, 0, 8.6, 6.2, 0, 0, Math.PI * 2); g.fill(); g.restore(); };
  const stem = (x: number, y0: number, y1: number) => g.fillRect(x - 1.25, y1, 2.5, y0 - y1);
  const beam = (x0: number, y0: number, x1: number, y1: number, t: number) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.lineTo(x1, y1 + t); g.lineTo(x0, y0 + t); g.closePath(); g.fill(); };
  if (kind === 0) { head(0, 0); stem(7.3, -1, -36); }                          // ♩
  else if (kind === 1) {                                                         // ♪
    head(0, 0); stem(7.3, -1, -36);
    g.beginPath(); g.moveTo(6.1, -36); g.bezierCurveTo(9, -27, 21, -25, 16.5, -10); g.bezierCurveTo(17, -19, 11, -23, 6.1, -25); g.closePath(); g.fill();
  } else {                                                                       // ♫ and ♬
    head(0, 0); head(24, -5); stem(7.3, -1, -36); stem(31.3, -6, -41);
    beam(6.1, -36, 32.5, -41, 6.2);
    if (kind === 3) beam(6.1, -27, 32.5, -32, 5.4);
  }
}
function sprites() {
  const mk = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!); return c;
  };
  const notes: HTMLCanvasElement[][] = [];
  for (let k = 0; k < 4; k++) {
    notes.push(TINTS.map((t) => mk(112, 112, (g) => {
      g.translate(k >= 2 ? 40 : 50, 76);
      const gr = g.createLinearGradient(0, -42, 10, 8); gr.addColorStop(0, t.a); gr.addColorStop(1, t.b);
      g.fillStyle = gr; g.strokeStyle = gr;
      g.shadowColor = t.glow; g.shadowBlur = 16;
      noteShape(g, k); noteShape(g, k);   // twice: a fuller glow
      g.shadowBlur = 0; g.globalAlpha = 0.9; g.fillStyle = '#fffdf6'; g.save(); g.scale(0.9, 0.9); noteShape(g, k); g.restore();
    })));
  }
  const dot = TINTS.map((t) => mk(24, 24, (g) => {
    const gr = g.createRadialGradient(12, 12, 0, 12, 12, 12); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.25, t.b); gr.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 24, 24);
  }));
  const spark = mk(40, 40, (g) => {
    g.translate(20, 20);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 20); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,226,160,0.8)'); gr.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = gr; g.beginPath();
    for (let i = 0; i < 8; i++) { const r = i % 2 ? 3 : 20, a = (i / 8) * Math.PI * 2; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); g.fill();
  });
  const halo = TINTS.map((t, i) => mk(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, i === 1 ? 'rgba(255,170,210,0.55)' : 'rgba(255,205,120,0.55)'); gr.addColorStop(0.4, i === 1 ? 'rgba(255,150,200,0.2)' : 'rgba(255,185,90,0.2)'); gr.addColorStop(1, 'rgba(255,180,90,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  }));
  const glow = mk(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,214,150,0.55)'); gr.addColorStop(0.45, 'rgba(255,190,110,0.22)'); gr.addColorStop(1, 'rgba(255,170,90,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  });
  return { notes, dot, spark, glow, halo };
}

/** the overlay canvas with the music; it runs its own frame loop while `live()` holds and reads where things are
 *  from `anchors()` (set by the tour every frame it draws) */
export function initNotes(canvas: HTMLCanvasElement, opts: { anchors: () => Anchors | null; live: () => boolean; target?: () => { ctx: CanvasRenderingContext2D; scale: number; before: () => void } | null }) {
  const g = canvas.getContext('2d');
  const notes: Note[] = [], dust: Dust[] = [], sparks: Spark[] = [];
  let spr: ReturnType<typeof sprites> | null = null;
  let raf = 0, running = false, last = 0, W = 0, H = 0, dpr = 1, hover = 0, hoverT = 0, acc = [0, 0], sparkAcc = 0, burstT = 0, alpha = 0, clock = 0, ownClear = true, merged = false;
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  const resize = () => {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    canvas.width = Math.max(1, Math.round(W * dpr)); canvas.height = Math.max(1, Math.round(H * dpr));
  };
  const ro = new ResizeObserver(resize); ro.observe(canvas);
  const spawn = (win: number, toDoor: boolean, burst = false) => {
    const Wn = WINDOWS[win];
    const u = rnd(Wn.r[0] + 0.006, Wn.r[2] - 0.006), w = rnd(Wn.r[1] + 0.01, Wn.r[3] - 0.012);
    const n: Note = {
      kind: Math.floor(Math.random() * 4), tint: Math.random() < 0.6 ? 0 : Math.random() < 0.5 ? 1 : 2,
      u, w, d: Wn.d, vu: rnd(-0.016, -0.004), vw: rnd(-0.042, -0.024), age: 0, life: rnd(5.5, 8.5),
      amp: rnd(0.004, 0.011), om: rnd(1.6, 3.2), ph: rnd(0, 6.28), rot: rnd(-0.35, 0.35), spin: rnd(-0.5, 0.5), size: rnd(0.8, 1.15),
      door: toDoor ? 1 : 0, p0: [u, w], p1: [0, 0], dt: rnd(1.9, 2.6), orb: rnd(0, 6.28), trail: 0,
    };
    if (toDoor) {
      n.life = n.dt + rnd(1.3, 2.2);
      n.p1 = [lerp(u, 0.846, 0.5) + rnd(-0.02, 0.03), Math.min(w, 0.55) - rnd(0.05, 0.11)];
      if (burst) { n.dt = rnd(0.9, 1.4); n.life = n.dt + rnd(0.5, 0.9); }
    }
    notes.push(n);
  };
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); last = now; clock += dt;
    const a = opts.anchors();
    const want = a && opts.live() ? a.show : 0;
    alpha += (want - alpha) * (1 - Math.exp(-dt * 4));
    hover += ((performance.now() < hoverT ? 1 : 0) - hover) * (1 - Math.exp(-dt * 6));
    if (!g || !spr) return;
    if (!a) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); notes.length = dust.length = sparks.length = 0; alpha = 0; stop(); return; }
    // while the street's depth layers are up the music is drawn onto them (two full-screen canvases changing every
    // frame cost a CPU-only compositor half its frame rate); else onto its own canvas
    const tg = opts.target?.() ?? null;
    const c = tg ? tg.ctx : g, sc = tg ? tg.scale : dpr;
    if (!!tg !== merged) { merged = !!tg; canvas.style.visibility = merged ? 'hidden' : ''; }   // an empty full-screen layer still costs a blend a frame
    if (tg) { if (!ownClear) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); ownClear = true; } tg.before(); }
    if (canvas.width !== Math.round(W * dpr)) resize();
    // music out of the windows (more of it, and more of it to the door, while the pointer is on the door)
    if (want > 0.05) {
      for (let i = 0; i < WINDOWS.length; i++) {
        acc[i] += dt * WINDOWS[i].rate * (1 + hover * 1.6);
        while (acc[i] >= 1 && notes.length < 46) { acc[i] -= 1; spawn(i, i === 1 && Math.random() < 0.3 + hover * 0.6); }
        acc[i] = Math.min(acc[i], 1);
      }
      sparkAcc += dt * 5;
      while (sparkAcc >= 1) {
        sparkAcc -= 1;
        const Wn = WINDOWS[Math.random() < 0.45 ? 0 : 1];
        sparks.push({ u: rnd(Wn.r[0], Wn.r[2]), w: rnd(Wn.r[1], Wn.r[3]), d: Wn.d, age: 0, life: rnd(0.5, 0.9), size: rnd(0.5, 1) });
      }
    }
    if (burstT && now > burstT) burstT = 0;
    if (!tg) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); ownClear = true; }
    if (alpha < 0.005) { notes.length = dust.length = sparks.length = 0; if (want === 0) stop(); return; }
    if (!tg) ownClear = false;
    c.setTransform(sc, 0, 0, sc, 0, 0);
    // a soft glow breathing over each window
    const pulse = 0.75 + 0.25 * Math.sin(clock * 2.1);
    for (let i = 0; i < WINDOWS.length; i++) {
      const r = WINDOWS[i].r, [x0, y0] = a.proj(r[0], r[1], WINDOWS[i].d), [x1, y1] = a.proj(r[2], r[3], WINDOWS[i].d);
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rw = (x1 - x0) * 1.9, rh = (y1 - y0) * 1.9;
      if (rw > W * 0.9) continue;
      c.globalAlpha = alpha * pulse * (0.55 + (i === 1 ? hover * 0.45 : 0)) * (1 - smooth(W * 0.45, W * 0.9, rw));
      c.drawImage(spr.glow, cx - rw / 2, cy - rh / 2, rw, rh);
    }
    const unitW = a.unit(0.36);
    // sparkles in the panes
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]; s.age += dt;
      if (s.age >= s.life) { sparks.splice(i, 1); continue; }
      const k = Math.sin((s.age / s.life) * Math.PI), [x, y] = a.proj(s.u, s.w, s.d), sz = Math.min(unitW * 0.016, 40) * s.size * (0.4 + k * 0.6);
      c.globalAlpha = alpha * k * 0.9;
      c.drawImage(spr.spark, x - sz / 2, y - sz / 2, sz, sz);
    }
    // stardust left behind
    for (let i = dust.length - 1; i >= 0; i--) {
      const p = dust[i]; p.age += dt;
      if (p.age >= p.life) { dust.splice(i, 1); continue; }
      p.w += dt * 0.006; p.u += dt * 0.002;
      const k = 1 - p.age / p.life, [x, y] = a.proj(p.u, p.w, p.d), sz = Math.min(a.unit(p.d) * 0.0075, 24) * p.size * (0.5 + k * 0.5);
      c.globalAlpha = alpha * k * k;
      c.drawImage(spr.dot[p.tint], x - sz / 2, y - sz / 2, sz, sz);
    }
    // the notes
    const dc = a.door;
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i]; n.age += dt;
      if (n.age >= n.life) { notes.splice(i, 1); continue; }
      let u: number, w: number, d = n.d, fade: number, sc = 1, rot = n.rot + Math.sin(n.ph + n.age * n.om * 0.6) * 0.28;
      if (n.door) {
        if (n.age < n.dt) {   // a curl down to the door
          const t = smooth(0, 1, n.age / n.dt), it = 1 - t;
          const p2 = [dc.u + Math.cos(n.orb) * dc.hw * 0.9, dc.w - dc.hh * 0.2 + Math.sin(n.orb) * dc.hh * 0.42];
          u = it * it * n.p0[0] + 2 * it * t * n.p1[0] + t * t * p2[0];
          w = it * it * n.p0[1] + 2 * it * t * n.p1[1] + t * t * p2[1];
          d = lerp(n.d, dc.d + 0.02, t);
        } else {   // round and round the door, smaller and smaller
          const t = (n.age - n.dt) / (n.life - n.dt);
          n.orb += dt * (2.4 + t * 2);
          const r = 1 - t * 0.7;
          u = dc.u + Math.cos(n.orb) * dc.hw * 0.9 * r; w = dc.w - dc.hh * 0.2 + Math.sin(n.orb) * dc.hh * 0.42 * r;
          d = dc.d + 0.02; sc = 1 - t * 0.55;
        }
        fade = smooth(0, 0.35, n.age) * (1 - smooth(n.life - 0.7, n.life, n.age));
      } else {   // up and away over the roofs on one slowly turning current (they stream like a ribbon), toward you a little
        const fu = -0.012 + 0.011 * Math.sin(n.w * 17 + clock * 0.55) + 0.005 * Math.sin(n.u * 31 - clock * 0.8);
        const fw = -0.03 + 0.008 * Math.cos(n.u * 23 - clock * 0.45);
        n.u += (fu + n.vu * 0.4) * dt; n.w += (fw + n.vw * 0.35) * dt; n.d = Math.min(0.56, n.d + dt * 0.014);
        u = n.u + Math.sin(n.ph + n.age * n.om) * n.amp; w = n.w; d = n.d;
        sc = 0.55 + 0.45 * smooth(0, 0.9, n.age);
        fade = smooth(0, 0.45, n.age) * (1 - smooth(n.life - 1.8, n.life, n.age));
      }
      const [x, y] = a.proj(u, w, d);
      const size = Math.min(a.unit(d) * 0.028 * n.size * sc, 64 + 30 * n.size);
      n.trail += dt;
      if (n.trail > 0.045 && dust.length < 420) { n.trail = 0; dust.push({ u: u + rnd(-0.002, 0.002), w: w + rnd(0, 0.004), d, age: 0, life: rnd(0.8, 1.5), size: rnd(0.7, 1.5), tint: n.tint }); }
      if (x < -size || y < -size || x > W + size || y > H + size) continue;
      const tw = 0.82 + 0.18 * Math.sin(clock * 7 + n.ph * 3);
      // a warm halo behind each note, breathing
      const hs = size * (2.3 + 0.35 * Math.sin(clock * 3 + n.ph));
      c.globalAlpha = alpha * fade * 0.8;
      c.drawImage(spr.halo[n.tint], x - hs / 2, y - hs / 2, hs, hs);
      c.globalAlpha = alpha * fade * tw;
      const cs = Math.cos(rot) * size / 112 * 1.9, s_ = Math.sin(rot) * size / 112 * 1.9;
      c.setTransform(cs * sc, s_ * sc, -s_ * sc, cs * sc, x * sc, y * sc);
      c.drawImage(spr.notes[n.kind][n.tint], -56, -66);
      c.setTransform(sc, 0, 0, sc, 0, 0);
    }
    c.globalAlpha = 1;
  }
  function start() { if (running || !g) return; spr ??= sprites(); running = true; last = 0; raf = requestAnimationFrame(frame); }
  function stop() { running = false; cancelAnimationFrame(raf); }
  resize();
  return {
    /** the tour moved or came into view: run if there is music to show */
    wake() { if (opts.live()) start(); },
    get running() { return running; },
    /** the pointer is on the door: more music, and to the door (call while hovering; it lapses on its own) */
    hover(on: boolean) { hoverT = on ? performance.now() + 1e9 : 0; if (on) start(); },
    /** the door is opening: a flurry from both windows into the doorway */
    burst() { start(); for (let i = 0; i < 16; i++) spawn(i % 3 === 0 ? 0 : 1, true, true); burstT = performance.now() + 1500; },
    dispose() { stop(); ro.disconnect(); },
  };
}

/* ================================================================== the door to click, and the tip */
/** the house's door is a button of its own (glowing under the pointer); the tip says what can be done here */
export function streetUI(root: HTMLElement, opts: { hover: (on: boolean) => void }, cleanups: Array<() => void>) {
  const hit = root.querySelector<HTMLElement>('[data-door-hit]');
  const hint = root.querySelector<HTMLElement>('[data-door-hint]');
  const tip = root.querySelector<HTMLElement>('[data-street-tip]');
  const coarse = matchMedia('(pointer: coarse)').matches;
  if (tip) tip.textContent = coarse ? 'Swipe to look round · tap the door to go in' : 'Drag or use ← → ↑ ↓ to look round · click the door to step inside';
  let over = 0;
  const set = (d: number) => { over = Math.max(0, over + d); const on = over > 0; root.classList.toggle('door-hover', on); opts.hover(on); };
  for (const el of [hit, hint]) {
    if (!el) continue;
    const enter = () => set(1), leave = () => set(-1);
    el.addEventListener('pointerenter', enter); el.addEventListener('pointerleave', leave);
    cleanups.push(() => { el.removeEventListener('pointerenter', enter); el.removeEventListener('pointerleave', leave); });
  }
  let key = '', tipOn = false, hitOn = false;
  return {
    /** the door's box in CSS px on the stage; on: it can be clicked now */
    place(x0: number, y0: number, x1: number, y1: number, on: boolean, showTip: boolean) {
      if (hit) {
        const k = `${Math.round(x0 * 2)},${Math.round(y0 * 2)},${Math.round((x1 - x0) * 2)},${Math.round((y1 - y0) * 2)}`;
        if (k !== key) { key = k; hit.style.transform = `translate(${x0.toFixed(1)}px, ${y0.toFixed(1)}px)`; hit.style.width = `${(x1 - x0).toFixed(1)}px`; hit.style.height = `${(y1 - y0).toFixed(1)}px`; }
        if (on !== hitOn) { hitOn = on; hit.classList.toggle('is-on', on); if (!on && over) { over = 0; set(0); } }
      }
      if (tip && showTip !== tipOn) { tipOn = showTip; tip.classList.toggle('is-on', showTip); }
    },
  };
}
