/**
 * About page, after the voice (pages/about.astro).
 * - Backstage: as each scene of her story reaches the middle of the screen, the dressing-room mirror shows
 *   its photograph, the card tucked into the frame names it, and the bulbs around the mirror light up one
 *   share further (all of them on the last scene). The other scenes rest a little dimmer.
 * (The marquee numbers are components/BulbNumber.astro, lit by ui.ts bulbNumbers().)
 * Without motion everything is simply lit; the mirror still follows the scenes.
 */
import { ScrollTrigger } from 'gsap/ScrollTrigger';

const pad = (n: number) => String(n).padStart(2, '0');

export function initBackstage(root: HTMLElement): () => void {
  const offs: Array<() => void> = [];
  const scenes = Array.from(root.querySelectorAll<HTMLElement>('[data-bs-scene]'));
  const photos = Array.from(root.querySelectorAll<HTMLElement>('[data-m-photo]'));
  const notes = Array.from(root.querySelectorAll<HTMLElement>('[data-m-note]'));
  const bulbs = Array.from(root.querySelectorAll<HTMLElement>('.bulb'));
  const nEl = root.querySelector<HTMLElement>('[data-bs-n]');
  const motion = document.documentElement.classList.contains('js-motion');

  let cur = -1;
  const set = (k: number) => {
    if (k === cur) return;
    cur = k;
    photos.forEach((p) => p.classList.toggle('is-on', Number(p.dataset.mPhoto) === k));
    notes.forEach((n, i) => n.classList.toggle('is-on', i === k));
    scenes.forEach((s, i) => s.classList.toggle('is-current', i === k));
    const lit = motion ? Math.round((bulbs.length * (k + 1)) / scenes.length) : bulbs.length;
    bulbs.forEach((b, i) => b.classList.toggle('is-lit', i < lit));
    if (nEl) nEl.textContent = pad(k + 1);
  };
  set(0);
  scenes.forEach((s, k) => {
    const st = ScrollTrigger.create({ trigger: s, start: 'top 62%', end: 'bottom 38%', onToggle: (self) => { if (self.isActive) set(k); } });
    offs.push(() => st.kill());
  });

  return () => offs.forEach((f) => f());
}
