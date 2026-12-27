/**
 * Performances page: a night at the theatre. Plain 2D canvas + DOM, so it runs without a GPU.
 *  - initStage: velvet curtains (drawn in horizontal strips so they bunch, lag and sway) part to reveal her on
 *    stage; footlights flicker on; a spotlight follows the pointer and lights the photo in full colour with dust
 *    in its beam. Scrolling away lowers the curtain again.
 *  - initSign: split-flap marquee board that rolls through the venues she has sung at (bulbs chase in CSS).
 *  - initTickets: past performances are tickets dealt onto a pile as you scroll, stamped, then fanned out;
 *    opening one tears off its stub.
 *  - initBill: programme rows — dotted leaders draw in, a warm light follows the pointer.
 *  - initGhost: the ghost light — one lamp on the empty stage, moths circling it, their shadows on the wall.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { navigate } from 'astro:transitions/client';

gsap.registerPlugin(ScrollTrigger);

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const mk = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const isReduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** run `fn` once the page intro has finished (or straight away when there is none) */
function afterIntro(fn: () => void): () => void {
  let done = false;
  const go = () => { if (!done) { done = true; fn(); } };
  const html = document.documentElement;
  if (isReduced() || !html.classList.contains('js-motion')) { go(); return () => {}; }
  document.addEventListener('ilysia:intro-done', go, { once: true });
  const t = setTimeout(go, 4500);   // never wait forever
  return () => { clearTimeout(t); document.removeEventListener('ilysia:intro-done', go); };
}

/* ================================================================================================ the stage */

// velvet: deep shadow → plum-rose → highlight
const VELVET = [[28, 4, 16], [74, 12, 36], [128, 26, 62], [188, 60, 100], [226, 120, 150]];
function velvet(k: number, a = 1) {
  const f = clamp(k) * (VELVET.length - 1), i = Math.min(VELVET.length - 2, f | 0), r = f - i;
  const c = VELVET[i].map((v, j) => Math.round(v + (VELVET[i + 1][j] - v) * r));
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}

