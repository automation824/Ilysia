/**
 * Gallery photo viewer: a slide projector in a dark room (pages/gallery.astro, [data-lightbox]).
 * - The photo is projected onto a screen; a beam of light runs up to it from the slide in the gate, with a
 *   little dust drifting in it (not on CPU-only machines).
 * - Along the bottom, a carousel tray of slide mounts on an arc: the middle slide is the one in the gate.
 *   Next / previous turns the tray one slot (11 slot elements are recycled, whatever the photo count);
 *   clicking a slide or an event chip jumps there.
 * - Changing slides "clacks": the screen blinks dark, the new slide comes in with a small jolt and settles.
 * - Slideshow (button or P): advances every 4.5 s, a ring on the button shows the time left.
 * - Click the photo: lights down (the tray and labels fade, the photo grows); again, or Esc, to come back.
 * - Opening from the grid, the photo flies out of its tile onto the screen; the fly-through has already
 *   flown it to the middle, so it just fades in.
 * Keys: ← → Home End, P, Esc. Swipe on touch screens.
 */
import { gsap } from 'gsap';
import { lenis } from './motion';

type Photo = { full: string; mid: string; thumb: string; w: number; h: number; alt: string; group: string; caption: string; tile: HTMLElement };

const html = document.documentElement;
const SHOW_MS = 4500;

