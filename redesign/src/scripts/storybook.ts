/**
 * A news story as a page of her scrapbook (pages/news/[slug].astro).
 * - Arriving from elsewhere on the site, the book opens: its cover swings over to the left and the photo
 *   page lands where it lay. Arriving from another story, a page turns: forwards (right to left) to a newer
 *   story, backwards to an older one. The turning leaf is built from clones of the pages (plus templates for
 *   the cover and a blank page) and removed when it lands. Phones (pages stacked) get a single swing.
 * - "On this page" links scroll smoothly; each programme card slides up out of its pocket when reached.
 * Reduced motion / no JS: the book is simply open.
 */
import { gsap } from 'gsap';
import { lenis } from './motion';

const html = document.documentElement;
let lastNo: number | null = null;   // page number of the story shown just before (null: came from elsewhere)

/** called on every page that is not a story, so the next story opens its cover */
export function forgetStory() { lastNo = null; }
/** whether a story was the page shown just before (read before forgetStory() on other pages) */
export function storyWasShown() { return lastNo !== null; }
/** the book is open already (the News contents): the next story turns a page rather than opening the cover */
export function openBook() { lastNo = 0; }

function afterIntro(fn: () => void): () => void {
  let fired = false;
  const go = () => { if (!fired) { fired = true; fn(); } };
  document.addEventListener('ilysia:intro-done', go, { once: true });
  const t = setTimeout(go, 4500);
  return () => { clearTimeout(t); document.removeEventListener('ilysia:intro-done', go); };
}

