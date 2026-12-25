/**
 * Music page — "Drop the needle" + the stage plot.
 *
 * The turntable is one 2D canvas (works without WebGL). The deck itself is photographed from a 3D render
 * (public/album/deck-*.webp, in the canvas's own units: W = 100): the walnut-and-cream plinth with its buttons,
 * tonearm base and rest, the platter's diecast rim (its strobe dots are drawn turning), the chrome tonearm and the
 * spindle; until those pictures arrive it draws a plain version of each. Pre-rendered once per size: the plinth, the record
 * (ten grooved bands, one per song; the two hosted songs' grooves are drawn from their real waveforms; the album
 * cover as the label), the platter rim, the light streak and the tonearm. Each frame only rotates/blits those,
 * plus a ring of light driven by the player's spectrum. The loop stops whenever nothing moves.
 *
 * It drives and follows the persistent player through window.__ilysia (play / toggle / seek / audio / bins).
 */
import { gsap } from 'gsap';

const html = document.documentElement;
const TAU = Math.PI * 2;
const OMEGA = (33.333 / 60) * TAU;            // 33⅓ rpm, rad/s
const SEC_PER_TURN = 60 / 33.333;              // 1.8 s of music per revolution
const isReduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mk = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function afterIntro(fn: () => void): () => void {
  let fired = false;
  const go = () => { if (!fired) { fired = true; fn(); } };
  if (isReduced() || !html.classList.contains('js-motion')) { go(); return () => {}; }
  document.addEventListener('ilysia:intro-done', go, { once: true });
  const t = setTimeout(go, 4500);
  return () => { clearTimeout(t); document.removeEventListener('ilysia:intro-done', go); };
}

function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

type Song = { n: number; title: string; track: string | null };
type TrackInfo = Record<string, { duration: number; peaks: number[] }>;