export function initProjector(dlg: HTMLDialogElement, tiles: HTMLAnchorElement[], isVisible: (t: HTMLAnchorElement) => boolean): () => void {
  const offs: Array<() => void> = [];
  const on = <K extends keyof HTMLElementEventMap>(el: EventTarget, ev: K | string, fn: (e: any) => void, opt?: AddEventListenerOptions) => {
    el.addEventListener(ev, fn, opt);
    offs.push(() => el.removeEventListener(ev, fn, opt));
  };
  const q = <T extends Element = HTMLElement>(s: string) => dlg.querySelector<T>(s)!;
  const screen = q('[data-pj-screen]');
  const frame = q('[data-pj-frame]');
  const im = q<HTMLImageElement>('[data-pj-img]');
  const groupEl = q('[data-pj-group]');
  const countEl = q('[data-pj-count]');
  const liveEl = q('[data-pj-live]');
  const chipsEl = q('[data-pj-chips]');
  const tray = q('[data-pj-tray]');
  const playBtn = q<HTMLButtonElement>('[data-pj-play]');
  const beamSvg = q<SVGSVGElement>('[data-pj-beam]');
  const beamPath = q<SVGPathElement>('[data-pj-beam-path]');
  const motesCv = q<HTMLCanvasElement>('[data-pj-motes]');

  const reduced = () => !html.classList.contains('js-motion');
  const lowGfx = html.classList.contains('low-gfx');
  const all: Photo[] = tiles.map((t) => {
    const thumbImg = t.querySelector('img');
    return {
      full: t.href, mid: (thumbImg?.getAttribute('srcset') || '').split(',').map((x) => x.trim().split(' ')[0]).filter(Boolean)[1] || t.href,
      thumb: thumbImg?.currentSrc || thumbImg?.src || t.href, w: Number(t.dataset.w) || 1600, h: Number(t.dataset.h) || 1000,
      alt: thumbImg?.alt || '', group: t.dataset.group || '', caption: t.dataset.caption || '', tile: t,
    };
  });
  let list: Photo[] = all;
  let idx = 0;

  /* ---------------------------------------------------------------- the tray: 11 recycled slots on an arc */
  const mobile = () => innerWidth < 700;
  const HALF = () => (mobile() ? 3 : 4);          // visible slides each side of the gate
  const SLOTS = 11;                                 // k = -5 … 5 (the outermost are hidden buffers)
  type Slot = { el: HTMLButtonElement; img: HTMLImageElement; no: HTMLElement; k: number; kf: number };
  const slots: Slot[] = [];
  for (let s = 0; s < SLOTS; s++) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'pj-slot';
    el.innerHTML = '<span class="pj-mount"><img alt="" decoding="async" /><span class="pj-no"></span></span>';
    tray.append(el);
    const slot: Slot = { el, img: el.querySelector('img')!, no: el.querySelector('.pj-no')!, k: s - 5, kf: s - 5 };
    on(el, 'click', () => { const n = Number(el.dataset.i); if (!Number.isNaN(n) && n !== idx) go(n, 'jump'); });
    slots.push(slot);
  }
  const fill = (slot: Slot) => {
    const n = ((idx + slot.k) % list.length + list.length) % list.length;
    const ph = list[n];
    slot.el.dataset.i = String(n);
    if (slot.img.getAttribute('src') !== ph.thumb) slot.img.src = ph.thumb;
    slot.no.textContent = `No. ${n + 1}`;
    const hidden = Math.abs(slot.k) > HALF() || list.length < 2;
    slot.el.tabIndex = hidden || slot.k === 0 ? -1 : 0;
    slot.el.setAttribute('aria-label', `Show photo ${n + 1} of ${list.length}`);
    slot.el.toggleAttribute('aria-hidden', hidden);
    slot.el.classList.toggle('is-gate', slot.k === 0);
  };
  const place = (slot: Slot) => {
    const m = mobile();
    // a gentle arc: about 118 px between slides on a big wheel (78 px on phones)
    const step = m ? 5 : 3.4, R = m ? 900 : 2000, lift = m ? 12 : 20;
    const a = slot.kf * step * (Math.PI / 180);
    const c = Math.max(0, 1 - Math.abs(slot.kf));
    const far = Math.abs(slot.kf);
    gsap.set(slot.el, {
      x: R * Math.sin(a), y: R * (1 - Math.cos(a)) - c * lift, rotation: slot.kf * step, scale: 1 + c * 0.24,
      zIndex: 100 - Math.round(far * 10), opacity: far > HALF() + 0.5 ? 0 : 1 - Math.max(0, far - HALF() + 1.2) * 0.45,
    });
  };
  const layoutTray = () => slots.forEach((s) => { fill(s); place(s); });
  let trayTween: gsap.core.Tween | null = null;
  const turnTray = (d: number) => {
    trayTween?.progress(1);
    if (reduced() || Math.abs(d) !== 1) {
      // a jump: new slides in place, with a short spin in from the direction of travel
      slots.forEach((s) => { s.kf = s.k; fill(s); });
      if (reduced() || !d) { slots.forEach(place); return; }
      const spin = Math.sign(d) * Math.min(Math.abs(d), 3);
      const p = { t: 0 };
      trayTween = gsap.fromTo(p, { t: spin }, { t: 0, duration: 0.55, ease: 'power3.out', onUpdate: () => slots.forEach((s) => { s.kf = s.k + p.t; place(s); }) });
      return;
    }
    // one slot: every slide moves along the arc; the one that falls off one end comes round to the other
    const p = { t: 0 };
    trayTween = gsap.to(p, {
      t: 1, duration: 0.5, ease: 'power3.inOut',
      onUpdate: () => slots.forEach((s) => { s.kf = s.k - d * p.t; place(s); }),
      onComplete: () => slots.forEach((s) => {
        s.k -= d;
        if (s.k < -5) s.k += SLOTS;
        if (s.k > 5) s.k -= SLOTS;
        s.kf = s.k; fill(s); place(s);
      }),
    });
  };

  /* ---------------------------------------------------------------- event chips */
  const buildChips = () => {
    const seen = new Map<string, { caption: string; first: number; n: number }>();
    list.forEach((ph, n) => {
      const g = seen.get(ph.group);
      if (g) g.n++; else seen.set(ph.group, { caption: ph.caption, first: n, n: 1 });
    });
    chipsEl.replaceChildren(...[...seen.entries()].map(([id, g]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pj-chip';
      b.dataset.group = id;
      b.innerHTML = `<span></span><i>${g.n}</i>`;
      b.querySelector('span')!.textContent = g.caption;
      b.addEventListener('click', () => go(g.first, 'jump'));
      return b;
    }));
    chipsEl.hidden = seen.size < 2;
  };
  const markChip = () => chipsEl.querySelectorAll<HTMLElement>('.pj-chip').forEach((c) => {
    const onIt = c.dataset.group === list[idx].group;
    c.classList.toggle('is-on', onIt);
    if (onIt) c.setAttribute('aria-current', 'true'); else c.removeAttribute('aria-current');
  });

  /* ---------------------------------------------------------------- the beam (and the dust in it) */
  const beam = () => {
    const d = dlg.getBoundingClientRect(), r = im.getBoundingClientRect(), t = tray.getBoundingClientRect();
    if (!r.width) return;
    beamSvg.setAttribute('viewBox', `0 0 ${d.width.toFixed(0)} ${d.height.toFixed(0)}`);
    const lx = t.left + t.width / 2 - d.left, ly = t.top - d.top + (mobile() ? 6 : 10);
    const L = r.left - d.left, T = r.top - d.top, Rr = r.right - d.left, B = r.bottom - d.top;
    beamPath.setAttribute('d', `M${lx - 16} ${ly} L${L} ${B} L${L} ${T} L${Rr} ${T} L${Rr} ${B} L${lx + 16} ${ly} Z`);
    motes.area = { lx, ly, L, Rr, B };
  };
  const motes = {
    area: null as null | { lx: number; ly: number; L: number; Rr: number; B: number },
    dots: Array.from({ length: 46 }, () => ({ u: Math.random(), v: Math.random(), s: 0.4 + Math.random() * 1.4, p: Math.random() * 6.28, sp: 0.02 + Math.random() * 0.05 })),
    raf: 0, ctx: motesCv.getContext('2d'),
  };
  const drawMotes = (t: number) => {
    motes.raf = requestAnimationFrame(drawMotes);
    const a = motes.area, ctx = motes.ctx;
    if (!a || !ctx) return;
    const W = motesCv.clientWidth, H = motesCv.clientHeight;
    if (motesCv.width !== W || motesCv.height !== H) { motesCv.width = W; motesCv.height = H; }
    ctx.clearRect(0, 0, W, H);
    for (const m of motes.dots) {
      m.v = (m.v + m.sp * 0.016) % 1;                       // drift up the beam
      const y = a.ly + (a.B - a.ly) * m.v;
      const k = (y - a.ly) / (a.B - a.ly || 1);
      const x0 = a.lx + (a.L - a.lx) * k, x1 = a.lx + (a.Rr - a.lx) * k;
      const x = x0 + (x1 - x0) * m.u + Math.sin(t / 900 + m.p) * 6;
      const al = 0.5 * Math.sin(Math.PI * m.v) * (0.6 + 0.4 * Math.sin(t / 500 + m.p));
      ctx.fillStyle = `rgba(255,240,214,${al.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(x, y, m.s, 0, 6.283); ctx.fill();
    }
  };

  /* ---------------------------------------------------------------- showing a slide */
  let token = 0;
  const label = () => {
    const ph = list[idx];
    groupEl.textContent = ph.caption;
    countEl.textContent = `${idx + 1} / ${list.length}`;
    liveEl.textContent = `Photo ${idx + 1} of ${list.length} · ${ph.caption}`;
    markChip();
  };
  const preload = (n: number) => { const ph = list[(n + list.length) % list.length]; if (ph) new Image().src = srcFor(ph); };
  const isFocus = () => dlg.classList.contains('is-focus');
  const srcFor = (ph: Photo, big = isFocus()) => {
    const sw = Math.min(innerWidth * (big ? 0.96 : 0.84), 1500), sh = innerHeight * (big ? 0.94 : 1) - (big ? 0 : mobile() ? 282 : 348);
    const shown = Math.min(sw, sh * (ph.w / ph.h)) * Math.min(2, devicePixelRatio || 1);
    return shown <= 900 ? ph.mid : ph.full;
  };
  const setImg = (ph: Photo, src: string) => { im.src = src; im.width = ph.w; im.height = ph.h; im.alt = ph.alt; };
  const load = (ph: Photo, src = srcFor(ph)) => new Promise<void>((res) => {
    const pre = new Image();
    pre.src = src;
    (pre.decode ? pre.decode() : Promise.resolve()).then(() => res(), () => res());
  });

  function go(n: number, how: 'step' | 'jump' | 'first') {
    const prev = idx;
    idx = ((n % list.length) + list.length) % list.length;
    const ph = list[idx];
    const d = how === 'first' ? 0 : idx - prev;
    const dir = how === 'step' ? Math.sign(d) || 1 : Math.sign(d);
    const step = how === 'step' ? (Math.abs(d) === list.length - 1 ? -Math.sign(d) : Math.sign(d)) : d;   // wrap-around counts as one step
    label();
    if (how !== 'first') turnTray(how === 'step' ? step : d);
    else layoutTray();
    restartShow();
    const my = ++token;
    if (reduced() || how === 'first') {
      setImg(ph, ph.thumb);
      requestAnimationFrame(beam);
      load(ph).then(() => { if (my === token) { setImg(ph, srcFor(ph)); fitFocus(); requestAnimationFrame(beam); } });
    } else {
      // the clack: blink dark, change the slide, a small jolt, settle
      gsap.killTweensOf(im);
      const tl = gsap.timeline();
      tl.set(im, { willChange: 'transform, opacity' }).to(im, { opacity: 0.06, duration: 0.12, ease: 'power1.in' });
      if (!lowGfx) tl.to(beamSvg, { opacity: 0.35, duration: 0.12 }, 0);
      Promise.all([load(ph), new Promise((r) => setTimeout(r, 130))]).then(() => {
        if (my !== token) return;
        setImg(ph, srcFor(ph));
        fitFocus();
        beam();
        gsap.fromTo(im, { opacity: 0.06, x: (step || dir) * 18, scale: 1.025 }, { opacity: 1, x: 0, scale: 1, duration: 0.55, ease: 'power3.out', clearProps: 'transform,willChange' });
        if (!lowGfx) gsap.to(beamSvg, { opacity: 1, duration: 0.5 });
      });
    }
    [1, -1, 2].forEach((k) => preload(idx + k));
  }

  /* ---------------------------------------------------------------- slideshow */
  let timer = 0;
  const playing = () => playBtn.getAttribute('aria-pressed') === 'true';
  function restartShow() {
    clearTimeout(timer);
    playBtn.classList.remove('is-tick');
    if (!playing() || !dlg.open) return;
    void playBtn.offsetWidth;            // restart the ring animation
    playBtn.classList.add('is-tick');
    timer = window.setTimeout(() => go(idx + 1, 'step'), SHOW_MS);
  }
  const setPlay = (v: boolean) => {
    playBtn.setAttribute('aria-pressed', String(v));
    playBtn.querySelector('[data-pj-play-l]')!.textContent = v ? 'Pause' : 'Slideshow';
    restartShow();
  };
  on(playBtn, 'click', () => setPlay(!playing()));

  /* ---------------------------------------------------------------- lights down */
  // the transform that makes the photo fill the room (measured without any transform on the frame)
  const focusVars = () => {
    gsap.set(frame, { clearProps: 'transform' });
    const r = frame.getBoundingClientRect();
    const k = Math.min((innerWidth * 0.96) / r.width, (innerHeight * 0.94) / r.height);
    return { x: innerWidth / 2 - (r.left + r.width / 2), y: innerHeight / 2 - (r.top + r.height / 2), scale: k };
  };
  function fitFocus() { if (isFocus()) gsap.set(frame, focusVars()); }
  const setFocus = (v: boolean) => {
    if (isFocus() === v) return;
    const from = gsap.getProperty(frame, 'scale') as number;
    const fx = gsap.getProperty(frame, 'x') as number, fy = gsap.getProperty(frame, 'y') as number;
    dlg.classList.toggle('is-focus', v);
    const to = v ? focusVars() : { x: 0, y: 0, scale: 1 };
    if (reduced()) gsap.set(frame, to);
    else gsap.fromTo(frame, { x: fx, y: fy, scale: from, willChange: 'transform' }, { ...to, duration: 0.6, ease: 'power3.inOut', onComplete: () => { gsap.set(frame, { willChange: 'auto' }); if (!v) { gsap.set(frame, { clearProps: 'transform' }); beam(); } } });
    // bigger on screen: swap to the 2000 px copy if the 840 px one is not enough
    const ph = list[idx], want = srcFor(ph, v);
    if (v && want !== im.getAttribute('src')) { const my = token; load(ph, want).then(() => { if (my === token && isFocus()) setImg(ph, want); }); }
  };
  on(im, 'click', () => setFocus(!dlg.classList.contains('is-focus')));

  /* ---------------------------------------------------------------- open / close */
  const open = (startList: Photo[], n: number, from: HTMLElement | null) => {
    list = startList;
    idx = n;
    buildChips();
    slots.forEach((s, k) => { s.k = k - 5; s.kf = s.k; });
    dlg.classList.remove('is-focus', 'is-closing');
    lenis?.stop();
    if (!dlg.open) dlg.showModal();
    go(n, 'first');
    if (!lowGfx && !reduced() && motes.ctx && !motes.raf) motes.raf = requestAnimationFrame(drawMotes);
    if (reduced()) return;
    gsap.fromTo(dlg, { opacity: 0 }, { opacity: 1, duration: 0.45, ease: 'power1.out' });
    gsap.fromTo(tray, { y: 60, opacity: 0 }, { y: 0, opacity: 1, duration: 0.8, delay: 0.15, ease: 'power3.out', clearProps: 'transform,opacity' });
    // set the starting point before the first paint (layout is known: the img has its width and height)
    const fr = from?.getBoundingClientRect();
    const b = frame.getBoundingClientRect();
    if (!lowGfx) gsap.set(beamSvg, { opacity: 0 });
    const lightUp = () => { beam(); if (!lowGfx) gsap.to(beamSvg, { opacity: 1, duration: 0.8 }); };
    if (fr && fr.width && b.width) {
      gsap.fromTo(frame, { x: fr.left + fr.width / 2 - (b.left + b.width / 2), y: fr.top + fr.height / 2 - (b.top + b.height / 2), scale: fr.width / b.width, willChange: 'transform' },
        { x: 0, y: 0, scale: 1, duration: 0.75, ease: 'power3.inOut', clearProps: 'transform,willChange', onComplete: lightUp });
    } else {
      gsap.fromTo(frame, { opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1, duration: 0.6, ease: 'power3.out', clearProps: 'transform,opacity', onComplete: lightUp });
    }
  };
  const close = () => {
    if (!dlg.open || dlg.classList.contains('is-closing')) return;
    clearTimeout(timer);
    if (reduced()) { dlg.close(); return; }
    dlg.classList.add('is-closing');
    gsap.to(frame, { scale: 0.96, opacity: 0, duration: 0.3, ease: 'power2.in' });
    gsap.to(dlg, { opacity: 0, duration: 0.35, ease: 'power1.in', onComplete: () => dlg.close() });
  };
  on(dlg, 'close', () => {
    clearTimeout(timer);
    cancelAnimationFrame(motes.raf); motes.raf = 0;
    gsap.set([dlg, frame, im], { clearProps: 'opacity,transform' });
    dlg.classList.remove('is-focus', 'is-closing');
    lenis?.start();
  });
  on(dlg, 'cancel', (e: Event) => {   // Esc: leave "lights down" first, then close
    e.preventDefault();
    if (dlg.classList.contains('is-focus')) setFocus(false); else close();
  });
  on(q('[data-pj-close]'), 'click', close);
  on(q('[data-pj-prev]'), 'click', () => go(idx - 1, 'step'));
  on(q('[data-pj-next]'), 'click', () => go(idx + 1, 'step'));
  on(dlg, 'click', (e: MouseEvent) => { if (e.target === dlg || (e.target as HTMLElement).classList.contains('pj-room')) close(); });
  on(document, 'keydown', (e: KeyboardEvent) => {
    if (!dlg.open) return;
    if (e.key === 'ArrowRight') go(idx + 1, 'step');
    else if (e.key === 'ArrowLeft') go(idx - 1, 'step');
    else if (e.key === 'Home') go(0, 'jump');
    else if (e.key === 'End') go(list.length - 1, 'jump');
    else if (e.key === 'p' || e.key === 'P') setPlay(!playing());
    else return;
    e.preventDefault();
  });
  // swipe the screen
  let x0: number | null = null, y0 = 0;
  on(screen, 'pointerdown', (e: PointerEvent) => { x0 = e.clientX; y0 = e.clientY; });
  on(screen, 'pointerup', (e: PointerEvent) => {
    if (x0 === null) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { e.preventDefault(); go(idx + (dx < 0 ? 1 : -1), 'step'); }
  });
  const onResize = () => { if (dlg.open) { slots.forEach(place); fitFocus(); beam(); } };
  on(window, 'resize', onResize);
  on(im, 'load', () => requestAnimationFrame(beam));

  // grid tiles open with their filter's photos; the fly-through opens all photos by index
  tiles.forEach((t, n) => on(t, 'click', (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    const shown = all.filter((ph) => isVisible(ph.tile as HTMLAnchorElement));
    open(shown, Math.max(0, shown.indexOf(all[n])), t.querySelector('img'));
  }));
  on(document, 'gallery:open', (e: Event) => open(all, (e as CustomEvent<number>).detail ?? 0, null));

  return () => {
    clearTimeout(timer);
    cancelAnimationFrame(motes.raf);
    trayTween?.kill();
    offs.forEach((f) => f());
    if (dlg.open) dlg.close();
  };
}