export function initStage(section: HTMLElement): () => void {
  const html = document.documentElement;
  const canvas = section.querySelector<HTMLCanvasElement>('[data-stage-canvas]')!;
  const tip = section.querySelector<HTMLElement>('[data-stage-tip]');
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const reduced = isReduced();
  const lowGfx = html.classList.contains('low-gfx');
  const fine = matchMedia('(pointer: fine)').matches;

  let W = 1, H = 1, S = 1, cw = 1, ch = 1;          // css size, css→canvas scale, canvas size
  let raf = 0, running = false, alive = true, last = 0, showT = -1;
  let dark: HTMLCanvasElement | null = null, lit: HTMLCanvasElement | null = null;
  let drapeL: HTMLCanvasElement | null = null, drapeR: HTMLCanvasElement | null = null, valance: HTMLCanvasElement | null = null;
  let spotC: HTMLCanvasElement | null = null, spotX: CanvasRenderingContext2D | null = null, spotGrad: CanvasGradient | null = null;
  let lamp: HTMLCanvasElement | null = null;
  let TW = 1, VH = 1, R = 1;                         // drape texture width, valance height, spot radius (canvas px)
  const img = new Image();
  img.decoding = 'async';

  // curtain physics: the top of the cloth follows the cue, the hem lags behind and swings
  const cur = { top: 0, vTop: 0, bot: 0, vBot: 0 };
  let leave = 0;
  const spot = { x: 0, y: 0, tx: 0, ty: 0, on: 0, init: false };
  const ptr = { x: -1, y: -1, t: -1e9 };
  const motes = Array.from({ length: lowGfx ? 36 : 70 }, () => ({ u: Math.random(), v: Math.random() * 2 - 1, sp: 0.025 + Math.random() * 0.05, ph: Math.random() * 6.28, z: 0.6 + Math.random() * 1.4 }));

  /* ---------------------------------------------------------------- layers (rebuilt on resize) */
  function layout() {
    const r = canvas.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    S = lowGfx ? 0.62 : Math.min(window.devicePixelRatio || 1, 1.5) * (W * H > 2.4e6 ? 0.8 : 1);
    cw = Math.round(W * S); ch = Math.round(H * S);
    canvas.width = cw; canvas.height = ch;
    R = clamp(Math.min(W, H) * 0.2, 110, 280) * S;
    VH = Math.max(56, H * 0.11) * S;
    buildDrapes();
    buildValance();
    buildLamp();
    buildPhoto();
    spotC = mk(R * 2, R * 2 * 0.8); spotX = spotC.getContext('2d')!;
    spotGrad = spotX.createRadialGradient(R, R, 0, R, R, R);
    spotGrad.addColorStop(0, 'rgba(0,0,0,1)'); spotGrad.addColorStop(0.55, 'rgba(0,0,0,0.95)');
    spotGrad.addColorStop(0.82, 'rgba(0,0,0,0.45)'); spotGrad.addColorStop(1, 'rgba(0,0,0,0)');
    if (!spot.init) { const d = drift(0); spot.x = spot.tx = d.x; spot.y = spot.ty = d.y; spot.init = true; }
  }

  function buildDrapes() {
    TW = Math.ceil(cw * 0.53);
    const c = mk(TW, ch), g = c.getContext('2d')!;
    const fold = Math.max(16, cw / 24);
    const grad = g.createLinearGradient(0, 0, TW, 0);
    const N = Math.min(400, Math.ceil(TW / (fold / 7)));
    for (let i = 0; i <= N; i++) {
      const x = (i / N) * TW;
      const ph = (x / fold) * Math.PI * 2 + Math.sin(x / fold * 0.63) * 1.4 + Math.sin(x / fold * 0.21 + 2) * 0.8;
      const a = 0.5 + 0.5 * Math.cos(ph), b = 0.5 + 0.5 * Math.cos(ph * 2.07 + 1.3);
      const k = Math.pow(clamp(a * 0.82 + b * 0.18), 1.5);
      grad.addColorStop(i / N, velvet(0.08 + k * 0.84));
    }
    g.fillStyle = grad; g.fillRect(0, 0, TW, ch);
    // light falls from the front: dark under the valance, a soft sheen, darker toward the floor
    const v = g.createLinearGradient(0, 0, 0, ch);
    v.addColorStop(0, 'rgba(8,0,6,0.7)'); v.addColorStop(0.14, 'rgba(8,0,6,0.22)'); v.addColorStop(0.4, 'rgba(255,190,210,0.05)');
    v.addColorStop(0.62, 'rgba(8,0,6,0)'); v.addColorStop(0.9, 'rgba(8,0,6,0.28)'); v.addColorStop(1, 'rgba(8,0,6,0.5)');
    g.fillStyle = v; g.fillRect(0, 0, TW, ch);
    // inner edge turns away from the light
    const e = g.createLinearGradient(TW - fold * 1.6, 0, TW, 0);
    e.addColorStop(0, 'rgba(8,0,6,0)'); e.addColorStop(1, 'rgba(8,0,6,0.55)');
    g.fillStyle = e; g.fillRect(TW - fold * 1.6, 0, fold * 1.6, ch);
    // gold bullion fringe along the hem
    const fh = Math.max(7, ch * 0.03), y0 = ch - fh;
    const gg = g.createLinearGradient(0, y0, 0, ch);
    gg.addColorStop(0, '#ffe7a8'); gg.addColorStop(0.35, '#e0a948'); gg.addColorStop(1, '#7a4f1a');
    g.fillStyle = gg; g.fillRect(0, y0, TW, fh);
    g.fillStyle = 'rgba(60,30,6,0.45)';
    for (let x = 0; x < TW; x += 3 * Math.max(1, S)) g.fillRect(x, y0 + fh * 0.25, 1, fh * 0.75);
    g.fillStyle = '#fff0c4'; g.fillRect(0, y0, TW, Math.max(1, fh * 0.12));
    drapeL = c;
    drapeR = mk(TW, ch);
    const r = drapeR.getContext('2d')!;
    r.translate(TW, 0); r.scale(-1, 1); r.drawImage(c, 0, 0);
  }

  function buildValance() {
    const sag = VH * 0.28, h = VH + sag + VH * 0.2;
    const c = mk(cw, h), g = c.getContext('2d')!;
    const n = Math.max(3, Math.round(cw / (420 * S)));
    const sw = cw / n;
    const path = new Path2D();
    path.moveTo(0, 0); path.lineTo(cw, 0); path.lineTo(cw, VH);
    for (let i = n - 1; i >= 0; i--) path.quadraticCurveTo(sw * (i + 0.5), VH + sag * 2, sw * i, VH);
    path.closePath();
    g.save(); g.clip(path);
    const fold = Math.max(10, cw / 60);
    const grad = g.createLinearGradient(0, 0, cw, 0);
    const N = Math.min(500, Math.ceil(cw / (fold / 5)));
    for (let i = 0; i <= N; i++) {
      const x = (i / N) * cw, k = Math.pow(0.5 + 0.5 * Math.cos((x / fold) * Math.PI * 2 + Math.sin(x / sw * Math.PI * 2) * 2), 1.4);
      grad.addColorStop(i / N, velvet(0.1 + k * 0.7));
    }
    g.fillStyle = grad; g.fillRect(0, 0, cw, h);
    const v = g.createLinearGradient(0, 0, 0, VH + sag);
    v.addColorStop(0, 'rgba(8,0,6,0.75)'); v.addColorStop(0.7, 'rgba(8,0,6,0.1)'); v.addColorStop(1, 'rgba(8,0,6,0.35)');
    g.fillStyle = v; g.fillRect(0, 0, cw, h);
    g.restore();
    // gold trim + tassels at each swag
    const edge = new Path2D();
    edge.moveTo(0, VH);
    for (let i = 0; i < n; i++) edge.quadraticCurveTo(sw * (i + 0.5), VH + sag * 2, sw * (i + 1), VH);
    g.lineWidth = Math.max(2, 4 * S); g.strokeStyle = '#e4ae4f'; g.stroke(edge);
    g.lineWidth = Math.max(1, 1.2 * S); g.strokeStyle = '#fff0c4'; g.stroke(edge);
    for (let i = 0; i <= n; i++) {
      const x = sw * i, ty = VH + 2 * S, th = VH * 0.32;
      const tg = g.createLinearGradient(0, ty, 0, ty + th);
      tg.addColorStop(0, '#ffe7a8'); tg.addColorStop(1, '#9a6522');
      g.fillStyle = tg;
      g.beginPath(); g.moveTo(x, ty); g.quadraticCurveTo(x + th * 0.32, ty + th * 0.8, x, ty + th); g.quadraticCurveTo(x - th * 0.32, ty + th * 0.8, x, ty); g.fill();
    }
    valance = c;
  }

  function buildLamp() {
    const s = Math.round(120 * S);
    lamp = mk(s, s);
    const g = lamp.getContext('2d')!;
    const rg = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    rg.addColorStop(0, 'rgba(255,245,215,1)'); rg.addColorStop(0.12, 'rgba(255,214,140,0.9)');
    rg.addColorStop(0.4, 'rgba(255,170,80,0.28)'); rg.addColorStop(1, 'rgba(255,150,60,0)');
    g.fillStyle = rg; g.fillRect(0, 0, s, s);
  }

  // where she stands in the photo (the cantor in the prayer shawl, left of centre in the front row): the spot
  // comes up on her, rests there, and only then wanders over the choir
  const HER = { u: 0.435, v: 0.5 };
  /** the photo's place on the canvas (canvas px): covering the stage below the valance; on tall screens closer in
   *  and framed on her, so she stands above the copy instead of behind it */
  function photoBox() {
    const iw = img.naturalWidth || 1620, ih = img.naturalHeight || 1080;
    const top = VH * 0.7;                              // the stage sits below the valance
    let sc = Math.max(cw / iw, (ch - top) / ih);
    let dw = iw * sc, dh = ih * sc, dx = (cw - dw) * 0.5, dy = top + (ch - top - dh) * 0.55;
    if (W < H) {
      sc *= 1.4; dw = iw * sc; dh = ih * sc;
      dx = clamp(cw / 2 - HER.u * dw, cw - dw, 0);
      dy = clamp(ch * 0.3 - (HER.v - 0.05) * dh, ch - dh, top);
    }
    return { dx, dy, dw, dh };
  }
  function coverPhoto(g: CanvasRenderingContext2D) {
    const b = photoBox();
    g.drawImage(img, b.dx, b.dy, b.dw, b.dh);
  }

  function buildPhoto() {
    dark = mk(cw, ch); lit = mk(cw, ch);
    const d = dark.getContext('2d')!, l = lit.getContext('2d')!;
    d.fillStyle = '#0b0d2e'; d.fillRect(0, 0, cw, ch);
    if (img.complete && img.naturalWidth) {
      coverPhoto(d);
      d.globalCompositeOperation = 'multiply'; d.fillStyle = '#343a96'; d.fillRect(0, 0, cw, ch);
      d.globalCompositeOperation = 'source-over'; d.fillStyle = 'rgba(6,7,28,0.62)'; d.fillRect(0, 0, cw, ch);
      coverPhoto(l);
      l.globalCompositeOperation = 'soft-light'; l.fillStyle = 'rgba(255,196,120,0.55)'; l.fillRect(0, 0, cw, ch);
      l.globalCompositeOperation = 'source-over'; l.fillStyle = 'rgba(255,210,150,0.05)'; l.fillRect(0, 0, cw, ch);
    }
    // keep the copy legible: deepen the bottom-left where the title sits
    const wide = W > H;
    const b = d.createLinearGradient(0, ch, 0, ch * 0.35);
    b.addColorStop(0, 'rgba(6,7,26,0.9)'); b.addColorStop(1, 'rgba(6,7,26,0)');
    d.fillStyle = b; d.fillRect(0, ch * 0.35, cw, ch * 0.65);
    if (wide) {
      const s = d.createLinearGradient(0, 0, cw * 0.6, 0);
      s.addColorStop(0, 'rgba(6,7,26,0.55)'); s.addColorStop(1, 'rgba(6,7,26,0)');
      d.fillStyle = s; d.fillRect(0, 0, cw * 0.6, ch);
    }
    const vg = d.createRadialGradient(cw * 0.55, ch * 0.5, Math.min(cw, ch) * 0.3, cw * 0.55, ch * 0.5, Math.max(cw, ch) * 0.75);
    vg.addColorStop(0, 'rgba(4,4,20,0)'); vg.addColorStop(1, 'rgba(4,4,20,0.6)');
    d.fillStyle = vg; d.fillRect(0, 0, cw, ch);
  }

  /* ---------------------------------------------------------------- motion */
  function herAt() {
    const b = photoBox();
    return { x: (b.dx + HER.u * b.dw) / S, y: (b.dy + HER.v * b.dh) / S };
  }
  function drift(t: number) {
    const h = herAt(), k = smooth(5, 11, t), s = Math.max(0, t - 5);
    if (reduced) return h;                             // no wandering: the light stays on her
    const wide = W > H * 1.05;
    return wide
      ? { x: h.x + k * W * 0.15 * Math.sin(s * 0.21), y: h.y + k * H * 0.06 * Math.sin(s * 0.33) }
      : { x: h.x + k * W * 0.24 * Math.sin(s * 0.25), y: h.y + k * H * 0.05 * Math.sin(s * 0.37) };
  }

  /** seconds since the show started (curtain cue); huge when reduced so everything is in its final state */
  const showTime = (now: number) => (reduced ? 99 : showT < 0 ? 0 : (now - showT) / 1000);

  function step(now: number, dt: number) {
    const t = showTime(now);
    // the cue opens the curtain; leaving the hero lowers it again
    const cue = easeInOut(clamp((t - 0.35) / 1.9)) * (1 - smooth(0.18, 0.8, leave));   // up by ~2.25 s
    if (reduced) { cur.top = cur.bot = cue; }
    else {
      const k1 = 26, d1 = 9, k2 = 11, d2 = 3.2;
      cur.vTop += ((cue - cur.top) * k1 - cur.vTop * d1) * dt; cur.top += cur.vTop * dt;
      cur.vBot += ((cur.top - cur.bot) * k2 - cur.vBot * d2) * dt; cur.bot += cur.vBot * dt;
    }
    // spotlight: drops in after the curtain, follows the pointer (or drifts), clamped below the valance
    const on = reduced ? 1 : smooth(2.0, 2.3, t) * (t > 2.15 && t < 2.22 ? 0.35 : 1);
    spot.on = on * (1 - smooth(0.3, 0.9, leave));
    const usePtr = fine && now - ptr.t < 7000 && ptr.x >= 0;
    const d = usePtr ? { x: ptr.x, y: ptr.y } : drift(t);
    spot.tx = d.x; spot.ty = clamp(d.y, (VH / S) + R / S * 0.4, H - R / S * 0.3);
    const ease = reduced ? 1 : 1 - Math.pow(0.0008, dt);
    spot.x += (spot.tx - spot.x) * ease; spot.y += (spot.ty - spot.y) * ease;
  }

  function drawCurtains(now: number) {
    const NR = lowGfx ? 40 : 60, rh = ch / NR, full = cw * 0.515;
    const px = ptr.x * S, py = ptr.y * S, pOn = fine && now - ptr.t < 1500 && ptr.x >= 0;
    const t = now / 1000;
    let edgeL = 0;
    for (let r = 0; r < NR; r++) {
      const y = r * rh, f = (y + rh / 2) / ch;
      const open = cur.top + (cur.bot - cur.top) * Math.pow(f, 1.35);
      let w = full * (1 - 0.875 * clamp(open, -0.05, 1.03));
      // a slow breath in the cloth, and a sway while it moves
      w += Math.sin(f * 5.2 + t * 1.3) * 3 * S + Math.sin(f * Math.PI * 1.2) * cur.vBot * 40 * S;
      // the pointer dents the cloth near its inner edge
      let push = 0;
      if (pOn) {
        const dy = (y - py) / (150 * S), g = Math.exp(-dy * dy);
        const dl = px - w; if (dl > -60 * S && dl < 40 * S) push = (40 * S - Math.abs(dl + 10 * S)) * 0.6 * g;
      }
      const wl = Math.max(0, w - Math.max(0, push));
      let wr = w;
      if (pOn) {
        const dy = (y - py) / (150 * S), g = Math.exp(-dy * dy);
        const dr = cw - w - px; if (dr > -60 * S && dr < 40 * S) wr = Math.max(0, w - Math.max(0, (40 * S - Math.abs(dr + 10 * S)) * 0.6 * g));
      }
      if (wl > 0.5) ctx.drawImage(drapeL!, 0, y, TW, rh, 0, y, wl, rh + 1);
      if (wr > 0.5) ctx.drawImage(drapeR!, 0, y, TW, rh, cw - wr, y, wr, rh + 1);
      if (r === NR >> 1) edgeL = w;
    }
    // the curtains cast a soft shadow onto the stage
    if (edgeL > 2 && edgeL < cw * 0.5 - 2) {
      const s = 60 * S;
      const gl = ctx.createLinearGradient(edgeL, 0, edgeL + s, 0);
      gl.addColorStop(0, 'rgba(4,2,14,0.55)'); gl.addColorStop(1, 'rgba(4,2,14,0)');
      ctx.fillStyle = gl; ctx.fillRect(edgeL, 0, s, ch);
      const gr = ctx.createLinearGradient(cw - edgeL, 0, cw - edgeL - s, 0);
      gr.addColorStop(0, 'rgba(4,2,14,0.55)'); gr.addColorStop(1, 'rgba(4,2,14,0)');
      ctx.fillStyle = gr; ctx.fillRect(cw - edgeL - s, 0, s, ch);
    }
  }

  function draw(now: number) {
    if (!dark || !drapeL) return;
    const t = showTime(now);
    const sx = spot.x * S, sy = spot.y * S, Rx = R, Ry = R * 0.8;
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.drawImage(dark, 0, 0);

    if (spot.on > 0.01 && lit) {
      // the photo in full colour inside the spot
      const sc = spotX!;
      sc.globalCompositeOperation = 'source-over';
      sc.clearRect(0, 0, spotC!.width, spotC!.height);
      sc.drawImage(lit, sx - Rx, sy - Ry, Rx * 2, Ry * 2, 0, 0, Rx * 2, Ry * 2);
      sc.globalCompositeOperation = 'destination-in';
      sc.setTransform(1, 0, 0, 0.8, 0, 0);
      sc.fillStyle = spotGrad!; sc.fillRect(0, 0, Rx * 2, Rx * 2);
      sc.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = spot.on;
      ctx.drawImage(spotC!, sx - Rx, sy - Ry);
      // the beam, from a follow-spot high above the audience
      const bx = cw * 0.5 + (sx - cw * 0.5) * 0.35, by = -ch * 0.12;
      ctx.globalCompositeOperation = 'lighter';
      for (const [wid, a] of [[1, 0.07], [0.62, 0.07]] as const) {
        const g = ctx.createLinearGradient(bx, by, sx, sy);
        g.addColorStop(0, `rgba(255,236,200,${a * 1.6 * spot.on})`); g.addColorStop(1, `rgba(255,226,180,${a * 0.5 * spot.on})`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(bx - 10 * S * wid, by); ctx.lineTo(bx + 10 * S * wid, by);
        ctx.lineTo(sx + Rx * 0.92 * wid, sy); ctx.ellipse(sx, sy, Rx * 0.92 * wid, Ry * 0.92 * wid, 0, 0, Math.PI);
        ctx.closePath(); ctx.fill();
      }
      // dust drifting through the beam
      ctx.fillStyle = '#ffe9c4';
      for (const m of motes) {
        const u = m.u, x0 = bx + (sx - bx) * u, y0 = by + (sy - by) * u;
        const half = (10 * S + (Rx * 0.85 - 10 * S) * u) * m.v;
        const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.9 + m.ph));
        ctx.globalAlpha = spot.on * tw * 0.55 * (u > 0.08 ? 1 : u / 0.08);
        const s = m.z * S * 1.4;
        ctx.fillRect(x0 + half + Math.sin(t * 0.5 + m.ph) * 6 * S, y0, s, s);
      }
      ctx.globalAlpha = 1;
    }

    // footlights: they flick on one by one from the centre, then wash the stage from below
    const n = Math.max(6, Math.round(W / 110)), fy = ch - 4 * S, ls = lamp!.width;
    let wash = 0;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const c = Math.abs(i - (n - 1) / 2) / ((n - 1) / 2);
      const ti = 0.1 + c * 0.45 + (i % 2) * 0.05;
      let a = reduced ? 1 : t < ti ? 0 : t < ti + 0.22 ? (Math.sin((t - ti) * 90) > 0 ? 0.9 : 0.25) : 1;
      a *= 1 - leave * 0.7;
      wash += a / n;
      if (a <= 0) continue;
      ctx.globalAlpha = a * 0.85;
      ctx.drawImage(lamp!, ((i + 0.5) / n) * cw - ls / 2, fy - ls / 2);
    }
    if (wash > 0.01) {
      ctx.globalAlpha = 1;
      const g = ctx.createLinearGradient(0, ch, 0, ch * 0.55);
      g.addColorStop(0, `rgba(255,176,96,${0.2 * wash})`); g.addColorStop(1, 'rgba(255,176,96,0)');
      ctx.fillStyle = g; ctx.fillRect(0, ch * 0.55, cw, ch * 0.45);
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;

    drawCurtains(now);
    if (wash > 0.01) {
      // the footlights catch the hem of the curtains too
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createLinearGradient(0, ch, 0, ch * 0.7);
      g.addColorStop(0, `rgba(255,150,90,${0.16 * wash})`); g.addColorStop(1, 'rgba(255,150,90,0)');
      ctx.fillStyle = g; ctx.fillRect(0, ch * 0.7, cw, ch * 0.3);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.drawImage(valance!, 0, 0);
  }

  function frame(now: number) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    step(now, dt);
    draw(now);
  }
  const start = () => { if (running || !alive || reduced) return; running = true; last = 0; raf = requestAnimationFrame(frame); };
  const stop = () => { running = false; cancelAnimationFrame(raf); };
  const still = () => { const now = performance.now(); step(now, 1); draw(now); };

  const onMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const r = canvas.getBoundingClientRect();
    ptr.x = e.clientX - r.left; ptr.y = e.clientY - r.top; ptr.t = performance.now();
    tip?.classList.add('is-off');
  };
  const onLeave = () => { ptr.t = performance.now() - 5500; };
  section.addEventListener('pointermove', onMove);
  section.addEventListener('pointerleave', onLeave);
  const st = ScrollTrigger.create({ trigger: section, start: 'top top', end: 'bottom top', onUpdate: (s) => { leave = s.progress; if (reduced) still(); } });
  const io = new IntersectionObserver(([e]) => (e.isIntersecting ? start() : stop()));
  io.observe(section);
  const onVis = () => (document.hidden ? stop() : io.takeRecords());
  document.addEventListener('visibilitychange', onVis);
  const ro = new ResizeObserver(() => { layout(); if (!running) still(); });
  ro.observe(canvas);
  img.onload = () => { buildPhoto(); const d = drift(0); spot.x = spot.tx = d.x; spot.y = spot.ty = d.y; section.classList.add('is-live'); if (!running) still(); };
  img.src = section.dataset.src!;
  const offIntro = afterIntro(() => { showT = performance.now(); });

  return () => {
    alive = false; stop(); io.disconnect(); ro.disconnect(); st.kill(); offIntro();
    section.removeEventListener('pointermove', onMove); section.removeEventListener('pointerleave', onLeave);
    document.removeEventListener('visibilitychange', onVis);
  };
}

