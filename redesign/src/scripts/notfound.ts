/**
 * 404 page (pages/404.astro).
 * - Shows the address that was not found and, when it looks like a typo or another word for a real page,
 *   suggests that page ("Were you looking for …").
 * - Draws the wire the lanterns hang from (one sagging wire per row of lanterns).
 * - The candle in the 0 (only with motion): a wisp of smoke rises from the wick while it is out. Strike a
 *   match (the button, or click the numerals): the match comes in, is struck (sparks), lights the wick, and
 *   the page warms (.is-lit: CSS lifts the dark and lights the lanterns one after another). The flame
 *   flickers, leans with the air when the pointer moves past it, dances to the music player, draws two moths,
 *   and a quick swipe through it (or "Blow it out") puts it out again (.is-blown).
 * One small 2D canvas, paused while it is off screen. The candle, lanterns and the match are pictures of 3D models
 * (public/nf); the match pictures are drawn here, turned and moved, a fresh one and then the struck one.
 */
import NF from '../data/nf.json';

type Route = { p: string; t: string; w: string };

/* ------------------------------------------------------------------ "were you looking for …" */
const STOP = new Set(['html', 'htm', 'php', 'asp', 'aspx', 'index', 'www', 'amp', 'wp', 'page', 'the', 'an', 'of', 'and', 'ft', 'to', 'in', 'for', 'is', 'at', 'on', 'my', 'this', 'that', 'with']);

function lev(a: string, b: string) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

const words = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w));

export function bestGuess(path: string, routes: Route[]): Route | null {
  const asked = words(path);
  if (!asked.length) return null;
  let best: Route | null = null;
  let bestScore = 0;
  routes.forEach((r, idx) => {
    const own = Array.from(new Set(words(`${r.w} ${r.p}`)));
    let total = 0, hits = 0;
    for (const q of asked) {
      let s = 0;
      for (const x of own) {
        let v = 1 - lev(q, x) / Math.max(q.length, x.length);
        if (q.length >= 4 && x.startsWith(q)) v = Math.max(v, 0.8);   // "/perf", "/gall"
        if (v > s) s = v;
      }
      if (s >= (q.length <= 4 ? 0.75 : 0.7)) { total += s; hits++; }
    }
    if (!hits) return;
    // share of the asked words that matched, then (tie-break) how much of the page's own words were covered
    const score = total / asked.length + 0.05 * (hits / own.length) + (idx < 9 ? 0.01 : 0);
    if (score > bestScore) { bestScore = score; best = r; }
  });
  return bestScore >= 0.5 ? best : null;
}

function describe(root: HTMLElement) {
  let path = location.pathname;
  try { path = decodeURIComponent(path); } catch { /* keep it encoded */ }
  if (/^\/404(\.html)?\/?$/.test(path)) return;   // the 404 page opened on purpose
  const pathEl = root.querySelector<HTMLElement>('[data-nf-path]');
  if (pathEl) pathEl.textContent = path.length > 64 ? `${path.slice(0, 61)}…` : path;

  const box = root.querySelector<HTMLElement>('[data-nf-guess]');
  const link = root.querySelector<HTMLAnchorElement>('[data-nf-guess-link]');
  const title = root.querySelector<HTMLElement>('[data-nf-guess-title]');
  let routes: Route[] = [];
  try { routes = JSON.parse(root.querySelector('[data-nf-routes]')?.textContent || '[]'); } catch { /* no guess */ }
  const g = bestGuess(path, routes);
  if (!g || !box || !link || !title) return;
  link.href = g.p;
  title.textContent = g.t;
  link.setAttribute('aria-label', `${g.t} (${g.p})`);
  box.hidden = false;
}

