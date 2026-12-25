/**
 * Contact page — "Write to Ilysia".
 * - sunlit desk: leaf-shadow textures are drawn once on 2D canvases, then swayed by CSS (compositor only)
 * - the letter is the JotForm form (same field names): inline validation, live signature, ?topic= preselect
 * - sending: the letter folds in thirds (3 clones, real 3D), slides into the envelope, the flap closes,
 *   a wax seal drops, the envelope turns over, gets postmarked and flies away trailing gold dust.
 *   The POST goes to JotForm in parallel; if it fails, the envelope comes back "return to sender".
 * - the desk around it (scripts/desk.ts): the fountain pen writes along, the seal stamp presses the wax
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { lenis } from './motion';
import { initDesk } from './desk';

const html = document.documentElement;
const isReduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const mk = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const done = (tl: gsap.core.Animation) => new Promise<void>((res) => { tl.eventCallback('onComplete', () => res()); });
const wait = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

function afterIntro(fn: () => void): () => void {
  let fired = false;
  const go = () => { if (!fired) { fired = true; fn(); } };
  if (isReduced() || !html.classList.contains('js-motion')) { go(); return () => {}; }
  document.addEventListener('ilysia:intro-done', go, { once: true });
  const t = setTimeout(go, 4500);
  return () => { clearTimeout(t); document.removeEventListener('ilysia:intro-done', go); };
}

function scrollToY(y: number) {
  const top = Math.max(0, y);
  if (lenis) lenis.scrollTo(top, { duration: 1.1 });
  else window.scrollTo({ top, behavior: isReduced() ? 'auto' : 'smooth' });
}

/* ================================================================================================ leaf shadows */

function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function leaf(g: CanvasRenderingContext2D, x: number, y: number, ang: number, L: number, W: number) {
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(L * 0.38, -W, L, 0);
  g.quadraticCurveTo(L * 0.38, W, 0, 0);
  g.fill();
  g.restore();
}

/** A canopy of branches and leaves, blurred into a soft shadow (one blur pass via the shadow trick). */
function canopy(w: number, h: number, o: { seed: number; branches: number; leaves: number; size: number; blur: number }) {
  const R = rng(o.seed);
  const a = mk(w, h);
  const g = a.getContext('2d')!;
  g.fillStyle = '#000';
  g.strokeStyle = '#000';
  g.lineCap = 'round';
  for (let b = 0; b < o.branches; b++) {
    const side = R();
    const x0 = side < 0.55 ? R() * w : side < 0.78 ? -30 : w + 30;
    const y0 = side < 0.55 ? -30 : R() * h * 0.55;
    const x1 = w * (0.1 + R() * 0.8);
    const y1 = h * (0.35 + R() * 0.6);
    const cx = (x0 + x1) / 2 + (R() - 0.5) * w * 0.45;
    const cy = (y0 + y1) / 2 + (R() - 0.5) * h * 0.35;
    g.lineWidth = o.size * 0.07 + 1.5;
    g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(cx, cy, x1, y1); g.stroke();
    const n = Math.round(o.leaves * (0.7 + R() * 0.6));
    for (let i = 0; i < n; i++) {
      const t = (i + R() * 0.6) / n;
      const u = 1 - t;
      const px = u * u * x0 + 2 * u * t * cx + t * t * x1;
      const py = u * u * y0 + 2 * u * t * cy + t * t * y1;
      const tx = 2 * u * (cx - x0) + 2 * t * (x1 - cx);
      const ty = 2 * u * (cy - y0) + 2 * t * (y1 - cy);
      const base = Math.atan2(ty, tx);
      const L = o.size * (0.55 + R() * 0.75) * (0.75 + 0.45 * Math.sin(t * Math.PI));
      const side2 = i % 2 ? 1 : -1;
      const ang = base + side2 * (0.5 + R() * 0.8);
      // short stalk, then the leaf
      const sx = px + Math.cos(ang) * L * 0.12, sy = py + Math.sin(ang) * L * 0.12;
      g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(px, py); g.lineTo(sx, sy); g.stroke();
      leaf(g, sx, sy, ang, L, L * (0.3 + R() * 0.14));
      if (R() < 0.35) leaf(g, px, py, base + side2 * 0.15, L * 0.8, L * 0.26);
    }
    if (R() < 0.6) { // a few loose leaves near the end of the branch
      for (let k = 0; k < 5; k++) leaf(g, x1 + (R() - 0.5) * o.size * 1.6, y1 + (R() - 0.5) * o.size * 1.6, R() * Math.PI * 2, o.size * (0.6 + R() * 0.5), o.size * 0.22);
    }
  }
  const out = mk(w, h);
  const q = out.getContext('2d')!;
  q.shadowColor = 'rgb(58 40 92)';
  q.shadowBlur = o.blur;
  q.shadowOffsetX = w + 200;
  q.drawImage(a, -(w + 200), 0);
  return out;
}