/* ================================================================================================ the marquee */

const FLAPS = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&·'.-";

export function initSign(root: HTMLElement): () => void {
  const cells = Array.from(root.querySelectorAll<HTMLElement>('[data-board] .cell'));
  const chars = cells.map((c) => c.querySelector<HTMLElement>('.ch')!);
  const btns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-venue]'));
  const note = root.querySelector<HTMLElement>('[data-sign-note]');
  const reduced = isReduced();
  const L = FLAPS.length, STEP = 52, STAGGER = 34, MAX = 18;
  const shown = chars.map((c) => c.textContent || ' ');
  let jobs: { from: number; steps: number; start: number; done: number }[] = [];
  let cur = 0, raf = 0, timer = 0, visible = false, alive = true, holdUntil = 0;

  function tick(now: number) {
    let busy = false;
    jobs.forEach((j, k) => {
      if (j.done >= j.steps) return;
      busy = true;
      const s = Math.floor((now - j.start) / STEP);
      if (s <= j.done || s < 1) return;
      j.done = Math.min(j.steps, s);
      const c = FLAPS[(j.from + j.done) % L];
      chars[k].textContent = c; shown[k] = c;
      cells[k].classList.toggle('f', j.done < j.steps && j.done % 2 === 1);
      if (j.done >= j.steps) cells[k].classList.remove('f');
    });
    if (busy && alive) raf = requestAnimationFrame(tick);
    else { raf = 0; schedule(); }
  }

  function show(i: number, user = false) {
    cur = i;
    const b = btns[i];
    btns.forEach((x, j) => { x.classList.toggle('on', j === i); x.setAttribute('aria-pressed', String(j === i)); });
    if (note) note.textContent = b.dataset.note || '';
    const target = ((b.dataset.l1 || '') + (b.dataset.l2 || '')).split('');
    const now = performance.now();
    const cols = cells.length / 2;
    jobs = cells.map((_, k) => {
      const want = target[k] ?? ' ';
      let to = FLAPS.indexOf(want); if (to < 0) to = 0;
      let from = FLAPS.indexOf(shown[k]); if (from < 0) from = 0;
      let steps = (to - from + L) % L;
      if (steps > MAX) { from = (to - MAX + L) % L; steps = MAX; }
      if (reduced) { chars[k].textContent = want; shown[k] = want; return { from, steps: 0, start: now, done: 0 }; }
      return { from, steps, start: now + (k % cols) * STAGGER + Math.floor(k / cols) * 90, done: 0 };
    });
    clearTimeout(timer);
    if (!reduced && !raf) raf = requestAnimationFrame(tick);
    if (user) holdUntil = now + 9000;   // let a chosen venue stay up a while
  }
  function schedule(delay = 3400) {
    clearTimeout(timer);
    if (!visible || reduced || !alive) return;
    delay = Math.max(delay, holdUntil - performance.now());
    timer = window.setTimeout(() => { if (!raf) show((cur + 1) % btns.length); }, delay);
  }
  const onClick = (e: Event) => show(Number((e.currentTarget as HTMLElement).dataset.venue), true);
  btns.forEach((b) => b.addEventListener('click', onClick));
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) { if (!raf) schedule(1200); } else clearTimeout(timer); }, { threshold: 0.35 });
  io.observe(root.querySelector('[data-board]') || root);
  return () => { alive = false; cancelAnimationFrame(raf); clearTimeout(timer); io.disconnect(); btns.forEach((b) => b.removeEventListener('click', onClick)); };
}

