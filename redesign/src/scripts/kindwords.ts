/**
 * "Kind words" (Testimonials.astro): folded cards on a ledge, the words read large below.
 * - One card stands open; clicking another (or ←/→) closes it and opens that one, and its words come up below.
 * - The taper keeps time: it burns down while a card is open (longer words, longer burn), then the next card opens
 *   and a fresh candle is lit. Pointing at the section holds it; it rests out of view.
 * - Click the candle to blow it out (a wisp of smoke; the open card stays) or to light it again.
 * - On narrow screens the ledge scrolls sideways and follows the open card.
 */
import { gsap } from 'gsap';

export function initKindWords(root: HTMLElement): () => void {
  const slides = Array.from(root.querySelectorAll<HTMLElement>('[data-q]'));
  const cards = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-q-to]'));
  const shelf = root.querySelector<HTMLElement>('[data-q-shelf]')!;
  const cur = root.querySelector<HTMLElement>('[data-q-cur]');
  const wax = root.querySelector<HTMLElement>('[data-q-bar]')!;
  const candle = root.querySelector<HTMLButtonElement>('[data-q-candle]')!;
  const smoke = root.querySelector<HTMLElement>('[data-q-smoke]')!;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const offs: Array<() => void> = [];
  const on = (el: EventTarget, ev: string, fn: (e: any) => void) => { el.addEventListener(ev, fn); offs.push(() => el.removeEventListener(ev, fn)); };

  const timeFor = (k: number) => Math.min(15, Math.max(7, 5 + (Number(slides[k].dataset.len) || 120) / 55));
  let i = 0, out = false, inView = false, hover = false;
  const burn = (k: number) => gsap.fromTo(wax, { yPercent: 0 }, { yPercent: 72, duration: timeFor(k), ease: 'none', paused: true, onComplete: () => go(i + 1) });
  let tween = burn(0);
  const sync = () => { if (!out && inView && !hover && !still) tween.play(); else tween.pause(); };

  const follow = () => {   // keep the open card in view when the ledge scrolls sideways
    if (shelf.scrollWidth <= shelf.clientWidth + 2) return;
    const c = cards[i], left = c.offsetLeft - shelf.clientWidth / 2 + c.offsetWidth / 2;
    shelf.scrollTo({ left: Math.max(0, left), behavior: still ? 'auto' : 'smooth' });
  };
  function go(n: number) {
    slides[i].classList.remove('is-active'); slides[i].setAttribute('aria-hidden', 'true');
    cards[i]?.classList.remove('is-open'); cards[i]?.setAttribute('aria-pressed', 'false');
    i = (n + slides.length) % slides.length;
    slides[i].classList.add('is-active'); slides[i].removeAttribute('aria-hidden');
    cards[i]?.classList.add('is-open'); cards[i]?.setAttribute('aria-pressed', 'true');
    if (cur) cur.textContent = String(i + 1).padStart(2, '0');
    tween.kill(); tween = burn(i);   // a fresh candle
    sync(); follow();
  }
  on(root.querySelector('[data-q-prev]')!, 'click', () => go(i - 1));
  on(root.querySelector('[data-q-next]')!, 'click', () => go(i + 1));
  cards.forEach((b, k) => on(b, 'click', () => { if (k !== i) go(k); }));

  on(candle, 'click', () => {
    out = !out;
    candle.classList.toggle('is-out', out);
    candle.setAttribute('aria-pressed', String(out));
    candle.setAttribute('aria-label', out ? 'Light the candle again (the cards move on)' : 'Blow out the candle (stays on this card)');
    if (out && !still) { smoke.classList.remove('puff'); void smoke.offsetWidth; smoke.classList.add('puff'); }
    sync();
  });
  on(root, 'pointerenter', (e: PointerEvent) => { if (e.pointerType === 'mouse') { hover = true; sync(); } });
  on(root, 'pointerleave', () => { hover = false; sync(); });
  const io = new IntersectionObserver(([e]) => { inView = e.isIntersecting; sync(); }, { threshold: 0.3 });
  io.observe(root);

  return () => { io.disconnect(); tween.kill(); offs.forEach((f) => f()); };
}
