/**
 * About page.
 *  - "The voice": her portrait (singing into the studio mic) as the photo itself, so you know her at once, with
 *    fine gold sound-wave lines drawn over it as an accent (thick where the photo is bright). The pointer sends
 *    ripples; the music player's level makes the waves dance and glow; scrolling away calms them to silence.
 *  - chapters: words light up as you read (scroll-scrubbed), photos wipe in
 *  - numbers: rolling odometer digits
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';

gsap.registerPlugin(ScrollTrigger, SplitText);
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export function initVoice(section: HTMLElement): () => void {
  const html = document.documentElement;
  const canvas = section.querySelector<HTMLCanvasElement>('[data-voice-canvas]')!;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lowGfx = html.classList.contains('low-gfx');
  const ROWS = lowGfx ? 72 : 96, COLS = lowGfx ? 170 : 240;
  let W = 1, H = 1, dpr = 1, raf = 0, running = false, alive = true;
  let field: Float32Array | null = null;         // brightness per (row, col) inside the portrait box
  let box = { x: 0, y: 0, w: 1, h: 1 };
  let bg: HTMLCanvasElement | null = null;
  let photo: HTMLCanvasElement | null = null;     // the portrait itself, cropped like the lines and faded at its edges
  const img = new Image();
  const mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999, energy: 0 };
  let leave = 0, level = 0;
  const t0 = performance.now();

  function layout() {
    const r = canvas.getBoundingClientRect();
    dpr = lowGfx ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const wide = W > H * 1.05;
    // the portrait sits to the right on wide screens, behind the text on tall ones
    box = wide ? { x: W * 0.4, y: H * 0.06, w: W * 0.58, h: H * 0.9 } : { x: W * 0.02, y: H * 0.06, w: W * 0.96, h: H * 0.6 };
    bg = document.createElement('canvas'); bg.width = canvas.width; bg.height = canvas.height;
    const b = bg.getContext('2d')!;
    const g = b.createRadialGradient(canvas.width * (wide ? 0.7 : 0.5), canvas.height * 0.42, 0, canvas.width * 0.6, canvas.height * 0.45, Math.max(canvas.width, canvas.height) * 0.8);
    g.addColorStop(0, '#2b2a78'); g.addColorStop(0.45, '#1a1d58'); g.addColorStop(1, '#0d0f33');
    b.fillStyle = g; b.fillRect(0, 0, bg.width, bg.height);
    sample();
  }

  function sample() {
    if (!img.complete || !img.naturalWidth) return;
    const c = document.createElement('canvas'); c.width = COLS; c.height = ROWS;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    // crop tight on her face + microphone (left two-thirds of the studio photo), cover-fit into the box
    const cw = img.naturalWidth * 0.66, ch = img.naturalHeight * 0.92;
    const s = Math.max(box.w / cw, box.h / ch);
    const vw = box.w / s, vh = box.h / s;
    const sx = img.naturalWidth * 0.04 + (cw - vw) * 0.5, sy = (ch - vh) * 0.2;
    g.drawImage(img, sx, sy, vw, vh, 0, 0, COLS, ROWS);
    buildPhoto(sx, sy, vw, vh);
    const d = g.getImageData(0, 0, COLS, ROWS).data;
    field = new Float32Array(COLS * ROWS);
    for (let i = 0; i < COLS * ROWS; i++) {
      const L = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
      field[i] = Math.pow(smooth(0.12, 0.88, L), 1.15);
    }
  }

  function buildPhoto(sx: number, sy: number, vw: number, vh: number) {
    const pw = Math.round(box.w * dpr), ph = Math.round(box.h * dpr);
    photo = document.createElement('canvas'); photo.width = pw; photo.height = ph;
    const g = photo.getContext('2d')!;
    g.drawImage(img, sx, sy, vw, vh, 0, 0, pw, ph);
    // a touch of the night's blue in the shadows, so the photo sits in the scene
    g.globalCompositeOperation = 'soft-light'; g.fillStyle = 'rgba(40,44,140,0.35)'; g.fillRect(0, 0, pw, ph);
    // feather the edges into the night: soft on every side, longest toward the text
    g.globalCompositeOperation = 'destination-in';
    const wide = W > H * 1.05;
    const fx = g.createLinearGradient(0, 0, pw, 0);
    fx.addColorStop(0, 'rgba(0,0,0,0)'); fx.addColorStop(wide ? 0.3 : 0.08, 'rgba(0,0,0,1)'); fx.addColorStop(0.92, 'rgba(0,0,0,1)'); fx.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = fx; g.fillRect(0, 0, pw, ph);
    const fy = g.createLinearGradient(0, 0, 0, ph);
    fy.addColorStop(0, 'rgba(0,0,0,0)'); fy.addColorStop(0.08, 'rgba(0,0,0,1)'); fy.addColorStop(0.82, 'rgba(0,0,0,1)'); fy.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = fy; g.fillRect(0, 0, pw, ph);
    g.globalCompositeOperation = 'source-over';
  }

  // pixel buffer for the engraving (CPU friendly: no big vector paths), scaled up onto the canvas
  let buf: HTMLCanvasElement | null = null, bctx: CanvasRenderingContext2D | null = null, pix: ImageData | null = null, px32: Uint32Array | null = null;
  let fade: HTMLCanvasElement | null = null;      // the photo's soft edges, for the lines too
  let BW = 1, BH = 1;
  const rowColor = new Uint32Array(ROWS);
  function ensureBuffer() {
    const q = lowGfx ? 0.62 : 0.85;
    const bw = Math.max(32, Math.round(box.w * q)), bh = Math.max(32, Math.round(box.h * q));
    if (buf && bw === BW && bh === BH) return;
    BW = bw; BH = bh;
    buf = document.createElement('canvas'); buf.width = BW; buf.height = BH;
    bctx = buf.getContext('2d')!;
    pix = bctx.createImageData(BW, BH);
    px32 = new Uint32Array(pix.data.buffer);
    fade = document.createElement('canvas'); fade.width = BW; fade.height = BH;
    const fg = fade.getContext('2d')!, wide = W > H * 1.05;
    const fx = fg.createLinearGradient(0, 0, BW, 0);
    fx.addColorStop(0, 'rgba(0,0,0,0)'); fx.addColorStop(wide ? 0.3 : 0.08, 'rgba(0,0,0,1)'); fx.addColorStop(0.92, 'rgba(0,0,0,1)'); fx.addColorStop(1, 'rgba(0,0,0,0)');
    fg.fillStyle = fx; fg.fillRect(0, 0, BW, BH);
    fg.globalCompositeOperation = 'destination-in';
    const fy = fg.createLinearGradient(0, 0, 0, BH);
    fy.addColorStop(0, 'rgba(0,0,0,0)'); fy.addColorStop(0.08, 'rgba(0,0,0,1)'); fy.addColorStop(0.82, 'rgba(0,0,0,1)'); fy.addColorStop(1, 'rgba(0,0,0,0)');
    fg.fillStyle = fy; fg.fillRect(0, 0, BW, BH);
    // gold at the top → amber → blossom pink at the bottom (packed little-endian ABGR, alpha added per pixel)
    const stops = [[255, 226, 168], [242, 179, 92], [232, 138, 168]];
    for (let r = 0; r < ROWS; r++) {
      const f = r / (ROWS - 1), k = f < 0.55 ? f / 0.55 : (f - 0.55) / 0.45, a = stops[f < 0.55 ? 0 : 1], b = stops[f < 0.55 ? 1 : 2];
      const R = Math.round(a[0] + (b[0] - a[0]) * k), G = Math.round(a[1] + (b[1] - a[1]) * k), B = Math.round(a[2] + (b[2] - a[2]) * k);
      rowColor[r] = (B << 16) | (G << 8) | R;
    }
  }

  function draw(now: number) {
    const t = (now - t0) / 1000;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    if (bg) ctx.drawImage(bg, 0, 0);
    if (!field) return;
    ensureBuffer();
    const intro = reduced ? 1 : smooth(0, 1.8, t);
    const calm = 1 - leave * 0.9;
    level += ((window.__ilysia?.level ?? 0) - level) * 0.15;
    mouse.x += (mouse.tx - mouse.x) * 0.12; mouse.y += (mouse.ty - mouse.y) * 0.12;
    mouse.energy *= 0.97;
    // engraving: each line is thick where the photo is bright, so her face forms out of the lines;
    // a slow wave runs through them, the pointer ripples them, the music makes them dance
    const sc = BW / box.w;                          // CSS px → buffer px
    const rowH = BH / ROWS;
    const sway = rowH * (0.5 + level * 1.15) * calm;
    const speed = 1.6 + level * 4;
    const mx = (mouse.x - box.x) * sc, my = (mouse.y - box.y) * sc, R = 220 * sc;
    const ripA = rowH * (1.6 + mouse.energy * 2);
    const thMax = rowH * (0.42 + level * 0.3) * intro * (1 - leave * 0.5);   // fine lines: the photo shows through
    const d32 = px32!;
    d32.fill(0);
    for (let r = 0; r < ROWS; r++) {
      const y0 = (r + 0.5) * rowH;
      const base = r * COLS;
      const col = rowColor[r];
      for (let x = 0; x < BW; x++) {
        const fc = (x / (BW - 1)) * (COLS - 1);
        const c0 = fc | 0, c1 = c0 + 1 < COLS ? c0 + 1 : c0, fr = fc - c0;
        const v = field![base + c0] * (1 - fr) + field![base + c1] * fr;
        let yc = y0 + Math.sin(fc * 0.09 + t * speed + r * 0.35) * sway * (0.35 + v);
        const ddx = x - mx, ddy = y0 - my;
        if (ddx > -R && ddx < R && ddy > -R && ddy < R) {
          const dist = Math.sqrt(ddx * ddx + ddy * ddy);
          if (dist < R) yc += (1 - dist / R) * ripA * Math.sin(dist / sc * 0.06 - t * 8);
        }
        const half = ((0.07 + v * 0.93) * thMax) / 2;
        const ya = yc - half, yb = yc + half;
        let y = ya < 0 ? 0 : Math.floor(ya);
        const yEnd = yb >= BH ? BH - 1 : Math.floor(yb);
        if (y > yEnd) continue;
        // soft (partial) top and bottom pixels, solid in between
        const aTop = Math.round((1 - (ya - Math.floor(ya))) * 255), aBot = Math.round((yb - Math.floor(yb)) * 255);
        let i = y * BW + x;
        if (y === yEnd) { d32[i] = col | ((Math.max(aTop, aBot) & 255) << 24); continue; }
        d32[i] = col | (aTop << 24); i += BW; y++;
        for (; y < yEnd; y++, i += BW) d32[i] = col | 0xff000000;
        d32[i] = col | (aBot << 24);
      }
    }
    bctx!.putImageData(pix!, 0, 0);
    if (fade) { bctx!.globalCompositeOperation = 'destination-in'; bctx!.drawImage(fade, 0, 0); bctx!.globalCompositeOperation = 'source-over'; }
    ctx.imageSmoothingEnabled = true;
    // the photo first, the gold waves over it (screen: they only ever add light)
    if (photo) { ctx.globalAlpha = intro * (1 - leave * 0.5); ctx.drawImage(photo, box.x * dpr, box.y * dpr); }
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = (0.34 + level * 0.4) * (1 - leave * 0.6);
    ctx.drawImage(buf!, box.x * dpr, box.y * dpr, box.w * dpr, box.h * dpr);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function frame(now: number) { if (!running) return; raf = requestAnimationFrame(frame); draw(now); }
  const start = () => { if (running || !alive || reduced) return; running = true; raf = requestAnimationFrame(frame); };
  const stop = () => { running = false; cancelAnimationFrame(raf); };

  const onMove = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    const nx = e.clientX - r.left, ny = e.clientY - r.top;
    mouse.energy = Math.min(1.2, mouse.energy + Math.hypot(nx - mouse.tx, ny - mouse.ty) / 300);
    if (mouse.tx < -999) { mouse.x = nx; mouse.y = ny; }
    mouse.tx = nx; mouse.ty = ny;
  };
  const onOut = () => { mouse.tx = mouse.ty = -9999; };
  section.addEventListener('pointermove', onMove);
  section.addEventListener('pointerleave', onOut);
  const st = ScrollTrigger.create({ trigger: section, start: 'top top', end: 'bottom top', onUpdate: (s) => { leave = s.progress; } });
  const io = new IntersectionObserver(([e]) => (e.isIntersecting && !document.hidden ? start() : stop()));
  io.observe(section);
  const ro = new ResizeObserver(() => { layout(); if (!running) draw(performance.now() + 4000); });
  ro.observe(canvas);
  img.onload = () => { sample(); if (!running) draw(performance.now() + 4000); };
  img.src = section.dataset.src!;

  return () => {
    alive = false; stop(); io.disconnect(); ro.disconnect(); st.kill();
    section.removeEventListener('pointermove', onMove); section.removeEventListener('pointerleave', onOut);
  };
}

/** words light up as you read; chapter photos wipe in; rolling counters */
export function initStory(root: ParentNode): () => void {
  if (!document.documentElement.classList.contains('js-motion')) return () => {};
  const ctx = gsap.context(() => {
    root.querySelectorAll<HTMLElement>('[data-words]').forEach((p) => {
      SplitText.create(p, {
        type: 'words', wordsClass: 'word', autoSplit: true,
        onSplit(self) {
          return gsap.fromTo(self.words, { opacity: 0.14 }, {
            opacity: 1, ease: 'none', stagger: 0.06,
            scrollTrigger: { trigger: p, start: 'top 80%', end: 'bottom 55%', scrub: true },
          });
        },
      });
    });
    root.querySelectorAll<HTMLElement>('[data-ch-photo]').forEach((f) => {
      gsap.fromTo(f, { clipPath: 'inset(0% 0% 100% 0% round 18px)' }, {
        clipPath: 'inset(0% 0% 0% 0% round 18px)', ease: 'power2.out',
        scrollTrigger: { trigger: f, start: 'top 88%', end: 'top 45%', scrub: true },
      });
      const im = f.querySelector('img');
      if (im) gsap.fromTo(im, { scale: 1.25 }, { scale: 1, ease: 'none', scrollTrigger: { trigger: f, start: 'top bottom', end: 'bottom top', scrub: true } });
    });
    root.querySelectorAll<HTMLElement>('[data-odo]').forEach((o) => {
      const strips = Array.from(o.querySelectorAll<HTMLElement>('.strip'));
      // start at 0, then spin two full turns and land on the digit
      strips.forEach((s) => gsap.set(s, { y: 0 }));
      gsap.to(strips, {
        y: (i: number, el: HTMLElement) => `${-(20 + Number(getComputedStyle(el).getPropertyValue('--d'))) / 30 * 100}%`,
        duration: 2.4, ease: 'power3.out', stagger: 0.18,
        scrollTrigger: { trigger: o, start: 'top 85%', once: true },
      });
    });
  }, root as Element);
  return () => ctx.revert();
}
