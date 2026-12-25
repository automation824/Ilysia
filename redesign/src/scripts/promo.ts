/**
 * Homepage, below the candle:
 * - initTV: the promo plays on a walnut television (pictures rendered offline, see public/home/tv*.webp). The power
 *   knob, the screen and the "Watch" button switch it on: the knob turns, the pilot lamp lights, the picture opens
 *   from a bright line, and the set leans in until the screen fills the view (the page dims behind it). The volume
 *   knob turns by dragging or with the arrow keys and shows a volume bar on the screen. Clicking the picture pauses;
 *   Esc, a click outside or scrolling steps back. When the promo ends the picture folds to a dot and the set goes
 *   back to its place. Touching the antenna wobbles it and snows the screen for a moment.
 * - initLine: the latest stories, fresh prints pegged to a drying line. A print swings on its pegs when the pointer
 *   passes (the line passes a little of the push on to its neighbours); prints drop onto the line as they come into
 *   view. One spring per print, stepped only while something moves.
 */
import data from '../data/promo3d.json';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const pauseMusic = () => document.querySelector<HTMLAudioElement>('[data-audio]')?.pause();
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/* ================================================================== the television */
const K = data.tv.knob;                       // frames: degs[0] + i·degs[1], i < degs[2]
const frameOf = (deg: number) => clamp(Math.round((deg - K.degs[0]) / K.degs[1]), 0, K.degs[2] - 1);
const setFrame = (el: HTMLElement, i: number) => { el.style.backgroundPositionX = `${(i / (K.degs[2] - 1)) * 100}%`; };
const VOL_ARC = 135;                          // the volume knob turns −135°…135°
const PWR = 40;                               // the power knob clicks between −40° (off) and 40° (on)

let snowURL = '';
function snow(): string {   // a tile of static, made once
  if (snowURL) return snowURL;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!, im = g.createImageData(128, 128);
  for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
  g.putImageData(im, 0, 0);
  return (snowURL = c.toDataURL());
}

