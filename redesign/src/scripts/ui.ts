/** Page-level behaviours, (re)bound on every page load: menu, video, YouTube facades,
 *  JotForm sizing, gallery filters + lightbox, testimonial slider, hero embers. */
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { gsap } from 'gsap';
import { navigate } from 'astro:transitions/client';
import { lenis } from './motion';
import { initEmbers } from './embers';
import { initPetals } from './petals';
import { initScene } from './scene';
import { initFly, initViewSwitch } from './galleryfly';
import { initVoice, initStory } from './voice';
import { initStage, initSign, initTickets, initBill, initGhost } from './stage';
import { initLetter } from './letter';
import { initTurntable, initStagePlot } from './turntable';
import { initDoors, initHomeAlbum } from './home';
import { initTV, initLine } from './promo';
import { initChanukah } from './chanukah';
import { initKindWords } from './kindwords';
import { initShop } from './buy';
import { initPrivacy } from './privacy';
import { initNotFound } from './notfound';
import { initStorybook, forgetStory, storyWasShown } from './storybook';
import { initNewsBook } from './newsbook';
import { initLightTable } from './lighttable';
import { initBackstage } from './backstage';
import { initEvening } from './evening';
import { initProjector } from './projector';
import { initHeader, initFooter } from './chrome';

const html = document.documentElement;
let cleanups: Array<() => void> = [];
const pauseMusic = () => document.querySelector<HTMLAudioElement>('[data-audio]')?.pause();

/* ------------------------------------------------------------------ mobile menu */
function menu() {
  const btn = document.querySelector<HTMLButtonElement>('[data-menu-toggle]');
  const panel = document.querySelector<HTMLElement>('[data-menu]');
  if (!btn || !panel) return;
  const set = (open: boolean) => {
    btn.setAttribute('aria-expanded', String(open));
    btn.querySelector('.menu-label')!.textContent = open ? 'Close' : 'Menu';
    panel.classList.toggle('is-open', open);
    panel.inert = !open;
    html.classList.toggle('menu-open', open);
    open ? lenis?.stop() : lenis?.start();
  };
  btn.addEventListener('click', () => set(btn.getAttribute('aria-expanded') !== 'true'));
  panel.querySelectorAll('[data-menu-link]').forEach((a) => a.addEventListener('click', () => set(false)));
  // the pocket theatre: curtain up — the stage's curtains fly open, its photo grows to fill the screen, the page opens
  panel.querySelectorAll<HTMLAnchorElement>('[data-menu-door]').forEach((door) => door.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || door.getAttribute('aria-current') === 'page') { set(false); return; }
    e.preventDefault();
    door.classList.add('is-in');
    const r = door.querySelector<HTMLElement>('.m-stage')!.getBoundingClientRect();
    const W = innerWidth, H = innerHeight, arch = `${(r.width / 2).toFixed(1)}px`;
    const ov = document.createElement('div');
    ov.setAttribute('aria-hidden', 'true');
    Object.assign(ov.style, { position: 'fixed', inset: '0', zIndex: '990', pointerEvents: 'none', background: '#1a1020' });
    const im = new Image(); im.alt = ''; im.src = door.dataset.full || door.querySelector('img')!.currentSrc;
    Object.assign(im.style, { width: '100%', height: '100%', objectFit: 'cover', transform: 'scale(1.12)', transition: 'transform 0.9s cubic-bezier(0.65, 0, 0.25, 1)' });
    ov.append(im);
    ov.style.clipPath = `inset(${r.top.toFixed(1)}px ${(W - r.right).toFixed(1)}px ${(H - r.bottom).toFixed(1)}px ${r.left.toFixed(1)}px round ${arch} ${arch} 0px 0px)`;
    ov.style.transition = 'clip-path 0.85s cubic-bezier(0.65, 0, 0.25, 1)';
    let gone = false;
    const go = () => { if (gone) return; gone = true; set(false); navigate(door.href); };
    setTimeout(() => {
      document.body.append(ov);
      requestAnimationFrame(() => requestAnimationFrame(() => { ov.style.clipPath = 'inset(0px 0px 0px 0px round 0px)'; im.style.transform = 'scale(1)'; }));
      ov.addEventListener('transitionend', go, { once: true });
      setTimeout(go, 1300);
      document.addEventListener('astro:after-swap', () => { ov.style.transition = 'opacity 0.6s'; ov.style.opacity = '0'; setTimeout(() => ov.remove(), 650); }, { once: true });
    }, 380);
  }));
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && panel.classList.contains('is-open')) set(false); };
  document.addEventListener('keydown', onKey);
  cleanups.push(() => document.removeEventListener('keydown', onKey));
}

