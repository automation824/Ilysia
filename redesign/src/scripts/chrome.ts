/**
 * Header + footer behaviours (components/Header.astro, Footer.astro), bound on every page load.
 * - Header: a pill of light slides to the link under the pointer / keyboard focus and rests under the
 *   current page; the wick along the capsule shows how far down the page you are (transform only).
 * - Footer: her signature writes itself in gold as the footer arrives, written by a fountain pen whose nib runs
 *   along the line (scrubbed with the scroll where there is a graphics card, played once on CPU-only machines),
 *   then the ink fills in and the pen lifts away. Tonight's moon (the phase for the visitor's date; sweep the
 *   pointer across it to run through the month) rises in the sky; stars twinkle only while the footer is in view.
 *   "Back to top" scrolls up smoothly and sends a paper airplane up the page.
 * - Brand: her signature in gold foil (a 9-frame strip of light angles): the glint follows the pointer across it
 *   and sweeps once when the page opens; until the picture has loaded the drawn signature shows.
 * Reduced motion / no JS: no pill movement, the signature is simply there.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { lenis } from './motion';

const html = document.documentElement;

function foil(brand: HTMLElement): () => void {
  const el = brand.querySelector<HTMLElement>('[data-brand-foil]');
  if (!el) return () => {};
  const im = new Image(); im.src = '/home/sig-foil.webp';
  let k = 4, target = 4, raf = 0, alive = true;
  const set = (f: number) => { el.style.backgroundPositionX = `${(f / 8) * 100}%`; };
  const step = () => {   // one frame at a time toward the target: the glint slides rather than jumps
    raf = 0; if (k === target) return;
    k += Math.sign(target - k); set(k);
    raf = window.setTimeout(() => requestAnimationFrame(step), 34) as unknown as number;
  };
  const to = (t: number) => { target = Math.max(0, Math.min(8, t)); if (!raf) step(); };
  im.decode().then(() => {
    if (!alive) return;
    brand.classList.add('is-foil');
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) { k = 0; set(0); setTimeout(() => to(8), 500); setTimeout(() => to(4), 1350); }
  }).catch(() => {});
  const move = (e: PointerEvent) => { const r = brand.getBoundingClientRect(); to(Math.round(((e.clientX - r.left) / r.width) * 8)); };
  const leave = () => to(4);
  brand.addEventListener('pointermove', move); brand.addEventListener('pointerleave', leave);
  brand.addEventListener('focus', () => to(6)); brand.addEventListener('blur', leave);
  return () => { alive = false; clearTimeout(raf); brand.removeEventListener('pointermove', move); brand.removeEventListener('pointerleave', leave); };
}

export function initHeader(): () => void {
  const offs: Array<() => void> = [];
  const brand = document.querySelector<HTMLElement>('.site-header .brand');
  if (brand) offs.push(foil(brand));
  const nav = document.querySelector<HTMLElement>('[data-nav]');
  const pill = document.querySelector<HTMLElement>('[data-nav-pill]');
  const links = Array.from(document.querySelectorAll<HTMLElement>('[data-nav-link]'));
  if (nav && pill && links.length) {
    const current = links.find((l) => l.classList.contains('current')) ?? null;
    const moveTo = (l: HTMLElement | null) => {
      if (!l) { pill.classList.remove('is-on'); return; }
      pill.style.setProperty('--x', `${l.offsetLeft}px`);
      pill.style.setProperty('--w', `${l.offsetWidth}px`);
      pill.classList.add('is-on');
    };
    // place it under the current page without sliding in from the left
    if (current) { pill.style.transition = 'none'; moveTo(current); void pill.offsetWidth; pill.style.transition = ''; }
    links.forEach((l) => {
      const go = () => moveTo(l);
      l.addEventListener('pointerenter', go);
      l.addEventListener('focus', go);
      offs.push(() => { l.removeEventListener('pointerenter', go); l.removeEventListener('focus', go); });
    });
    const back = () => moveTo(current);
    nav.addEventListener('pointerleave', back);
    nav.addEventListener('focusout', back);
    const onFonts = () => moveTo(nav.matches(':hover') ? null : current);
    document.fonts?.ready.then(onFonts);
    offs.push(() => { nav.removeEventListener('pointerleave', back); nav.removeEventListener('focusout', back); });
  }

  const wick = document.querySelector<HTMLElement>('[data-wick]');
  const tip = document.querySelector<HTMLElement>('[data-wick-tip]');
  if (wick && tip) {
    let raf = 0, width = 0, max = 0;
    // sizes are read only when they can change, never in the scroll frame (no forced layout while scrolling)
    const measure = () => { width = wick.parentElement!.clientWidth; max = document.documentElement.scrollHeight - innerHeight; };
    const header = document.querySelector<HTMLElement>('[data-header]');
    const paint = () => {
      raf = 0;
      if (header?.classList.contains('is-hidden')) return;   // out of sight while scrolling down: nothing to draw
      const p = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 0;
      wick.style.transform = `translateX(${((p - 1) * 100).toFixed(2)}%)`;
      tip.style.transform = `translateX(${(p * width).toFixed(1)}px)`;
    };
    // when the header comes back, bring the wick up to date
    const mo = header ? new MutationObserver(() => onScroll()) : null;
    mo?.observe(header!, { attributes: true, attributeFilter: ['class'] });
    offs.push(() => mo?.disconnect());
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(paint); };
    const onResize = () => { measure(); onScroll(); };
    const ro = new ResizeObserver(onResize);
    ro.observe(document.body);
    ro.observe(wick.parentElement!);
    measure();
    paint();
    addEventListener('scroll', onScroll, { passive: true });
    offs.push(() => ro.disconnect());
    offs.push(() => { cancelAnimationFrame(raf); removeEventListener('scroll', onScroll); });
  }
  return () => offs.forEach((f) => f());
}

/* ------------------------------------------------------------------ the moon */
const SYN = 29.530588853, EPOCH = Date.UTC(2000, 0, 6, 18, 14);   // a known new moon
const PHASES: Array<[number, string]> = [[1, 'New moon'], [6.4, 'Waxing crescent'], [8.4, 'First quarter'], [13.8, 'Waxing gibbous'], [15.8, 'Full moon'], [21.1, 'Waning gibbous'], [23.1, 'Last quarter'], [28.5, 'Waning crescent'], [99, 'New moon']];
const phaseName = (age: number) => PHASES.find(([d]) => age < d)![1];
const lit = (age: number) => (1 - Math.cos((2 * Math.PI * age) / SYN)) / 2;
function moon(root: HTMLElement, motion: boolean): () => void {
  const img = root.querySelector<HTMLImageElement>('[data-f-moon-img]')!;
  const cap = root.querySelector<HTMLElement>('[data-f-moon-cap]')!;
  const offs: Array<() => void> = [];
  const tonight = (((Date.now() - EPOCH) / 86400000) % SYN + SYN) % SYN;
  const show = (age: number, label: string) => {
    const f = String(Math.round((age / SYN) * 24) % 24).padStart(2, '0');
    const src = `/home/moon-${f}.webp`;
    if (!img.src.endsWith(src)) img.src = src;
    root.style.setProperty('--lit', lit(age).toFixed(2));
    cap.textContent = label;
  };
  const rest = () => show(tonight, `Tonight’s moon · ${phaseName(tonight)}, ${Math.round(lit(tonight) * 100)}% lit`);
  rest();
  const move = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const r = root.getBoundingClientRect(), age = Math.min(0.999, Math.max(0, (e.clientX - r.left) / r.width)) * SYN;
    show(age, `Day ${Math.max(1, Math.round(age))} of the month · ${phaseName(age)}`);
  };
  root.addEventListener('pointermove', move); root.addEventListener('pointerleave', rest);
  offs.push(() => { root.removeEventListener('pointermove', move); root.removeEventListener('pointerleave', rest); });
  if (motion) {
    const tw = gsap.fromTo(root, { y: 70 }, { y: 0, ease: 'none', scrollTrigger: { trigger: root.closest('footer')!, start: 'top bottom', end: 'top 25%', scrub: 0.5 } });
    offs.push(() => { tw.scrollTrigger?.kill(); tw.kill(); });
  }
  return () => offs.forEach((f) => f());
}