let canopies: { near: HTMLCanvasElement; far: HTMLCanvasElement | null } | null = null;
// (kept small and stretched by the compositor: a viewport-sized canvas blew Chrome's software-compositing memory budget)
function getCanopies(lowGfx: boolean) {
  if (!canopies) {
    canopies = {
      near: canopy(1100, 760, { seed: 11, branches: 6, leaves: 22, size: 46, blur: 9 }),
      far: lowGfx ? null : canopy(720, 500, { seed: 29, branches: 7, leaves: 20, size: 26, blur: 10 }),
    };
    [canopies.near, canopies.far].forEach((c) => { if (c) Object.assign(c.style, { display: 'block', width: '100%', height: '100%', objectFit: 'cover' }); });
  }
  return canopies;
}

/* ================================================================================================ gold dust trail */

function dustTrail(target: HTMLElement, seconds: number, lowGfx: boolean) {
  const c = document.createElement('canvas');
  const r0 = target.getBoundingClientRect();
  const box = { x: Math.max(0, r0.left - 120), y: 0, w: 0, h: Math.min(innerHeight, r0.bottom + 140) };
  box.w = innerWidth - box.x;
  Object.assign(c.style, { position: 'fixed', left: `${box.x}px`, top: '0', width: `${box.w}px`, height: `${box.h}px`, pointerEvents: 'none', zIndex: '70' });
  const S = lowGfx ? 0.5 : Math.min(devicePixelRatio || 1, 1.5);
  c.width = Math.round(box.w * S);
  c.height = Math.round(box.h * S);
  document.body.append(c);
  const g = c.getContext('2d')!;
  const sprite = mk(64, 64);
  { const s = sprite.getContext('2d')!; const gr = s.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,246,222,1)'); gr.addColorStop(0.25, 'rgba(246,190,96,0.95)'); gr.addColorStop(0.6, 'rgba(229,140,58,0.35)'); gr.addColorStop(1, 'rgba(229,140,58,0)');
    s.fillStyle = gr; s.fillRect(0, 0, 64, 64);
    s.fillStyle = 'rgba(255,250,235,0.9)'; s.fillRect(30.5, 4, 3, 56); s.fillRect(4, 30.5, 56, 3); }
  type P = { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; spin: boolean };
  const parts: P[] = [];
  const t0 = performance.now();
  let last = t0;
  let raf = 0;
  const step = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const live = now - t0 < seconds * 1000;
    if (live) {
      const r = target.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const n = lowGfx ? 3 : 7;
      for (let i = 0; i < n; i++) {
        parts.push({ x: cx - box.x + (Math.random() - 0.5) * r.width * 0.5, y: cy - box.y + (Math.random() - 0.5) * r.height * 0.5,
          vx: (Math.random() - 0.5) * 60 - 30, vy: (Math.random() - 0.2) * 60 + 20, life: 0, max: 0.5 + Math.random() * 0.8,
          size: 6 + Math.random() * 16, spin: Math.random() < 0.25 });
      }
    }
    g.clearRect(0, 0, c.width, c.height);
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life += dt;
      if (p.life >= p.max) { parts.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 40 * dt; p.vx *= 0.98;
      const k = 1 - p.life / p.max;
      const s = p.size * (p.spin ? 1.4 : 0.8) * (0.4 + 0.6 * k) * S;
      g.globalAlpha = k;
      g.drawImage(sprite, p.x * S - s / 2, p.y * S - s / 2, s, s);
    }
    g.globalAlpha = 1;
    if (live || parts.length) raf = requestAnimationFrame(step); else c.remove();
  };
  raf = requestAnimationFrame(step);
  return () => { cancelAnimationFrame(raf); c.remove(); };
}