/* ================================================================================================ the tickets */

export function initTickets(section: HTMLElement): () => void {
  const html = document.documentElement;
  const reduced = isReduced();
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-ticket]'));
  // opening a ticket tears off its stub first
  let navTimer = 0;
  const onClick = (e: MouseEvent) => {
    const a = e.currentTarget as HTMLAnchorElement;
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || reduced) return;
    e.preventDefault();
    if (a.classList.contains('is-torn')) return;
    a.classList.add('is-torn');
    try { sessionStorage.setItem('ilysia-torn', new URL(a.href).pathname); } catch { /* private mode */ }
    navTimer = window.setTimeout(() => navigate(a.href), 520);
  };
  links.forEach((a) => a.addEventListener('click', onClick));
  const offLinks = () => { clearTimeout(navTimer); links.forEach((a) => a.removeEventListener('click', onClick)); };

  const items = Array.from(section.querySelectorAll<HTMLElement>('[data-tk]'));
  if (!html.classList.contains('js-motion') || reduced || !items.length) return offLinks;
  const lowGfx = html.classList.contains('low-gfx');
  const nEl = section.querySelector<HTMLElement>('[data-tix-n]');
  const yearEl = section.querySelector<HTMLElement>('[data-tix-year]');
  const stampOf = (el: HTMLElement) => el.querySelector<HTMLElement>('.stamp')!;
  const mm = gsap.matchMedia();

  // desktop: deal the tickets onto a pile (oldest first, so the newest lands on top), then fan them out
  mm.add('(min-width: 901px) and (min-height: 560px)', () => {
    section.classList.add('is-deal');
    const order = items.slice().reverse();
    const n = order.length;
    const ANG = [-4.5, 3.4, -2.2, 4.1, -3.3, 2.6];
    const stamps = order.map(stampOf);
    const shades = order.map((el) => el.querySelector<HTMLElement>('.tk-shade')!);
    let shownK = -1;
    gsap.set(order, { xPercent: -50, yPercent: -50, zIndex: (i: number) => i + 1 });
    gsap.set(stamps, { scale: 2.6, opacity: 0 });
    const tl = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: {
        trigger: section, pin: section.querySelector('[data-tix-pin]'), start: 'top top',
        end: () => `+=${(n + 1.3) * innerHeight * 0.8}`, scrub: lowGfx ? true : 0.8, invalidateOnRefresh: true,
        onUpdate(self) {
          const p = self.progress * (n + 1.25);
          const k = clamp(Math.floor(p - 0.35), 0, n - 1);
          if (k !== shownK) {
            shownK = k;
            if (nEl) nEl.textContent = String(k + 1).padStart(2, '0');
            if (yearEl) yearEl.textContent = order[k].dataset.year || '';
          }
          section.classList.toggle('is-fanned', p > n + 0.7);
        },
      },
    });
    order.forEach((tk, k) => {
      const side = k % 2 ? 1 : -1;
      tl.fromTo(tk, { x: () => side * innerWidth * 0.12, y: () => innerHeight * 0.85, rotation: side * 17 },
        { x: side * 8, y: -k * 12, rotation: ANG[k % ANG.length], duration: 1, ease: 'power3.out' }, k);
      tl.to(stamps[k], { scale: 1, opacity: 0.9, duration: 0.16, ease: 'back.out(3)' }, k + 0.72);
      if (k > 0) {
        tl.to(order.slice(0, k), { scale: (j: number) => 1 - (k - j) * 0.04, duration: 1, ease: 'power2.out' }, k);
        tl.to(shades.slice(0, k), { opacity: (j: number) => Math.min(0.55, (k - j) * 0.28), duration: 1, ease: 'power2.out' }, k);
      }
    });
    const spread = () => Math.min(innerWidth * 0.28, 430);
    tl.to(order, {
      x: (j: number) => (j - (n - 1) / 2) * spread(), y: (j: number) => Math.abs(j - (n - 1) / 2) * 36 + 34,
      rotation: (j: number) => (j - (n - 1) / 2) * 6.5, scale: 0.58, duration: 1.2, ease: 'power2.inOut',
    }, n);
    tl.to(shades, { opacity: 0, duration: 1, ease: 'power2.inOut' }, n);
    tl.to({}, { duration: 0.3 });
    return () => { section.classList.remove('is-deal', 'is-fanned'); gsap.set([...order, ...stamps, ...shades], { clearProps: 'all' }); };
  });

  // small screens: each ticket slides in and gets stamped as it arrives
  mm.add('(max-width: 900px), (max-height: 559px)', () => {
    items.forEach((tk, i) => {
      gsap.from(tk, { y: 90, rotation: i % 2 ? 5 : -5, opacity: 0, duration: 1.1, ease: 'power3.out', scrollTrigger: { trigger: tk, start: 'top 90%', once: true } });
      gsap.fromTo(stampOf(tk), { scale: 2.6, opacity: 0 }, { scale: 1, opacity: 0.9, duration: 0.35, ease: 'back.out(3)', delay: 0.55, scrollTrigger: { trigger: tk, start: 'top 82%', once: true } });
    });
  });

  return () => { mm.revert(); offLinks(); };
}

