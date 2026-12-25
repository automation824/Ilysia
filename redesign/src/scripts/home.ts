/**
 * Homepage sections after the village tour:
 * - initDoors: the six curtained stages of the village theatre. Hover parts the curtains (CSS); a click is curtain
 *   up — the curtains fly open, the stage behind grows to fill the screen, then the page opens (ClientRouter
 *   navigate). On touch screens the stage in the middle of the swipeable street stands open.
 * - initHomeAlbum: the record slides out of the Blessed sleeve and turns as you scroll.
 */
import { gsap } from 'gsap';
import { navigate } from 'astro:transitions/client';

const html = document.documentElement;
const isReduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function initDoors(root: HTMLElement): () => void {
  const doors = Array.from(root.querySelectorAll<HTMLAnchorElement>('[data-door]'));
  const street = root.querySelector<HTMLElement>('[data-street]')!;
  const offs: Array<() => void> = [];
  let walking = false;

  const preload = (a: HTMLAnchorElement) => { if (!a.dataset.pre && a.dataset.full) { a.dataset.pre = '1'; new Image().src = a.dataset.full; } };

  function walkIn(a: HTMLAnchorElement) {
    walking = true;
    a.classList.add('is-open', 'is-in');
    const room = a.querySelector<HTMLElement>('.room')!;
    const r = room.getBoundingClientRect();
    const W = innerWidth, H = innerHeight;
    const ov = document.createElement('div');
    ov.setAttribute('aria-hidden', 'true');
    Object.assign(ov.style, { position: 'fixed', inset: '0', zIndex: '90', pointerEvents: 'none', background: '#1a1020', opacity: '0' });
    const im = document.createElement('img');
    im.src = a.dataset.full || room.querySelector('img')!.currentSrc;
    im.alt = '';
    Object.assign(im.style, { width: '100%', height: '100%', objectFit: 'cover', transform: 'scale(1.18)', filter: 'brightness(0.9)' });
    ov.append(im);
    const arch = `${(r.width / 2).toFixed(1)}px`;
    ov.style.clipPath = `inset(${r.top.toFixed(1)}px ${(W - r.right).toFixed(1)}px ${(H - r.bottom).toFixed(1)}px ${r.left.toFixed(1)}px round ${arch} ${arch} 0px 0px)`;
    document.body.append(ov);
    let gone = false;
    const go = () => { if (gone) return; gone = true; navigate(a.href); };   // once: a second navigate aborts the first
    gsap.timeline({ onComplete: go })
      .to(ov, { opacity: 1, duration: 0.25, ease: 'power1.out' }, 0.55)   // after the curtains have flown open
      .to(ov, { clipPath: 'inset(0px 0px 0px 0px round 0px 0px 0px 0px)', duration: 0.95, ease: 'power3.inOut' }, 0.6)
      .to(im, { scale: 1, filter: 'brightness(1)', duration: 1.1, ease: 'power2.out' }, 0.6);
    // never get stuck on the overlay
    setTimeout(() => { if (document.body.contains(ov)) go(); }, 2600);
  }

  doors.forEach((a) => {
    const onClick = (e: MouseEvent) => {
      if (walking || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (isReduced() || !html.classList.contains('js-motion')) return;   // plain navigation
      e.preventDefault();
      walkIn(a);
    };
    a.addEventListener('click', onClick);
    a.addEventListener('pointerenter', () => preload(a));
    a.addEventListener('focus', () => preload(a));
  });

  // touch: the stage in the middle of the street stands open
  if (matchMedia('(hover: none)').matches) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => (en.target as HTMLElement).classList.toggle('is-open', en.intersectionRatio > 0.75));
    }, { root: getComputedStyle(street).overflowX === 'auto' ? street : null, threshold: [0, 0.75, 1] });
    doors.forEach((a) => io.observe(a));
    offs.push(() => io.disconnect());
  }

  return () => offs.forEach((fn) => fn());
}

export function initHomeAlbum(root: HTMLElement): () => void {
  const slide = root.querySelector<HTMLElement>('[data-ha-slide]');
  const spin = root.querySelector<HTMLElement>('[data-ha-spin]');
  if (!slide || !spin || isReduced() || !html.classList.contains('js-motion')) return () => {};
  const lowGfx = html.classList.contains('low-gfx');
  const tl = gsap.timeline({ scrollTrigger: { trigger: root, start: 'top 80%', end: 'center 40%', scrub: lowGfx ? true : 0.7 } });
  // (x: 0 drops the CSS no-JS peek offset, which GSAP would otherwise keep on top of xPercent)
  tl.fromTo(slide, { x: 0, xPercent: 0 }, { x: 0, xPercent: 44, ease: 'power2.out' }, 0)
    .fromTo(spin, { rotation: -30 }, { rotation: 400, ease: 'none' }, 0);
  return () => { tl.scrollTrigger?.kill(); tl.kill(); };
}
