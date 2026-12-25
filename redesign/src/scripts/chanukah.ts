/**
 * The Chanukah window (FeaturedSong.astro): a menorah on a night sill.
 * - The shamash lights itself when the window comes into view. Pick it up (drag) and touch its flame to a candle's
 *   wick to light it; it goes back to its cup when let go. A click (or Enter) on a candle lights it or puts it out.
 * - Playing "There's Something About Those Candles" lights the nights in order as the song goes: night one is the
 *   rightmost candle, each night adds the next to its left.
 * - Each candle's light is its own screen-blended picture; the flames lean away from a passing pointer and swell
 *   with the music (window.__ilysia.level). "Blow them out" puts them all out with a gust.
 */
const TRACK = 'something-about-those-candles';
const ORD = ['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth'];
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function initChanukah(root: HTMLElement): () => void {
  const cw = root.querySelector<HTMLElement>('[data-cw]')!;
  const scene = root.querySelector<HTMLElement>('[data-cw-scene]')!;
  const sham = root.querySelector<HTMLElement>('[data-cw-sham]')!;
  const shamFlame = root.querySelector<HTMLElement>('[data-cw-sham-flame]')!;
  const night = root.querySelector<HTMLElement>('[data-cw-night]')!;
  const outBtn = root.querySelector<HTMLButtonElement>('[data-cw-out]')!;
  const q = (sel: string) => Array.from(root.querySelectorAll<HTMLElement>(sel));
  const flames = q('[data-cw-flame]'), lights = q('[data-cw-light]'), refls = q('[data-cw-refl]'), smokes = q('[data-cw-smoke]');
  const hits = q('[data-cw-candle]') as HTMLButtonElement[];
  const lit = new Array(8).fill(false);
  const offs: Array<() => void> = [];
  const on = (el: EventTarget, ev: string, fn: (e: any) => void, o?: AddEventListenerOptions) => { el.addEventListener(ev, fn, o); offs.push(() => el.removeEventListener(ev, fn, o)); };
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number) => { const t = window.setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };

  const count = () => lit.filter(Boolean).length;
  const caption = () => {
    const n = count();
    night.textContent = n === 0 ? 'Take the shamash and light the candles' : n === 8 ? 'Eighth night · happy Chanukah' : `${ORD[n]} night`;
    cw.classList.toggle('is-full', n === 8);
    outBtn.hidden = n === 0;
  };
  const set = (k: number, v: boolean, quiet = false) => {
    if (lit[k] === v) return;
    lit[k] = v;
    flames[k].classList.toggle('on', v);
    // the light comes with the flame; going out, it lingers while the flame shrinks
    const glow = () => { if (lit[k] === v) { lights[k].classList.toggle('on', v); refls[k].classList.toggle('on', v); } };
    if (v || reduced()) glow(); else later(glow, 200);
    hits[k].setAttribute('aria-pressed', String(v));
    hits[k].setAttribute('aria-label', `${v ? 'Put out' : 'Light'} the candle of the ${ORD[8 - k].toLowerCase()} night`);
    if (!v && !reduced() && !quiet) { smokes[k].classList.remove('puff'); void smokes[k].offsetWidth; smokes[k].classList.add('puff'); }
    caption(); wake();
  };
  hits.forEach((b, k) => on(b, 'click', () => set(k, !lit[k])));

  /* ---------------- breeze + music: one loop, only while something is moving or the song plays */
  let lean = 0, leanV = 0, amp = 0, raf = 0, lastX = 0, lastT = 0, lastLean = '', lastAmp = '';
  const fls = q('.fl');
  const playingOurs = () => { const p = window.__ilysia; return !!p && p.current() === TRACK && !p.audio.paused; };
  const frame = () => {
    raf = 0;
    lean += leanV; leanV *= 0.82; lean *= 0.9;
    const target = playingOurs() ? clamp(window.__ilysia!.level * 1.1, 0, 1) : 0;
    amp += (target - amp) * 0.2;
    const r = `${lean.toFixed(2)}deg`;
    if (r !== lastLean) { lastLean = r; for (const f of fls) f.style.rotate = r; }
    const a = amp.toFixed(3);
    if (a !== lastAmp) { lastAmp = a; scene.style.setProperty('--amp', a); }
    if (Math.abs(lean) > 0.05 || Math.abs(leanV) > 0.05 || amp > 0.005 || playingOurs()) wake();
  };
  function wake() { if (!raf && !reduced() && !cw.classList.contains('is-away')) raf = requestAnimationFrame(frame); }
  on(scene, 'pointermove', (e: PointerEvent) => {
    const now = performance.now(), dt = Math.max(8, now - lastT);
    if (lastT && now - lastT < 120) leanV += clamp(((e.clientX - lastX) / dt) * -3.2, -6, 6);
    lastX = e.clientX; lastT = now; wake();
  });

  /* ---------------- the shamash: pick it up, touch the wicks */
  let held: { id: number; x0: number; y0: number; px: number } | null = null;
  const wickAt = (k: number) => { const r = flames[k].parentElement!.getBoundingClientRect(); return [r.left, r.top]; };
  on(sham, 'pointerdown', (e: PointerEvent) => {
    e.preventDefault();
    held = { id: e.pointerId, x0: e.clientX, y0: e.clientY, px: e.clientX };
    sham.setPointerCapture(e.pointerId); sham.classList.add('is-held');
  });
  on(sham, 'pointermove', (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id) return;
    const dx = e.clientX - held.x0, dy = e.clientY - held.y0, tilt = clamp((e.clientX - held.px) * 0.8, -14, 14);
    held.px = e.clientX;
    sham.style.transform = `translate(${dx}px, ${dy}px) rotate(${tilt.toFixed(1)}deg)`;
    const fr = shamFlame.parentElement!.getBoundingClientRect(), reach = scene.clientWidth * 0.028;
    for (let k = 0; k < 8; k++) {
      if (lit[k]) continue;
      const [wx, wy] = wickAt(k);
      if (Math.hypot(fr.left - wx, fr.top - wy) < reach) set(k, true);
    }
    leanV += clamp(-(e.movementX || 0) * 0.5, -4, 4); wake();
  });
  const drop = () => { if (!held) return; held = null; sham.classList.remove('is-held'); sham.style.transform = ''; };
  on(sham, 'pointerup', drop); on(sham, 'pointercancel', drop);

  /* ---------------- blow them out: a gust from the right, the flames go one after another */
  on(outBtn, 'click', () => {
    leanV -= 14; wake();
    const order = [7, 6, 5, 4, 3, 2, 1, 0].filter((k) => lit[k]);
    order.forEach((k, i) => later(() => set(k, false), reduced() ? 0 : 120 + i * 70));
    later(() => { if (!count()) outBtn.blur(); }, 900);
  });

  /* ---------------- the song lights the nights */
  const p = window.__ilysia;
  const onTime = () => {
    if (!p || p.current() !== TRACK) return;
    const d = p.audio.duration; if (!d) return;
    const nights = clamp(Math.floor((p.audio.currentTime / d) * 8) + 1, 1, 8);
    for (let n = 0; n < nights; n++) set(7 - n, true);
  };
  if (p) {
    on(p.audio, 'timeupdate', onTime);
    on(p.audio, 'play', () => { onTime(); wake(); });
  }

  /* ---------------- in view: the shamash lights itself; flames rest when out of view */
  let first = true;
  const io = new IntersectionObserver((es) => {
    const vis = es.some((e) => e.isIntersecting);
    cw.classList.toggle('is-away', !vis);
    if (vis && first) { first = false; later(() => shamFlame.classList.add('on'), reduced() ? 0 : 500); }
    if (vis) wake();
  }, { threshold: 0.25 });
  io.observe(cw);
  caption(); onTime();

  return () => { io.disconnect(); offs.forEach((f) => f()); timers.forEach((t) => clearTimeout(t)); cancelAnimationFrame(raf); };
}