export function initTV(root: HTMLElement): () => void {
  const tv = root.querySelector<HTMLElement>('[data-tv]')!;
  const mover = root.querySelector<HTMLElement>('[data-tv-move]')!;
  const screen = root.querySelector<HTMLElement>('[data-tv-screen]')!;
  const pic = root.querySelector<HTMLElement>('[data-tv-pic]')!;
  const v = root.querySelector<HTMLVideoElement>('video[data-promo]')!;
  const playBtn = root.querySelector<HTMLButtonElement>('[data-tv-play]')!;
  const power = root.querySelector<HTMLButtonElement>('[data-tv-power]')!;
  const vol = root.querySelector<HTMLElement>('[data-tv-volume]')!;
  const osd = root.querySelector<HTMLElement>('[data-tv-osd]')!;
  const bar = root.querySelector<HTMLElement>('[data-tv-bar]')!;
  const seek = root.querySelector<HTMLElement>('[data-tv-seek]')!;
  const ant = root.querySelector<HTMLElement>('[data-tv-antenna]')!;
  const back = root.querySelector<HTMLButtonElement>('[data-tv-back]')!;
  const dim = root.querySelector<HTMLElement>('[data-tv-dim]')!;
  const snowEl = root.querySelector<HTMLElement>('[data-tv-snow]')!;
  const offs: Array<() => void> = [];
  const on = <K extends keyof HTMLElementEventMap>(el: EventTarget, ev: K | string, fn: (e: any) => void, o?: AddEventListenerOptions) => { el.addEventListener(ev, fn, o); offs.push(() => el.removeEventListener(ev, fn, o)); };
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number) => { const t = window.setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };

  // JS is here: the knobs take over from the native controls
  v.controls = false;
  playBtn.hidden = false;
  root.classList.add('tv-live');

  /* ---------------- knobs */
  let volume = 0.8, pwrDeg = -PWR, pwrAnim = 0;
  const showVol = () => {
    v.volume = volume; v.muted = volume === 0;
    setFrame(vol, frameOf(-VOL_ARC + volume * 2 * VOL_ARC));
    vol.setAttribute('aria-valuenow', String(Math.round(volume * 100)));
    vol.setAttribute('aria-valuetext', volume === 0 ? 'Muted' : `${Math.round(volume * 100)}%`);
  };
  const flashOSD = () => {
    const n = Math.round(volume * 20);
    osd.querySelector('i')!.textContent = '▮'.repeat(n) + '▯'.repeat(20 - n);
    osd.classList.add('is-on');
    clearTimeout(Number(osd.dataset.t)); osd.dataset.t = String(later(() => osd.classList.remove('is-on'), 1400));
  };
  showVol();
  const turnPower = (to: number) => {   // step through the frames between
    cancelAnimationFrame(pwrAnim);
    const from = pwrDeg, t0 = performance.now(), dur = reduced() ? 0 : 180;
    const step = (t: number) => {
      const k = dur ? Math.min(1, (t - t0) / dur) : 1;
      pwrDeg = from + (to - from) * k; setFrame(power, frameOf(pwrDeg));
      if (k < 1) pwrAnim = requestAnimationFrame(step);
    };
    pwrAnim = requestAnimationFrame(step);
  };
  setFrame(power, frameOf(pwrDeg));

  // volume: drag round the knob (or up/down), arrows, Home/End
  let drag: { id: number; cx: number; cy: number; a0: number; v0: number; y0: number } | null = null;
  const ang = (e: PointerEvent, cx: number, cy: number) => Math.atan2(e.clientX - cx, cy - e.clientY) * 180 / Math.PI;
  on(vol, 'pointerdown', (e: PointerEvent) => {
    e.preventDefault(); vol.focus({ preventScroll: true });
    const r = vol.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    drag = { id: e.pointerId, cx, cy, a0: ang(e, cx, cy), v0: volume, y0: e.clientY };
    vol.setPointerCapture(e.pointerId); vol.classList.add('is-turning');
  });
  on(vol, 'pointermove', (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    let da = ang(e, drag.cx, drag.cy) - drag.a0; if (da > 180) da -= 360; if (da < -180) da += 360;
    const near = Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < 14;   // too close to the centre to read an angle: use up/down
    const dv = near ? (drag.y0 - e.clientY) / 160 : da / (2 * VOL_ARC);
    const nv = clamp(drag.v0 + dv, 0, 1);
    if (Math.abs(nv - volume) > 0.004) { volume = nv; showVol(); flashOSD(); }
  });
  const endDrag = () => { drag = null; vol.classList.remove('is-turning'); };
  on(vol, 'pointerup', endDrag); on(vol, 'pointercancel', endDrag);
  on(vol, 'keydown', (e: KeyboardEvent) => {
    const d = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05, PageUp: 0.2, PageDown: -0.2 }[e.key];
    if (d === undefined && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    volume = e.key === 'Home' ? 0 : e.key === 'End' ? 1 : clamp(Math.round((volume + d!) * 20) / 20, 0, 1);
    showVol(); flashOSD();
  });

  /* ---------------- power, picture, lean-in */
  let isOn = false, near = false, scrolledAt = 0;
  let fadeT = 0;
  const crt = (cls: 'crt-on' | 'crt-off' | 'crt-fade') => {
    clearTimeout(fadeT);
    if (reduced()) return;
    pic.classList.remove('crt-on', 'crt-off', 'crt-fade'); void pic.offsetWidth; pic.classList.add(cls);
    if (cls === 'crt-off') fadeT = later(() => crt('crt-fade'), 1300);
  };
  const lean = (yes: boolean) => {
    if (yes === near) return;
    near = yes;
    if (yes) {
      const hr = screen.getBoundingClientRect(), mr = mover.getBoundingClientRect();
      const W = innerWidth, H = innerHeight;
      const k = Math.min((W * (W < 700 ? 0.97 : 0.92)) / hr.width, (H * 0.84) / hr.height);
      if (k < 1.06) { near = false; return; }   // already big enough
      const ox = hr.left + hr.width / 2 - mr.left, oy = hr.top + hr.height / 2 - mr.top;
      mover.style.transformOrigin = `${ox}px ${oy}px`;
      mover.style.transform = `translate(${W / 2 - (hr.left + hr.width / 2)}px, ${H / 2 - (hr.top + hr.height / 2)}px) scale(${k})`;
      scrolledAt = scrollY;
    } else mover.style.transform = '';
    root.classList.toggle('is-near', yes);
    back.hidden = !yes;
    if (yes) later(() => back.focus({ preventScroll: true }), 50);
  };
  const turnOn = () => {
    pauseMusic();
    if (!isOn) {
      isOn = true; root.classList.add('is-on'); turnPower(PWR); crt('crt-on');
      power.setAttribute('aria-checked', 'true'); playBtn.tabIndex = -1;
    }
    const p = v.play(); if (p) p.catch(() => {});
    lean(true);
  };
  const turnOff = (stepBack = true) => {
    v.pause();
    if (isOn) {
      isOn = false; root.classList.remove('is-on'); turnPower(-PWR); crt('crt-off');
      power.setAttribute('aria-checked', 'false'); playBtn.tabIndex = 0;
    }
    if (stepBack) lean(false);
  };
  on(playBtn, 'click', turnOn);
  on(power, 'click', () => (isOn && !v.paused ? turnOff() : turnOn()));
  on(screen, 'click', (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('[data-tv-seek]')) return;
    if (!isOn) return turnOn();
    if (v.paused) { const p = v.play(); if (p) p.catch(() => {}); } else v.pause();
  });
  on(screen, 'dblclick', () => { if (isOn) (v.requestFullscreen?.() ?? Promise.resolve()).catch(() => {}); });
  const label = (playing: boolean) => {
    screen.setAttribute('aria-label', playing ? 'Pause the promo' : 'Play the promo');
    screen.classList.toggle('is-playing', playing);   // the cursor drops its label over a playing picture
    if (screen.matches(':hover')) screen.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
  };
  on(v, 'play', () => { root.classList.add('is-playing'); label(true); pauseMusic(); });
  on(v, 'pause', () => { root.classList.remove('is-playing'); label(false); });
  on(v, 'ended', () => {
    turnOff();
    later(() => { if (!isOn) { v.load(); bar.style.transform = 'scaleX(0)'; } }, 700);   // back to the poster
  });
  on(v, 'timeupdate', () => { if (v.duration) bar.style.transform = `scaleX(${v.currentTime / v.duration})`; });
  on(seek, 'click', (e: MouseEvent) => {
    const r = seek.getBoundingClientRect();
    if (v.duration) v.currentTime = clamp((e.clientX - r.left) / r.width, 0, 1) * v.duration;
  });
  on(back, 'click', () => lean(false));
  on(dim, 'click', () => lean(false));
  on(document, 'keydown', (e: KeyboardEvent) => { if (e.key === 'Escape' && near) { lean(false); power.focus({ preventScroll: true }); } });
  on(window, 'scroll', () => { if (near && Math.abs(scrollY - scrolledAt) > 90) lean(false); }, { passive: true });
  on(window, 'resize', () => { if (near) { lean(false); } });

  /* ---------------- the antenna: wobble + a moment of snow */
  const wobble = () => {
    if (reduced() || ant.classList.contains('is-wobbling')) return;
    ant.classList.add('is-wobbling'); later(() => ant.classList.remove('is-wobbling'), 1100);
    if (!snowEl.style.backgroundImage) snowEl.style.backgroundImage = `url(${snow()})`;
    snowEl.classList.add('is-on'); later(() => snowEl.classList.remove('is-on'), isOn && !v.paused ? 260 : 650);
  };
  on(ant, 'pointerenter', wobble); on(ant, 'click', wobble);

  /* ---------------- the tube warms up the first time the set comes into view */
  const io = new IntersectionObserver((es) => {
    if (es.some((e) => e.isIntersecting)) { io.disconnect(); if (!isOn) crt('crt-on'); }
  }, { threshold: 0.45 });
  io.observe(tv);

  return () => {
    io.disconnect(); offs.forEach((f) => f()); timers.forEach((t) => clearTimeout(t));
    cancelAnimationFrame(pwrAnim); v.pause(); mover.style.transform = ''; root.classList.remove('is-near');
  };
}