export function initTurntable(root: HTMLElement): () => void {
  const deck = root.querySelector<HTMLElement>('[data-deck]')!;
  const canvas = deck.querySelector<HTMLCanvasElement>('[data-deck-canvas]')!;
  const tip = deck.querySelector<HTMLElement>('[data-deck-tip]')!;
  const toggleBtn = root.querySelector<HTMLButtonElement>('[data-deck-toggle]')!;
  const label = root.querySelector<HTMLElement>('[data-deck-label]')!;
  const nowEl = root.querySelector<HTMLElement>('[data-deck-song]')!;
  const nowK = root.querySelector<HTMLElement>('.now-k')!;
  const rows = Array.from(root.querySelectorAll<HTMLElement>('[data-trk]'));
  const songs = JSON.parse(deck.dataset.songs || '[]') as Song[];
  const info = JSON.parse(deck.dataset.tracks || '{}') as TrackInfo;
  const DEFAULT = 'something-about-those-candles';
  const lowGfx = html.classList.contains('low-gfx');
  const reduced = isReduced();
  const g = canvas.getContext('2d')!;
  const offs: Array<() => void> = [];
  const bus = () => window.__ilysia;

  /* ------------------------------------------------ geometry (in CSS px of the square canvas, W) */
  let W = 0, S = 1;
  let C = { x: 0, y: 0 }, PR = 0, R = 0, gO = 0, gI = 0, LR = 0, bandW = 0, gap = 0;
  let P = { x: 0, y: 0 }, L = 0, rRest = 0, armSign = 1;
  const bandOuter = (i: number) => gO - i * (bandW + gap);
  const needleR = (i: number, p: number) => bandOuter(i) - clamp(p) * bandW;
  const armAngle = (r: number) => {
    const dx = C.x - P.x, dy = C.y - P.y, d = Math.hypot(dx, dy);
    const a = Math.acos(clamp((L * L + d * d - r * r) / (2 * L * d), -1, 1));
    return Math.atan2(dy, dx) + armSign * a;
  };

  /* ------------------------------------------------ sprites */
  let bg: HTMLCanvasElement, rec: HTMLCanvasElement, rim: HTMLCanvasElement, sheen: HTMLCanvasElement, arm: HTMLCanvasElement, armShadow: HTMLCanvasElement;
  let armPad = 0, armH = 0;
  const coverImg = new Image();
  coverImg.decoding = 'async';
  let coverReady = false;
  // the rendered deck (see the header comment); the rim / spindle pictures cover these boxes in W units
  const RIM_BOX = [5.658, 12.632, 80.329, 87.368], SPINDLE_BOX = [42.237, 49.211, 43.75, 50.789];
  const pics = Object.fromEntries(['plinth', 'rim', 'arm', 'spindle'].map((n) => { const im = new Image(); im.decoding = 'async'; im.src = `/album/deck-${n}.webp`; return [n, im]; })) as Record<'plinth' | 'rim' | 'arm' | 'spindle', HTMLImageElement>;
  let picsReady = false;
  Promise.all(Object.values(pics).map((im) => im.decode())).then(() => { picsReady = true; if (W) { buildSprites(); draw(); } }).catch(() => {});

  function layout() {
    const r = deck.getBoundingClientRect();
    W = Math.round(r.width);
    if (!W) return false;
    S = lowGfx ? 1 : Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * S);
    canvas.height = Math.round(W * S);
    C = { x: 0.43 * W, y: 0.5 * W };
    PR = 0.372 * W; R = 0.356 * W;
    gO = 0.962 * R; gI = 0.4 * R; LR = 0.335 * R;
    gap = 0.012 * R; bandW = (gO - gI - 9 * gap) / 10;
    P = { x: 0.86 * W, y: 0.19 * W }; L = 0.47 * W; rRest = 0.49 * W;
    // the arm comes down over the right-hand side of the record
    armSign = 1;
    const yPlus = P.y + L * Math.sin(armAngle(gO));
    armSign = -1;
    const yMinus = P.y + L * Math.sin(armAngle(gO));
    armSign = yPlus > yMinus ? 1 : -1;
    buildSprites();
    return true;
  }

  function buildSprites() {
    const k = S;
    /* plinth (with its shadow), arm base, buttons */
    bg = mk(W * k, W * k);
    if (picsReady) bg.getContext('2d')!.drawImage(pics.plinth, 0, 0, W * k, W * k);
    else {
      const q = bg.getContext('2d')!;
      q.scale(k, k);
      const x0 = 0.03 * W, y0 = 0.055 * W, w = 0.94 * W, h = 0.89 * W, rr = 0.05 * W;
      const plinth = new Path2D(); plinth.roundRect(x0, y0, w, h, rr);
      q.save(); q.shadowColor = 'rgba(8, 6, 30, 0.55)'; q.shadowBlur = 0.07 * W; q.shadowOffsetY = 0.035 * W;
      q.fillStyle = '#efe5d8'; q.fill(plinth); q.restore();
      const pg = q.createLinearGradient(x0, y0, x0 + w, y0 + h);
      pg.addColorStop(0, '#fbf5ec'); pg.addColorStop(0.55, '#f1e6d7'); pg.addColorStop(1, '#e4d5c2');
      q.fillStyle = pg; q.fill(plinth);
      q.strokeStyle = 'rgba(255,255,255,0.8)'; q.lineWidth = 1.2; q.stroke(plinth);
      // a thin gold inlay
      const inlay = new Path2D(); inlay.roundRect(x0 + 0.018 * W, y0 + 0.018 * W, w - 0.036 * W, h - 0.036 * W, rr * 0.7);
      q.strokeStyle = 'rgba(214, 160, 82, 0.45)'; q.lineWidth = 1; q.stroke(inlay);
      // platter well shadow
      q.save(); q.beginPath(); q.arc(C.x, C.y, PR + 0.006 * W, 0, TAU);
      q.shadowColor = 'rgba(42, 34, 64, 0.35)'; q.shadowBlur = 0.03 * W; q.shadowOffsetY = 0.008 * W; q.fillStyle = '#d9cbb8'; q.fill(); q.restore();
      // tonearm base
      q.save(); q.beginPath(); q.arc(P.x, P.y, 0.062 * W, 0, TAU); q.fillStyle = '#e7dccd'; q.shadowColor = 'rgba(42,34,64,0.3)'; q.shadowBlur = 0.02 * W; q.shadowOffsetY = 0.006 * W; q.fill(); q.restore();
      q.beginPath(); q.arc(P.x, P.y, 0.062 * W, 0, TAU); q.strokeStyle = 'rgba(214,160,82,0.7)'; q.lineWidth = 1.5; q.stroke();
      q.beginPath(); q.arc(P.x, P.y, 0.034 * W, 0, TAU);
      const bgG = q.createRadialGradient(P.x - 0.01 * W, P.y - 0.01 * W, 0, P.x, P.y, 0.034 * W); bgG.addColorStop(0, '#fffaf2'); bgG.addColorStop(1, '#bdb3c4');
      q.fillStyle = bgG; q.fill();
      // arm rest
      const a = armAngle(rRest);
      const rx = P.x + Math.cos(a) * L * 0.78, ry = P.y + Math.sin(a) * L * 0.78;
      q.beginPath(); q.arc(rx, ry, 0.014 * W, 0, TAU); q.fillStyle = '#cfc4d4'; q.fill();
      q.beginPath(); q.arc(rx, ry, 0.007 * W, 0, TAU); q.fillStyle = '#2a2240'; q.fill();
      // start / stop and speed
      const bx = 0.105 * W, by = 0.875 * W;
      q.beginPath(); q.arc(bx, by, 0.032 * W, 0, TAU); q.fillStyle = '#e6d9c8'; q.fill();
      q.beginPath(); q.arc(bx, by, 0.024 * W, 0, TAU); q.fillStyle = '#b9466f'; q.fill();
      q.font = `600 ${0.016 * W}px Inter, system-ui, sans-serif`; q.fillStyle = 'rgba(42,34,64,0.55)'; q.textAlign = 'left';
      q.fillText('START · STOP', bx + 0.045 * W, by + 0.006 * W);
      q.fillText('33', 0.1 * W, 0.135 * W); q.fillStyle = 'rgba(42,34,64,0.3)'; q.fillText('45', 0.135 * W, 0.135 * W);
      q.beginPath(); q.arc(0.094 * W, 0.115 * W, 0.005 * W, 0, TAU); q.fillStyle = '#e59a3a'; q.fill();
      q.textAlign = 'right'; q.fillStyle = 'rgba(42,34,64,0.5)'; q.font = `500 ${0.017 * W}px Inter, system-ui, sans-serif`;
      q.fillText('ILYSIA  ·  BLESSED', 0.935 * W, 0.915 * W);
    }

    /* the record: grooves (ten bands), lead-in, label */
    const D = 2 * R * k;
    rec = mk(D, D);
    {
      const q = rec.getContext('2d')!;
      q.translate(D / 2, D / 2); q.scale(k, k);
      q.beginPath(); q.arc(0, 0, R, 0, TAU); q.fillStyle = '#0f0d15'; q.fill();
      const rand = rng(7);
      const step = 1 / k;
      for (let i = 0; i < 10; i++) {
        const o = bandOuter(i), inn = o - bandW;
        const tr = songs[i]?.track ? info[songs[i].track!] : null;
        const seedA = rand() * 10, seedB = rand() * 10;
        for (let r = o; r > inn; r -= step * 1.15) {
          const t = (o - r) / bandW;
          let amp: number;
          if (tr && tr.peaks.length) amp = tr.peaks[Math.min(tr.peaks.length - 1, Math.floor(t * tr.peaks.length))];
          else amp = 0.45 + 0.25 * Math.sin(t * 9 + seedA) * Math.sin(t * 23 + seedB) + 0.15 * Math.sin(t * 61 + seedA * 2);
          const a = 0.035 + 0.11 * clamp(amp) + (rand() - 0.5) * 0.02;
          q.beginPath(); q.arc(0, 0, r, 0, TAU);
          q.strokeStyle = `rgba(255,248,240,${a.toFixed(3)})`; q.lineWidth = step * 0.55; q.stroke();
        }
        // the smooth, glossy run-out between songs
        if (i < 9) { q.beginPath(); q.arc(0, 0, inn - gap / 2, 0, TAU); q.strokeStyle = 'rgba(0,0,0,0.6)'; q.lineWidth = gap * 0.8; q.stroke(); }
      }
      // lead-in edge + rim bevel
      q.beginPath(); q.arc(0, 0, (gO + R) / 2, 0, TAU); q.strokeStyle = 'rgba(255,255,255,0.05)'; q.lineWidth = R - gO; q.stroke();
      q.beginPath(); q.arc(0, 0, R - 0.6, 0, TAU); q.strokeStyle = 'rgba(255,255,255,0.18)'; q.lineWidth = 1.2; q.stroke();
      // inner run-out area
      q.beginPath(); q.arc(0, 0, gI - gap, 0, TAU); q.fillStyle = '#121018'; q.fill();
      // the label: the album cover
      q.save(); q.beginPath(); q.arc(0, 0, LR, 0, TAU); q.clip();
      if (coverReady) q.drawImage(coverImg, -LR * 1.04, -LR * 1.04, LR * 2.08, LR * 2.08);
      else { q.fillStyle = '#7a1c2c'; q.fillRect(-LR, -LR, LR * 2, LR * 2); }
      const lg = q.createRadialGradient(0, 0, LR * 0.6, 0, 0, LR); lg.addColorStop(0, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(0,0,0,0.25)');
      q.fillStyle = lg; q.fillRect(-LR, -LR, LR * 2, LR * 2);
      q.restore();
      q.beginPath(); q.arc(0, 0, LR, 0, TAU); q.strokeStyle = 'rgba(242,179,92,0.55)'; q.lineWidth = 1.2; q.stroke();
    }

    /* platter rim with strobe dots */
    const PD = 2 * PR * k;
    rim = mk(PD, PD);
    {
      const q = rim.getContext('2d')!;
      q.translate(PD / 2, PD / 2); q.scale(k, k);
      // with the rendered rim (drawn still, the light doesn't turn) this sprite is just the strobe dots
      if (!picsReady) {
        const rg = q.createRadialGradient(0, 0, R, 0, 0, PR);
        rg.addColorStop(0, '#9a94a3'); rg.addColorStop(0.5, '#e9e5ee'); rg.addColorStop(1, '#a8a1b0');
        q.beginPath(); q.arc(0, 0, PR, 0, TAU); q.fillStyle = rg; q.fill();
      }
      q.fillStyle = picsReady ? 'rgba(30,26,40,0.6)' : 'rgba(42,34,64,0.55)';
      const n = 90, rr = (R + PR) / 2;
      for (let i = 0; i < n; i++) { const a = (i / n) * TAU; q.fillRect(Math.cos(a) * rr - 1, Math.sin(a) * rr - 1, 2.2, 2.2); }
    }

    /* the light streak across the grooves (stays put while the record turns) */
    sheen = mk(D, D);
    {
      const q = sheen.getContext('2d')!;
      q.translate(D / 2, D / 2); q.scale(k, k);
      const cg = q.createConicGradient(0, 0, 0);
      cg.addColorStop(0, 'rgba(255,236,206,0)'); cg.addColorStop(0.035, 'rgba(255,236,206,0.42)'); cg.addColorStop(0.08, 'rgba(255,236,206,0)');
      cg.addColorStop(0.5, 'rgba(255,200,222,0)'); cg.addColorStop(0.535, 'rgba(255,200,222,0.3)'); cg.addColorStop(0.58, 'rgba(255,200,222,0)');
      cg.addColorStop(1, 'rgba(255,236,206,0)');
      q.beginPath(); q.arc(0, 0, gO, 0, TAU); q.arc(0, 0, gI, 0, TAU, true);
      q.fillStyle = cg; q.fill('evenodd');
    }

    /* tonearm: pivot at (armPad, armH/2), pointing along +x; stylus tip at x = armPad + L */
    armPad = 0.13 * W; armH = 0.12 * W;
    const drawArm = (q: CanvasRenderingContext2D, flat: string | null) => {
      const cy = armH / 2, x0 = armPad;
      const fill = (st: string | CanvasGradient) => (flat ? flat : st);
      // counterweight
      q.fillStyle = fill('#3b3450'); q.beginPath(); q.roundRect(x0 - 0.115 * W, cy - 0.026 * W, 0.06 * W, 0.052 * W, 0.008 * W); q.fill();
      q.fillStyle = fill('#d9a45a'); q.fillRect(x0 - 0.06 * W, cy - 0.026 * W, 0.006 * W, 0.052 * W);
      // tube
      const tg = q.createLinearGradient(0, cy - 0.008 * W, 0, cy + 0.008 * W);
      tg.addColorStop(0, '#ffffff'); tg.addColorStop(0.5, '#cfc8d8'); tg.addColorStop(1, '#8f879c');
      q.strokeStyle = fill(tg); q.lineWidth = 0.013 * W; q.lineCap = 'round';
      q.beginPath(); q.moveTo(x0 - 0.05 * W, cy); q.lineTo(x0 + L - 0.075 * W, cy); q.stroke();
      // headshell, angled, its tip on the stylus point
      q.save(); q.translate(x0 + L, cy); q.rotate(-0.42);
      q.fillStyle = fill('#2a2240'); q.beginPath(); q.roundRect(-0.085 * W, -0.016 * W, 0.085 * W, 0.032 * W, 0.006 * W); q.fill();
      q.fillStyle = fill('#b9466f'); q.fillRect(-0.05 * W, -0.012 * W, 0.03 * W, 0.024 * W);
      q.restore();
      // pivot cap
      q.fillStyle = fill('#f6f1fa'); q.beginPath(); q.arc(x0, cy, 0.022 * W, 0, TAU); q.fill();
      q.fillStyle = fill('#d9a45a'); q.beginPath(); q.arc(x0, cy, 0.008 * W, 0, TAU); q.fill();
    };
    arm = mk((armPad + L + 0.03 * W) * k, armH * k);
    // the rendered arm's frame is exactly this sprite's: x −13…50, y −6…6 (W units), pivot at (13, 6)
    if (picsReady) arm.getContext('2d')!.drawImage(pics.arm, 0, 0, arm.width, arm.height);
    else { const q = arm.getContext('2d')!; q.scale(k, k); drawArm(q, null); }
    armShadow = mk((armPad + L + 0.03 * W) * k, armH * k);
    {
      const tmp = mk(armShadow.width, armShadow.height); const t = tmp.getContext('2d')!;
      if (picsReady) t.drawImage(pics.arm, 0, 0, tmp.width, tmp.height); else { t.scale(k, k); drawArm(t, '#000'); }
      const q = armShadow.getContext('2d')!;
      q.shadowColor = 'rgba(20, 12, 36, 0.4)'; q.shadowBlur = 0.012 * W * k; q.shadowOffsetX = armShadow.width + 50;
      q.drawImage(tmp, -(armShadow.width + 50), 0);
    }

  }

  /* ------------------------------------------------ state */
  let angle = 0, omega = 0;                       // record
  let armR = 0, lift = 1;                         // stylus radius + lift (1 = up)
  let lightA = -0.9, lightTarget = -0.9;          // streak direction
  const spec = new Float32Array(96);
  let hover = -1, hoverRow = -1;
  let holding = false, dragMoved = false, downAngle = 0, lastAngle = 0, spunTotal = 0, lastMoveT = 0, dragOmega = 0;
  let holdFrom: { id: string; t: number } | null = null;
  let visible = true, running = false, raf = 0, last = 0;

  const currentSong = () => { const id = bus()?.current(); return id ? songs.findIndex((s) => s.track === id) : -1; };
  const isPlaying = () => { const b = bus(); return !!b && !!b.current() && !b.audio.paused; };
  const progressOf = (id: string) => { const a = bus()!.audio; const d = a.duration || info[id]?.duration || 1; return a.currentTime / d; };

  function targetR() {
    const i = currentSong();
    if (i < 0) return rRest;
    const id = songs[i].track!;
    if (holding && holdFrom) {
      const d = bus()!.audio.duration || info[id].duration;
      return needleR(i, clamp((holdFrom.t + spunTotal / TAU * SEC_PER_TURN) / d));
    }
    return needleR(i, progressOf(id));
  }

  /* ------------------------------------------------ drawing */
  function draw() {
    const k = S;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bg, 0, 0);
    g.setTransform(k, 0, 0, k, 0, 0);
    const lvl = bus()?.level ?? 0;

    // glow + ring of light around the platter
    if (lvl > 0.02) {
      const gg = g.createRadialGradient(C.x, C.y, PR * 0.9, C.x, C.y, PR * 1.25);
      gg.addColorStop(0, `rgba(229,154,58,${(0.35 * lvl).toFixed(3)})`); gg.addColorStop(1, 'rgba(229,154,58,0)');
      g.fillStyle = gg; g.beginPath(); g.arc(C.x, C.y, PR * 1.25, 0, TAU); g.fill();
    }
    const bins = bus()?.bins;
    const live = isPlaying() && !reduced;
    for (let j = 0; j < spec.length; j++) {
      const f = j < spec.length / 2 ? j : spec.length - 1 - j;
      const v = live && bins ? bins[2 + Math.floor((f / (spec.length / 2)) * 46)] / 255 : 0;
      spec[j] += (v - spec[j]) * (v > spec[j] ? 0.5 : 0.12);
    }
    g.lineCap = 'round';
    g.lineWidth = Math.max(1.5, 0.0055 * W);
    for (let j = 0; j < spec.length; j++) {
      const v = spec[j];
      if (v < 0.03) continue;
      const a = -Math.PI / 2 + (j / spec.length) * TAU;
      const r0 = PR + 0.014 * W, r1 = r0 + 0.004 * W + v * v * 0.05 * W;
      g.strokeStyle = j % 2 ? `rgba(185,70,111,${(0.35 + v * 0.6).toFixed(3)})` : `rgba(229,154,58,${(0.4 + v * 0.6).toFixed(3)})`;
      g.beginPath(); g.moveTo(C.x + Math.cos(a) * r0, C.y + Math.sin(a) * r0); g.lineTo(C.x + Math.cos(a) * r1, C.y + Math.sin(a) * r1); g.stroke();
    }

    // platter + record (rotating); the rendered rim's light stays put, only its strobe dots turn
    if (picsReady) { const u = W / 100; g.drawImage(pics.rim, RIM_BOX[0] * u, RIM_BOX[1] * u, (RIM_BOX[2] - RIM_BOX[0]) * u, (RIM_BOX[3] - RIM_BOX[1]) * u); }
    g.save(); g.translate(C.x, C.y); g.rotate(angle);
    g.drawImage(rim, -PR, -PR, PR * 2, PR * 2);
    g.drawImage(rec, -R, -R, R * 2, R * 2);
    g.restore();
    // highlighted song band
    const hi = hover >= 0 ? hover : hoverRow;
    if (hi >= 0) {
      g.beginPath(); g.arc(C.x, C.y, bandOuter(hi) - bandW / 2, 0, TAU);
      g.strokeStyle = songs[hi]?.track ? 'rgba(242,179,92,0.32)' : 'rgba(232,138,168,0.22)'; g.lineWidth = bandW; g.stroke();
    }
    // light streak (fixed to the room, not the record)
    g.save(); g.translate(C.x, C.y); g.rotate(lightA); g.globalCompositeOperation = 'lighter';
    g.drawImage(sheen, -R, -R, R * 2, R * 2); g.restore();
    // spindle
    if (picsReady) { const u = W / 100; g.drawImage(pics.spindle, SPINDLE_BOX[0] * u, SPINDLE_BOX[1] * u, (SPINDLE_BOX[2] - SPINDLE_BOX[0]) * u, (SPINDLE_BOX[3] - SPINDLE_BOX[1]) * u); }
    else {
      g.beginPath(); g.arc(C.x, C.y, 0.011 * W, 0, TAU); g.fillStyle = '#e9e4ee'; g.fill();
      g.beginPath(); g.arc(C.x, C.y, 0.005 * W, 0, TAU); g.fillStyle = '#8c8497'; g.fill();
    }

    // tonearm: shadow falls further away as it lifts
    const a = armAngle(armR);
    const sh = 0.006 * W + lift * 0.016 * W;
    g.save(); g.translate(P.x + sh * 0.7, P.y + sh); g.rotate(a); g.globalAlpha = 0.85 - lift * 0.35;
    g.drawImage(armShadow, -armPad, -armH / 2, armShadow.width / k, armShadow.height / k); g.restore();
    g.save(); g.translate(P.x, P.y); g.rotate(a);
    g.drawImage(arm, -armPad, -armH / 2, arm.width / k, arm.height / k); g.restore();

  }

  /* ------------------------------------------------ the loop (runs only while something moves) */
  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const playing = isPlaying();
    const tr = targetR();

    // record: the motor, or the hand
    if (!holding) {
      const target = playing && !reduced ? OMEGA : 0;
      const kk = target > omega ? 2.6 : (playing ? 2.6 : 0.9);
      omega += (target - omega) * (1 - Math.exp(-dt * kk));
      if (Math.abs(omega) < 0.002 && !playing) omega = 0;
      angle += omega * dt;
    }
    // stylus: swing over first, then lower
    armR += (tr - armR) * (1 - Math.exp(-dt * (reduced ? 30 : 5.5)));
    const near = Math.abs(tr - armR) < 0.004 * W;
    const liftTarget = (playing || holding) && near ? 0 : 1;
    lift += (liftTarget - lift) * (1 - Math.exp(-dt * 7));
    lightA += (lightTarget - lightA) * (1 - Math.exp(-dt * 6));

    draw();
    const moving = playing || holding || Math.abs(omega) > 0.002 || Math.abs(tr - armR) > 0.3 || Math.abs(liftTarget - lift) > 0.005
      || Math.abs(lightTarget - lightA) > 0.002 || spec.some((v) => v > 0.03);
    if (moving && visible && !document.hidden) raf = requestAnimationFrame(frame);
    else running = false;
  }
  const kick = () => {
    if (running || !visible || !W) return;
    running = true; last = performance.now();
    raf = requestAnimationFrame(frame);
  };

  /* ------------------------------------------------ DOM sync: button, "now spinning", list rows */
  function syncUI() {
    const i = currentSong();
    const playing = isPlaying();
    toggleBtn.classList.toggle('is-playing', playing);
    label.textContent = playing ? 'Lift the needle' : 'Drop the needle';
    rows.forEach((r, j) => r.classList.toggle('is-spinning', j === i && playing));
    if (i < 0) { nowK.textContent = 'On the platter'; nowEl.textContent = 'Blessed · ten songs'; return; }
    const id = songs[i].track!;
    const a = bus()!.audio;
    nowK.textContent = playing ? 'Now spinning' : 'Paused';
    nowEl.textContent = `${String(i + 1).padStart(2, '0')} · ${songs[i].title} · ${fmt(a.currentTime)} / ${fmt(a.duration || info[id].duration)}`;
  }

  /* ------------------------------------------------ controls */
  const toggle = () => {
    const b = bus(); if (!b) return;
    if (isPlaying()) b.audio.pause();
    else b.play(b.current() || DEFAULT);
  };
  /** Drop the needle where the groove was clicked (the outer edge of a band = the start of the song). */
  const choose = (i: number, d: number) => {
    const s = songs[i]; const b = bus();
    if (!s || !b) return;
    if (!s.track) { flashRow(i); return; }
    const ratio = clamp((bandOuter(i) - d) / bandW);
    b.seek(s.track, ratio < 0.06 ? 0 : ratio);
    if (!isPlaying() || b.current() !== s.track) b.play(s.track);
  };
  const flashRow = (i: number) => {
    const r = rows[i]; if (!r) return;
    r.classList.add('is-hot');
    setTimeout(() => { if (hoverRow !== i) r.classList.remove('is-hot'); }, 1600);
  };
  toggleBtn.addEventListener('click', toggle);

  // pointer on the canvas
  const local = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * W }; };
  const bandAt = (p: { x: number; y: number }) => {
    const d = Math.hypot(p.x - C.x, p.y - C.y);
    if (d > gO || d < gI) return -1;
    const i = Math.floor((gO - d) / (bandW + gap));
    return i >= 0 && i < 10 && gO - d - i * (bandW + gap) <= bandW + gap * 0.5 ? i : -1;
  };
  const showTip = (i: number, p: { x: number; y: number }) => {
    if (i < 0) { tip.classList.remove('is-on'); return; }
    const s = songs[i];
    tip.innerHTML = `<b>${String(i + 1).padStart(2, '0')}</b>${s.title}${s.track ? ' · ▶ play' : ' · on streaming'}`;
    tip.style.left = `${(p.x / W) * 100}%`; tip.style.top = `${(p.y / W) * 100}%`;
    tip.classList.add('is-on');
  };
  const setHover = (i: number) => {
    if (i === hover) return;
    if (hover >= 0 && hover !== hoverRow) rows[hover]?.classList.remove('is-hot');
    hover = i;
    if (i >= 0) rows[i]?.classList.add('is-hot');
    kickDraw();
  };
  // one redraw for static changes (hover, light) when the loop is idle
  let drawQueued = false;
  const kickDraw = () => { if (running) return; if (!drawQueued) { drawQueued = true; requestAnimationFrame(() => { drawQueued = false; if (!running && W) draw(); }); } };

  const onMove = (e: PointerEvent) => {
    const p = local(e);
    lightTarget = Math.atan2(p.y - C.y, p.x - C.x) + Math.PI * 0.5;
    if (holding) {
      const a = Math.atan2(p.y - C.y, p.x - C.x);
      let d = a - lastAngle; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU;
      lastAngle = a;
      const now = performance.now();
      if (!dragMoved && (Math.abs(a - downAngle) > 0.06 || Math.abs(d) > 0.06)) dragMoved = true;
      if (dragMoved) {
        angle += d; spunTotal += d;
        const dtm = Math.max(0.008, (now - lastMoveT) / 1000); lastMoveT = now;
        dragOmega = dragOmega * 0.6 + (d / dtm) * 0.4;
      }
      tip.classList.remove('is-on');
      kick();
      return;
    }
    const i = Math.hypot(p.x - C.x, p.y - C.y) <= R ? bandAt(p) : -1;
    setHover(i);
    showTip(i, p);
    kick();
  };
  const onDown = (e: PointerEvent) => {
    const p = local(e);
    const d = Math.hypot(p.x - C.x, p.y - C.y);
    if (Math.hypot(p.x - 0.105 * W, p.y - 0.875 * W) < 0.04 * W) { toggle(); return; }   // the START button
    if (d > R) return;
    canvas.setPointerCapture(e.pointerId);
    holding = true; dragMoved = false; spunTotal = 0; dragOmega = 0;
    downAngle = lastAngle = Math.atan2(p.y - C.y, p.x - C.x); lastMoveT = performance.now();
    omega = 0;
    deck.classList.add('is-grabbing');
    const b = bus();
    holdFrom = null;
    if (b && isPlaying()) { holdFrom = { id: b.current()!, t: b.audio.currentTime }; b.audio.pause(); }
    kick();
  };
  const onUp = (e: PointerEvent) => {
    if (!holding) return;
    holding = false;
    deck.classList.remove('is-grabbing');
    const b = bus();
    if (!dragMoved) {
      // a click: a groove chooses a song, the label starts/stops
      const p = local(e);
      const d = Math.hypot(p.x - C.x, p.y - C.y);
      if (holdFrom && b) { b.audio.play(); }
      holdFrom = null;
      if (d < gI) toggle(); else { const i = bandAt(p); if (i >= 0) choose(i, d); }
      kick();
      return;
    }
    if (holdFrom && b) {
      // let go: the music carries on from where the record was turned to
      const dur = b.audio.duration || info[holdFrom.id].duration;
      b.audio.currentTime = clamp(holdFrom.t + (spunTotal / TAU) * SEC_PER_TURN, 0, dur - 0.5);
      b.audio.play();
    } else {
      omega = clamp(dragOmega, -12, 12);   // a free spin, slowing down
    }
    holdFrom = null;
    kick();
  };
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);
  // the browser took the touch over (a scroll): let go without it counting as a click
  canvas.addEventListener('pointercancel', () => {
    if (!holding) return;
    holding = false;
    deck.classList.remove('is-grabbing');
    const b = bus();
    if (holdFrom && b) b.audio.play();
    holdFrom = null;
    kick();
  });
  canvas.addEventListener('pointerleave', () => { if (!holding) { setHover(-1); tip.classList.remove('is-on'); } });

  // list rows ↔ grooves
  rows.forEach((r, i) => {
    r.addEventListener('pointerenter', () => { hoverRow = i; kickDraw(); });
    r.addEventListener('pointerleave', () => { if (hoverRow === i) hoverRow = -1; r.classList.remove('is-hot'); kickDraw(); });
  });

  // follow the player
  const b0 = bus();
  const onAudio = () => { syncUI(); kick(); };
  let lastSec = -1;
  const onTime = () => { const s = Math.floor(b0!.audio.currentTime); if (s !== lastSec) { lastSec = s; syncUI(); } };
  if (b0) {
    ['play', 'pause', 'ended', 'loadedmetadata', 'seeked'].forEach((ev) => b0.audio.addEventListener(ev, onAudio));
    b0.audio.addEventListener('timeupdate', onTime);
    offs.push(() => {
      ['play', 'pause', 'ended', 'loadedmetadata', 'seeked'].forEach((ev) => b0.audio.removeEventListener(ev, onAudio));
      b0.audio.removeEventListener('timeupdate', onTime);
    });
  }

  /* ------------------------------------------------ boot */
  const start = () => {
    if (!layout()) return;
    armR = currentSong() >= 0 ? targetR() : rRest;
    lift = isPlaying() ? 0 : 1;
    deck.classList.add('is-live');
    syncUI();
    draw();
    liveNow = true; maybeTakeOut();
    kick();
  };
  coverImg.onload = () => { coverReady = true; start(); };
  coverImg.onerror = () => start();
  coverImg.src = deck.dataset.cover || '';

  const ro = new ResizeObserver(() => { if (coverReady || W) { const prev = W; if (layout() && prev && W !== prev) { armR = targetR(); draw(); } } });
  ro.observe(deck);
  offs.push(() => ro.disconnect());

  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); });
  io.observe(deck);
  offs.push(() => io.disconnect());
  const onVis = () => { if (!document.hidden) kick(); };
  document.addEventListener('visibilitychange', onVis);
  offs.push(() => document.removeEventListener('visibilitychange', onVis));

  // the record comes out of its sleeve once the page has arrived (the sleeve is a real image, so it can leave the deck)
  const sleeveEl = deck.querySelector<HTMLElement>('[data-deck-sleeve]');
  let sleeveTween: gsap.core.Tween | null = null;
  const takeOut = () => {
    if (!sleeveEl || deck.classList.contains('is-out')) return;
    if (reduced || !html.classList.contains('js-motion')) { deck.classList.add('is-out'); return; }
    sleeveTween = gsap.to(sleeveEl, { xPercent: -78, yPercent: 10, rotation: -13, opacity: 0, duration: 1.5, ease: 'power3.inOut', delay: 0.25, onComplete: () => deck.classList.add('is-out') });
  };
  offs.push(() => { sleeveTween?.kill(); });
  // only once the canvas is drawn underneath, and the page intro is over
  let liveNow = false, introOver = false;
  const maybeTakeOut = () => { if (liveNow && introOver) takeOut(); };
  offs.push(afterIntro(() => { introOver = true; maybeTakeOut(); }));

  return () => {
    cancelAnimationFrame(raf);
    running = false;
    offs.forEach((fn) => fn());
  };
}

