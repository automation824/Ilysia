/**
 * Smooth scroll (Lenis) + GSAP/ScrollTrigger choreography.
 * Page-level animations are created on `astro:page-load` inside a gsap.context
 * and reverted on `astro:before-swap`, so client-side navigation stays clean.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';
import INTRO from '../data/intro.json';

gsap.registerPlugin(ScrollTrigger, SplitText);

const html = document.documentElement;
export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
export let lenis: Lenis | null = null;

// native scrolling on machines without a GPU: smoothing every frame on the CPU makes it feel heavier, not smoother
if (!reduced && !html.classList.contains('low-gfx')) {
  lenis = new Lenis({ lerp: 0.085, anchors: { offset: -40 }, stopInertiaOnNavigate: true });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis!.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}

const EXPO = 'expo.out';

/* ------------------------------------------------------------------ intro (first page of a visit) */
/* She signs in with her photographs: out of a drifting violet mist, her signature is written with photos only (no
   ink line, no pen): in the order the pen would write it, her photos (public/intro/photos.webp, 118 from the
   gallery, each about three times) are conjured as sparks far away, spiral in out of the dark and settle into the
   letters from left to right, a mosaic like the Gallery's (cells + when each one comes: data/intro.json). A glint runs across it; then, in a wave, the photos burn away into rising gold dust as the
   ink fills in gold, and the signature flies to the logo's place in the header while the night lifts.
   A counter and a fine line follow how far the page has loaded. Skip: the button, any key, a click. */
