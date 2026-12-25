/**
 * News index (pages/news/index.astro): her scrapbook seen from the outside.
 * - The book opens on arrival (the cover swings over to the left, as on the story pages). Coming back from a
 *   story, it is simply open.
 * - Pointing at (or focusing) a line of the contents shows that story's photograph on the right page.
 * - Opening a story from here marks the book as open, so the story page turns a page instead of opening
 *   the cover again (storybook.ts).
 * - The polaroids drop onto the table, year by year, as they come into view.
 * Reduced motion / no JS: the book is open, the polaroids are in place.
 */
import { gsap } from 'gsap';
import { openBook } from './storybook';

const html = document.documentElement;
const pad = (n: number) => String(n).padStart(2, '0');

function afterIntro(fn: () => void): () => void {
  let fired = false;
  const go = () => { if (!fired) { fired = true; fn(); } };
  document.addEventListener('ilysia:intro-done', go, { once: true });
  const t = setTimeout(go, 4500);
  return () => { clearTimeout(t); document.removeEventListener('ilysia:intro-done', go); };
}

export function initNewsBook(root: HTMLElement, fromStory: boolean): () => void {
  const offs: Array<() => void> = [];
  const on = (el: EventTarget, ev: string, fn: EventListener) => { el.addEventListener(ev, fn); offs.push(() => el.removeEventListener(ev, fn)); };
  const done = () => offs.forEach((f) => f());

  /* ---------- opening a story from here: the book is already open */
  document.querySelectorAll<HTMLAnchorElement>('[data-toc], [data-pol], [data-pv-go]').forEach((a) => on(a, 'click', () => openBook()));

  /* ---------- the contents and the right page */
  const rows = Array.from(root.querySelectorAll<HTMLAnchorElement>('[data-toc]'));
  const pics = Array.from(root.querySelectorAll<HTMLElement>('[data-pv]'));
  const noEl = root.querySelector<HTMLElement>('[data-pv-no]');
  const yEl = root.querySelector<HTMLElement>('[data-pv-y]');
  const go = root.querySelector<HTMLAnchorElement>('[data-pv-go]');
  const goNo = root.querySelector<HTMLElement>('[data-pv-go-no]');
  let shown = rows.length - 1;
  const show = (k: number) => {
    if (k === shown) return;
    shown = k;
    pics.forEach((p, i) => p.classList.toggle('is-on', i === k));
    rows.forEach((r, i) => r.classList.toggle('is-on', i === k));
    if (noEl) noEl.textContent = pad(k + 1);
    if (yEl) yEl.textContent = rows[k].dataset.y || '';
    if (go) go.href = rows[k].href;
    if (goNo) goNo.textContent = String(k + 1);
  };
  rows.forEach((r, k) => { on(r, 'pointerenter', () => show(k)); on(r, 'focus', () => show(k)); });

  const motion = html.classList.contains('js-motion');

  /* ---------- polaroids drop onto the table */
  if (motion) {
    document.querySelectorAll<HTMLElement>('[data-yr]').forEach((yr) => {
      const pols = yr.querySelectorAll('[data-pol]');
      const tw = gsap.from(pols, {
        y: -70, rotation: (i: number) => (i % 2 ? 14 : -12), opacity: 0, duration: 0.9, ease: 'back.out(1.5)', stagger: 0.1, clearProps: 'transform,opacity',
        scrollTrigger: { trigger: yr, start: 'top 82%', once: true },
      });
      offs.push(() => { tw.scrollTrigger?.kill(); tw.kill(); });
    });
  }

  /* ---------- the book opens */
  const book = root.querySelector<HTMLElement>('[data-book]');
  const L = root.querySelector<HTMLElement>('[data-half-left]');
  const tpl = root.querySelector<HTMLTemplateElement>('[data-tpl-cover]');
  if (!book || !L || !tpl) return done;
  if (!motion || fromStory) { book.classList.add('is-set'); return done; }

  const spread = matchMedia('(min-width: 900px)').matches;
  const face = (side: 'front' | 'back', content: HTMLElement) => {
    const f = document.createElement('div');
    f.className = `face ${side}`;
    f.append(content);
    return f;
  };
  const clone = (el: HTMLElement) => {
    const c = el.cloneNode(true) as HTMLElement;
    c.removeAttribute('data-half-left');
    c.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    c.querySelectorAll('[data-toc]').forEach((n) => { n.removeAttribute('data-toc'); n.setAttribute('tabindex', '-1'); });
    return c;
  };
  const leaf = document.createElement('div');
  leaf.className = spread ? 'leaf3d' : 'leaf3d whole';
  leaf.setAttribute('aria-hidden', 'true');
  const cover = tpl.content.firstElementChild!.cloneNode(true) as HTMLElement;
  const tl = gsap.timeline({ paused: true, defaults: { ease: 'power2.inOut' } });
  if (spread) {
    leaf.append(face('front', cover), face('back', clone(L)));
    gsap.set(leaf, { transformPerspective: 2600, transformOrigin: '0% 50%' });
    book.classList.add('is-closed');
    gsap.set(book, { xPercent: -25, willChange: 'transform' });
    tl.to(leaf, { rotateY: -180, duration: 1.5 }, 0).to(book, { xPercent: 0, duration: 1.5 }, 0);
  } else {
    // stacked (phones): the cover swings away and fades
    leaf.append(face('front', cover));
    gsap.set(leaf, { transformPerspective: 1500, transformOrigin: '0% 50%' });
    tl.to(leaf, { rotateY: -88, duration: 1.2 }, 0).to(leaf, { opacity: 0, duration: 0.4, ease: 'power1.in' }, 0.8);
  }
  book.append(leaf);
  book.classList.add('is-set');
  let alive = true;
  offs.push(afterIntro(() => {
    // after the page cross-fade (costly without a graphics card) has finished
    const fades = document.getAnimations().filter((x) => ((x.effect as KeyframeEffect | null)?.pseudoElement ?? '').startsWith('::view-transition'));
    Promise.race([Promise.all(fades.map((x) => x.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 1200))])
      .then(() => requestAnimationFrame(() => { if (alive) { book.dataset.turning = 'cover'; tl.play(); } }));
  }));
  tl.eventCallback('onComplete', () => {
    book.classList.remove('is-closed');
    gsap.set(book, { clearProps: 'transform,willChange' });
    leaf.remove();
    delete book.dataset.turning;
  });
  offs.push(() => { alive = false; tl.kill(); leaf.remove(); });
  return done;
}