/* ================================================================================================ the stage plot */

export function initStagePlot(root: HTMLElement): () => void {
  const seats = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-seat]'));
  const panes = Array.from(root.querySelectorAll<HTMLElement>('[data-pane]'));
  const plot = root.querySelector<HTMLElement>('[data-plot]')!;
  let pinned = 'lead';
  const show = (id: string) => {
    panes.forEach((p) => { p.hidden = p.dataset.pane !== id; });
    seats.forEach((s) => s.classList.toggle('is-on', s.dataset.seat === id));
    // the follow spot moves to that seat
    const seat = seats.find((s) => s.dataset.seat === id);
    if (seat) { plot.style.setProperty('--sx', seat.style.left); plot.style.setProperty('--sy', seat.style.top); }
  };
  seats.forEach((s) => {
    const id = s.dataset.seat!;
    s.addEventListener('pointerenter', () => show(id));
    s.addEventListener('focus', () => show(id));
    s.addEventListener('click', () => { pinned = id; show(id); });
  });
  plot.addEventListener('pointerleave', () => show(pinned));
  plot.addEventListener('focusout', (e) => { if (!plot.contains(e.relatedTarget as Node)) show(pinned); });
  show(pinned);

  const tweens: gsap.core.Animation[] = [];
  if (!isReduced() && html.classList.contains('js-motion')) {
    const parts = seats.map((s) => s.querySelector<HTMLElement>('.inst, .choir-dots')!).filter(Boolean);
    tweens.push(gsap.from(parts, {
      scale: 0.2, opacity: 0, duration: 0.8, ease: 'back.out(2)', stagger: { each: 0.045, from: 'center' },
      scrollTrigger: { trigger: plot, start: 'top 75%', once: true },
    }));
  }
  return () => tweens.forEach((t) => { t.scrollTrigger?.kill(); t.kill(); });
}
