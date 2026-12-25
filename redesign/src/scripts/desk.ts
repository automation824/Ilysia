/**
 * Contact page — the writing desk around the letter (images of 3D renders, placed by contact.astro).
 * - the fountain pen: rests by the inkwell; when you write in the letter it lifts, flies to the caret and follows
 *   your words, traces the ink loop round a topic you circle, signs your name; when you stop, it dips in the
 *   inkwell and lies down again (desktop widths with motion only)
 * - the votive: click to blow it out (a wisp of smoke) or light it again
 * - the seal stamp: flies up to the envelope and presses the wax seal while the letter is sealed (stampPress)
 */
import { gsap } from 'gsap';
import D from '../data/desk.json';

type Pt = { x: number; y: number };
type TextField = HTMLInputElement | HTMLTextAreaElement;
export interface Desk {
  /** put the pen down at once (before the letter is folded) */
  rest(): void;
  /** add the stamp's flight to the sealing timeline; returns false when there is no stamp on this desk */
  stampPress(tl: gsap.core.Timeline, at: number, seal: HTMLElement): boolean;
  destroy(): void;
}

const html = document.documentElement;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function initDesk(root: HTMLElement, form: HTMLFormElement, motion: boolean): Desk {
  const table = root.querySelector<HTMLElement>('[data-table]')!;
  const still = root.querySelector<HTMLElement>('[data-still]')!;
  const penEl = root.querySelector<HTMLElement>('[data-pen]')!;
  const body = penEl.querySelector<HTMLElement>('[data-pen-body]')!;
  const sh = penEl.querySelector<HTMLElement>('[data-pen-sh]')!;
  const rests = penEl.querySelectorAll<HTMLElement>('.p-rest');
  const writes = penEl.querySelectorAll<HTMLElement>('.p-write');
  const inkEl = root.querySelector<HTMLElement>('[data-ink]')!;
  const votive = root.querySelector<HTMLElement>('[data-votive]');
  const candle = root.querySelector<HTMLButtonElement>('[data-candle]');
  const stampEl = root.querySelector<HTMLElement>('[data-stamp]');
  const fly = root.querySelector<HTMLElement>('[data-stamp-fly]');
  const offs: Array<() => void> = [];
  const on = <K extends keyof HTMLElementEventMap>(el: EventTarget, ev: K | string, fn: (e: any) => void, o?: AddEventListenerOptions) => { el.addEventListener(ev, fn, o); offs.push(() => el.removeEventListener(ev, fn, o)); };
  const shown = (el: Element | null) => !!el && getComputedStyle(el).display !== 'none' && (el as HTMLElement).offsetWidth > 0;

  /* ------------------------------------------------ the candle */
  if (votive && candle) {
    let blowT = 0;
    on(candle, 'click', () => {
      const out = !votive.classList.contains('is-out');
      votive.classList.toggle('is-out', out);
      candle.setAttribute('aria-pressed', String(!out));
      candle.setAttribute('aria-label', out ? 'Light the candle' : 'Blow out the candle');
      clearTimeout(blowT);
      votive.classList.remove('is-blown');
      if (out && motion) { void votive.offsetWidth; votive.classList.add('is-blown'); blowT = window.setTimeout(() => votive.classList.remove('is-blown'), 2800); }
    });
    offs.push(() => clearTimeout(blowT));
  }

  /* ------------------------------------------------ geometry helpers (all in .table coordinates) */
  const k = () => penEl.offsetWidth / D['pen-rest'].w || 1;
  const toTable = (x: number, y: number): Pt => { const r = table.getBoundingClientRect(); return { x: x - r.left, y: y - r.top }; };
  const inStill = (el: HTMLElement, px: number, py: number): Pt => ({ x: still.offsetLeft + el.offsetLeft + px, y: still.offsetTop + el.offsetTop + py });
  const restTip = () => inStill(penEl, D['pen-rest'].points.tip[0] * k(), D['pen-rest'].points.tip[1] * k());
  const inkMouth = () => inStill(inkEl, D.inkwell.points.mouth[0] * (inkEl.offsetWidth / D.inkwell.w), D.inkwell.points.mouth[1] * (inkEl.offsetWidth / D.inkwell.w));

  /* ------------------------------------------------ the stamp (works whether or not the pen writes) */
  function stampPress(tl: gsap.core.Timeline, at: number, seal: HTMLElement): boolean {
    if (!motion || !stampEl || !fly || !shown(stampEl)) return false;
    const sfObj = fly.querySelector<HTMLElement>('[data-sf-obj]')!;
    const sfSh = fly.querySelector<HTMLElement>('[data-sf-sh]')!;
    const st = { x: 0, y: 0, lift: 0, press: 0 };
    let from: Pt = { x: 0, y: 0 }, to: Pt = { x: 0, y: 0 };
    const sk = () => stampEl.offsetWidth / D.stamp.w;
    const draw = () => {
      const kk = sk();
      const s = 1 + 0.16 * st.lift - 0.05 * st.press;
      fly.style.transform = `translate(${st.x}px, ${st.y}px)`;
      sfObj.style.transform = `scale(${s})`;
      sfSh.style.transform = `translate(${st.lift * 22 * kk}px, ${st.lift * 15 * kk}px) scale(${1 + 0.1 * st.lift})`;
      sfSh.style.opacity = String(1 - 0.45 * st.lift);
    };
    const T = at - 0.62;                       // lift off the desk this long before the press
    tl.add(() => {
      const kk = sk();
      from = inStill(stampEl, D.stamp.points.head[0] * kk, D.stamp.points.head[1] * kk);
      const r = seal.getBoundingClientRect();
      to = toTable(r.left + r.width / 2, r.top + r.height / 2);
      Object.assign(st, { x: from.x, y: from.y, lift: 0, press: 0 });
      fly.style.setProperty('--k', String(kk));
      draw();
      fly.style.visibility = 'visible';
      stampEl.style.opacity = '0';
    }, T);
    const proxy = { t: 0 };
    tl.to(st, { lift: 1, duration: 0.22, ease: 'power2.out', onUpdate: draw }, T)
      .fromTo(proxy, { t: 0 }, { t: 1, duration: 0.42, ease: 'power2.inOut', immediateRender: false, onUpdate: () => { st.x = from.x + (to.x - from.x) * proxy.t; st.y = from.y + (to.y - from.y) * proxy.t; draw(); } }, T + 0.16)
      // press down into the wax
      .to(st, { lift: 0, press: 1, duration: 0.1, ease: 'power3.in', onUpdate: draw }, at - 0.06)
      .to(st, { press: 0, lift: 0.9, duration: 0.26, ease: 'power2.out', onUpdate: draw }, at + 0.14)
      // and back to the desk
      .fromTo(proxy, { t: 1 }, { t: 0, duration: 0.6, ease: 'power2.inOut', immediateRender: false, onUpdate: () => { st.x = from.x + (to.x - from.x) * proxy.t; st.y = from.y + (to.y - from.y) * proxy.t; draw(); } }, at + 0.3)
      .to(st, { lift: 0, duration: 0.24, ease: 'power2.in', onUpdate: draw }, at + 0.72)
      .add(() => { fly.style.visibility = 'hidden'; stampEl.style.opacity = ''; }, at + 0.98);
    return true;
  }

  /* ------------------------------------------------ the pen */
  const canWrite = () => motion && matchMedia('(min-width: 900px)').matches && shown(penEl);
  // state: tip offset from its resting place, pose (0 lying → 1 writing), lift (0 on the paper → 1 in the air)
  const S = { dx: 0, dy: 0, pose: 0, lift: 0, rot: 0, bob: 0 };
  let live = false;
  // (writes only what changed: on a no-GPU machine every style write costs while typing)
  let kk = 1, lastB = '', lastS = '', lastO = '', lastP = -1;
  const render = () => {
    const s = 1 + 0.06 * S.lift;
    const y = S.dy + S.bob;
    const tb = `translate(${S.dx.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${S.rot.toFixed(2)}deg) scale(${s.toFixed(4)})`;
    const ts = `translate(${(S.dx + S.lift * 18 * kk).toFixed(1)}px, ${(y + S.lift * 12 * kk).toFixed(1)}px) rotate(${S.rot.toFixed(2)}deg) scale(${(1 + 0.03 * S.lift).toFixed(4)})`;
    const o = (1 - 0.4 * S.lift).toFixed(3);
    if (tb !== lastB) { body.style.transform = tb; lastB = tb; }
    if (ts !== lastS) { sh.style.transform = ts; lastS = ts; }
    if (o !== lastO) { sh.style.opacity = o; lastO = o; }
    const p = Math.round(clamp(S.pose, 0, 1) * 100) / 100;
    if (p !== lastP) {
      lastP = p;
      rests.forEach((el) => { el.style.opacity = String(1 - p); });
      writes.forEach((el) => { el.style.opacity = String(p); });
    }
  };
  const goLive = () => { kk = k(); if (!live) { live = true; penEl.classList.add('is-live'); } };
  // decode the writing pictures (and the stamp's) ahead of time, so the first lift doesn't stall on a decode
  if (canWrite()) {
    const pre = () => [...writes, ...(fly ? fly.querySelectorAll('img') : [])].forEach((el) => { const im = el as HTMLImageElement; im.loading = 'eager'; im.decode?.().catch(() => {}); });
    const idle = (window as any).requestIdleCallback as ((cb: () => void, o?: { timeout: number }) => number) | undefined;
    const h = idle ? idle(pre, { timeout: 2500 }) : window.setTimeout(pre, 1200);
    offs.push(() => { if (idle) (window as any).cancelIdleCallback?.(h); else clearTimeout(h); });
  }
  let moveTl: gsap.core.Timeline | null = null;
  let onKill: (() => void) | null = null;   // undo a half-drawn ink loop if its trace is cut short
  let gesture = 0;              // > performance.now(): a trace / signature is playing, don't chase the caret
  let homeT = 0;
  let atRest = true;
  const kill = () => { moveTl?.kill(); moveTl = null; const f = onKill; onKill = null; f?.(); };

  /** fly the nib to p (table coords), arriving in the writing pose */
  function travel(p: Pt, dur = 0.55) {
    goLive();
    kill();
    atRest = false;
    const r = restTip();
    const tl = gsap.timeline({ onUpdate: render });
    tl.to(S, { dx: p.x - r.x, dy: p.y - r.y, rot: 0, bob: 0, duration: dur, ease: 'power3.inOut' }, 0)
      .to(S, { pose: 1, duration: Math.min(0.3, dur * 0.6), ease: 'power1.out' }, 0)
      .to(S, { lift: 1, duration: dur * 0.45, ease: 'power2.out' }, 0)
      .to(S, { lift: 0.12, duration: dur * 0.55, ease: 'power2.in' }, dur * 0.45);
    moveTl = tl;
    return tl;
  }
  /** small move along the line while writing, with a little stroke */
  function scribble(p: Pt) {
    const r = restTip();
    kill();
    const tl = gsap.timeline({ onUpdate: render });
    tl.to(S, { dx: p.x - r.x, dy: p.y - r.y, pose: 1, lift: 0, duration: 0.16, ease: 'power2.out' }, 0)
      .fromTo(S, { bob: 0 }, { bob: -3 * k(), duration: 0.07, ease: 'power1.out', yoyo: true, repeat: 1 }, 0)
      .to(S, { rot: (Math.random() - 0.5) * 3, duration: 0.16, ease: 'sine.inOut' }, 0)
      .to(S, { lift: 0.18, duration: 0.5, ease: 'sine.inOut' }, 0.9);          // hovers when you pause
    moveTl = tl;
  }
  /** back by the inkwell: a dip, then lie down where it was */
  function home(dip = true) {
    if (atRest) return;
    kill();
    const r = restTip();
    const tl = gsap.timeline({ onUpdate: render, onComplete: () => { atRest = true; } });
    if (dip) {
      const m = inkMouth();
      tl.to(S, { dx: m.x - r.x + 4 * k(), dy: m.y - r.y + 6 * k(), rot: -4, bob: 0, duration: 0.55, ease: 'power3.inOut' }, 0)
        .to(S, { lift: 1, duration: 0.25, ease: 'power2.out' }, 0)
        .to(S, { lift: 0.35, duration: 0.3, ease: 'power2.in' }, 0.25)
        .to(S, { lift: 0.05, duration: 0.14, ease: 'power2.in', yoyo: true, repeat: 1 }, 0.58);   // the dip
    }
    const t1 = dip ? 0.92 : 0;
    tl.to(S, { dx: 0, dy: 0, rot: 0, bob: 0, duration: 0.6, ease: 'power3.inOut' }, t1)
      .to(S, { lift: 1, duration: 0.25, ease: 'power2.out' }, t1)
      .to(S, { lift: 0, duration: 0.35, ease: 'power2.in' }, t1 + 0.25)
      .to(S, { pose: 0, duration: 0.35, ease: 'power1.inOut' }, t1 + 0.2);
    moveTl = tl;
  }

  /* caret position of a text field, in viewport px (nib on the writing line) */
  const ctx = document.createElement('canvas').getContext('2d')!;
  let mirror: HTMLDivElement | null = null;
  function caret(el: TextField): Pt {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const fs = parseFloat(cs.fontSize);
    let pos = el.value.length;
    try { if (el.selectionStart !== null && el.selectionStart !== undefined) pos = el.selectionEnd ?? el.selectionStart; } catch { /* email inputs have no selection */ }
    if (el instanceof HTMLInputElement) {
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const w = ctx.measureText(el.value.slice(0, pos)).width;
      const x = r.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft) + w - el.scrollLeft;
      const y = r.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop) + fs * 1.02;
      return { x: Math.min(x, r.right - 2), y };
    }
    // textarea: lay the text out in a hidden twin and find the caret's spot
    if (!mirror) { mirror = document.createElement('div'); mirror.setAttribute('aria-hidden', 'true'); document.body.append(mirror); offs.push(() => mirror?.remove()); }
    const props = ['boxSizing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'fontStyle', 'fontWeight', 'fontSize', 'fontFamily', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textIndent', 'tabSize'] as const;
    const m = mirror.style;
    props.forEach((p) => { (m as any)[p] = cs[p]; });
    Object.assign(m, { position: 'absolute', left: '-9999px', top: '0', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', width: `${el.offsetWidth}px`, borderStyle: 'solid' });
    mirror.textContent = el.value.slice(0, pos);
    const mark = document.createElement('span');
    mark.textContent = '​';
    mirror.append(mark);
    const lh = parseFloat(cs.lineHeight) || fs * 1.6;
    return { x: r.left + mark.offsetLeft - el.scrollLeft, y: r.top + mark.offsetTop - el.scrollTop + lh * 0.72 };
  }

  const isField = (el: Element | null): el is TextField => !!el && form.contains(el) && (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && ['text', 'email', 'tel'].includes(el.type) && !el.classList.contains('hp')));
  let current: TextField | null = null;
  let raf = 0;
  /** where the nib should be now, given the focused field */
  const follow = () => {
    raf = 0;
    if (!canWrite() || performance.now() < gesture) return;
    const a = document.activeElement;
    if (!isField(a)) return;
    const c = caret(a);
    const p = toTable(c.x, c.y);
    const r = restTip();
    const far = Math.hypot(p.x - (r.x + S.dx), p.y - (r.y + S.dy)) > 90 * k() || current !== a || S.pose < 0.9;
    current = a;
    if (far) travel(p); else scribble(p);
  };
  const soon = () => { if (!raf) raf = requestAnimationFrame(follow); };

  on(form, 'focusin', (e: FocusEvent) => { clearTimeout(homeT); if (isField(e.target as Element)) soon(); });
  on(form, 'focusout', () => {
    clearTimeout(homeT);
    homeT = window.setTimeout(() => { if (!isField(document.activeElement) && canWrite() && performance.now() >= gesture) { current = null; home(true); } }, 700);
  });
  on(form, 'input', (e: Event) => { if (isField(e.target as Element)) soon(); });
  on(document, 'selectionchange', () => { if (isField(document.activeElement)) soon(); });
  offs.push(() => { cancelAnimationFrame(raf); clearTimeout(homeT); kill(); });

  /* circling a topic: the nib runs round the ink loop as it is drawn */
  form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((box) => {
    on(box, 'change', () => {
      if (!box.checked || !canWrite()) return;
      const path = box.parentElement!.querySelector<SVGPathElement>('.chip-loop path');
      if (!path) return;
      const len = path.getTotalLength();
      const pt = (t: number) => { const q = path.getPointAtLength(len * t).matrixTransform(path.getScreenCTM()!); return toTable(q.x, q.y); };
      const dur = 0.75;
      clearTimeout(homeT);
      gesture = performance.now() + (0.35 + dur) * 1000;
      const go = travel(pt(0), 0.35);
      const undo = () => { path.style.removeProperty('stroke-dashoffset'); path.style.removeProperty('transition'); };
      path.style.transition = 'none';
      path.style.strokeDashoffset = '1.05';
      onKill = undo;
      const prog = { t: 0 };
      const r = restTip();
      go.add(() => { if (box.checked) path.style.strokeDashoffset = '1.05'; })
        .to(prog, { t: 1, duration: dur, ease: 'power1.inOut', onUpdate: () => {
          const q = pt(prog.t);
          S.dx = q.x - r.x; S.dy = q.y - r.y; S.lift = 0; S.pose = 1;
          path.style.strokeDashoffset = String(1.05 * (1 - prog.t));
        } }, '>')
        .add(() => { onKill = null; undo(); })
        .to(S, { lift: 0.25, duration: 0.3, ease: 'sine.out' }, '>');
      // then home, unless a field takes the pen
      homeT = window.setTimeout(() => { if (!isField(document.activeElement)) { current = null; home(true); } else soon(); }, (0.35 + dur + 0.9) * 1000);
    });
  });

  /* signing: the name appears under the pen, left to right */
  const sig = form.querySelector<HTMLElement>('[data-sig]');
  if (sig) {
    const mo = new MutationObserver(() => {
      if (!sig.classList.contains('is-writing') || !canWrite() || !sig.textContent) return;
      const r0 = sig.getBoundingClientRect();
      if (r0.top < 70 || r0.bottom > innerHeight - 20) return;     // only sign where you can see it
      // the text box inside the right-aligned line
      const range = document.createRange(); range.selectNodeContents(sig);
      const tr = range.getBoundingClientRect();
      const box = tr.width ? tr : r0;
      const a = toTable(box.left, box.top + box.height * 0.74);
      const w = box.width, h = box.height;
      const dur = 0.9;
      gesture = performance.now() + (0.45 + dur) * 1000;
      // hold the reveal until the nib arrives
      sig.style.animationDelay = '0.45s';
      const go = travel(a, 0.45);
      const prog = { t: 0 };
      const r = restTip();
      go.to(prog, { t: 1, duration: dur, ease: 'expo.out', onUpdate: () => {
        S.dx = a.x + w * prog.t - r.x;
        S.dy = a.y - r.y + Math.sin(prog.t * Math.PI * 9) * h * 0.16 * (1 - prog.t * 0.6);
        S.lift = 0; S.pose = 1;
      } }, '>').to(S, { lift: 0.3, duration: 0.3, ease: 'sine.out' }, '>');
      window.setTimeout(() => { sig.style.removeProperty('animation-delay'); if (performance.now() >= gesture - 50) soon(); }, (0.45 + dur + 0.1) * 1000);
    });
    mo.observe(sig, { attributes: true, attributeFilter: ['class'] });
    offs.push(() => mo.disconnect());
  }

  // the layout changed (window size, a growing note): find the caret again
  const ro = new ResizeObserver(() => { if (!atRest && live) soon(); });
  ro.observe(table);
  offs.push(() => ro.disconnect());

  return {
    rest() {
      clearTimeout(homeT);
      gesture = 0;
      current = null;
      if (live && !atRest) home(false);
    },
    stampPress,
    destroy() { offs.forEach((fn) => fn()); },
  };
}