/* ================================================================== the drying line */
type Print = { el: HTMLElement; hang: HTMLElement; shade: HTMLElement; th: number; w: number; ty: number; wy: number; tx: number; ty2: number; hover: boolean; row: number; last: number; vy: number; px: number; py: number };

export function initLine(root: HTMLElement): () => void {
  const grid = root.querySelector<HTMLElement>('[data-line]')!;
  const prints: Print[] = Array.from(grid.querySelectorAll<HTMLElement>('[data-print]')).map((el) => ({
    el, hang: el.querySelector<HTMLElement>('[data-hang]')!, shade: el.querySelector<HTMLElement>('[data-shade]')!,
    th: 0, w: 0, ty: 0, wy: 0, tx: 0, ty2: 0, hover: false, row: 0, last: 0, vy: 0, px: 0, py: 0,
  }));
  const offs: Array<() => void> = [];
  const on = (el: EventTarget, ev: string, fn: (e: any) => void, o?: AddEventListenerOptions) => { el.addEventListener(ev, fn, o); offs.push(() => el.removeEventListener(ev, fn, o)); };
  if (!prints.length) return () => {};

  /* ---------------- one line per row of prints, wall to wall */
  let lines: HTMLElement[] = [];
  const layLines = () => {
    lines.forEach((l) => l.remove()); lines = [];
    const g0 = grid.getBoundingClientRect().top, tops = new Set<number>();
    prints.forEach((p) => { const t = Math.round(p.el.getBoundingClientRect().top - g0); p.row = t; tops.add(t); });
    const pin = grid.querySelector<HTMLElement>('.pin')?.offsetHeight || 64;
    for (const t of tops) {
      const l = document.createElement('i'); l.className = 'line'; l.setAttribute('aria-hidden', 'true');
      l.style.top = `${t + pin * data.line.pin.jaw / 100}px`;
      grid.prepend(l); lines.push(l);
    }
  };
  layLines();
  const ro = new ResizeObserver(() => layLines()); ro.observe(grid);

  /* ---------------- springs */
  const KS = 70, CS = 3.6;                  // swing in and out (rotateX about the line)
  const KT = 55, CT = 4.2;                  // a little twist (rotateY)
  let raf = 0, tPrev = 0;
  const paint = (p: Print) => {
    p.hang.style.transform = `perspective(900px) rotateX(${p.th.toFixed(2)}deg) rotateY(${p.ty.toFixed(2)}deg)`;
    p.hang.style.setProperty('--gx', `${(p.th * 0.9 - p.ty * 1.4).toFixed(2)}%`);
    p.shade.style.transform = `translateY(${(p.th * 0.35).toFixed(1)}px) scale(${(1 + p.th * 0.004).toFixed(3)})`;
    p.shade.style.opacity = String(clamp(0.85 - p.th * 0.006, 0.4, 1).toFixed(2));
  };
  const tick = (t: number) => {
    const dt = Math.min(0.033, (t - (tPrev || t)) / 1000); tPrev = t;
    let moving = false;
    for (const p of prints) {
      // a spring toward where the pointer pushes it (or rest), stepped in small pieces for stability
      for (let s = 0; s < 3; s++) {
        const h = dt / 3;
        p.w += (-KS * (p.th - p.tx) - CS * p.w) * h; p.th += p.w * h;
        p.wy += (-KT * (p.ty - p.ty2) - CT * p.wy) * h; p.ty += p.wy * h;
      }
      if (Math.abs(p.th - p.tx) + Math.abs(p.w) + Math.abs(p.ty - p.ty2) + Math.abs(p.wy) > 0.02 || p.hover) moving = true;
      paint(p);
    }
    raf = moving ? requestAnimationFrame(tick) : 0;
    if (!moving) tPrev = 0;
  };
  const wake = () => { if (!raf) raf = requestAnimationFrame(tick); };
  const kick = (p: Print, dw: number, dwy = 0, share = true) => {
    p.w += dw; p.wy += dwy; wake();
    if (share) prints.forEach((q) => { if (q !== p && q.row === p.row) setTimeout(() => kick(q, dw * 0.3, -dwy * 0.2, false), 70); });
  };

  /* ---------------- the pointer pushes a print away; a quick pass gives it a swing */
  prints.forEach((p) => {
    const area = p.hang;
    on(area, 'pointerenter', (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      p.hover = true; p.px = e.clientX; p.py = e.clientY; p.last = performance.now();
      kick(p, -40);
    });
    on(area, 'pointermove', (e: PointerEvent) => {
      if (!p.hover) return;
      const r = area.getBoundingClientRect(), hx = (e.clientX - r.left) / r.width, hy = clamp((e.clientY - r.top) / r.height, 0, 1);
      p.tx = -6 - 8 * hy;                     // pushed away, more when pushed low
      p.ty2 = 5 * (hx - 0.5) * (0.4 + hy);    // the side you push goes back
      const now = performance.now(), dtm = Math.max(8, now - p.last);
      const vx = (e.clientX - p.px) / dtm, vy = (e.clientY - p.py) / dtm;
      if (Math.hypot(vx, vy) > 1.1) kick(p, -clamp(Math.hypot(vx, vy) * 14, 0, 60), clamp(vx * 6, -24, 24));
      p.px = e.clientX; p.py = e.clientY; p.last = now;
      wake();
    });
    on(area, 'pointerleave', () => { if (!p.hover) return; p.hover = false; p.tx = 0; p.ty2 = 0; kick(p, 30); });
    on(p.el, 'focusin', () => kick(p, -90));
    // a tap on touch screens: a little swing, then the link opens as usual
    on(area, 'pointerdown', (e: PointerEvent) => { if (e.pointerType !== 'mouse') kick(p, -70); });
  });

  /* ---------------- prints drop onto the line as the row comes into view */
  if (!reduced()) {
    root.classList.add('line-armed');
    const io = new IntersectionObserver((es) => {
      for (const e of es) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        const p = prints.find((q) => q.el === e.target)!, k = prints.indexOf(p);
        setTimeout(() => {
          p.th = 82; p.w = 0; paint(p);
          p.el.classList.add('is-pegged');
          setTimeout(() => { p.el.classList.add('is-hung'); wake(); }, 260);
        }, (k % 3) * 160);
      }
    }, { threshold: 0.3 });
    prints.forEach((p) => io.observe(p.el));
    offs.push(() => io.disconnect());
  }

  return () => { offs.forEach((f) => f()); ro.disconnect(); cancelAnimationFrame(raf); lines.forEach((l) => l.remove()); };
}
