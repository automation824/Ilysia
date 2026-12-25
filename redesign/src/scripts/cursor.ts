/** Gold dot + trailing ring; grows on links and shows a label on [data-cursor-label] media. */
import { gsap } from 'gsap';

export function initCursor() {
  if (!matchMedia('(pointer: fine)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const el = document.querySelector<HTMLElement>('[data-cursor-root]');
  if (!el) return;
  document.documentElement.classList.add('has-cursor');
  const dot = el.querySelector('.cursor-dot')!;
  const ring = el.querySelector('.cursor-ring')!;
  const label = el.querySelector<HTMLElement>('.cursor-label')!;
  const dx = gsap.quickTo(dot, 'x', { duration: 0.08 });
  const dy = gsap.quickTo(dot, 'y', { duration: 0.08 });
  const rx = gsap.quickTo(ring, 'x', { duration: 0.45, ease: 'power3.out' });
  const ry = gsap.quickTo(ring, 'y', { duration: 0.45, ease: 'power3.out' });

  window.addEventListener('pointermove', (e) => {
    dx(e.clientX); dy(e.clientY); rx(e.clientX); ry(e.clientY);
    el.classList.remove('is-hidden');
  }, { passive: true });
  document.addEventListener('pointerleave', () => el.classList.add('is-hidden'));

  document.addEventListener('pointerover', (e) => {
    const t = e.target as HTMLElement;
    const lab = t.closest<HTMLElement>('[data-cursor-label]');
    const playing = lab?.classList.contains('is-playing');
    if (lab && !playing) {
      label.textContent = lab.dataset.cursorLabel || '';
      el.classList.add('is-label'); el.classList.remove('is-link');
      return;
    }
    el.classList.remove('is-label');
    el.classList.toggle('is-link', !!t.closest('a, button, [data-cursor], [role="slider"]'));
  });
}
