/**
 * News page: a pinned horizontal "journey" through time (2021 → today) and a typographic index
 * with a preview photo that follows the pointer. Plain DOM + 2D transforms (fine without a GPU).
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));

export function initJourney(section: HTMLElement): () => void {
  const html = document.documentElement;
  if (!html.classList.contains('js-motion')) return () => {};
  const track = section.querySelector<HTMLElement>('[data-j-track]')!;
  const fill = section.querySelector<HTMLElement>('[data-j-fill]');
  const cards = Array.from(section.querySelectorAll<HTMLElement>('[data-j-card]'));
  const years = Array.from(section.querySelectorAll<HTMLElement>('[data-j-year-text]'));
  const lowGfx = html.classList.contains('low-gfx');
  const skewTo = gsap.quickTo(track, 'skewX', { duration: 0.5, ease: 'power3.out' });
  let lastMove = 0, leaning = false;

  const ctx = gsap.context(() => {
    gsap.to(track, {
      x: () => -(track.scrollWidth - innerWidth),
      ease: 'none',
      scrollTrigger: {
        trigger: section,
        pin: section.querySelector('[data-j-pin]'),
        start: 'top top',
        end: () => `+=${track.scrollWidth - innerWidth}`,
        scrub: lowGfx ? true : 0.7,
        invalidateOnRefresh: true,
        onUpdate(self) {
          if (fill) fill.style.transform = `scaleX(${self.progress})`;
          skewTo(clamp(self.getVelocity() / -350, -5, 5));
          lastMove = performance.now(); leaning = true;
        },
      },
    });
  }, section);

  // per frame: how far each story is from the centre (focus, dim, candle), years drift slower
  let raf = 0, alive = true;
  const tick = () => {
    if (!alive) return;
    raf = requestAnimationFrame(tick);
    // the lean only lasts while moving: settle back once the scroll stops
    if (leaning && performance.now() - lastMove > 150) { skewTo(0); leaning = false; }
    const r = section.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) return;
    const W = innerWidth;
    for (const c of cards) {
      const b = c.getBoundingClientRect();
      const cx = b.left + b.width / 2;
      const d = clamp(Math.abs(cx - W / 2) / (W * 0.55));
      c.style.setProperty('--d', d.toFixed(3));
      c.classList.toggle('lit', cx < W * 0.62);
    }
    for (const y of years) {
      const b = y.parentElement!.getBoundingClientRect();
      y.style.transform = `translateX(${((b.left + b.width / 2 - W / 2) * 0.35).toFixed(1)}px)`;
    }
  };
  raf = requestAnimationFrame(tick);

  return () => { alive = false; cancelAnimationFrame(raf); ctx.revert(); };
}

export function initNewsIndex(root: HTMLElement): () => void {
  const box = root.querySelector<HTMLElement>('[data-news-preview]');
  const im = root.querySelector<HTMLImageElement>('[data-news-preview-img]');
  if (!box || !im || !matchMedia('(pointer: fine)').matches) return () => {};
  const rows = Array.from(root.querySelectorAll<HTMLAnchorElement>('[data-preview]'));
  let x = 0, y = 0, tx = 0, ty = 0, vx = 0, raf = 0, on = false;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    const nx = x + (tx - x) * 0.14, ny = y + (ty - y) * 0.14;
    vx = vx * 0.8 + (nx - x) * 0.2; x = nx; y = ny;
    box.style.transform = `translate(${x + 26}px, ${y - 90}px) rotate(${clamp(vx * 0.6, -10, 10).toFixed(2)}deg)`;
    if (!on && Math.abs(tx - x) < 0.5 && Math.abs(ty - y) < 0.5) cancelAnimationFrame(raf);
  };
  const move = (e: PointerEvent) => { tx = e.clientX; ty = e.clientY; if (!raf || !on) { cancelAnimationFrame(raf); raf = requestAnimationFrame(loop); } };
  const enter = (e: PointerEvent) => {
    const a = e.currentTarget as HTMLAnchorElement;
    if (!a.dataset.preview) return;
    if (!on) { x = tx = e.clientX; y = ty = e.clientY; }
    im.src = a.dataset.preview; on = true; box.classList.add('is-on');
    cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
  };
  const leave = () => { on = false; box.classList.remove('is-on'); };
  rows.forEach((r) => { r.addEventListener('pointerenter', enter); r.addEventListener('pointerleave', leave); r.addEventListener('pointermove', move); });
  return () => { cancelAnimationFrame(raf); rows.forEach((r) => { r.removeEventListener('pointerenter', enter); r.removeEventListener('pointerleave', leave); r.removeEventListener('pointermove', move); }); };
}