/* ------------------------------------------------------------------ YouTube: thumbnail first, player on click */
const PLAY_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';
function youtube() {
  document.querySelectorAll<HTMLElement>('.yt[data-youtube]:not([data-ready])').forEach((el) => {
    el.dataset.ready = '1';
    const id = el.dataset.youtube!;
    const title = el.dataset.title || 'Video';
    if (!el.hasAttribute('data-cursor-label')) el.dataset.cursorLabel = 'Play';
    // preview pictures are served from this site (public/media/yt/<id>.webp), so nothing reaches YouTube until
    // the visitor presses play; without one, the frame keeps its plain poster (see the privacy page)
    const img = new Image();
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.src = el.dataset.poster || `/media/yt/${id}.webp`;
    img.addEventListener('error', () => img.remove(), { once: true });
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'yt-play';
    btn.setAttribute('aria-label', `Play video: ${title}`);
    btn.innerHTML = PLAY_SVG;
    el.replaceChildren(img, btn);
    if (el.dataset.label) {
      const lab = document.createElement('span');
      lab.className = 'yt-label';
      lab.textContent = el.dataset.label;
      el.append(lab);
    }
    el.addEventListener('click', () => {
      pauseMusic();
      const f = document.createElement('iframe');
      f.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
      f.title = title;
      f.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
      f.allowFullscreen = true;
      el.replaceChildren(f);
      el.removeAttribute('data-cursor-label');
    }, { once: true });
  });
}

/* ------------------------------------------------------------------ JotForm iframes follow the form's height */
window.addEventListener('message', (e) => {
  if (typeof e.data !== 'string' || !e.origin.includes('jotform')) return;
  const [cmd, value, id] = e.data.split(':');
  if (cmd !== 'setHeight' || !id) return;
  const frame = document.getElementById(`JotFormIFrame-${id}`) as HTMLIFrameElement | null;
  const h = parseInt(value, 10);
  if (frame && h > 200) { frame.style.height = `${h}px`; ScrollTrigger.refresh(); }
});

/* ------------------------------------------------------------------ gallery: filters (the photo viewer: projector.ts) */
function gallery() {
  const grid = document.querySelector<HTMLElement>('[data-gallery]');
  if (!grid) return;
  const tiles = Array.from(grid.querySelectorAll<HTMLAnchorElement>('.tile'));
  const chips = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-filter]'));
  let filter = 'all';

  chips.forEach((chip) => chip.addEventListener('click', () => {
    filter = chip.dataset.filter!;
    chips.forEach((c) => { const on = c === chip; c.classList.toggle('is-active', on); c.setAttribute('aria-pressed', String(on)); });
    const shown = tiles.filter((t) => filter === 'all' || t.dataset.group === filter);
    tiles.forEach((t) => t.classList.toggle('is-hidden', !shown.includes(t)));
    gsap.fromTo(shown.slice(0, 16), { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.9, ease: 'expo.out', stagger: 0.04, overwrite: true });
    gsap.set(shown.slice(16), { opacity: 1, y: 0 });
    ScrollTrigger.refresh();
  }));

  const dlg = document.querySelector<HTMLDialogElement>('[data-lightbox]');
  if (dlg) cleanups.push(initProjector(dlg, tiles, (t) => !t.classList.contains('is-hidden')));
}

