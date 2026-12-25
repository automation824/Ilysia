/**
 * Get the CD: the real CD case and the reservation card.
 * - the case is a sequence of photographs of a 3D model (tools: scratchpad case bench → public/cd/*.webp, data/cd.json):
 *   t00–t71 a full turn of the closed case (5° apart), o00–o29 it opening onto the disc, w00–w15 a ribbon being tied.
 *   Drag to turn it round, click or "Open the case" to open it, "Turn it over" for the track list; the pointer gives a
 *   little parallax (neighbouring frames) and, when it is open, moves a rainbow over the disc.
 *   Frames are decoded into ImageBitmaps as needed and drawn on one canvas; at most CAP are kept.
 * - the reservation card validates in place and posts to her CD JotForm; when it goes, the case closes and a ribbon is
 *   tied round it, with a "Reserved for …" tag.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { lenis } from './motion';
import { postJotForm } from './jotform';
import { quadMatrix } from './quad';
import CD from '../data/cd.json';

const html = document.documentElement;
const isReduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
type Seq = 't' | 'o' | 'w';
const NT = CD.n.t, NO = CD.n.o, NW = CD.n.w;
const CAP = 36;

function afterIntro(fn: () => void): () => void {
  let fired = false;
  const go = () => { if (!fired) { fired = true; fn(); } };
  if (isReduced() || !html.classList.contains('js-motion')) { go(); return () => {}; }
  document.addEventListener('ilysia:intro-done', go, { once: true });
  const t = setTimeout(go, 4500);
  return () => { clearTimeout(t); document.removeEventListener('ilysia:intro-done', go); };
}
const wrapT = (i: number) => ((i % NT) + NT) % NT;

export function initShop(root: HTMLElement): () => void {
  const stage = root.querySelector<HTMLElement>('[data-case-stage]')!;
  const view = root.querySelector<HTMLElement>('[data-cd-view]')!;
  const canvas = root.querySelector<HTMLCanvasElement>('[data-cd-canvas]')!;
  const shine = root.querySelector<HTMLElement>('[data-cd-shine]')!;
  const hint = root.querySelector<HTMLElement>('[data-cd-hint]');
  const openBtn = root.querySelector<HTMLButtonElement>('[data-case-open]')!;
  const turnBtn = root.querySelector<HTMLButtonElement>('[data-case-turn]')!;
  const tag = root.querySelector<HTMLElement>('[data-tag]')!;
  const tagName = root.querySelector<HTMLElement>('[data-tag-name]')!;
  const form = root.querySelector<HTMLFormElement>('[data-slip]')!;
  const status = form.querySelector<HTMLElement>('[data-status]')!;
  const done = root.querySelector<HTMLElement>('[data-done]')!;
  const field = (k: string) => form.querySelector<HTMLInputElement>(`[data-f="${k}"]`)!;
  const first = field('first'), last = field('last'), email = field('email'), phone = field('phone');
  const notes = form.querySelector<HTMLTextAreaElement>('textarea')!;
  const reduced = isReduced();
  const motion = !reduced && html.classList.contains('js-motion');
  const t0 = Date.now();
  const defaultNote = status.innerHTML;
  const anims: gsap.core.Animation[] = [];
  const offs: Array<() => void> = [];
  let busy = false;
  let alive = true;
  form.noValidate = true;
  const D = (s: number) => (motion ? s : 0);

  /* ------------------------------------------------ frames */
  canvas.width = CD.w; canvas.height = CD.h;
  const ctx = canvas.getContext('2d')!;
  const key = (s: Seq, i: number) => `${s}${String(i).padStart(2, '0')}`;
  const bmps = new Map<string, ImageBitmap>();
  const loading = new Set<string>();
  const lru: string[] = [];
  let wantedNow = '';
  const touch = (k: string) => { const j = lru.indexOf(k); if (j >= 0) lru.splice(j, 1); lru.push(k); };
  function want(k: string) {
    if (bmps.has(k)) { touch(k); return; }
    if (loading.has(k)) return;
    loading.add(k);
    fetch(`/cd/${k}.webp`).then((r) => r.blob()).then((b) => createImageBitmap(b)).then((bmp) => {
      loading.delete(k);
      if (!alive) { bmp.close(); return; }
      bmps.set(k, bmp); touch(k);
      while (lru.length > CAP) { const old = lru.find((x) => x !== wantedNow); if (!old) break; lru.splice(lru.indexOf(old), 1); bmps.get(old)?.close(); bmps.delete(old); }
      if (k === wantedNow) paint();
    }).catch(() => loading.delete(k));
  }
  const count = (s: Seq) => (s === 't' ? NT : s === 'o' ? NO : NW);
  /** the closest frame of this sequence that is ready (a turn or an opening never waits on a decode) */
  const nearest = (s: Seq, i: number): [string, ImageBitmap] | null => {
    for (let d = 1; d < 9; d++) for (const j of [i - d, i + d]) {
      const jj = s === 't' ? wrapT(j) : j;
      if (jj >= 0 && jj < count(s)) { const k = key(s, jj), b = bmps.get(k); if (b) return [k, b]; }
    }
    return null;
  };
  let drawn = '';
  const blit = (k: string, b: ImageBitmap) => {
    ctx.clearRect(0, 0, CD.w, CD.h); ctx.drawImage(b, 0, 0); drawn = k;
    if (!view.classList.contains('is-live')) view.classList.add('is-live');
  };
  const show = (s: Seq, fi: number) => {
    const n = count(s);
    const i = s === 't' ? wrapT(Math.round(fi)) : clamp(Math.round(fi), 0, n - 1);
    const k = key(s, i);
    wantedNow = k;
    for (let d = 1; d <= 3; d++) { const j = s === 't' ? wrapT(i + d * dir) : i + d * dir; if (j >= 0 && j < n) want(key(s, j)); }
    const b = bmps.get(k);
    if (b) { touch(k); if (k !== drawn) blit(k, b); return; }
    want(k);
    const near = nearest(s, i);
    if (near && near[0] !== drawn) blit(near[0], near[1]);
  };

  /* ------------------------------------------------ the case's state: one index per sequence */
  const P = { t: 0, o: 0, w: 0, hover: 0 };
  let dir = 1;
  let turned = false;
  const paint = () => {
    if (P.w > 0.001) show('w', P.w);
    else if (P.o > 0.001) show('o', P.o);
    else show('t', P.t + P.hover);
    const fullyOpen = P.o >= NO - 1.01 && P.w < 0.001;
    shine.classList.toggle('is-on', fullyOpen);
    tag.classList.toggle('is-on', P.w >= NW - 1.01);
  };
  const labels = () => {
    const open = P.o > 0.5;
    openBtn.textContent = open ? 'Close the case' : 'Open the case';
    openBtn.setAttribute('aria-pressed', String(open));
    turnBtn.textContent = turned ? 'Turn it back' : 'Turn it over';
    turnBtn.setAttribute('aria-pressed', String(turned));
    hint?.classList.toggle('is-off', open || P.w > 0);
  };
  let move: gsap.core.Timeline | null = null;
  const run = (build: (tl: gsap.core.Timeline) => void) => {
    move?.kill();
    const tl = gsap.timeline({ onUpdate: paint, onComplete: () => { paint(); labels(); } });
    build(tl);
    move = tl; anims.push(tl);
    labels();
    return tl;
  };
  /** turn the closed case to frame `to` (the short way, or forwards) */
  const turnTo = (tl: gsap.core.Timeline, to: number, forward = false) => {
    let from = P.t, d = to - wrapT(from);
    if (!forward) { if (d > NT / 2) d -= NT; if (d < -NT / 2) d += NT; } else if (d <= 0) d += NT;
    if (Math.abs(d) < 0.01) return;
    dir = d > 0 ? 1 : -1;
    const target = from + d;
    tl.to(P, { t: target, hover: 0, duration: D(Math.min(1.6, 0.35 + Math.abs(d) * 0.028)), ease: 'power2.inOut', onComplete: () => { P.t = wrapT(Math.round(P.t)); } });
  };
  const openCase = () => run((tl) => {
    if (P.w > 0) return;
    turned = false;
    turnTo(tl, 0);
    tl.add(() => { dir = 1; }).to(P, { o: NO - 1, duration: D(1.25), ease: 'power2.inOut' });
  });
  const closeCase = (tl?: gsap.core.Timeline) => {
    const go = (t: gsap.core.Timeline) => { if (P.o > 0) { dir = -1; t.to(P, { o: 0, duration: D(0.95 * (P.o / (NO - 1)) + 0.05), ease: 'power2.inOut' }); } };
    return tl ? go(tl) : run(go);
  };
  const turnOver = () => run((tl) => {
    if (P.w > 0) return;
    closeCase(tl);
    turned = !turned;
    turnTo(tl, turned ? NT / 2 : 0, true);
  });
  openBtn.addEventListener('click', () => { if (P.o > 0.5) closeCase(); else openCase(); });
  turnBtn.addEventListener('click', () => turnOver());

  /* ------------------------------------------------ drag to turn, click to open; parallax + rainbow with the pointer */
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  let drag: { x: number; t: number; moved: boolean; v: number; lx: number; lt: number } | null = null;
  const PX_PER_FRAME = 7;
  view.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || P.w > 0) return;
    drag = { x: e.clientX, t: P.t, moved: false, v: 0, lx: e.clientX, lt: performance.now() };
    view.setPointerCapture(e.pointerId);
  });
  view.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 5) return;
    if (!drag.moved) {
      drag.moved = true;
      move?.kill(); move = null;
      if (P.o > 0) { drag = null; closeCase(); return; }   // open: a drag closes it first
      view.classList.add('is-drag');
    }
    const now = performance.now();
    drag.v = (e.clientX - drag.lx) / Math.max(1, now - drag.lt); drag.lx = e.clientX; drag.lt = now;
    dir = dx > 0 ? 1 : -1;
    P.t = drag.t + dx / PX_PER_FRAME; P.hover = 0;   // a later frame turns the front to the right: follow the hand
    paint();
  });
  const endDrag = () => {
    if (!drag) return;
    const d = drag; drag = null;
    view.classList.remove('is-drag');
    if (!d.moved) { if (P.w === 0) (P.o > 0.5 ? closeCase() : openCase()); return; }
    // a little momentum, then settle on a frame; the button follows which side faces you
    const coast = clamp((d.v * 260) / PX_PER_FRAME, -18, 18);
    run((tl) => { tl.to(P, { t: Math.round(P.t + coast), duration: D(0.5 + Math.abs(coast) * 0.03), ease: 'power3.out', onComplete: () => { P.t = wrapT(Math.round(P.t)); const a = P.t; turned = a > NT / 4 && a < (NT * 3) / 4; } }); });
  };
  view.addEventListener('pointerup', endDrag);
  view.addEventListener('pointercancel', endDrag);

  if (motion && fine) {
    const qh = gsap.quickTo(P, 'hover', { duration: 0.7, ease: 'power3', onUpdate: () => { if (!move?.isActive() && !drag && P.o < 0.01 && P.w < 0.01) paint(); } });
    let raf = 0, last: PointerEvent | null = null;
    const apply = () => {
      raf = 0;
      if (!last) return;
      const r = stage.getBoundingClientRect();
      const nx = clamp((last.clientX - r.left) / r.width - 0.5, -0.7, 0.7);
      if (!drag && !move?.isActive()) qh(nx * 2.2);
      // the rainbow on the open disc turns toward the pointer
      if (shine.classList.contains('is-on')) {
        const s = shine.getBoundingClientRect();
        shine.style.setProperty('--ang', `${Math.round((Math.atan2(last.clientY - (s.top + s.height / 2), last.clientX - (s.left + s.width / 2)) * 180) / Math.PI)}deg`);
      }
    };
    const onMove = (e: PointerEvent) => { last = e; if (!raf) raf = requestAnimationFrame(apply); };
    root.addEventListener('pointermove', onMove);
    const onLeave = () => qh(0);
    stage.addEventListener('pointerleave', onLeave);
    offs.push(() => { root.removeEventListener('pointermove', onMove); stage.removeEventListener('pointerleave', onLeave); cancelAnimationFrame(raf); });
  }

  // the rainbow sits on the disc of the open frame (its square, mapped in perspective)
  const placeShine = () => {
    const k = canvas.clientWidth / CD.w || 1;
    shine.style.transform = quadMatrix(256, 256, CD.disc.map(([x, y]) => [x * k, y * k]));
  };
  placeShine();
  const ro = new ResizeObserver(placeShine); ro.observe(canvas);
  offs.push(() => ro.disconnect());
  tag.style.left = `${(CD.knot[0] / CD.w) * 100}%`;
  tag.style.top = `${(CD.knot[1] / CD.h) * 100}%`;

  /* ------------------------------------------------ arrive, then open onto the disc */
  want('t00');
  for (let j = 0; j < NO; j++) want(key('o', j));
  paint();
  if (motion) {
    gsap.set(view, { y: 40 });
    offs.push(afterIntro(() => {
      anims.push(gsap.to(view, { y: 0, duration: 1.3, ease: 'expo.out' }));
      const t = setTimeout(() => { if (P.o === 0 && P.w === 0 && !turned && !drag) openCase(); }, 900);
      offs.push(() => clearTimeout(t));
    }));
  } else {
    P.o = NO - 1; paint(); labels();
  }
  // the rest of the turn into the browser's cache while the page is idle, nearest first (decoded only when shown);
  // the ribbon frames once the card is in use
  const idle = (window as any).requestIdleCallback as ((cb: () => void, o?: { timeout: number }) => number) | undefined;
  const queue: string[] = [];
  for (let d = 1; d <= NT / 2; d++) { queue.push(key('t', d)); if (d < NT / 2) queue.push(key('t', NT - d)); }
  let qi = 0;
  const feed = () => { if (!alive) return; for (let n = 0; n < 3 && qi < queue.length; n++) fetch(`/cd/${queue[qi++]}.webp`).catch(() => {}); if (qi < queue.length) idleNext(); };
  const idleNext = () => { const h = idle ? idle(feed, { timeout: 1500 }) : window.setTimeout(feed, 300); offs.push(() => (idle ? (window as any).cancelIdleCallback?.(h) : clearTimeout(h))); };
  window.setTimeout(idleNext, 2500);
  let wFetched = false;
  form.addEventListener('focusin', () => { if (wFetched) return; wFetched = true; for (let j = 0; j < NW; j++) fetch(`/cd/${key('w', j)}.webp`).catch(() => {}); });

  /* ------------------------------------------------ ribbon + tag */
  const wrap = async () => {
    tagName.textContent = `${first.value.trim()} ${last.value.trim()}`.trim();
    for (let j = 0; j < NW; j++) want(key('w', j));
    const tl = run((t) => {
      closeCase(t);
      turned = false;
      turnTo(t, 0);
      t.add(() => { dir = 1; }).to(P, { w: NW - 1, duration: D(1.9), ease: 'none' }, '>+0.15');
    });
    await new Promise<void>((res) => tl.eventCallback('onComplete', () => { paint(); labels(); res(); }));
  };
  const unwrap = () => run((tl) => { dir = -1; tl.to(P, { w: 0, duration: D(0.9), ease: 'power2.in' }); });

  /* ------------------------------------------------ the reservation card */
  const setStatus = (msg: string | null, error = false) => {
    status.classList.toggle('is-error', error);
    if (msg === null) status.innerHTML = defaultNote; else status.textContent = msg;
  };
  form.addEventListener('input', (e) => {
    const f = (e.target as HTMLElement).closest('.fld');
    f?.classList.remove('is-missing'); (e.target as HTMLElement).removeAttribute('aria-invalid');
  });
  phone.addEventListener('blur', () => {
    const d = phone.value.replace(/\D/g, '');
    if (d.length === 10) phone.value = `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  });

  function validate() {
    const missing: string[] = [];
    let firstBad: HTMLElement | null = null;
    const bad = (el: HTMLInputElement, what: string) => {
      el.closest('.fld')!.classList.add('is-missing'); el.setAttribute('aria-invalid', 'true');
      firstBad ??= el; if (!missing.includes(what)) missing.push(what);
    };
    if (!first.value.trim()) bad(first, 'your name');
    if (!last.value.trim()) bad(last, 'your name');
    if (!email.value.trim()) bad(email, 'an email address');
    else if (!email.checkValidity()) bad(email, 'a valid email address');
    if (phone.value.replace(/\D/g, '').length < 7) bad(phone, 'a phone number');
    if (!missing.length) return true;
    const list = missing.length < 2 ? missing[0] : `${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}`;
    setStatus(`Almost there: please add ${list}.`, true);
    (firstBad as HTMLElement | null)?.focus();
    return false;
  }

  const mailto = () => {
    const name = `${first.value.trim()} ${last.value.trim()}`.trim();
    const body = ['Hello Ilysia,', '', 'I would like to reserve a CD copy of Blessed.', '', `Name: ${name}`, `Email: ${email.value.trim()}`, `Phone: ${phone.value.trim()}`, notes.value.trim() ? `Notes: ${notes.value.trim()}` : '', '', 'Thank you!'].filter((l, i, a) => l !== '' || a[i - 1] !== '');
    const to = form.dataset.email || '';
    return `mailto:${to}?subject=${encodeURIComponent(`CD reservation: ${name}`)}&body=${encodeURIComponent(body.join('\n'))}`;
  };

  const caseIntoView = () => {
    const r = stage.getBoundingClientRect();
    if (r.top > -r.height * 0.3 && r.bottom < innerHeight + r.height * 0.3) return;
    const y = scrollY + r.top - 100;
    if (lenis) lenis.scrollTo(y, { duration: 1 }); else window.scrollTo({ top: y, behavior: motion ? 'smooth' : 'auto' });
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy || !validate()) return;
    busy = true;
    form.classList.add('is-busy');
    setStatus('Reserving your copy…');
    const sending = postJotForm(form, t0);
    caseIntoView();
    const tied = wrap();
    const ok = await sending;
    await tied;
    busy = false;
    form.classList.remove('is-busy');
    if (ok) {
      done.querySelector('[data-done-name]')!.textContent = first.value.trim() ? `, ${first.value.trim()}` : '';
      done.querySelector('[data-done-email]')!.textContent = email.value.trim();
      form.hidden = true;
      done.hidden = false;
      setStatus(null);
      if (motion) anims.push(gsap.from(done, { y: 40, opacity: 0, duration: 0.9, ease: 'expo.out', clearProps: 'transform,opacity' }));
      done.focus({ preventScroll: true });
      ScrollTrigger.refresh();
    } else {
      unwrap().eventCallback('onComplete', () => { paint(); labels(); openCase(); });
      status.classList.add('is-error');
      status.textContent = 'Your reservation couldn’t be sent just now. Please try again in a moment, or ';
      const a = document.createElement('a'); a.className = 'link-underline'; a.href = mailto(); a.textContent = 'send it by email instead';
      status.append(a, '.');
    }
  });

  root.querySelector('[data-again]')!.addEventListener('click', () => {
    notes.value = '';
    done.hidden = true;
    form.hidden = false;
    unwrap().eventCallback('onComplete', () => { paint(); labels(); openCase(); });
    ScrollTrigger.refresh();
    first.focus({ preventScroll: true });
  });

  return () => {
    alive = false;
    anims.forEach((a) => a.kill());
    offs.forEach((fn) => fn());
    bmps.forEach((b) => b.close());
    bmps.clear();
  };
}

function clamp(v: number, a: number, b: number) { return Math.min(b, Math.max(a, v)); }
