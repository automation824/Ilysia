/**
 * Gallery "fly-through" (2D canvas — runs without WebGL / GPU).
 *  1. intro: every photo flies in and the photos assemble into Ilysia's handwritten signature (a mosaic)
 *  2. scroll: the signature bursts apart, left to right, into a spiral tunnel of framed photos
 *  3. scroll on: fly through the tunnel (starfield, warp streaks at speed, mouse parallax);
 *     each event's title floats towards you; click a photo → it flies to the centre and opens
 */
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { lenis } from './motion';
import sigRaw from '../assets/signature.svg?raw';

type Item = { g: string; t: string; s: string; m: string; w: number; h: number };
type Group = { id: string; title: string; n: number };

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const rand = (i: number, k = 0) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };

const P0 = 0.045;     // end of the burst (signature → tunnel)
const P1 = 0.985;     // end of the flight
const DZ = 1.0;       // distance between photos
const Z0 = -2.2;      // camera start

export function initFly(root: HTMLElement): () => void {
  const html = document.documentElement;
  const items = JSON.parse(root.dataset.items || '[]') as Item[];
  const groups = JSON.parse(root.dataset.groups || '[]') as Group[];
  const N = items.length;
  const canvas = root.querySelector<HTMLCanvasElement>('[data-fly-canvas]')!;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s);
  const intro = $('[data-fly-intro]'), hint = $('[data-fly-hint]'), hud = $('[data-fly-hud]'), top = root.querySelector<HTMLElement>('.fly-top');
  const label = $('[data-fly-label]'), count = $('[data-fly-count]'), bar = $('[data-fly-bar]'), endEl = $('[data-fly-end]');
  const chips = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-fly-group]'));
  const cleanups: Array<() => void> = [];
  const lowGfx = html.classList.contains('low-gfx');
  const ZEND = (N - 1) * DZ + 1.2;

  // group start indices
  const gStart: Record<string, number> = {};
  items.forEach((it, i) => { if (!(it.g in gStart)) gStart[it.g] = i; });

  /* ---------------------------------------------------------------- tunnel layout (world space) */
  const world = items.map((it, i) => {
    const asp = clamp(it.w / it.h, 0.62, 1.62);
    const th = i * 2.39996 + 0.6;
    const r = 1.2 + 0.45 * rand(i, 1);
    return { x: Math.cos(th) * r, y: Math.sin(th) * r * 0.78, z: i * DZ, wh: 0.92 * asp, hh: 0.92 };
  });

  /* ---------------------------------------------------------------- images: small for all, sharper when near */
  const thumbs: (ImageBitmap | null)[] = new Array(N).fill(null);
  const mids = new Map<number, ImageBitmap>();
  const midPending = new Set<number>();
  let alive = true, loadingStarted = false;
  const loadBitmap = (url: string) => fetch(url).then((r) => r.blob()).then((b) => createImageBitmap(b));
  function startLoading() {
    if (loadingStarted) return; loadingStarted = true;
    let next = 0, active = 0;
    const pump = () => {
      while (alive && active < 6 && next < N) {
        const i = next++; active++;
        loadBitmap(items[i].s).then((bm) => { if (alive) thumbs[i] = bm; else bm.close(); }).catch(() => {}).finally(() => { active--; pump(); });
      }
    };
    pump();
  }
  function wantMid(i: number) {
    if (mids.has(i) || midPending.has(i) || midPending.size > 2) return;
    midPending.add(i);
    loadBitmap(items[i].m).then((bm) => {
      midPending.delete(i);
      if (!alive) { bm.close(); return; }
      mids.set(i, bm);
      if (mids.size > 16) { const far = [...mids.keys()].sort((a, b) => Math.abs(b - camIdx) - Math.abs(a - camIdx))[0]; mids.get(far)!.close(); mids.delete(far); }
    }).catch(() => midPending.delete(i));
  }

  /* ---------------------------------------------------------------- the signature mosaic */
  const viewBox = sigRaw.match(/viewBox="([^"]+)"/)![1].split(/\s+/).map(Number);
  const sigPath = new Path2D(sigRaw.match(/ d="([^"]+)"/)![1]);
  let cells: { x: number; y: number; nx: number }[] = [];
  let tile = 20;
  const cellOf: number[] = [];
  function layoutMosaic() {
    const sigW = Math.min(W * 0.84, H * 0.8 * (viewBox[2] / viewBox[3]));
    const sigH = sigW * (viewBox[3] / viewBox[2]);
    const ox = (W - sigW) / 2, oy = H * 0.6 - sigH / 2;
    const mw = Math.ceil(sigW / 2), mh = Math.ceil(sigH / 2);
    const m = document.createElement('canvas'); m.width = mw; m.height = mh;
    const g = m.getContext('2d', { willReadFrequently: true })!;
    const k = mw / viewBox[2];
    const sample = (s: number) => {
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, mw, mh);
      g.setTransform(k, 0, 0, k, 0, 0);
      g.fillStyle = '#000'; g.fill(sigPath, 'evenodd');
      g.lineWidth = (s * 0.55) / 2 / k; g.lineJoin = 'round'; g.strokeStyle = '#000'; g.stroke(sigPath);
      const data = g.getImageData(0, 0, mw, mh).data;
      const out: { x: number; y: number; nx: number }[] = [];
      const rowH = s * 0.88;
      for (let r = 0, y = rowH / 2; y < sigH; r++, y += rowH) {
        for (let x = (r % 2 ? s : s / 2); x < sigW; x += s) {
          const px = Math.floor(x / 2), py = Math.floor(y / 2);
          if (data[(py * mw + px) * 4 + 3] > 40) out.push({ x: ox + x, y: oy + y, nx: x / sigW });
        }
      }
      return out;
    };
    let lo = 6, hi = 90, best = sample(lo);
    for (let it = 0; it < 12; it++) { const mid = (lo + hi) / 2; const c = sample(mid); if (c.length >= N) { lo = mid; best = c; } else hi = mid; }
    tile = lo;
    // keep N cells spread evenly over the letters
    const step = best.length / N;
    cells = Array.from({ length: N }, (_, i) => best[Math.floor(i * step)]);
    // photos are shuffled over the letters so every word mixes all the events
    const order = Array.from({ length: N }, (_, i) => i).sort((a, b) => rand(a, 9) - rand(b, 9));
    order.forEach((itemIdx, c) => { cellOf[itemIdx] = c; });
  }

  /* ---------------------------------------------------------------- canvas + background */
  let W = 1, H = 1, F = 1, dpr = 1;
  let bg: HTMLCanvasElement | null = null;
  const stars = Array.from({ length: lowGfx ? 150 : 260 }, (_, i) => ({ x: (rand(i, 2) - 0.5) * 14, y: (rand(i, 3) - 0.5) * 9, z: rand(i, 4) * 24 }));
  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = lowGfx ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    F = Math.min(W, H) * 0.95 * (W > H ? 1 : 1.05);
    bg = document.createElement('canvas'); bg.width = canvas.width; bg.height = canvas.height;
    const b = bg.getContext('2d')!;
    const gr = b.createRadialGradient(canvas.width / 2, canvas.height * 0.45, 0, canvas.width / 2, canvas.height * 0.45, Math.max(canvas.width, canvas.height) * 0.75);
    gr.addColorStop(0, '#2c2672'); gr.addColorStop(0.5, '#171a4c'); gr.addColorStop(1, '#0b0c2a');
    b.fillStyle = gr; b.fillRect(0, 0, bg.width, bg.height);
    layoutMosaic();
  }

  /* ---------------------------------------------------------------- scroll + pointer */
  let target = 0, prog = 0, camZ = Z0, lastCamZ = Z0, warp = 1, camIdx = 0;
  const mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, px: -1, py: -1 };
  const st = ScrollTrigger.create({ trigger: root, start: 'top top', end: 'bottom bottom', onUpdate: (s) => { target = s.progress; } });
  cleanups.push(() => st.kill());
  const progForIndex = (i: number) => P0 + clamp((i * DZ - 2.4 - Z0) / (ZEND - Z0)) * (P1 - P0);
  const scrollToProg = (p: number, duration = 2.2) => {
    const y = st.start + (st.end - st.start) * p;
    lenis ? lenis.scrollTo(y, { duration }) : window.scrollTo({ top: y, behavior: 'smooth' });
  };
  chips.forEach((c) => { const go = () => scrollToProg(progForIndex(gStart[c.dataset.flyGroup!] ?? 0), 2.6); c.addEventListener('click', go); cleanups.push(() => c.removeEventListener('click', go)); });
  const restart = $('[data-fly-restart]');
  const onRestart = () => scrollToProg(0, 2.4);
  restart?.addEventListener('click', onRestart); cleanups.push(() => restart?.removeEventListener('click', onRestart));
  const onMove = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); mouse.tx = (e.clientX - r.left) / r.width; mouse.ty = (e.clientY - r.top) / r.height; mouse.px = e.clientX - r.left; mouse.py = e.clientY - r.top; };
  const onLeave = () => { mouse.px = -1; };
  canvas.addEventListener('pointermove', onMove); canvas.addEventListener('pointerleave', onLeave);
  cleanups.push(() => { canvas.removeEventListener('pointermove', onMove); canvas.removeEventListener('pointerleave', onLeave); });

  /* ---------------------------------------------------------------- click: the photo flies to the centre, then opens */
  let hits: { i: number; x0: number; y0: number; x1: number; y1: number }[] = [];
  let hover = -1;
  let opening: { i: number; from: number[]; t0: number } | null = null;
  const hitAt = (x: number, y: number) => { for (let k = hits.length - 1; k >= 0; k--) { const h = hits[k]; if (x >= h.x0 && x <= h.x1 && y >= h.y0 && y <= h.y1) return h; } return null; };
  const onClick = (e: MouseEvent) => {
    if (opening) return;
    const r = canvas.getBoundingClientRect();
    const h = hitAt(e.clientX - r.left, e.clientY - r.top);
    if (!h) return;
    opening = { i: h.i, from: [h.x0, h.y0, h.x1 - h.x0, h.y1 - h.y0], t0: performance.now() };
    start();
  };
  canvas.addEventListener('click', onClick); cleanups.push(() => canvas.removeEventListener('click', onClick));

  /* ---------------------------------------------------------------- drawing helpers */
  const imgFor = (i: number, sizePx: number) => (sizePx > 230 && mids.get(i)) || thumbs[i];
  function photo(i: number, cx: number, cy: number, w: number, h: number, alpha: number, rot: number, stretch: number, crop: number, frame: boolean, glow = 0) {
    const im = imgFor(i, h);
    ctx.globalAlpha = alpha;
    const phi = Math.atan2(cy - H / 2, cx - W / 2);
    if (stretch > 1.01) {
      const c = Math.cos(phi), s = Math.sin(phi);
      // R(phi) · S(stretch, 1) · R(-phi), then the photo's own rotation
      const a = c * c * stretch + s * s, b = c * s * (stretch - 1), d = s * s * stretch + c * c;
      ctx.setTransform(dpr * a, dpr * b, dpr * b, dpr * d, dpr * cx, dpr * cy);
      if (rot) ctx.rotate(rot);
    } else {
      ctx.setTransform(dpr, 0, 0, dpr, dpr * cx, dpr * cy);
      if (rot) ctx.rotate(rot);
    }
    if (frame) {
      const bw = Math.max(1, h * 0.035);
      ctx.fillStyle = glow ? '#fff3dc' : '#f4ecdf';
      ctx.fillRect(-w / 2 - bw, -h / 2 - bw, w + bw * 2, h + bw * 2.6);
    }
    if (im) {
      // crop: 1 = square centre crop (mosaic tiles), 0 = the whole photo
      const iw = im.width, ih = im.height, side = Math.min(iw, ih);
      const sw = lerp(iw, side, crop), sh = lerp(ih, side, crop);
      ctx.drawImage(im, (iw - sw) / 2, (ih - sh) / 2, sw, sh, -w / 2, -h / 2, w, h);
    } else {
      ctx.fillStyle = `hsl(${320 + rand(i, 5) * 60}, 45%, ${35 + rand(i, 6) * 25}%)`;
      ctx.fillRect(-w / 2, -h / 2, w, h);
    }
    if (glow) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = alpha * glow; ctx.fillStyle = '#ffcf8a'; ctx.fillRect(-w / 2, -h / 2, w, h); ctx.globalCompositeOperation = 'source-over'; }
  }
  const project = (x: number, y: number, z: number, camX: number, camY: number) => {
    const rel = z - camZ;
    const sc = F / rel;
    const sx = W / 2 + (x - camX) * sc * (W > H ? 1.25 : 1), sy = H / 2 + (y - camY) * sc;
    return { rel, sc, sx, sy };
  };

  /* ---------------------------------------------------------------- frame */
  let raf = 0, running = false, last = performance.now(), introT0 = -1;
  function frame(now: number) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (introT0 < 0) introT0 = now;
    prog += (target - prog) * (lowGfx ? 0.35 : 0.16);
    mouse.x += (mouse.tx - mouse.x) * 0.08; mouse.y += (mouse.ty - mouse.y) * 0.08;
    const t = now / 1000;
    const fl = clamp((prog - P0) / (P1 - P0));
    lastCamZ = camZ;
    camZ = lerp(Z0, ZEND, fl);
    const v = Math.abs(camZ - lastCamZ) / Math.max(dt, 0.008);
    warp = lerp(warp, 1 + clamp(v * 0.035, 0, 1.3), 0.2);
    const camX = (mouse.x - 0.5) * 0.7, camY = (mouse.y - 0.5) * 0.45;
    camIdx = clamp(Math.floor((camZ + 0.9) / DZ), 0, N - 1);

    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
    if (bg) ctx.drawImage(bg, 0, 0);

    // stars (streaks at speed)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff3e0'; ctx.strokeStyle = 'rgba(255,236,210,0.55)'; ctx.lineWidth = 1;
    const streak = warp > 1.15;
    if (streak) ctx.beginPath();
    for (const s of stars) {
      const zr = ((((s.z - camZ * 1.0) % 24) + 24) % 24) + 0.4;
      const sc = F / zr;
      const x = W / 2 + (s.x - camX * 0.4) * sc, y = H / 2 + (s.y - camY * 0.4) * sc;
      if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue;
      const a = smooth(24, 10, zr);
      ctx.globalAlpha = a * 0.8;
      const size = clamp(2.4 / zr * 2, 0.6, 2.6);
      ctx.fillRect(x, y, size, size);
      if (streak) { const sc2 = F / (zr + (warp - 1) * 1.4); ctx.moveTo(x, y); ctx.lineTo(W / 2 + (s.x - camX * 0.4) * sc2, H / 2 + (s.y - camY * 0.4) * sc2); }
    }
    if (streak) { ctx.globalAlpha = clamp((warp - 1.15) * 1.5); ctx.stroke(); }

    hits = [];
    const introP = (now - introT0) / 1000;
    if (prog < P0 + 0.002) {
      /* -------------------- signature mosaic (+ burst into the tunnel) */
      const burst = prog / P0;
      const wave = (t * 0.28) % 1.6 - 0.3;
      for (let i = 0; i < N; i++) {
        const c = cells[cellOf[i]];
        if (!c) continue;
        const d = rand(i, 7);
        const ip = easeOut(clamp((introP - (c.nx * 1.1 + d * 0.35)) / 1.0));
        const e = easeInOut(clamp((burst - c.nx * 0.45) / 0.55));
        // fly-in start: scattered far outside, spinning
        const ang = rand(i, 8) * Math.PI * 2, far = Math.hypot(W, H) * 0.75;
        let x = lerp(W / 2 + Math.cos(ang) * far, c.x, ip), y = lerp(H / 2 + Math.sin(ang) * far, c.y, ip);
        let w = tile * 0.92, h = tile * 0.92, rot = (1 - ip) * (rand(i, 9) - 0.5) * 6, alpha = ip;
        const crop = 1 - e;
        if (e > 0) {
          const w0 = world[i];
          const pj = project(w0.x, w0.y, w0.z, camX, camY);
          const tw = w0.wh * pj.sc, th = w0.hh * pj.sc;
          const fa = smooth(16, 10, pj.rel) * smooth(0.3, 1.1, pj.rel);
          x = lerp(x, pj.sx, e); y = lerp(y, pj.sy, e); w = lerp(w, tw, e); h = lerp(h, th, e);
          rot += Math.sin(e * Math.PI) * (rand(i, 10) - 0.5) * 2.4;
          alpha = lerp(alpha, fa, e);
        }
        if (alpha < 0.01) continue;
        const shimmer = e < 0.05 && ip > 0.99 ? Math.exp(-Math.pow(c.nx - wave, 2) / 0.006) * 0.45 : 0;
        photo(i, x, y, w, h, alpha, rot, 1, crop, e > 0.6, shimmer);
        if (e < 0.02 && ip > 0.95) hits.push({ i, x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 });
      }
    } else {
      /* -------------------- the tunnel */
      const vis: { z: number; kind: 0 | 1; i: number }[] = [];
      for (let i = Math.max(0, camIdx - 2); i < Math.min(N, camIdx + 17); i++) vis.push({ z: world[i].z, kind: 0, i });
      groups.forEach((g, gi) => { const z = gStart[g.id] * DZ - 0.6; if (z - camZ > 0.4 && z - camZ < 12) vis.push({ z, kind: 1, i: gi }); });
      vis.sort((a, b) => b.z - a.z);
      for (const o of vis) {
        if (o.kind === 1) {
          const g = groups[o.i];
          const pj = project(0, 0, o.z, camX * 0.6, camY * 0.6);
          const a = smooth(12, 7, pj.rel) * smooth(0.4, 1.6, pj.rel);
          if (a < 0.01) continue;
          const fs = 0.38 * pj.sc;
          ctx.setTransform(dpr, 0, 0, dpr, dpr * pj.sx, dpr * pj.sy);
          ctx.globalAlpha = a; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.font = `italic 400 ${fs}px "Instrument Serif", serif`;
          ctx.fillStyle = '#f2b35c'; ctx.fillText(g.title, 0, 0);
          ctx.font = `600 ${Math.max(9, fs * 0.14)}px "Inter Variable", sans-serif`;
          ctx.fillStyle = 'rgba(246,239,230,0.8)'; ctx.fillText(`${g.n} PHOTOS`, 0, fs * 0.62);
          continue;
        }
        const i = o.i, w0 = world[i];
        const pj = project(w0.x, w0.y, w0.z, camX, camY);
        if (pj.rel < 0.3) continue;
        const a = smooth(16, 10, pj.rel) * smooth(0.3, 1.15, pj.rel);
        if (a < 0.01) continue;
        const w = w0.wh * pj.sc, h = w0.hh * pj.sc;
        if (pj.rel < 4) wantMid(i);
        const isHover = hover === i;
        const k = isHover ? 1.06 : 1;
        photo(i, pj.sx, pj.sy, w * k, h * k, a, 0, warp, 0, true, isHover ? 0.12 : 0);
        if (a > 0.35) hits.push({ i, x0: pj.sx - w / 2, y0: pj.sy - h / 2, x1: pj.sx + w / 2, y1: pj.sy + h / 2 });
      }
    }

    // hover
    const hh = mouse.px >= 0 ? hitAt(mouse.px, mouse.py) : null;
    hover = hh ? hh.i : -1;
    canvas.style.cursor = hover >= 0 ? 'pointer' : '';

    // a photo flying to the centre before the viewer opens
    if (opening) {
      const e = easeInOut(clamp((now - opening.t0) / 480));
      const it = items[opening.i];
      const asp = it.w / it.h;
      let tw = W * 0.8, th = tw / asp; if (th > H * 0.8) { th = H * 0.8; tw = th * asp; }
      const [fx, fy, fw, fh] = opening.from;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 0.7 * e; ctx.fillStyle = '#0b0c2a'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      photo(opening.i, lerp(fx + fw / 2, W / 2, e), lerp(fy + fh / 2, H / 2, e), lerp(fw, tw, e), lerp(fh, th, e), 1, 0, 1, 0, true);
      if (e >= 1) {
        const i = opening.i; opening = null;
        document.dispatchEvent(new CustomEvent('gallery:open', { detail: i }));
      }
    }
    ctx.globalAlpha = 1;

    // overlay UI
    const introOut = 1 - smooth(0.004, 0.03, prog);
    if (intro) intro.style.opacity = String(introOut * smooth(0.2, 1.2, introP));
    if (hint) hint.style.opacity = String((1 - smooth(0.002, 0.012, prog)) * smooth(2.2, 3, introP));
    const inFlight = prog > P0 * 0.85 && prog < P1;
    top?.classList.toggle('is-on', inFlight);
    hud?.classList.toggle('is-on', inFlight);
    endEl?.classList.toggle('is-on', prog >= P1 - 0.002);
    const ahead = clamp(Math.floor(camZ / DZ + 1.2), 0, N - 1);
    if (label && label.textContent !== items[ahead].t) label.textContent = items[ahead].t;
    if (count) count.textContent = String(ahead + 1);
    if (bar) bar.style.transform = `scaleX(${fl})`;
    chips.forEach((c) => c.classList.toggle('is-current', c.dataset.flyGroup === items[ahead].g));
  }

  function start() { if (running || !alive) return; running = true; last = performance.now(); raf = requestAnimationFrame(frame); }
  function stop() { running = false; cancelAnimationFrame(raf); }
  const io = new IntersectionObserver(([e]) => { if (e.isIntersecting && !document.hidden) { startLoading(); start(); } else stop(); });
  io.observe(root);
  const onVis = () => (document.hidden ? stop() : root.getBoundingClientRect().bottom > 0 && root.offsetHeight > 0 && start());
  document.addEventListener('visibilitychange', onVis);
  const ro = new ResizeObserver(() => resize()); ro.observe(canvas);
  cleanups.push(() => { stop(); io.disconnect(); ro.disconnect(); document.removeEventListener('visibilitychange', onVis); });
  resize();
  document.fonts?.ready.then(() => { /* titles use the serif once it is in */ });

  return () => {
    alive = false;
    cleanups.forEach((f) => f());
    thumbs.forEach((b) => b?.close()); mids.forEach((b) => b.close()); mids.clear();
  };
}

/** Fly / Grid switch (any [data-gview-set] button on the page). */
export function initViewSwitch(): () => void {
  const html = document.documentElement;
  const btns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-gview-set]'));
  const sync = () => btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.gviewSet === html.dataset.gview)));
  const set = (v: string) => {
    html.dataset.gview = v;
    try { localStorage.setItem('ilysia-gview', v); } catch { /* private mode */ }
    sync();
    lenis ? lenis.scrollTo(0, { immediate: true, force: true }) : window.scrollTo(0, 0);
    requestAnimationFrame(() => ScrollTrigger.refresh());
  };
  const handlers = btns.map((b) => { const h = () => set(b.dataset.gviewSet!); b.addEventListener('click', h); return [b, h] as const; });
  sync();
  return () => handlers.forEach(([b, h]) => b.removeEventListener('click', h));
}