/* ------------------------------------------------------------------ the wire */
function wire(root: HTMLElement): () => void {
  const ways = root.querySelector<HTMLElement>('.ways');
  const svg = root.querySelector<SVGSVGElement>('[data-nf-wire]');
  const items = Array.from(root.querySelectorAll<HTMLElement>('.lanterns > li'));
  if (!ways || !svg || !items.length) return () => {};
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.append(path);
  const draw = () => {
    const b = ways.getBoundingClientRect();
    if (!b.width) return;
    svg.setAttribute('viewBox', `0 0 ${b.width.toFixed(1)} ${b.height.toFixed(1)}`);
    const rows = new Map<number, number[]>();
    items.forEach((li) => {
      const r = li.getBoundingClientRect();
      const y = Math.round(r.top - b.top);
      const key = [...rows.keys()].find((k) => Math.abs(k - y) < 6) ?? y;
      rows.set(key, [...(rows.get(key) ?? []), r.left - b.left + r.width / 2]);
    });
    let d = '';
    rows.forEach((xs, y) => {
      const pts = [0, ...xs.sort((p, q) => p - q), b.width];
      d += `M0 ${y}`;
      for (let i = 1; i < pts.length; i++) {
        const x0 = pts[i - 1], x1 = pts[i];
        const sag = Math.min(20, (x1 - x0) * 0.11);
        d += ` Q${((x0 + x1) / 2).toFixed(1)} ${(y + sag * 2).toFixed(1)} ${x1.toFixed(1)} ${y}`;
      }
    });
    path.setAttribute('d', d);
    ways.classList.add('has-wire');
  };
  const ro = new ResizeObserver(draw);
  ro.observe(ways);
  return () => ro.disconnect();
}

/* ------------------------------------------------------------------ the candle */
type Wisp = { x: number; y: number; age: number; seed: number };
type Puff = { x: number; y: number; vx: number; vy: number; age: number; life: number; r: number };
type Spark = { x: number; y: number; vx: number; vy: number; age: number; life: number };

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeInOut = (t: number) => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a), 0, 1);

/** distance from point (px, py) to the segment a→b */
function segDist(ax: number, ay: number, bx: number, by: number, px: number, py: number) {
  const dx = bx - ax, dy = by - ay;
  const l = dx * dx + dy * dy;
  const t = l ? clamp(((px - ax) * dx + (py - ay) * dy) / l, 0, 1) : 0;
  return Math.hypot(ax + dx * t - px, ay + dy * t - py);
}

// the strike, in seconds from the click (positions in candle widths from the wick tip)
const T = { flick: 0.45, spark: 0.5, catch: 1.05, done: 1.9 };
const M_IN = { x: 4.4, y: 1.35 }, M_STRIKE = { x: 2.5, y: 0.65 }, M_LIGHT = { x: 0.36, y: 0.52 };
const M_ANGLE = 0.44;   // the match points down and to the right of its head