/* ================================================================================================ the letter */

export function initLetter(root: HTMLElement): () => void {
  const form = root.querySelector<HTMLFormElement>('[data-letter]')!;
  const table = root.querySelector<HTMLElement>('[data-table]')!;
  const env = root.querySelector<HTMLElement>('[data-env]')!;
  const inner = env.querySelector<HTMLElement>('[data-env-inner]')!;
  const flap = env.querySelector<HTMLElement>('[data-env-flap]')!;
  const packet = env.querySelector<HTMLElement>('[data-env-packet]')!;
  const seal = env.querySelector<HTMLElement>('[data-env-seal]')!;
  const pmEnv = env.querySelector<HTMLElement>('[data-env-postmark]')!;
  const rts = env.querySelector<HTMLElement>('[data-env-rts]')!;
  const fromEl = env.querySelector<HTMLElement>('[data-env-from]')!;
  const thanks = root.querySelector<HTMLElement>('[data-thanks]')!;
  const status = form.querySelector<HTMLElement>('[data-status]')!;
  const sig = form.querySelector<HTMLElement>('[data-sig]')!;
  const field = (k: string) => form.querySelector<HTMLInputElement>(`[data-f="${k}"]`)!;
  const first = field('first'), last = field('last'), email = field('email'), phone = field('phone');
  const notes = form.querySelector<HTMLTextAreaElement>('textarea')!;
  const topicsBox = form.querySelector<HTMLElement>('[data-f="topics"]')!;
  const boxes = Array.from(form.querySelectorAll<HTMLInputElement>('input[name="q8_yesIm[]"]'));
  const lowGfx = html.classList.contains('low-gfx');
  const reduced = isReduced();
  const motion = !reduced && html.classList.contains('js-motion');
  const formId = (form.querySelector<HTMLInputElement>('input[name="formID"]')!).value;
  const t0 = Date.now();
  const defaultNote = status.innerHTML;
  const anims: gsap.core.Animation[] = [];
  const offs: Array<() => void> = [];
  let busy = false;
  let fold: HTMLElement | null = null;
  form.noValidate = true;
  const desk = initDesk(root, form, motion);
  // while a letter is out, the desk keeps its size (the thank-you card is shorter than the letter)
  const holdDesk = (on: boolean) => { table.style.minHeight = on ? `${table.offsetHeight}px` : ''; };

  /* ------------------------------------------------ dates, ?topic=, names */
  const now = new Date();
  root.querySelectorAll<HTMLTimeElement>('[data-today]').forEach((el) => {
    el.textContent = now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    el.dateTime = now.toISOString().slice(0, 10);
  });
  root.querySelectorAll('[data-pm-day]').forEach((el) => { el.textContent = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase(); });
  root.querySelectorAll('[data-pm-year]').forEach((el) => { el.textContent = String(now.getFullYear()); });

  const topic = new URLSearchParams(location.search).get('topic');
  if (topic) boxes.forEach((b) => { if (b.dataset.topic === topic) b.checked = true; });

  const fullName = () => `${first.value.trim()} ${last.value.trim()}`.trim();
  const syncName = () => { const n = fullName(); sig.textContent = n; fromEl.textContent = n; };
  syncName();
  [first, last].forEach((i) => {
    i.addEventListener('input', syncName);
    i.addEventListener('change', () => {
      if (!motion || !fullName()) return;
      sig.classList.remove('is-writing'); void sig.offsetWidth; sig.classList.add('is-writing');
    });
  });

  // inputs grow with their text (field-sizing where supported, else a size estimate)
  if (!CSS.supports('field-sizing', 'content')) {
    const fit = (i: HTMLInputElement) => { i.size = Math.max(i.placeholder.length, i.value.length) + 1; };
    [first, last, email, phone].forEach((i) => { fit(i); i.addEventListener('input', () => fit(i)); });
    const grow = () => { notes.style.height = 'auto'; notes.style.height = `${notes.scrollHeight + 2}px`; };
    notes.addEventListener('input', grow);
  }

  phone.addEventListener('blur', () => {
    const d = phone.value.replace(/\D/g, '');
    if (d.length === 10) phone.value = `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
    else if (d.length === 11 && d[0] === '1') phone.value = `+1 (${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  });

  form.addEventListener('input', (e) => {
    const t = e.target as HTMLElement;
    t.classList.remove('is-missing');
    t.removeAttribute('aria-invalid');
    t.closest('.is-missing')?.classList.remove('is-missing');
    if (!form.querySelector('.is-missing')) form.querySelector('.miss-note')?.remove();
  });

  boxes.forEach((b) => b.addEventListener('change', () => {
    topicsBox.classList.remove('is-missing');
    boxes.forEach((x) => x.removeAttribute('aria-invalid'));
    if (!form.querySelector('.is-missing')) form.querySelector('.miss-note')?.remove();
  }));

  /* ------------------------------------------------ status line */
  const setStatus = (msg: string | null, error = false) => {
    status.classList.toggle('is-error', error);
    if (msg === null) status.innerHTML = defaultNote; else status.textContent = msg;
  };

  const listJoin = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

  function validate(): boolean {
    const missing: string[] = [];
    let firstBad: HTMLElement | null = null;
    const bad = (el: HTMLElement, what: string, mark: HTMLElement = el) => {
      mark.classList.add('is-missing');
      el.setAttribute('aria-invalid', 'true');
      firstBad ??= el;
      if (!missing.includes(what)) missing.push(what);
    };
    if (!first.value.trim()) bad(first, 'your name');
    if (!last.value.trim()) bad(last, 'your name');
    if (!boxes.some((b) => b.checked)) bad(boxes[0], 'what you’re writing about', topicsBox);
    if (!email.value.trim()) bad(email, 'an email address for her reply');
    else if (!email.checkValidity()) bad(email, 'a valid email address');
    if (phone.value.replace(/\D/g, '').length < 7) bad(phone, 'a phone number');
    form.querySelector('.miss-note')?.remove();
    if (!missing.length) return true;
    const note = document.createElement('p');
    note.className = 'miss-note';
    note.setAttribute('role', 'alert');
    note.textContent = `Almost there: please add ${listJoin(missing)}.`;
    ((firstBad as HTMLElement | null)?.closest('.prose, .topics') ?? status).after(note);
    if (motion) {
      const marks = form.querySelectorAll<HTMLElement>('.is-missing');
      anims.push(gsap.fromTo(marks, { x: -5 }, { x: 0, duration: 0.5, ease: 'elastic.out(1.2, 0.3)', clearProps: 'transform' }));
    }
    (firstBad as HTMLElement | null)?.focus({ preventScroll: false });
    return false;
  }

  /* ------------------------------------------------ sending to JotForm */
  function prepareHidden() {
    const t = Date.now();
    form.querySelector<HTMLInputElement>('[data-spc]')!.value = `${formId}-${formId}`;
    form.querySelector<HTMLInputElement>('[data-source]')!.value = 'form';
    form.querySelector<HTMLInputElement>('[data-date]')!.value = String(t);
    const tr = form.querySelector<HTMLInputElement>('[data-tracker]')!;
    tr.value = `${tr.defaultValue}=>init-started:${t0}=>init-complete:${t0 + 1}=>onsubmit-fired:${t}=>submit-validation-passed:${t}`;
  }

  async function post(): Promise<boolean> {
    prepareHidden();
    const body = new FormData(form);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20000);
    try {
      // cross-origin, so the response is opaque: a resolved request means it reached JotForm
      await fetch(form.action, { method: 'POST', mode: 'no-cors', body, signal: ctl.signal });
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  function mailtoHref() {
    const chosen = boxes.filter((b) => b.checked).map((b) => b.parentElement!.querySelector('.chip-t')!.textContent!.trim());
    const lines = [
      'Dear Ilysia,', '',
      `My name is ${fullName()}, and I’m writing about ${listJoin(chosen)}.`,
      `You can write back to ${email.value.trim()} or call me on ${phone.value.trim()}.`, '',
      notes.value.trim(), '', 'With warm regards,', fullName(),
    ];
    const to = (document.querySelector<HTMLAnchorElement>('.mail')?.getAttribute('href') || '').replace(/^mailto:/, '');
    return `mailto:${to}?subject=${encodeURIComponent(`A letter from ${fullName()}`)}&body=${encodeURIComponent(lines.join('\n'))}`;
  }

  function showError() {
    status.classList.add('is-error');
    status.textContent = 'Your letter couldn’t be sent just now. Please try again in a moment, or ';
    const a = document.createElement('a');
    a.className = 'link-underline';
    a.href = mailtoHref();
    a.textContent = 'send it by email instead';
    status.append(a, '.');
  }

  /* ------------------------------------------------ envelope helpers */
  const envIdle = () => {
    gsap.set([env, inner, flap, seal, pmEnv, rts, packet], { clearProps: 'all' });
  };
  const envReturn = () => {
    envIdle();
    if (motion && getComputedStyle(env).visibility !== 'hidden') anims.push(gsap.from(env, { opacity: 0, x: 40, duration: 0.9, ease: 'expo.out' }));
  };
  const dropFold = () => { fold?.remove(); fold = null; };

  /**
   * The letter as a strip of panels (one clone of the letter per panel, clipped), each hinged to the one above,
   * so the letter can roll up from the bottom into an envelope-shaped packet. Tall phone letters get more panels.
   */
  function buildFold() {
    const W = form.offsetWidth, H = form.offsetHeight, L = form.offsetLeft, T = form.offsetTop;
    const n = Math.max(3, Math.min(9, Math.round(H / (W * 0.5))));
    const ph0 = H / n;
    const f = document.createElement('div');
    f.className = 'fold';
    f.setAttribute('aria-hidden', 'true');
    Object.assign(f.style, { left: `${L}px`, top: `${T}px`, width: `${W}px`, height: `${H}px`, transformOrigin: `50% ${ph0 / 2}px` });
    const panels: HTMLElement[] = [];
    let parent: HTMLElement = f;
    for (let i = 0; i < n; i++) {
      const p = document.createElement('div');
      p.className = 'fp';
      Object.assign(p.style, { top: i === 0 ? '0' : `${ph0}px`, height: `${ph0}px`, transformOrigin: '50% 0' });
      const face = document.createElement('div');
      face.className = 'fp-face';
      const c = form.cloneNode(true) as HTMLFormElement;
      c.classList.remove('is-busy', 'is-folded');
      c.removeAttribute('data-letter'); c.removeAttribute('name'); c.removeAttribute('action');
      c.querySelectorAll('[name]').forEach((x) => x.removeAttribute('name'));
      c.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
      c.querySelector('[data-sig]')?.classList.remove('is-writing');
      c.inert = true;
      Object.assign(c.style, { position: 'absolute', left: '0', top: `${-i * ph0}px`, width: `${W}px`, height: `${H}px`, margin: '0', maxWidth: 'none' });
      face.append(c);
      const shade = document.createElement('div');
      shade.className = 'fp-shade';
      face.append(shade);
      p.append(face);
      if (i > 0) { const back = document.createElement('div'); back.className = 'fp-back'; p.append(back); }
      parent.append(p);
      panels.push(p);
      parent = p;
    }
    table.append(f);
    return { f, panels, W, H, L, T, ph0, n };
  }

  /** Roll up → envelope → seal → turn over → postmark. Resolves when the envelope is ready to fly. */
  async function sealLetter() {
    const { f, panels, W, L, T, ph0, n } = buildFold();
    fold = f;
    form.classList.add('is-folded');
    const shade = (p: HTMLElement) => p.querySelector('.fp-shade')!;

    // geometry, in .table coordinates: the packet ends up where the top panel is
    const mobileEnv = getComputedStyle(env).visibility === 'hidden';
    gsap.set(env, { visibility: 'visible' });
    const ew = env.offsetWidth, eh = env.offsetHeight;
    const cx = L + W / 2, cy = T + ph0 / 2;                     // centre of the rolled-up packet
    const ex = cx - ew / 2, ey = cy - eh / 2 + eh * 0.32;       // envelope, a little below it
    const s = Math.min((ew * 0.84) / W, (eh * 0.8) / ph0);     // packet scale to fit the envelope
    const pw = W * s, ph = ph0 * s;
    const hoverCy = ey - ph / 2 - 8;                            // packet held just above the envelope
    if (mobileEnv) gsap.set(env, { x: ex - env.offsetLeft, y: ey - env.offsetTop + 160, opacity: 0, rotation: 0 });

    // roll from the bottom panel up; the page follows the rolling edge up to where the envelope will be
    const STEP = n > 5 ? 0.2 : 0.3, FOLD = 0.44;
    const F = 0.1 + STEP * (n - 2) + FOLD;                      // when the last fold lands
    const tl = gsap.timeline();
    anims.push(tl);
    for (let i = n - 1; i >= 1; i--) {
      const at = 0.1 + STEP * (n - 1 - i);
      tl.to(panels[i], { rotationX: 180, z: 0.6, duration: FOLD, ease: 'power2.inOut' }, at)
        .to(shade(panels[i]), { opacity: 1, duration: FOLD / 2, ease: 'power1.in', yoyo: true, repeat: 1 }, at);
    }
    const tableTop = table.getBoundingClientRect().top + scrollY;
    const goal = Math.max(0, tableTop + (hoverCy - ph / 2 + ey + eh) / 2 - innerHeight / 2);
    if (lenis) lenis.scrollTo(goal, { duration: F + 0.4 });
    else { const o = { y: scrollY }; tl.to(o, { y: goal, duration: F + 0.4, ease: 'power2.inOut', onUpdate: () => window.scrollTo(0, o.y) }, 0); }

    const D = F - 1.0;                                          // shift of the rest of the sequence (tuned for 3 panels)
    tl
      // packet shrinks and lifts; the envelope slides in under it and turns to its back
      .to(f, { y: hoverCy - cy, scale: s, duration: 0.75, ease: 'power3.inOut' }, 1.15 + D)
      .to(env, { x: ex - env.offsetLeft, y: ey - env.offsetTop, rotation: 0, scale: 1, opacity: 1, duration: 0.85, ease: 'power3.inOut' }, 1.05 + D)
      .to(inner, { rotationY: 180, duration: 0.75, ease: 'power2.inOut' }, 1.1 + D)
      .set(flap, { zIndex: 2, transformPerspective: 800 }, 1.7 + D)
      .to(flap, { rotationX: 180, duration: 0.42, ease: 'power2.out' }, 1.7 + D)
      // hand the packet over to the envelope (same spot on screen, now under the pocket) and slide it in
      .add(() => {
        f.style.visibility = 'hidden';
        Object.assign(packet.style, { display: 'block', left: `${cx - pw / 2 - ex}px`, top: `${hoverCy - ph / 2 - ey}px`, width: `${pw}px`, height: `${ph}px` });
      }, 2.15 + D)
      .to(packet, { y: eh * 0.07 + ph + 8, duration: 0.5, ease: 'power2.in' }, 2.17 + D)
      .to(flap, { rotationX: 0, duration: 0.44, ease: 'power2.inOut' }, 2.72 + D)
      .set(flap, { zIndex: 5 }, 2.94 + D);
    // her brass stamp comes up from the desk and presses the seal; without it (phones), the seal drops in
    const P = 3.24 + D;
    if (desk.stampPress(tl, P, seal)) {
      tl.fromTo(seal, { scale: 1.06, opacity: 0, rotation: -8 }, { scale: 1, opacity: 1, rotation: -8, duration: 0.1, ease: 'power2.out' }, P + 0.04)
        .to(env, { y: '+=4', duration: 0.06, yoyo: true, repeat: 1, ease: 'power1.out' }, P + 0.02);
    } else {
      tl.fromTo(seal, { scale: 2.3, opacity: 0, rotation: -50 }, { scale: 1, opacity: 1, rotation: -8, duration: 0.3, ease: 'power4.in' }, 3.12 + D)
        .to(env, { y: '+=5', duration: 0.07, yoyo: true, repeat: 1, ease: 'power1.out' }, 3.42 + D);
    }
    tl
      // turn it over: the address, her stamp, the postmark
      .to(inner, { rotationY: 360, duration: 0.8, ease: 'power2.inOut' }, 3.7 + D)
      .to(env, { rotation: -3, scale: 1.03, duration: 0.8, ease: 'power2.inOut' }, 3.7 + D)
      .fromTo(pmEnv, { scale: 1.8, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.24, ease: 'power4.in' }, 4.55 + D)
      .to(env, { y: '+=4', duration: 0.06, yoyo: true, repeat: 1, ease: 'power1.out' }, 4.79 + D);
    await done(tl);
  }

  async function flyAway() {
    const r = env.getBoundingClientRect();
    const up = r.bottom + 220;
    const stopDust = dustTrail(env, 1.15, lowGfx);
    offs.push(stopDust);
    const tl = gsap.timeline();
    anims.push(tl);
    tl.to(env, { y: '-=16', scale: 1.08, rotation: -7, duration: 0.38, ease: 'power2.out' })
      .to(env, { x: `+=${innerWidth * 0.7}`, duration: 1.0, ease: 'power2.in' }, 0.32)
      .to(env, { y: `-=${up}`, duration: 1.0, ease: 'power3.in' }, 0.32)
      .to(env, { rotation: -24, scale: 0.32, duration: 1.0, ease: 'power2.in' }, 0.32)
      .to(env, { opacity: 0, duration: 0.25 }, 1.05);
    await done(tl);
  }

  async function returnToSender() {
    const tl = gsap.timeline();
    anims.push(tl);
    tl.fromTo(rts, { scale: 1.8, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.24, ease: 'power4.in' })
      .to(env, { x: '+=9', duration: 0.06, yoyo: true, repeat: 5, ease: 'sine.inOut' }, 0.35)
      .to(env, { opacity: 0, y: '+=50', duration: 0.5, ease: 'power2.in' }, 1.5);
    await done(tl);
  }

  function showThanks() {
    const name = first.value.trim();
    thanks.querySelector('[data-th-name]')!.textContent = name ? `, ${name}` : '';
    thanks.querySelector('[data-th-email]')!.textContent = email.value.trim();
    dropFold();
    form.classList.remove('is-folded', 'is-busy');
    form.hidden = true;
    gsap.set(env, { opacity: 0 });
    thanks.hidden = false;
    setStatus(null);
    busy = false;
    sendingState(false);
    ScrollTrigger.refresh();
    if (motion) {
      anims.push(gsap.from(thanks, { y: 70, rotation: 2.5, opacity: 0, duration: 1.1, ease: 'expo.out', clearProps: 'transform,opacity' }));
      const pm = thanks.querySelector('.pm-thanks');
      if (pm) anims.push(gsap.from(pm, { scale: 1.8, opacity: 0, duration: 0.26, ease: 'power4.in', delay: 0.5 }));
    }
    const r = thanks.getBoundingClientRect();
    if (r.top < 90 || r.bottom > innerHeight) scrollToY(scrollY + r.top - 140);
    thanks.focus({ preventScroll: true });
  }

  function restoreLetter() {
    holdDesk(false);
    dropFold();
    form.classList.remove('is-folded', 'is-busy');
    busy = false;
    sendingState(false);
    envReturn();
    if (motion) anims.push(gsap.from(form, { opacity: 0, y: 30, duration: 0.7, ease: 'expo.out', clearProps: 'transform,opacity' }));
  }

  const sendingState = (on: boolean) => {
    table.classList.toggle('is-sending', on);
    if (lowGfx) root.classList.toggle('is-still', on);   // no-GPU: hold the leaves while the envelope moves
  };

  async function send() {
    busy = true;
    desk.rest();
    holdDesk(true);
    form.classList.add('is-busy');
    sendingState(true);
    setStatus('Sealing your letter…');
    const sending = post();
    if (!motion) {
      const ok = await sending;
      if (ok) showThanks(); else { form.classList.remove('is-busy'); busy = false; sendingState(false); holdDesk(false); showError(); }
      return;
    }
    await sealLetter();
    const ok = await sending;
    if (ok) {
      await flyAway();
      showThanks();
    } else {
      await returnToSender();
      restoreLetter();
      showError();
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) return;
    if (validate()) send();
  });

  thanks.querySelector('[data-again]')!.addEventListener('click', () => {
    boxes.forEach((b) => { b.checked = false; });
    notes.value = '';
    notes.style.removeProperty('height');
    thanks.hidden = true;
    form.hidden = false;
    holdDesk(false);
    setStatus(null);
    envReturn();
    ScrollTrigger.refresh();
    if (motion) anims.push(gsap.from(form, { y: 90, rotation: -1.4, opacity: 0, duration: 1.1, ease: 'expo.out', clearProps: 'transform,opacity' }));
    const r = form.getBoundingClientRect();
    if (r.top < 0 || r.top > innerHeight * 0.5) scrollToY(scrollY + r.top - 120);
    (boxes[0] as HTMLElement).focus({ preventScroll: true });
  });

  /* ------------------------------------------------ entrance + sunlight */
  if (motion) {
    const tl = gsap.timeline({ paused: true });
    tl.from(form, { y: 110, rotation: 2.2, opacity: 0, duration: 1.4, ease: 'expo.out', clearProps: 'transform,opacity' }, 0)
      .from(env, { x: 90, y: -30, rotation: 18, opacity: 0, duration: 1.6, ease: 'expo.out' }, 0.15);
    anims.push(tl);
    offs.push(afterIntro(() => tl.play()));
  }

  const lightUp = () => {
    const nearEl = root.querySelector<HTMLElement>('[data-leaves="near"]');
    if (!nearEl) return;
    const { near, far } = getCanopies(lowGfx);
    const farEl = root.querySelector<HTMLElement>('[data-leaves="far"]');
    if (nearEl) { nearEl.replaceChildren(near); }
    if (farEl && far) { farEl.replaceChildren(far); }
    requestAnimationFrame(() => [nearEl, farEl].forEach((el) => el?.classList.add('is-on')));
  };
  const idle = (window as any).requestIdleCallback as ((cb: () => void, o?: { timeout: number }) => number) | undefined;
  const lightTimer = setTimeout(() => (idle ? idle(lightUp, { timeout: 800 }) : lightUp()), canopies ? 0 : 350);
  offs.push(() => clearTimeout(lightTimer));

  // pause the swaying when the desk is off screen
  let visible = true;
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; root.classList.toggle('is-away', !e.isIntersecting); });
  if (lowGfx && motion) {
    let gustTimer = 0;
    const gust = () => {
      const typing = form.contains(document.activeElement) && document.activeElement !== form;
      if (visible && !busy && !typing && !document.hidden) {
        root.classList.remove('is-gust'); void root.offsetWidth; root.classList.add('is-gust');
        gustTimer = window.setTimeout(() => { root.classList.remove('is-gust'); gustTimer = window.setTimeout(gust, 5000 + Math.random() * 5000); }, 4700);
      } else gustTimer = window.setTimeout(gust, 2500);
    };
    gustTimer = window.setTimeout(gust, 3200);
    offs.push(() => clearTimeout(gustTimer));
  }
  io.observe(root);
  offs.push(() => io.disconnect());

  return () => {
    anims.forEach((a) => a.kill());
    offs.forEach((fn) => fn());
    desk.destroy();
    dropFold();
  };
}