/* ================================================================================================ the programme */

export function initBill(root: HTMLElement): () => void {
  const list = root.querySelector<HTMLElement>('[data-roles]');
  if (!list) return () => {};
  const onMove = (e: PointerEvent) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('.role');
    if (!row) return;
    const r = row.getBoundingClientRect();
    row.style.setProperty('--mx', `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}%`);
  };
  list.addEventListener('pointermove', onMove);
  let ctx: gsap.Context | null = null;
  if (document.documentElement.classList.contains('js-motion') && !isReduced()) {
    ctx = gsap.context(() => {
      const leads = gsap.utils.toArray<HTMLElement>('.r-lead', list);
      const rows = gsap.utils.toArray<HTMLElement>('.role', list);
      gsap.set(leads, { scaleX: 0 });
      gsap.set(rows, { opacity: 0, y: 18 });
      ScrollTrigger.batch(rows, {
        start: 'top 88%', once: true,
        onEnter: (batch) => {
          gsap.to(batch, { opacity: 1, y: 0, duration: 0.9, ease: 'power3.out', stagger: 0.09 });
          gsap.to(batch.map((r) => r.querySelector('.r-lead')).filter(Boolean), { scaleX: 1, duration: 1.1, ease: 'power2.inOut', stagger: 0.09, delay: 0.2 });
        },
      });
    }, list);
  }
  return () => { list.removeEventListener('pointermove', onMove); ctx?.revert(); };
}