export function initStorybook(root: HTMLElement): () => void {
  const offs: Array<() => void> = [];
  const no = Number(root.dataset.no);
  const from = lastNo;
  lastNo = no;

  /* ---------- in-page links */
  root.querySelectorAll<HTMLAnchorElement>('a[data-jump]').forEach((a) => {
    const onClick = (e: MouseEvent) => {
      const t = document.querySelector<HTMLElement>(a.getAttribute('href') || '');
      if (!t) return;
      e.preventDefault();
      if (lenis) lenis.scrollTo(t, { offset: -90 });
      else t.scrollIntoView({ behavior: html.classList.contains('js-motion') ? 'smooth' : 'auto', block: 'start' });
    };
    a.addEventListener('click', onClick);
    offs.push(() => a.removeEventListener('click', onClick));
  });

  const book = root.querySelector<HTMLElement>('[data-book]');
  const L = root.querySelector<HTMLElement>('[data-half-left]');
  const R = root.querySelector<HTMLElement>('[data-half-right]');
  const done = () => offs.forEach((f) => f());
  if (!book || !L || !R) return done;
  if (!html.classList.contains('js-motion')) { book.classList.add('is-set'); return done; }

  /* ---------- programme cards slide out of their pockets */
  root.querySelectorAll<HTMLElement>('[data-programme]').forEach((sec) => {
    const card = sec.querySelector('.prog-card');
    if (!card) return;
    const tl = gsap.timeline({ scrollTrigger: { trigger: sec, start: 'top 86%', once: true } })
      .fromTo(card, { yPercent: 38 }, { yPercent: 0, duration: 1.4, ease: 'power3.out' })
      .from(sec.querySelectorAll('.prog-gt, .row'), { opacity: 0, y: 10, duration: 0.5, stagger: 0.022, ease: 'power2.out' }, 0.35);
    offs.push(() => { tl.scrollTrigger?.kill(); tl.kill(); });
  });

  /* ---------- the book opens, or a page turns */
  const mode = from === null ? 'cover' : from < no ? 'next' : from > no ? 'back' : 'none';
  if (mode === 'none') { book.classList.add('is-set'); return done; }
  const spread = matchMedia('(min-width: 900px)').matches;

  const tpl = (sel: string) => root.querySelector<HTMLTemplateElement>(sel)!.content.firstElementChild!.cloneNode(true) as HTMLElement;
  const clone = (el: HTMLElement) => {
    const c = el.cloneNode(true) as HTMLElement;
    c.removeAttribute('data-half-left');
    c.removeAttribute('data-half-right');
    c.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    c.querySelectorAll('a, button').forEach((n) => n.setAttribute('tabindex', '-1'));
    c.querySelectorAll('h1').forEach((h) => {   // the page keeps one real h1
      const d = document.createElement('div');
      for (const at of Array.from(h.attributes)) d.setAttribute(at.name, at.value);
      d.innerHTML = h.innerHTML;
      h.replaceWith(d);
    });
    return c;
  };
  const face = (side: 'front' | 'back', content: HTMLElement | null) => {
    const f = document.createElement('div');
    f.className = `face ${side}`;
    if (content) f.append(content);
    const s = document.createElement('span');
    s.className = 'shade';
    f.append(s);
    return f;
  };
  const leaf = document.createElement('div');
  leaf.className = 'leaf3d';
  leaf.setAttribute('aria-hidden', 'true');
  const tl = gsap.timeline({ paused: true, defaults: { ease: 'power2.inOut' } });
  let hidden: HTMLElement | null = null;

  if (spread) {
    let front: HTMLElement, back: HTMLElement;
    if (mode === 'back') {
      const blank = tpl('[data-tpl-blank]');
      blank.classList.replace('right', 'left');
      front = clone(R); back = blank; hidden = R;
    } else {
      front = mode === 'cover' ? tpl('[data-tpl-cover]') : tpl('[data-tpl-blank]');
      back = clone(L); hidden = L;
    }
    const ff = face('front', front), fb = face('back', back);
    leaf.append(ff, fb);
    const dur = mode === 'cover' ? 1.55 : 1.15;
    const [a, b] = mode === 'back' ? [-180, 0] : [0, -180];
    gsap.set(leaf, { transformPerspective: 2600, transformOrigin: '0% 50%', rotateY: a });
    tl.to(leaf, { rotateY: b, duration: dur }, 0);
    // the lifting side darkens towards the edge-on moment, the landing side lightens after it
    const [s1, s2] = mode === 'back' ? [fb, ff] : [ff, fb];
    tl.fromTo(s1.querySelector('.shade'), { opacity: 0 }, { opacity: 0.55, duration: dur / 2, ease: 'power1.in' }, 0)
      .fromTo(s2.querySelector('.shade'), { opacity: 0.55 }, { opacity: 0, duration: dur / 2, ease: 'power1.out' }, dur / 2);
    if (mode === 'cover') {
      book.classList.add('is-closed');
      gsap.set(book, { xPercent: -25, willChange: 'transform' });
      tl.to(book, { xPercent: 0, duration: dur }, 0);
      hidden = null;   // .is-closed hides the left half
    }
  } else {
    // stacked pages: one leaf over the whole book swings away and fades
    leaf.classList.add('whole');
    leaf.append(face('front', mode === 'cover' ? tpl('[data-tpl-cover]') : tpl('[data-tpl-blank]')));
    const origin = mode === 'back' ? '100% 50%' : '0% 50%';
    gsap.set(leaf, { transformPerspective: 1500, transformOrigin: origin });
    tl.to(leaf, { rotateY: mode === 'back' ? 88 : -88, duration: mode === 'cover' ? 1.2 : 0.9 }, 0)
      .to(leaf, { opacity: 0, duration: 0.4, ease: 'power1.in' }, mode === 'cover' ? 0.8 : 0.5);
  }

  hidden?.classList.add('is-hidden');
  book.append(leaf);
  book.classList.add('is-set');
  tl.eventCallback('onComplete', () => {
    hidden?.classList.remove('is-hidden');
    book.classList.remove('is-closed');
    gsap.set(book, { clearProps: 'transform,willChange' });
    leaf.remove();
    delete book.dataset.turning;
  });
  // start once the page cross-fade has finished and the photo is decoded: on a machine without a graphics
  // card the fade and a first decode, run during the turn, cost most of its frames
  let alive = true;
  const ready = () => {
    const fades = document.getAnimations().filter((x) => ((x.effect as KeyframeEffect | null)?.pseudoElement ?? '').startsWith('::view-transition'));
    const photo = L.querySelector('img');
    return Promise.race([
      Promise.all([...fades.map((x) => x.finished.catch(() => {})), photo?.decode().catch(() => {})]),
      new Promise((r) => setTimeout(r, 1200)),
    ]);
  };
  offs.push(afterIntro(() => {
    ready().then(() => requestAnimationFrame(() => { if (alive) { book.dataset.turning = mode; tl.play(); } }));
  }));
  offs.push(() => { alive = false; });
  offs.push(() => { tl.kill(); leaf.remove(); });
  return done;
}