/* ------------------------------------------------------------------ "Back to top": a paper airplane goes up */
function fly(plane: HTMLImageElement) {
  const r = plane.getBoundingClientRect();
  const p = plane.cloneNode() as HTMLImageElement;
  Object.assign(p.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, zIndex: '960', pointerEvents: 'none', margin: '0' });
  document.body.append(p); plane.style.opacity = '0';
  const dx = innerWidth * 0.82 - r.left, dy = -r.top - 160;
  const a = p.animate([
    { transform: 'translate(0, 0) rotate(0deg) scale(1)' },
    { transform: `translate(${dx * 0.1}px, ${-50}px) rotate(-10deg) scale(2)`, offset: 0.16 },
    { transform: `translate(${dx * 0.45}px, ${dy * 0.4}px) rotate(-3deg) scale(3.6)`, offset: 0.55 },
    { transform: `translate(${dx}px, ${dy}px) rotate(-16deg) scale(4.2)` },
  ], { duration: 1600, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' });
  a.onfinish = () => { p.remove(); plane.style.opacity = ''; };
}

export function initFooter(): () => void {
  const offs: Array<() => void> = [];
  const motion = html.classList.contains('js-motion') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const top = document.querySelector<HTMLButtonElement>('[data-to-top]');
  if (top) {
    const plane = top.querySelector<HTMLImageElement>('[data-plane]');
    const go = () => {
      if (plane && motion) fly(plane);
      if (lenis) lenis.scrollTo(0, { duration: 1.6 }); else scrollTo({ top: 0, behavior: html.classList.contains('js-motion') ? 'smooth' : 'auto' });
    };
    top.addEventListener('click', go);
    offs.push(() => top.removeEventListener('click', go));
  }
  const footer = document.querySelector<HTMLElement>('[data-footer]');
  const moonEl = document.querySelector<HTMLElement>('[data-f-moon]');
  if (moonEl) offs.push(moon(moonEl, motion));
  if (footer) {   // twinkling + the shooting star only while the footer is on screen
    const io = new IntersectionObserver(([e]) => footer.classList.toggle('sky-on', e.isIntersecting));
    io.observe(footer); offs.push(() => io.disconnect());
  }

  const sign = document.querySelector<HTMLElement>('[data-f-sign]');
  const stroke = sign?.querySelector<SVGPathElement>('.sig-stroke');
  const fill = sign?.querySelector<SVGPathElement>('.sig-fill');
  const pen = sign?.querySelector<HTMLElement>('[data-f-pen]');
  if (!sign || !stroke || !fill || !pen || !html.classList.contains('js-motion')) return () => offs.forEach((f) => f());

  const lowGfx = html.classList.contains('low-gfx');
  const total = stroke.getTotalLength();
  const state = { p: 0 };
  let px = 0, py = 0, tilt = 0, lifted = false;
  gsap.set(stroke, { opacity: 1, strokeDasharray: 1, strokeDashoffset: 1 });
  gsap.set(fill, { opacity: 0 });
  // the pen tip: the point at the drawn length, mapped from the SVG into the footer box
  const penAt = () => {
    const ctm = stroke.getScreenCTM();
    const box = sign.getBoundingClientRect();
    if (!ctm) return;
    const pt = stroke.getPointAtLength(total * state.p);
    const x = ctm.a * pt.x + ctm.c * pt.y + ctm.e - box.left;
    const y = ctm.b * pt.x + ctm.d * pt.y + ctm.f - box.top;
    // the hand leans with the stroke: a few degrees toward the way the nib is moving
    const dx = x - px, dy = y - py; px = x; py = y;
    if (Math.abs(dx) + Math.abs(dy) > 0.5) tilt += (Math.max(-9, Math.min(9, dy * 0.6 - dx * 0.15)) - tilt) * 0.25;
    pen.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${tilt.toFixed(1)}deg)`;
  };
  const update = () => {
    stroke.style.strokeDashoffset = String(1 - state.p);
    if (!lifted) { penAt(); pen.style.opacity = state.p > 0.01 && state.p < 0.995 ? '1' : '0'; }
  };
  const inkIn = () => {
    gsap.to(fill, { opacity: 1, duration: 0.9, ease: 'power1.out' });
    gsap.to(stroke, { opacity: 0, duration: 0.8, delay: 0.3 });
    // signed: the pen lifts off up and to the right and is gone
    lifted = true;
    gsap.to(pen, { x: '+=60', y: '-=50', rotate: -14, opacity: 0, duration: 0.9, ease: 'power2.in', onComplete: () => { gsap.set(pen, { clearProps: 'transform,x,y,rotate' }); } });
  };
  let st: ScrollTrigger;
  if (lowGfx) {
    // CPU only: write it once, at its own pace, when it comes into view
    st = ScrollTrigger.create({
      trigger: sign, start: 'top 85%', once: true,
      onEnter: () => gsap.to(state, { p: 1, duration: 2.6, ease: 'power1.inOut', onUpdate: update, onComplete: inkIn }),
    });
  } else {
    let inked = false;
    st = ScrollTrigger.create({
      // from when it comes up to the very bottom of the page, so it always finishes there
      trigger: sign, start: 'top 92%', end: 'max', scrub: 0.6,
      onUpdate: (self) => {
        state.p = self.progress;
        update();
        if (self.progress > 0.99 && !inked) { inked = true; inkIn(); }
        if (self.progress < 0.9 && inked) { inked = false; lifted = false; gsap.killTweensOf(pen); gsap.to(fill, { opacity: 0, duration: 0.4 }); gsap.to(stroke, { opacity: 1, duration: 0.3 }); }
      },
    });
  }
  offs.push(() => { st.kill(); gsap.killTweensOf([state, fill, stroke, pen]); });
  return () => offs.forEach((f) => f());
}