/* ================================================================================================ the ghost light */

export function initGhost(section: HTMLElement): () => void {
  const html = document.documentElement;
  const canvas = section.querySelector<HTMLCanvasElement>('[data-ghost-canvas]')!;
  const lampEl = section.querySelector<HTMLElement>('[data-lamp]');
  const bulb = section.querySelector<SVGGraphicsElement>('[data-bulb]');
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const reduced = isReduced();
  const lowGfx = html.classList.contains('low-gfx');
  let W = 1, H = 1, S = 1, cw = 1, ch = 1, bx = 0, by = 0, fy = 0, scale = 1;
  let raf = 0, running = false, alive = true, last = 0, litAt = -1;
  let glow: HTMLCanvasElement | null = null, core: HTMLCanvasElement | null = null, pool: HTMLCanvasElement | null = null;
  let room: HTMLCanvasElement | null = null, shownLit = -1;
  const ptr = { x: -1e4, y: -1e4 };
  const moths = Array.from({ length: 3 }, (_, i) => ({ a: (i / 3) * 6.28, r: 60 + i * 26, w: (0.9 + i * 0.35) * (i % 2 ? -1 : 1), ph: Math.random() * 6.28, x: 0, y: 0, hx: 1, scare: 0 }));
  const motes = Array.from({ length: lowGfx ? 26 : 46 }, () => ({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, sp: 0.012 + Math.random() * 0.03, ph: Math.random() * 6.28, z: 0.6 + Math.random() }));

  function sprite(size: number, stops: [number, string][]) {
    const c = mk(size, size), g = c.getContext('2d')!;
    const rg = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    stops.forEach(([o, col]) => rg.addColorStop(o, col));
    g.fillStyle = rg; g.fillRect(0, 0, size, size);
    return c;
  }
  function layout() {
    const r = section.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    S = lowGfx ? 0.5 : Math.min(window.devicePixelRatio || 1, 1.25) * 0.75;
    cw = Math.round(W * S); ch = Math.round(H * S);
    canvas.width = cw; canvas.height = ch;
    locate();
    glow = sprite(256, [[0, 'rgba(255,220,160,0.55)'], [0.25, 'rgba(255,196,120,0.2)'], [0.6, 'rgba(255,170,90,0.06)'], [1, 'rgba(255,160,80,0)']]);
    core = sprite(128, [[0, 'rgba(255,250,230,1)'], [0.2, 'rgba(255,226,160,0.75)'], [0.55, 'rgba(255,190,110,0.18)'], [1, 'rgba(255,180,100,0)']]);
    pool = sprite(256, [[0, 'rgba(255,206,140,0.42)'], [0.5, 'rgba(255,180,110,0.12)'], [1, 'rgba(255,170,100,0)']]);
    // the empty stage itself: back wall, a floor line, boards running toward us
    room = mk(cw, ch);
    const g = room.getContext('2d')!, floorY = fy * S - 30 * scale * S;
    const wall = g.createLinearGradient(0, 0, 0, ch);
    wall.addColorStop(0, '#121540'); wall.addColorStop(0.68, '#0d0f33'); wall.addColorStop(1, '#08091f');
    g.fillStyle = wall; g.fillRect(0, 0, cw, ch);
    const floor = g.createLinearGradient(0, floorY, 0, ch);
    floor.addColorStop(0, '#0b0c27'); floor.addColorStop(1, '#050616');
    g.fillStyle = floor; g.fillRect(0, floorY, cw, ch - floorY);
    g.strokeStyle = 'rgba(255,220,170,0.05)'; g.lineWidth = Math.max(1, S);
    for (let i = -14; i <= 14; i++) { g.beginPath(); g.moveTo(cw / 2 + i * cw * 0.035, floorY); g.lineTo(cw / 2 + i * cw * 0.16, ch); g.stroke(); }
    g.fillStyle = 'rgba(255,220,170,0.07)'; g.fillRect(0, floorY, cw, Math.max(1, S));
  }
  function locate() {
    const s = section.getBoundingClientRect();
    if (bulb) { const b = bulb.getBoundingClientRect(); bx = b.left + b.width / 2 - s.left; by = b.top + b.height / 2 - s.top; scale = Math.max(0.5, b.height / 68); }
    else { bx = W * 0.78; by = H * 0.2; }
    const l = lampEl?.getBoundingClientRect();
    fy = l ? l.bottom - s.top : H * 0.93;
  }

  function lit(now: number) {
    if (reduced) return 1;
    if (litAt < 0) return 0;
    const t = (now - litAt) / 1000;
    if (t < 1.3) {   // ignition: a few stuttering flickers
      const seq = [0.15, 0, 0.7, 0.1, 0.9, 0.4, 1];
      return seq[Math.min(seq.length - 1, Math.floor(t / 0.19))];
    }
    return 0.93 + Math.sin(now / 700) * 0.03 + Math.sin(now / 173) * 0.02 + (Math.random() < 0.004 ? -0.25 : 0);
  }

  function draw(now: number, dt: number) {
    const L = lit(now), t = now / 1000;
    // the bulb (SVG) only changes on real flickers, so it is not repainted every frame
    const q = Math.round(L * 5) / 5;
    if (q !== shownLit) { shownLit = q; lampEl?.style.setProperty('--lit', String(q)); }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    if (room) ctx.drawImage(room, 0, 0); else { ctx.fillStyle = '#0d0f33'; ctx.fillRect(0, 0, cw, ch); }
    if (L <= 0.001) return;
    const X = bx * S, Y = by * S, k = scale * S;
    ctx.globalCompositeOperation = 'lighter';
    // light on the back wall and a warm pool on the floor
    let s = Math.max(cw, ch) * 1.25;
    ctx.globalAlpha = L; ctx.drawImage(glow!, X - s / 2, Y - s / 2, s, s);
    const pw = 520 * k, ph = 120 * k;
    ctx.globalAlpha = L * 0.9; ctx.drawImage(pool!, X - pw / 2, fy * S - ph * 0.62, pw, ph);
    s = 200 * k;
    ctx.globalAlpha = L; ctx.drawImage(core!, X - s / 2, Y - s / 2, s, s);
    // dust in the glow
    ctx.fillStyle = '#ffe7bf';
    const span = 300 * k;
    for (const m of motes) {
      if (!reduced) { m.y -= m.sp * dt * 2; if (m.y < -1) { m.y = 1; m.x = Math.random() * 2 - 1; } }
      const x = X + (m.x + Math.sin(t * 0.4 + m.ph) * 0.06) * span, y = Y + m.y * span * 1.3;
      const d = Math.hypot(x - X, y - Y) / (span * 1.2);
      ctx.globalAlpha = L * clamp(1 - d) * 0.7 * (0.5 + 0.5 * Math.sin(t * 1.3 + m.ph));
      ctx.fillRect(x, y, m.z * 1.6 * S, m.z * 1.6 * S);
    }
    // moths: they circle the bulb, scatter from the pointer, and throw big soft shadows on the wall
    ctx.globalCompositeOperation = 'source-over';
    const px = ptr.x * S, py = ptr.y * S;
    for (const m of moths) {
      const near = Math.hypot(px - X, py - Y) < 170 * k;
      m.scare = Math.max(0, m.scare - dt * 0.6); if (near) m.scare = 1;
      if (!reduced) m.a += m.w * dt * (1 + m.scare * 1.6) + Math.sin(t * 2.3 + m.ph) * dt * 1.4;
      const rr = (m.r + Math.sin(t * 1.7 + m.ph) * 16 + m.scare * 150) * k;
      const nx = X + Math.cos(m.a) * rr, ny = Y + Math.sin(m.a) * rr * 0.75 + Math.sin(t * 3.1 + m.ph) * 8 * k;
      m.hx = nx - m.x || m.hx; m.x = nx; m.y = ny;
      const flap = 0.25 + 0.75 * Math.abs(Math.sin(t * 26 + m.ph));
      // shadow: thrown away from the bulb, much larger and fainter
      ctx.globalAlpha = L * 0.13;
      ctx.fillStyle = '#02020c';
      const shx = X + (m.x - X) * 3.4, shy = Y + (m.y - Y) * 3.4;
      ctx.beginPath(); ctx.ellipse(shx, shy, 30 * k * flap, 18 * k, 0, 0, Math.PI * 2); ctx.fill();
      // the moth
      ctx.globalAlpha = 1;
      ctx.save(); ctx.translate(m.x, m.y); ctx.scale(m.hx < 0 ? -1 : 1, 1);
      ctx.fillStyle = '#2a2438';
      ctx.beginPath(); ctx.ellipse(-3 * k, -3 * k * flap, 7 * k, 5.5 * k * flap, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(-3 * k, 3 * k * flap, 6 * k, 4.5 * k * flap, 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(255,220,160,${0.5 * L})`;
      ctx.beginPath(); ctx.ellipse(-2 * k, -4 * k * flap, 3.5 * k, 2 * k * flap, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#17121f';
      ctx.fillRect(-1 * k, -1.2 * k, 7 * k, 2.4 * k);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function frame(now: number) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    draw(now, dt);
  }
  const start = () => { if (running || !alive) return; if (litAt < 0) litAt = performance.now(); if (reduced) { draw(performance.now(), 0); return; } running = true; last = 0; raf = requestAnimationFrame(frame); };
  const stop = () => { running = false; cancelAnimationFrame(raf); };
  const onMove = (e: PointerEvent) => { const r = section.getBoundingClientRect(); ptr.x = e.clientX - r.left; ptr.y = e.clientY - r.top; };
  const onLeave = () => { ptr.x = ptr.y = -1e4; };
  section.addEventListener('pointermove', onMove);
  section.addEventListener('pointerleave', onLeave);
  const io = new IntersectionObserver(([e]) => (e.isIntersecting ? start() : stop()), { threshold: 0.2 });
  io.observe(section);
  const ro = new ResizeObserver(() => { layout(); if (!running) draw(performance.now(), 0); });
  ro.observe(section);
  return () => { alive = false; stop(); io.disconnect(); ro.disconnect(); section.removeEventListener('pointermove', onMove); section.removeEventListener('pointerleave', onLeave); };
}