/* ------------------------------------------------------------------ photo viewer (homepage room: WebGL tour + wall fallback) */
function viewer() {
  const dlg = document.querySelector<HTMLDialogElement>('[data-viewer]');
  if (!dlg) return;
  const frames = JSON.parse(dlg.dataset.frames || '[]') as { full: string; caption: string; w: number; h: number }[];
  const im = dlg.querySelector<HTMLImageElement>('[data-viewer-img]')!;
  const cap = dlg.querySelector<HTMLElement>('[data-viewer-cap]')!;
  const count = dlg.querySelector<HTMLElement>('[data-viewer-count]')!;
  let i = 0;
  const show = (n: number) => {
    i = (n + frames.length) % frames.length;
    const f = frames[i];
    im.src = f.full; im.alt = f.caption; im.width = f.w; im.height = f.h;
    cap.textContent = f.caption; count.textContent = `${i + 1} / ${frames.length}`;
    new Image().src = frames[(i + 1) % frames.length].full;
  };
  const open = (n: number) => { show(n); lenis?.stop(); if (!dlg.open) dlg.showModal(); };
  const onView = (e: Event) => open((e as CustomEvent<number>).detail ?? 0);
  document.addEventListener('ilysia:view', onView);
  document.querySelectorAll<HTMLElement>('[data-view-index]').forEach((b) => b.addEventListener('click', () => open(+b.dataset.viewIndex!)));
  dlg.querySelector('[data-viewer-prev]')!.addEventListener('click', () => show(i - 1));
  dlg.querySelector('[data-viewer-next]')!.addEventListener('click', () => show(i + 1));
  dlg.querySelector('[data-viewer-close]')!.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => lenis?.start());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  const onKey = (e: KeyboardEvent) => { if (!dlg.open) return; if (e.key === 'ArrowRight') show(i + 1); if (e.key === 'ArrowLeft') show(i - 1); };
  document.addEventListener('keydown', onKey);
  cleanups.push(() => { document.removeEventListener('ilysia:view', onView); document.removeEventListener('keydown', onKey); });
}

/* ------------------------------------------------------------------ numbers in lights (components/BulbNumber.astro) */
function bulbNumbers() {
  const els = Array.from(document.querySelectorAll<HTMLElement>('[data-bn]'));
  if (!els.length) return;
  if (!html.classList.contains('js-motion')) { els.forEach((e) => e.classList.add('is-lit')); return; }
  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add('is-lit'); io.unobserve(e.target); }
  }), { threshold: 0.6 });
  els.forEach((e) => io.observe(e));
  cleanups.push(() => io.disconnect());
}

/* ------------------------------------------------------------------ header colour follows the section under it */
function headerTone() {
  const h = document.querySelector<HTMLElement>('[data-header]');
  if (!h) return;
  let queued = false;
  const update = () => {
    queued = false;
    const under = document.elementsFromPoint(innerWidth / 2, 44).find((el) => !h.contains(el) && !el.closest('[data-menu], .cursor, .grain'));
    h.classList.toggle('night', !!under?.closest('.night'));
  };
  const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  update();
  window.addEventListener('scroll', onScroll, { passive: true });
  cleanups.push(() => window.removeEventListener('scroll', onScroll));
}