function playIntro(): Promise<void> {
  const loader = document.querySelector<HTMLElement>('[data-loader]');
  if (!html.classList.contains('intro') || !loader) return Promise.resolve();
  try { sessionStorage.setItem('ilysia-intro', '1'); } catch { /* private mode */ }
  lenis?.stop();
  const q = <T extends Element = HTMLElement>(sel: string) => loader.querySelector<T>(sel)!;
  const bg = q('[data-loader-bg]'), sigBox = q('[data-loader-sig]'), svg = sigBox.querySelector('svg')!;
  const stroke = q<SVGPathElement>('.sig-stroke'), fill = q('.sig-fill'), pen = q('[data-loader-pen]');
  const cv = q<HTMLCanvasElement>('[data-loader-embers]'), num = q('[data-loader-n]'), bar = q('[data-loader-bar]');
  const skipBtn = q<HTMLButtonElement>('[data-loader-skip]'), stars = q('.loader-stars'), glow = q('.loader-glow');
  const lowGfx = html.classList.contains('low-gfx');
  const state = { p: 0 };
  // the ink line stays hidden: only the photos write the signature (its progress still times them)
  gsap.set(stroke, { strokeDasharray: 1, strokeDashoffset: 1, opacity: 0 });
  gsap.set(fill, { opacity: 0 });

  /* the pen, its embers and the photo mosaic (a canvas just around the signature, under the ink) */
  const ctx = cv.getContext('2d');
  let sb = sigBox.getBoundingClientRect(), cb = cv.getBoundingClientRect();
  const cells: { x: number; y: number }[] = [];
  const landed = document.createElement('canvas'), lctx = landed.getContext('2d');
  let tilePx = 20, vpx = 0, vpy = 0, minX = 0, spanX = 1;
  const size = () => {
    sb = sigBox.getBoundingClientRect(); cb = cv.getBoundingClientRect();
    const d = Math.min(lowGfx ? 1 : 1.5, devicePixelRatio || 1);
    cv.width = Math.round(cb.width * d); cv.height = Math.round(cb.height * d);
    ctx?.setTransform(d, 0, 0, d, 0, 0);
    // photos that have landed are drawn once onto this layer, not every frame (hundreds of drawImage calls)
    landed.width = cv.width; landed.height = cv.height;
    lctx?.setTransform(d, 0, 0, d, 0, 0);
    tiles.forEach((T) => { T.baked = false; });
    // the mosaic's cells, from signature units to this canvas
    const m = (svg as unknown as SVGSVGElement).getScreenCTM();
    if (m) {
      cells.length = 0;
      for (const [x, y] of INTRO.cells) cells.push({ x: m.a * x + m.c * y + m.e - cb.left, y: m.b * x + m.d * y + m.f - cb.top });
      tilePx = INTRO.tile * m.a * 0.9;
      vpx = sb.left + sb.width / 2 - cb.left; vpy = sb.top + sb.height * 0.48 - cb.top;
      minX = Math.min(...cells.map((c) => c.x)); spanX = Math.max(1, Math.max(...cells.map((c) => c.x)) - minX);
    }
  };
  type Ember = { x: number; y: number; vx: number; vy: number; age: number; life: number; r: number; gold?: boolean };
  const embers: Ember[] = [];
  let writing = true, running = true, last = performance.now();
  // her photos: one sheet of small squares; each cell has a photo, a moment (left to right, as she writes) and a flight
  const sheet = new Image(); sheet.decoding = 'async'; sheet.src = '/intro/photos.webp';
  let sheetOk = false; sheet.decode().then(() => { sheetOk = true; }).catch(() => {});
  const rnd = (i: number, k: number) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  const tiles = INTRO.cells.map(([, , t], i) => ({ t, born: -1, spin: (rnd(i, 1) - 0.5) * 2.4, swirl: 1.4 + rnd(i, 2) * 1.6, ox: rnd(i, 3) - 0.5, oy: rnd(i, 4) - 0.5, emitted: false, baked: false }));
  size();
  addEventListener('resize', size);
  const FLIGHT = 0.62, Z0 = 5;
  let clock = 0, glintX = -1, dissolveAt = -1, skipped = false;
  // a few gold motes drifting in the dark from the start, and (not on CPU-only machines) a slow violet mist
  const motes = Array.from({ length: lowGfx ? 8 : 16 }, (_, i) => ({ x: rnd(i, 5), y: rnd(i, 6), s: 0.4 + rnd(i, 7) * 0.9, p: rnd(i, 8) * 6.28 }));
  const sprite = (r: number, stops: [number, string][]) => { const c = document.createElement('canvas'); c.width = c.height = r * 2; const g = c.getContext('2d')!; const gr = g.createRadialGradient(r, r, 0, r, r, r); stops.forEach(([o, col]) => gr.addColorStop(o, col)); g.fillStyle = gr; g.fillRect(0, 0, r * 2, r * 2); return c; };
  const spark = sprite(32, [[0, 'rgba(255,248,226,1)'], [0.25, 'rgba(255,214,140,0.9)'], [1, 'rgba(242,179,92,0)']]);
  const mist = lowGfx ? null : sprite(128, [[0, 'rgba(150,128,226,0.5)'], [0.5, 'rgba(120,96,200,0.18)'], [1, 'rgba(90,70,170,0)']]);
  const ease3 = (k: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3);
  const tick = (now: number) => {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock += dt;
    if (ctx) {
      const W = cb.width, H = cb.height;
      ctx.clearRect(0, 0, W, H);
      // the mist and the motes
      if (mist) {
        ctx.globalCompositeOperation = 'lighter';
        for (let k = 0; k < 3; k++) {
          // (kept inside the canvas: a cloud cut off at its edge showed the canvas as a box)
          const s = W * (0.46 + 0.05 * k), x = W * (0.5 + 0.2 * Math.sin(clock * 0.21 + k * 2.1)) - s / 2, y = H * (0.5 + 0.12 * Math.cos(clock * 0.17 + k * 1.7)) - s * 0.3;
          ctx.globalAlpha = 0.16; ctx.drawImage(mist, x, y, s, s * 0.6);
        }
      }
      ctx.globalCompositeOperation = 'lighter';
      for (const m of motes) {
        const x = (m.x * W + Math.sin(clock * 0.4 + m.p) * 30) % W, y = ((m.y - clock * 0.03 * m.s) % 1 + 1) % 1 * H;
        ctx.globalAlpha = 0.35 + 0.35 * Math.sin(clock * 2 + m.p); const r = 5 * m.s; ctx.drawImage(spark, x - r, y - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      // the photos: born as the pen passes, spiralling in from far away, then settling in the letters
      if (cells.length) {
        const burning = dissolveAt >= 0;
        if (!burning && sheetOk) ctx.drawImage(landed, 0, 0, W, H);
        for (let i = 0; i < tiles.length; i++) {
          const T = tiles[i], c = cells[i];
          if (T.born < 0) { if (!skipped && state.p >= T.t - 0.05) T.born = clock; else continue; }
          const k = (clock - T.born) / FLIGHT, e = ease3(k);
          // landed and settled: on the cached layer (its flash is over); only the glint still touches it
          if (!burning && sheetOk && k >= 1.34) {
            if (!T.baked && lctx) { T.baked = true; const ph = (i * 37) % INTRO.n; lctx.drawImage(sheet, (ph % INTRO.cols) * 64, ((ph / INTRO.cols) | 0) * 64, 64, 64, c.x - tilePx / 2, c.y - tilePx / 2, tilePx, tilePx); }
            if (glintX >= 0) {
              const gl = Math.exp(-(((c.x - minX) / spanX - glintX) ** 2) / 0.006);
              if (gl > 0.02) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = gl * 0.32; ctx.fillStyle = '#ffd99a'; ctx.fillRect(c.x - tilePx / 2, c.y - tilePx / 2, tilePx, tilePx); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; }
            }
            continue;
          }
          const z = (1 - e) * Z0, pf = 1 / (1 + z);
          const a = T.swirl * (1 - e);
          const dx = c.x - vpx + T.ox * z * tilePx * 3, dy = c.y - vpy + T.oy * z * tilePx * 3;
          let x = vpx + (dx * Math.cos(a) - dy * Math.sin(a)) * pf, y = vpy + (dx * Math.sin(a) + dy * Math.cos(a)) * pf;
          let sz = tilePx * pf, alpha = Math.min(1, k * 4);
          // the burn: a wave from left to right, each photo shrinking into gold dust
          if (dissolveAt >= 0) {
            const d = Math.min(1, Math.max(0, (clock - dissolveAt - ((c.x - minX) / spanX) * 0.55) / 0.5));
            if (d > 0.05 && !T.emitted) { T.emitted = true; for (let n = 0; n < (lowGfx ? 2 : 4); n++) embers.push({ x: c.x + (Math.random() - 0.5) * tilePx, y: c.y + (Math.random() - 0.5) * tilePx, vx: (Math.random() - 0.5) * 30, vy: -30 - Math.random() * 50, age: 0, life: 0.9 + Math.random() * 0.8, r: 0.8 + Math.random() * 1.6, gold: true }); }
            sz *= 1 - d; alpha *= 1 - d;
            if (d >= 1) continue;
          }
          if (k < 0.32) { const r = tilePx * (0.5 + pf); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 1 - k / 0.32; ctx.drawImage(spark, x - r, y - r, r * 2, r * 2); ctx.globalCompositeOperation = 'source-over'; }
          if (!sheetOk || sz < 0.5) continue;
          const ph = (i * 37) % INTRO.n, col = ph % INTRO.cols, row = (ph / INTRO.cols) | 0, ts = 64;   // (more cells than photos: each comes ~3 times, spread apart)
          ctx.globalAlpha = alpha;
          const rot = T.spin * (1 - e);
          if (rot) { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.drawImage(sheet, col * ts, row * ts, ts, ts, -sz / 2, -sz / 2, sz, sz); ctx.restore(); }
          else ctx.drawImage(sheet, col * ts, row * ts, ts, ts, x - sz / 2, y - sz / 2, sz, sz);
          // a gold flash as it lands, and the glint running across the finished mosaic
          const flash = k >= 1 ? Math.max(0, 1 - (k - 1) * 3) : 0;
          const glint = glintX >= 0 ? Math.exp(-(((c.x - minX) / spanX - glintX) ** 2) / 0.006) : 0;
          if (flash > 0.01 || glint > 0.02) {
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = Math.min(1, flash * 0.7 + glint * 0.32) * alpha;
            ctx.fillStyle = '#ffd99a'; ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
            ctx.globalCompositeOperation = 'source-over';
          }
        }
        ctx.globalAlpha = 1;
      }
      ctx.globalCompositeOperation = 'lighter';
      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i];
        e.age += dt;
        if (e.age > e.life) { embers.splice(i, 1); continue; }
        if (e.gold) { e.vy -= 10 * dt; e.vx += Math.sin(e.age * 6 + e.x) * 20 * dt; } else e.vy += 90 * dt;
        e.x += e.vx * dt; e.y += e.vy * dt;
        const a = 1 - e.age / e.life;
        if (e.gold) { const r = e.r * 4; ctx.globalAlpha = a; ctx.drawImage(spark, e.x - r, e.y - r, r * 2, r * 2); ctx.globalAlpha = 1; }
        else { ctx.fillStyle = `rgba(255,${(186 + 50 * a) | 0},120,${a.toFixed(2)})`; ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, 6.283); ctx.fill(); }
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    num.textContent = String(Math.round(state.p * 100)).padStart(3, '0');
    bar.style.transform = `translateX(${((state.p - 1) * 100).toFixed(2)}%)`;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  // the page is ready when its fonts and images are (at most a few seconds)
  const ready = Promise.race([
    Promise.all([document.fonts?.ready, document.readyState === 'complete' ? null : new Promise((r) => addEventListener('load', r, { once: true }))]),
    new Promise((r) => setTimeout(r, 3200)),   // (the page is painted only as the night lifts, so it needn't be fully loaded)
  ]);

  return new Promise((resolve) => {
    let done = false, flown = false;
    let signTl: gsap.core.Timeline | null = null;
    const finish = () => {
      if (done) return;
      done = true; running = false;
      removeEventListener('resize', size);
      removeEventListener('keydown', skip);
      loader.removeEventListener('pointerdown', onPoint);
      html.classList.remove('intro', 'intro-reveal');
      gsap.set([bg, sigBox, svg, stroke, fill, pen, stars, glow, skipBtn], { clearProps: 'all' });
      lenis?.start();
      resolve();
    };
    const fly = (quick = false) => {
      if (flown) return;
      flown = true; writing = false;
      pen.style.opacity = '0';
      html.classList.add('intro-reveal');   // (already, unless skipped)
      const brand = document.querySelector<HTMLElement>('[data-header] .brand');
      const br = brand?.getBoundingClientRect();
      const s = sigBox.getBoundingClientRect();
      const tl = gsap.timeline({ onComplete: finish });
      tl.to(skipBtn, { opacity: 0, duration: 0.25 }, 0);
      if (br && br.width > 0 && br.bottom > 0) {
        // the signature lands exactly where the logo is, in the logo's colour: the logo is what remains
        tl.to(sigBox, {
          x: br.left + br.width / 2 - (s.left + s.width / 2), y: br.top + br.height / 2 - (s.top + s.height / 2), scale: br.width / s.width,
          duration: quick ? 0.7 : 1.05, ease: 'expo.inOut',
        }, 0)
          .to(svg, { color: getComputedStyle(brand!).color, duration: quick ? 0.5 : 0.8, ease: 'power1.inOut' }, 0.1);
      } else {
        tl.to(sigBox, { opacity: 0, scale: 0.92, duration: 0.5, ease: 'power2.in' }, 0);
      }
      tl.to(bg, { yPercent: -100, duration: quick ? 0.8 : 1.1, ease: 'expo.inOut' }, quick ? 0.05 : 0.15);
    };
    const signOff = () => {
      if (flown) return;
      const g = { x: 0 };
      signTl = gsap.timeline({ onComplete: () => fly() })
        .to(state, { p: 1, duration: 0.3, ease: 'power1.out' })
        // the last photos land, a glint runs across the mosaic
        .to(g, { x: 1.1, duration: 0.55, ease: 'sine.inOut', onStart: () => { glintX = 0; }, onUpdate: () => { glintX = g.x; } }, '+=0.25')
        // and the photos burn away into gold while the ink fills in
        .add(() => { dissolveAt = clock; glintX = -1; })
        .to(fill, { opacity: 1, duration: 0.7, ease: 'power1.inOut' }, '<0.1')
        .to(stroke, { opacity: 0, duration: 0.45 }, '<0.2')
        .to(glow, lowGfx ? { opacity: 1, duration: 0.6 } : { scale: 1.15, opacity: 1, duration: 0.6, ease: 'sine.inOut' }, '<')
        // the page is painted under the night now, while the gold signature holds still (painting a whole page can
        // take half a second on a CPU-only machine: here it doesn't catch anything mid-flight)
        .add(() => html.classList.add('intro-reveal'))
        .to({}, { duration: 0.45 });
    };
    const write = gsap.timeline({ onComplete: () => { ready.then(signOff); } })
      .to(stars, { opacity: 1, duration: 1.2, ease: 'power1.out' }, 0)
      .to(glow, lowGfx ? { opacity: 1, duration: 2.4, ease: 'sine.out' } : { opacity: 1, scale: 1, duration: 2.4, ease: 'sine.out' }, 0.15)   // CPU only: no scaling of the big glow
      .to(state, { p: 0.9, duration: 1.9, ease: 'power1.inOut' }, 0.35);   // the last tenth waits for the page
    function skip() {
      if (flown) return;
      write.kill(); signTl?.kill(); gsap.killTweensOf(state);
      skipped = true; dissolveAt = clock - 0.4; glintX = -1;   // no more photos; the ones there burn away at once
      state.p = 1;
      gsap.set(stroke, { opacity: 0 });
      gsap.to(fill, { opacity: 1, duration: 0.25 });
      fly(true);
    }
    const onPoint = (e: PointerEvent) => { if (e.button === 0) skip(); };
    skipBtn.addEventListener('click', (e) => { e.stopPropagation(); skip(); });
    loader.addEventListener('pointerdown', onPoint);
    addEventListener('keydown', skip);
  });
}

/* ------------------------------------------------------------------ split headings */
function splitLines(el: Element, opts: { scroll: boolean; delay?: number }) {
  return SplitText.create(el, {
    type: 'lines',
    mask: 'lines',
    linesClass: 'line',
    autoSplit: true,
    onSplit(self) {
      return gsap.from(self.lines, {
        yPercent: 115, rotate: 2, duration: 1.4, ease: EXPO, stagger: 0.09, delay: opts.delay || 0,
        scrollTrigger: opts.scroll ? { trigger: el, start: 'top 86%', once: true } : undefined,
      });
    },
  });
}

/* ------------------------------------------------------------------ hero */
function hero(introDone: Promise<void>) {
  const heroEl = document.querySelector('[data-hero]');
  if (!heroEl) return;
  const sig = heroEl.querySelector('.hero-sig');
  const stroke = sig?.querySelector('.sig-stroke');
  const fill = sig?.querySelector('.sig-fill');
  const arch = heroEl.querySelector('.arch');
  const img = heroEl.querySelector('.arch-img');
  const title = heroEl.querySelector('[data-hero-split]');

  gsap.set(heroEl.querySelectorAll('[data-hero-in]'), { opacity: 0, y: 30 });
  gsap.set(arch, { clipPath: 'inset(100% 0% 0% 0% round 999px 999px 28px 28px)' });
  gsap.set(heroEl.querySelector('.arch-outline'), { opacity: 0, scale: 0.96 });
  gsap.set(stroke!, { strokeDasharray: 1, strokeDashoffset: 1 });
  gsap.set(fill!, { opacity: 0 });
  gsap.set(title, { opacity: 0 });

  introDone.then(() => {
    gsap.set(title, { opacity: 1 });
    if (title) splitLines(title, { scroll: false, delay: 0.05 });
    gsap.timeline({ defaults: { ease: EXPO } })
      .to(arch, { clipPath: 'inset(0% 0% 0% 0% round 999px 999px 28px 28px)', duration: 1.8, ease: 'expo.inOut' }, 0)
      .from(img, { scale: 1.35, duration: 2.4 }, 0.1)
      .to(heroEl.querySelector('.arch-outline'), { opacity: 1, scale: 1, duration: 1.6 }, 0.9)
      .to(heroEl.querySelectorAll('[data-hero-in]'), { opacity: 1, y: 0, duration: 1.2, stagger: 0.08 }, 0.35)
      .to(stroke!, { strokeDashoffset: 0, duration: 1.8, ease: 'power2.inOut' }, 1.0)
      .to(fill!, { opacity: 1, duration: 0.8, ease: 'power1.out' }, 2.3)
      .to(stroke!, { opacity: 0, duration: 0.6 }, 2.6);
  });

  // scroll-away depth
  gsap.to(heroEl.querySelector('.arch-wrap'), {
    yPercent: -14, ease: 'none',
    scrollTrigger: { trigger: heroEl, start: 'top top', end: 'bottom top', scrub: true },
  });
  gsap.to(heroEl.querySelector('.copy'), {
    yPercent: -22, opacity: 0.2, ease: 'none',
    scrollTrigger: { trigger: heroEl, start: 'top top', end: 'bottom top', scrub: true },
  });
}

/* ------------------------------------------------------------------ inner-page hero intro */
function pageIntro(introDone: Promise<void>) {
  if (document.querySelector('[data-hero]')) return;
  const title = document.querySelector<HTMLElement>('[data-hero-split]');
  const items = gsap.utils.toArray<HTMLElement>('[data-hero-in]');
  const arch = document.querySelector('.ph-arch');
  const ROUND = 'round 999px 999px 24px 24px';
  gsap.set(items, { opacity: 0, y: 30 });
  if (arch) gsap.set(arch, { clipPath: `inset(100% 0% 0% 0% ${ROUND})` });
  introDone.then(() => {
    if (title) { gsap.set(title, { opacity: 1 }); splitLines(title, { scroll: false, delay: 0.05 }); }
    gsap.to(items, { opacity: 1, y: 0, duration: 1.2, ease: EXPO, stagger: 0.08, delay: 0.2 });
    if (arch) gsap.to(arch, { clipPath: `inset(0% 0% 0% 0% ${ROUND})`, duration: 1.7, ease: 'expo.inOut', delay: 0.15 });
  });
}

/* ------------------------------------------------------------------ count-up numbers */
function counters() {
  gsap.utils.toArray<HTMLElement>('[data-count]').forEach((el) => {
    const target = Number(el.dataset.count);
    const o = { n: 0 };
    el.textContent = '0';
    gsap.to(o, {
      n: target, duration: 2.4, ease: 'power3.out',
      scrollTrigger: { trigger: el, start: 'top 88%', once: true },
      onUpdate: () => { el.textContent = String(Math.round(o.n)); },
    });
  });
}

/* ------------------------------------------------------------------ cards + gallery tiles enter in batches */
function batches() {
  for (const [sel, y] of [['[data-card]', 40], ['.tile', 24]] as const) {
    const els = gsap.utils.toArray<HTMLElement>(sel);
    if (!els.length) continue;
    gsap.set(els, { opacity: 0, y });
    ScrollTrigger.batch(els, {
      start: 'top 92%', once: true,
      onEnter: (b) => gsap.to(b, { opacity: 1, y: 0, duration: 1.1, ease: EXPO, stagger: 0.07, overwrite: true }),
    });
  }
}

/* ------------------------------------------------------------------ generic reveals + parallax */
function reveals() {
  gsap.utils.toArray<HTMLElement>('[data-reveal]').forEach((el) => {
    gsap.fromTo(el, { opacity: 0, y: 36 }, {
      opacity: 1, y: 0, duration: 1.2, ease: EXPO,
      scrollTrigger: { trigger: el, start: 'top 90%', once: true },
    });
  });
  gsap.utils.toArray<HTMLElement>('[data-split]').forEach((el) => splitLines(el, { scroll: true }));
  gsap.utils.toArray<HTMLElement>('[data-parallax]').forEach((el) => {
    gsap.fromTo(el, { yPercent: -Number(el.dataset.parallax) }, {
      yPercent: Number(el.dataset.parallax), ease: 'none',
      scrollTrigger: { trigger: el.parentElement, start: 'top bottom', end: 'bottom top', scrub: true },
    });
  });
}

/* ------------------------------------------------------------------ album record */
function record() {
  const rec = document.querySelector('[data-record]');
  if (!rec) return;
  const disc = rec.querySelector('[data-disc]');
  const mobile = matchMedia('(max-width: 900px)').matches;
  gsap.fromTo(disc, { xPercent: 0 }, {
    xPercent: mobile ? 26 : 36, ease: 'power2.out',
    scrollTrigger: { trigger: rec, start: 'top 80%', end: 'top 35%', scrub: 1 },
  });
  gsap.to(disc, {
    rotate: 540, ease: 'none',
    scrollTrigger: { trigger: rec.closest('section'), start: 'top bottom', end: 'bottom top', scrub: 0.6 },
  });
  const songs = gsap.utils.toArray<HTMLElement>('[data-songs] .song');
  gsap.from(songs, {
    opacity: 0, y: 24, duration: 0.9, ease: EXPO, stagger: 0.05,
    scrollTrigger: { trigger: '[data-songs]', start: 'top 85%', once: true },
  });
}

/* ------------------------------------------------------------------ marquee driven by scroll velocity */
function marquee() {
  const m = document.querySelector<HTMLElement>('[data-marquee]');
  if (!m) return;
  const tween = gsap.to(m.querySelectorAll('.track'), { xPercent: -100, repeat: -1, duration: 38, ease: 'none' });
  tween.totalTime(tween.duration() * 50); // room to play backwards
  let dir = 1;
  ScrollTrigger.create({
    trigger: m, start: 'top bottom', end: 'bottom top',
    onUpdate(self) {
      dir = self.direction;
      const boost = 1 + Math.min(Math.abs(self.getVelocity()) / 350, 5);
      gsap.to(tween, { timeScale: dir * boost, duration: 0.25, overwrite: true });
      gsap.to(tween, { timeScale: dir, duration: 1.2, delay: 0.3 });
    },
  });
}

/* ------------------------------------------------------------------ header hide/show */
function header() {
  const h = document.querySelector<HTMLElement>('[data-header]');
  if (!h) return;
  ScrollTrigger.create({
    start: 0, end: 'max',
    onUpdate(self) {
      const y = self.scroll();
      h.classList.toggle('is-scrolled', y > 40);
      h.classList.toggle('is-hidden', self.direction === 1 && y > 500 && !html.classList.contains('menu-open'));
    },
  });
}

/* ------------------------------------------------------------------ lifecycle */
let ctx: gsap.Context | null = null;

export function initMotion() {
  document.addEventListener('astro:page-load', () => {
    if (reduced) { html.classList.remove('intro'); return; }
    if (location.hash) { const t = document.querySelector(location.hash); if (t) setTimeout(() => lenis?.scrollTo(t as HTMLElement, { offset: -40, immediate: true }), 50); }
    const introDone = document.fonts.ready.then(() => playIntro());
    introDone.then(() => document.dispatchEvent(new Event('ilysia:intro-done')));
    ctx = gsap.context(() => {
      header();
      hero(introDone);
      pageIntro(introDone);
      reveals();
      counters();
      batches();
      record();
      marquee();
    });
    // layout can shift after images/fonts load
    document.fonts.ready.then(() => ScrollTrigger.refresh());
    window.addEventListener('load', () => ScrollTrigger.refresh(), { once: true });
  });

  document.addEventListener('astro:before-swap', () => {
    ctx?.revert();
    ctx = null;
  });

  document.addEventListener('astro:after-swap', () => {
    if (!reduced) html.classList.add('js-motion');
    lenis?.scrollTo(0, { immediate: true, force: true });
    lenis?.resize();
  });
}