function candle(root: HTMLElement): () => void {
  const lowGfx = document.documentElement.classList.contains('low-gfx');
  const canvas = root.querySelector<HTMLCanvasElement>('[data-nf-fx]');
  const wickEl = root.querySelector<HTMLElement>('[data-nf-wick]');
  const bodyEl = root.querySelector<HTMLElement>('[data-nf-candle]');
  const num = root.querySelector<HTMLElement>('[data-nf-num]');
  const btn = root.querySelector<HTMLButtonElement>('[data-nf-strike]');
  const btnLabel = root.querySelector<HTMLElement>('[data-nf-strike-label]');
  const titles: Record<'out' | 'blown' | 'lit', HTMLElement | null> = {
    out: root.querySelector('.t-out'), blown: root.querySelector('.t-blown'), lit: root.querySelector('.t-lit'),
  };
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx || !wickEl || !bodyEl || !num) return () => {};
  const pic = (src: string) => { const im = new Image(); im.decoding = 'async'; im.src = src; return im; };
  const matchNew = pic('/nf/match.webp'), matchStruck = pic('/nf/match-struck.webp');
  const MP = NF.match;

  /* ---------- geometry */
  let W = 0, H = 0, dpr = 1, wx = 0, wy = 0, cw = 20;
  const measure = () => {
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    dpr = Math.min(lowGfx ? 1 : 2, window.devicePixelRatio || 1);
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    const k = wickEl.getBoundingClientRect();
    const nx = k.left + k.width / 2 - r.left, ny = k.top - r.top;
    // the layout moved (fonts, resize): smoke already in the air moves with the wick
    if (W) for (const p of [...wisp, ...puffs]) { p.x += nx - wx; p.y += ny - wy; }
    wx = nx; wy = ny;
    W = r.width; H = r.height;
    cw = bodyEl.getBoundingClientRect().width;
  };

  /* ---------- state */
  let state: 'out' | 'strike' | 'lit' = 'out';
  let clock = 0, tStrike = 0, litAt = 0, outAt = 0;
  let sparked = false, caught = false;
  let flame = 0, flare = 0, moths = 0;
  let wind = 0, windV = 0, emit = 0;
  const wisp: Wisp[] = [];
  const puffs: Puff[] = [];
  const sparks: Spark[] = [];

  const setText = () => {
    const show = root.classList.contains('is-lit') ? 'lit' : root.classList.contains('is-blown') ? 'blown' : 'out';
    (Object.keys(titles) as Array<keyof typeof titles>).forEach((k) => {
      if (k === show) titles[k]?.removeAttribute('aria-hidden');
      else titles[k]?.setAttribute('aria-hidden', 'true');
    });
    if (btnLabel) btnLabel.textContent = state === 'lit' ? 'Blow it out' : show === 'blown' ? 'Strike another match' : 'Strike a match';
  };

  const strike = () => {
    if (state !== 'out') return;
    state = 'strike'; tStrike = 0; sparked = false; caught = false;
    if (btn) btn.disabled = true;
    wake();
  };
  const blowOut = () => {
    if (state !== 'lit') return;
    state = 'out'; outAt = clock;
    root.classList.remove('is-lit');
    root.classList.add('is-blown');
    for (let i = 0; i < 12; i++) {
      puffs.push({
        x: wx + (Math.random() - 0.5) * cw * 0.5, y: wy - Math.random() * cw * 1.2,
        vx: (Math.random() - 0.5) * cw * 0.8 + wind * cw * 1.5, vy: -cw * (0.6 + Math.random() * 0.8),
        age: 0, life: 1.6 + Math.random() * 1.2, r: cw * (0.25 + Math.random() * 0.3),
      });
    }
    setText();
    if (btn) btn.disabled = false;
  };

  btn?.addEventListener('click', () => (state === 'lit' ? blowOut() : strike()));
  num.addEventListener('click', () => { if (state === 'lit') flare = 1; else strike(); wake(); });

  /* ---------- the air: the flame leans with the pointer; a fast swipe through it puts it out */
  let px = 0, py = 0, pt = 0, has = false;
  const onMove = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (has) {
      const dt = Math.max(8, e.timeStamp - pt);
      const vx = (x - px) / dt, vy = (y - py) / dt;   // px per ms
      const fx = wx, fy = wy - cw * 0.9;               // middle of the flame
      const d = Math.hypot(x - fx, y - fy) / cw;
      windV = clamp(windV + vx * Math.exp(-(d * d) / 18) * 3.2, -14, 14);
      if (state === 'lit' && clock - litAt > 1.2 && Math.hypot(vx, vy) > 1.5 && segDist(px, py, x, y, fx, fy) < cw * 0.9) blowOut();
    }
    px = x; py = y; pt = e.timeStamp; has = true;
  };
  const onLeave = () => { has = false; };
  root.addEventListener('pointermove', onMove, { passive: true });
  root.addEventListener('pointerleave', onLeave);

  /* ---------- drawing */
  const flamePath = (x: number, y: number, h: number, hw: number, lean: number) => {
    const tx = x + lean * h, ty = y - h;
    ctx.beginPath();
    ctx.moveTo(x, y + hw * 0.4);
    ctx.bezierCurveTo(x - hw * 1.3, y + hw * 0.3, x - hw * 0.95 + lean * h * 0.45, y - h * 0.52, tx, ty);
    ctx.bezierCurveTo(x + hw * 0.95 + lean * h * 0.45, y - h * 0.52, x + hw * 1.3, y + hw * 0.3, x, y + hw * 0.4);
  };

  const drawFlame = (x: number, y: number, h: number, w: number, lean: number, a: number, glow: number) => {
    if (h < 0.6 || a <= 0) return;
    const hw = w / 2;
    if (glow > 0) {
      const gx = x + lean * h * 0.3, gy = y - h * 0.42;
      const gr = Math.min(h * 2.7, gx, W - gx, gy, H - gy) || h;
      const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
      g.addColorStop(0, `rgba(255,204,128,${0.42 * glow})`);
      g.addColorStop(0.35, `rgba(255,176,86,${0.16 * glow})`);
      g.addColorStop(1, 'rgba(255,160,70,0)');
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = g;
      ctx.fillRect(gx - gr, gy - gr, gr * 2, gr * 2);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = a;
    // body
    const g = ctx.createRadialGradient(x + lean * h * 0.15, y - h * 0.24, 0, x + lean * h * 0.15, y - h * 0.24, h * 0.86);
    g.addColorStop(0, 'rgba(255,253,236,1)');
    g.addColorStop(0.3, 'rgba(255,232,160,1)');
    g.addColorStop(0.62, 'rgba(255,168,66,0.92)');
    g.addColorStop(1, 'rgba(232,86,30,0)');
    flamePath(x, y, h, hw, lean);
    ctx.fillStyle = g;
    ctx.fill();
    // blue root
    ctx.fillStyle = 'rgba(96,136,255,0.38)';
    ctx.beginPath();
    ctx.ellipse(x, y - h * 0.02, hw * 0.75, h * 0.11, 0, 0, TAU);
    ctx.fill();
    // white core
    flamePath(x, y - h * 0.02, h * 0.52, hw * 0.5, lean * 0.7);
    ctx.fillStyle = 'rgba(255,255,246,0.82)';
    ctx.fill();
    ctx.globalAlpha = 1;
  };

  const drawMatch = (t: number, level: number) => {
    const enter = easeOut(span(t, 0, T.flick));
    const toWick = easeInOut(span(t, 0.7, T.catch));
    const away = easeInOut(span(t, 1.22, 1.85));
    let mx = lerp(M_IN.x, M_STRIKE.x, enter), my = lerp(M_IN.y, M_STRIKE.y, enter);
    // the strike: a quick flick along the stick, up and to the left, then back
    const f = Math.sin(Math.PI * span(t, T.flick, 0.62)) * 0.55;
    mx -= Math.cos(M_ANGLE) * f; my -= Math.sin(M_ANGLE) * f;
    mx = lerp(mx, M_LIGHT.x, toWick); my = lerp(my, M_LIGHT.y, toWick);
    mx = lerp(mx, M_IN.x + 0.8, away); my = lerp(my, M_IN.y + 0.5, away);
    const alpha = Math.min(span(t, 0, 0.18), 1 - span(t, 1.6, 1.85));
    if (alpha <= 0) return;
    const struck = t >= T.spark;
    const fire = struck ? Math.min(1, span(t, T.spark, 0.62) * 1.4) * (1 - span(t, 1.3, 1.5)) : 0;
    const X = wx + mx * cw, Y = wy + my * cw;
    const len = cw * 3.1;
    ctx.globalAlpha = alpha;
    const img = struck ? matchStruck : matchNew;
    if (img.complete && img.naturalWidth) {
      // the match picture: its head on (X, Y), the stick along M_ANGLE, as long as `len`
      const k = len / (MP.points.end[0] - MP.points.head[0]);
      ctx.save();
      ctx.translate(X, Y);
      ctx.rotate(M_ANGLE);
      ctx.drawImage(img, -MP.points.head[0] * k, -MP.points.head[1] * k, MP.w * k, MP.h * k);
      ctx.restore();
    } else {
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(2, cw * 0.14);
      ctx.strokeStyle = '#d6ad76';
      ctx.beginPath();
      ctx.moveTo(X, Y);
      ctx.lineTo(X + Math.cos(M_ANGLE) * len, Y + Math.sin(M_ANGLE) * len);
      ctx.stroke();
      ctx.save();
      ctx.translate(X, Y);
      ctx.rotate(M_ANGLE);
      ctx.fillStyle = struck ? '#2d1c18' : '#a8302c';
      ctx.beginPath();
      ctx.ellipse(-cw * 0.04, 0, cw * 0.2, cw * 0.135, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    if (fire > 0) {
      const flick = 1 + Math.sin(clock * 17) * 0.06 + level * 0.2;
      drawFlame(X - cw * 0.06, Y - cw * 0.04, cw * 0.95 * fire * flick, cw * 0.4 * fire, -0.12 + wind * 0.4, alpha, 0.55 * fire * alpha);
    }
    // shaking the match out leaves a little smoke
    if (t > 1.3 && t < 1.7 && Math.random() < 0.5) {
      puffs.push({ x: X, y: Y - cw * 0.2, vx: (Math.random() - 0.5) * cw * 0.4, vy: -cw * 0.7, age: 0, life: 1.1, r: cw * 0.16 });
    }
    if (!sparked && t >= T.spark) {
      sparked = true;
      for (let i = 0; i < 20; i++) {
        const a = -Math.PI * 0.62 + (Math.random() - 0.5) * Math.PI * 1.1;
        const s = cw * (3 + Math.random() * 6);
        sparks.push({ x: X, y: Y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: 0.22 + Math.random() * 0.4 });
      }
    }
  };

  const drawMoth = (i: number) => {
    const ph = i * 2.6, sp = i ? 0.8 : 1.12;
    const a = clock * sp * 1.4 + ph;
    const far = 1 + (1 - moths) * 3.2;           // they spiral in from the dark
    const x = wx + (Math.cos(a) * 2.2 * far + Math.sin(clock * 2.9 + ph) * 0.35) * cw;
    const y = wy - cw * 1.15 + (Math.sin(a * 1.7) * 1.1 * far + Math.cos(clock * 3.7 + ph) * 0.25) * cw;
    const flap = Math.abs(Math.sin(clock * 24 + ph * 3));
    const s = cw * 0.34;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.cos(a) * 0.5);
    ctx.globalAlpha = moths * 0.8;
    ctx.fillStyle = '#f5e4c4';
    for (const side of [-1, 1]) {   // a fore wing and a smaller hind wing on each side, closing as they beat
      ctx.beginPath();
      ctx.ellipse(side * s * 0.42, -s * 0.12, s * 0.5, s * (0.1 + 0.3 * flap), side * -0.55, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(side * s * 0.3, s * 0.18, s * 0.3, s * (0.07 + 0.2 * flap), side * 0.5, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = '#8d7a5c';
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.11, s * 0.4, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  };

  const frameDraw = (dt: number) => {
    if (!W) { measure(); if (!W) return; }   // not laid out yet: nothing to place the smoke on
    const level = window.__ilysia?.level ?? 0;

    /* -- update */
    windV += (-wind * 40 - windV * 7) * dt;
    wind = clamp(wind + windV * dt, -1.2, 1.2);
    if (state === 'strike') {
      tStrike += dt;
      if (!caught && tStrike >= T.catch) {
        caught = true; litAt = clock;
        root.classList.add('is-lit');
        root.classList.remove('is-blown');
        setText();
      }
      if (tStrike >= T.done) { state = 'lit'; if (btn) btn.disabled = false; setText(); }
    }
    const burning = state === 'lit' || (state === 'strike' && caught);
    flame += ((burning ? 1 : 0) - flame) * Math.min(1, dt * (burning ? 3 : 10));
    flare = Math.max(0, flare - dt * 1.3);
    moths += ((state === 'lit' && clock - litAt > 2.4 ? 1 : 0) - moths) * Math.min(1, dt * (state === 'lit' ? 0.7 : 3));

    // a thin wisp from the wick while it is out (heavier just after it went out)
    if (!burning) {
      emit += dt;
      while (emit > 1 / 40) {
        emit -= 1 / 40;
        wisp.push({ x: wx + (Math.random() - 0.5) * cw * 0.03, y: wy - cw * 0.02, age: 0, seed: clock });
      }
    } else emit = 0;
    const life = 3.2;
    for (let i = wisp.length - 1; i >= 0; i--) {
      const p = wisp[i];
      p.age += dt;
      if (p.age > life) { wisp.splice(i, 1); continue; }
      p.y -= cw * (1.2 + 0.35 * p.age) * dt;
      p.x += (Math.sin(p.age * 1.9 + p.seed * 0.7) * 0.55 * p.age + wind * 1.6) * cw * dt;
    }
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      p.age += dt;
      if (p.age > p.life) { puffs.splice(i, 1); continue; }
      p.x += (p.vx + wind * cw) * dt; p.y += p.vy * dt;
      p.vx *= 1 - dt * 0.8; p.vy *= 1 - dt * 0.4;
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.age += dt;
      if (s.age > s.life) { sparks.splice(i, 1); continue; }
      s.vy += cw * 14 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
    }

    /* -- draw */
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // smoke
    const thick = 0.55 + 0.45 * Math.exp(-(clock - outAt) / 2.5);
    ctx.lineCap = 'round';
    for (let i = 1; i < wisp.length; i++) {
      const a = wisp[i - 1], b = wisp[i];
      if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > cw) continue;   // never bridge a gap in the wisp
      const k = 1 - b.age / life;
      ctx.strokeStyle = `rgba(226,222,242,${(0.34 * Math.pow(k, 1.6) * thick).toFixed(3)})`;
      ctx.lineWidth = cw * (0.045 + b.age * 0.11);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (const p of puffs) {
      const k = p.age / p.life;
      const r = p.r * (1 + k * 2.2);
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      g.addColorStop(0, `rgba(222,218,238,${(0.22 * (1 - k)).toFixed(3)})`);
      g.addColorStop(1, 'rgba(222,218,238,0)');
      ctx.fillStyle = g;
      ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    }
    // the wick still glows for a moment after it goes out
    const ember = burning ? 0 : Math.exp(-(clock - outAt) / 1.6);
    if (ember > 0.02) {
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(wx, wy, 0, wx, wy, cw * 0.32);
      g.addColorStop(0, `rgba(255,150,60,${(0.9 * ember).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = g;
      ctx.fillRect(wx - cw * 0.32, wy - cw * 0.32, cw * 0.64, cw * 0.64);
      ctx.globalCompositeOperation = 'source-over';
    }

    // the candle flame
    if (flame > 0.01) {
      const flicker = Math.sin(clock * 12.7) * 0.045 + Math.sin(clock * 21.3 + 1.3) * 0.03 + Math.sin(clock * 5.1) * 0.025;
      const gust = Math.min(0.35, Math.abs(wind) * 0.3);
      const h = cw * 1.75 * flame * (1 + flicker + level * 0.38 + flare * 0.4) * (1 - gust);
      const w = cw * 0.6 * flame * (1 + Math.sin(clock * 8.3) * 0.04 + flare * 0.15);
      const lean = clamp(wind, -0.9, 0.9) * 0.75 + Math.sin(clock * 2.7) * 0.035 + Math.sin(clock * 6.9) * 0.02;
      drawFlame(wx, wy + cw * 0.05, h, w, lean, Math.min(1, flame * 1.4), flame * (0.85 + level * 0.5 + flare * 0.4));
    }
    if (moths > 0.01) { drawMoth(0); drawMoth(1); }

    if (state === 'strike') drawMatch(tStrike, level);

    if (sparks.length) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineWidth = Math.max(1, cw * 0.05);
      for (const s of sparks) {
        const k = 1 - s.age / s.life;
        ctx.strokeStyle = `rgba(255,${(200 + 40 * k) | 0},140,${k.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x - s.vx * 0.03, s.y - s.vy * 0.03);
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
    }
  };

  /* ---------- loop: runs while the numerals are on screen */
  let raf = 0, running = false, onScreen = true, last = 0;
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock += dt;
    frameDraw(dt);
    if (onScreen) raf = requestAnimationFrame(tick);
    else running = false;
  };
  function wake() {
    if (running || !onScreen) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }
  const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; if (onScreen) wake(); });
  io.observe(canvas);
  const ro = new ResizeObserver(() => measure());
  ro.observe(canvas);
  measure();
  setText();
  wake();

  return () => {
    cancelAnimationFrame(raf);
    io.disconnect();
    ro.disconnect();
    root.removeEventListener('pointermove', onMove);
    root.removeEventListener('pointerleave', onLeave);
  };
}

export function initNotFound(root: HTMLElement): () => void {
  describe(root);
  const offs = [wire(root)];
  if (document.documentElement.classList.contains('js-motion')) offs.push(candle(root));
  return () => offs.forEach((f) => f());
}