/* ------------------------------------------------------------------ lifecycle */
export function initUI() {
  document.addEventListener('astro:page-load', () => {
    menu();
    youtube();
    gallery();
    viewer();
    headerTone();
    bulbNumbers();
    cleanups.push(initHeader(), initFooter());
    const voice = document.querySelector<HTMLElement>('[data-voice]');
    if (voice) cleanups.push(initVoice(voice));
    if (document.querySelector('[data-words], [data-odo]')) cleanups.push(initStory(document));
    const fly = document.querySelector<HTMLElement>('[data-fly]');
    if (fly) { cleanups.push(initFly(fly)); cleanups.push(initViewSwitch()); }
    const stage = document.querySelector<HTMLElement>('[data-stage]');
    if (stage) cleanups.push(initStage(stage));
    const sign = document.querySelector<HTMLElement>('[data-sign-root]');
    if (sign) cleanups.push(initSign(sign));
    const tix = document.querySelector<HTMLElement>('[data-tix]');
    if (tix || document.querySelector('[data-ticket]')) cleanups.push(initTickets(tix ?? document.body));
    const bill = document.querySelector<HTMLElement>('[data-bill]');
    if (bill) cleanups.push(initBill(bill));
    const ghost = document.querySelector<HTMLElement>('[data-ghost]');
    if (ghost) cleanups.push(initGhost(ghost));
    const pvRoot = document.querySelector<HTMLElement>('[data-pv-map-root]');
    if (pvRoot) cleanups.push(initPrivacy(document.querySelector('main') ?? pvRoot));
    const story = document.querySelector<HTMLElement>('[data-story]');
    const fromStory = storyWasShown();
    if (story) cleanups.push(initStorybook(story)); else forgetStory();
    const newsBook = document.querySelector<HTMLElement>('[data-newsbook]');
    if (newsBook) cleanups.push(initNewsBook(newsBook, fromStory));
    const evening = document.querySelector<HTMLElement>('[data-evening]');
    if (evening) cleanups.push(initEvening(evening));
    const backstage = document.querySelector<HTMLElement>('[data-backstage]');
    if (backstage) cleanups.push(initBackstage(backstage));
    const lightTable = document.querySelector<HTMLElement>('[data-lt]');
    if (lightTable) cleanups.push(initLightTable(lightTable));
    const nf = document.querySelector<HTMLElement>('[data-nf]');
    if (nf) cleanups.push(initNotFound(nf));
    const shop = document.querySelector<HTMLElement>('[data-shop]');
    if (shop) cleanups.push(initShop(shop));
    const village = document.querySelector<HTMLElement>('[data-village]');
    if (village) cleanups.push(initDoors(village));
    const kind = document.querySelector<HTMLElement>('[data-quotes]');
    if (kind) cleanups.push(initKindWords(kind));
    const chanukah = document.querySelector<HTMLElement>('[data-chanukah]');
    if (chanukah) cleanups.push(initChanukah(chanukah));
    const promo = document.querySelector<HTMLElement>('[data-promo-root]');
    if (promo) cleanups.push(initTV(promo));
    const latest = document.querySelector<HTMLElement>('.latest');
    if (latest?.querySelector('[data-line]')) cleanups.push(initLine(latest));
    const homeAlbum = document.querySelector<HTMLElement>('[data-home-album]');
    if (homeAlbum) cleanups.push(initHomeAlbum(homeAlbum));
    const deckRoot = document.querySelector<HTMLElement>('[data-deck-root]');
    if (deckRoot) cleanups.push(initTurntable(deckRoot));
    const plotRoot = document.querySelector<HTMLElement>('[data-plot-root]');
    if (plotRoot) cleanups.push(initStagePlot(plotRoot));
    const desk = document.querySelector<HTMLElement>('[data-desk]');
    if (desk) cleanups.push(initLetter(desk));
    const scene = document.querySelector<HTMLElement>('[data-scene]');
    if (scene) cleanups.push(initScene(scene));
    const lowGfx = html.classList.contains('low-gfx');
    document.querySelectorAll<HTMLCanvasElement>('[data-petals]').forEach((c) => { if (!c.closest('[data-scene]')) cleanups.push(initPetals(c, { count: lowGfx ? 10 : 28 })); });
    document.querySelectorAll<HTMLCanvasElement>('[data-embers]').forEach((c) => cleanups.push(initEmbers(c, null)));
  });
  document.addEventListener('astro:before-swap', () => {
    cleanups.forEach((fn) => fn());
    cleanups = [];
    html.classList.remove('menu-open');
  });
}
