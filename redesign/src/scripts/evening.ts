/**
 * Event page (pages/performances/[slug].astro).
 * - On arrival the "Performed" stamp comes down across the perforation, then the stub tears off (taking
 *   half the stamp) and falls beside the ticket.
 * - The ticket tilts a little towards the pointer; a glare crosses it; her signature watermark shows only
 *   inside a circle of light around the pointer (a small masked element: only it repaints). On machines
 *   with a graphics card the follow-spot drifts after the pointer too.
 * - The running order: each cue light goes from standby to GO as the cue reaches the middle of the screen.
 * - "Watch the night" / "The running order" scroll smoothly.
 * Reduced motion / no JS: torn, stamped, every cue shown as called (CSS defaults).
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { lenis } from './motion';

const html = document.documentElement;

function afterIntro(fn: () => void): () => void {
  let fired = false;
  const go = () => { if (!fired) { fired = true; fn(); } };
  document.addEventListener('ilysia:intro-done', go, { once: true });
  const t = setTimeout(go, 4500);
  return () => { clearTimeout(t); document.removeEventListener('ilysia:intro-done', go); };
}

export function initEvening(root: HTMLElement): () => void {
  const offs: Array<() => void> = [];
  const done = () => offs.forEach((f) => f());

  root.querySelectorAll<HTMLAnchorElement>('a[data-ev-jump]').forEach((a) => {
    const onClick = (e: MouseEvent) => {
      const t = document.querySelector<HTMLElement>(a.getAttribute('href') || '');
      if (!t) return;
      e.preventDefault();
      if (lenis) lenis.scrollTo(t, { offset: -40 });
      else t.scrollIntoView({ behavior: html.classList.contains('js-motion') ? 'smooth' : 'auto' });
    };
    a.addEventListener('click', onClick);
    offs.push(() => a.removeEventListener('click', onClick));
  });

  if (!html.classList.contains('js-motion')) return done;
  const lowGfx = html.classList.contains('low-gfx');

  /* ---------- the stub tears, the stamp comes down */
  const ticket = root.querySelector<HTMLElement>('[data-ev-ticket]');
  const timers: number[] = [];
  // arriving from a ticket torn on the Performances page: it is already torn (and stamped)
  let tornHere = false;
  try { tornHere = sessionStorage.getItem('ilysia-torn') === location.pathname; sessionStorage.removeItem('ilysia-torn'); } catch { /* private mode */ }
  if (ticket && tornHere) ticket.classList.add('is-torn', 'is-stamped', 'was-torn');
  else if (ticket) {
    offs.push(afterIntro(() => {
      // stamped across the perforation first; then the stub tears off with half the stamp
      timers.push(window.setTimeout(() => ticket.classList.add('is-stamped'), 600));
      timers.push(window.setTimeout(() => ticket.classList.add('is-torn'), 1500));
    }));
    offs.push(() => timers.forEach(clearTimeout));
  }

  /* ---------- the light on the ticket */
  const keep = root.querySelector<HTMLElement>('[data-ev-tilt]');
  const mark = root.querySelector<HTMLElement>('[data-ev-mark]');
  const glare = root.querySelector<HTMLElement>('[data-ev-glare]');
  const spot = root.querySelector<HTMLElement>('[data-spot]');
  const stage = root.querySelector<HTMLElement>('.ev-stage');
  if (keep && stage && matchMedia('(pointer: fine)').matches) {
    gsap.set(keep, { transformPerspective: 1400 });
    const rx = gsap.quickTo(keep, 'rotationX', { duration: 0.8, ease: 'power3.out' });
    const ry = gsap.quickTo(keep, 'rotationY', { duration: 0.8, ease: 'power3.out' });
    const sx = spot && !lowGfx ? gsap.quickTo(spot, 'x', { duration: 1.4, ease: 'power3.out' }) : null;
    const sy = spot && !lowGfx ? gsap.quickTo(spot, 'y', { duration: 1.4, ease: 'power3.out' }) : null;
    let raf = 0, cx = 0, cy = 0;
    const paint = () => {
      raf = 0;
      const r = keep.getBoundingClientRect();
      const nx = (cx - (r.left + r.width / 2)) / r.width, ny = (cy - (r.top + r.height / 2)) / r.height;
      const near = Math.abs(nx) < 0.75 && Math.abs(ny) < 0.9;
      rx(near ? -ny * 5 : 0);
      ry(near ? nx * 7 : 0);
      if (glare) glare.style.setProperty('--gx', `${(50 - nx * 60).toFixed(1)}%`);
      if (mark) {
        const m = mark.getBoundingClientRect();
        mark.style.setProperty('--wx', `${(cx - m.left).toFixed(0)}px`);
        mark.style.setProperty('--wy', `${(cy - m.top).toFixed(0)}px`);
        mark.style.setProperty('--wr', near ? '130px' : '0px');
        mark.classList.toggle('is-lit', near);
      }
      if (sx && sy) { sx((cx - innerWidth / 2) * 0.2); sy((cy - innerHeight / 2) * 0.15); }
    };
    const onMove = (e: PointerEvent) => { cx = e.clientX; cy = e.clientY; if (!raf) raf = requestAnimationFrame(paint); };
    const onLeave = () => { rx(0); ry(0); mark?.style.setProperty('--wr', '0px'); mark?.classList.remove('is-lit'); };
    stage.addEventListener('pointermove', onMove, { passive: true });
    stage.addEventListener('pointerleave', onLeave);
    offs.push(() => { cancelAnimationFrame(raf); stage.removeEventListener('pointermove', onMove); stage.removeEventListener('pointerleave', onLeave); });
  }

  /* ---------- the theatre round the video: fetch and decode it while the page is idle, not when it scrolls in */
  const theatre = root.querySelector<HTMLImageElement>('[data-ev-theatre]');
  if (theatre) {
    const warm = () => { theatre.loading = 'eager'; theatre.decode?.().catch(() => {}); };
    const idle = (window as any).requestIdleCallback as ((cb: () => void, o?: { timeout: number }) => number) | undefined;
    const h = idle ? idle(warm, { timeout: 3000 }) : window.setTimeout(warm, 1500);
    offs.push(() => (idle ? (window as any).cancelIdleCallback?.(h) : clearTimeout(h)));
  }

  /* ---------- cue lights: standby → GO */
  root.querySelectorAll<HTMLElement>('[data-cue]').forEach((cue) => {
    const st = ScrollTrigger.create({
      trigger: cue, start: 'top 62%',
      onEnter: () => cue.classList.add('is-go'),
      onLeaveBack: () => cue.classList.remove('is-go'),
    });
    offs.push(() => st.kill());
  });

  return done;
}
