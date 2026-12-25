/**
 * Sitting at the piano in the house (homepage tour). The camera work is the scene's (live 3D or the recorded
 * frames); this lays the live parts over the picture:
 * - the songbook on the music desk — BLESSED, one song per spread (left page: the song, its writers and a
 *   way to hear it; right page: music, decorative). ‹ › / arrow keys / a click on a page edge turn the page.
 * - the keyboard — 88 transparent keys mapped onto the painted ones; touching them plays a piano note
 *   (Web Audio), and the first touch on a song hosted here also starts Ilysia's recording in the player.
 * Both are plain elements placed with a projective matrix3d from the four screen corners the scene gives.
 * Each touch also lets a few glowing music signs rise out of the key and drift up towards the songbook,
 * twinkling as they go, with sparks and a soft bloom where the key was struck (transform/opacity only).
 */
import { quadMatrix } from './quad';

type Quads = { sheet: number[][]; keys: number[][] };
type Box = { ox: number; oy: number; dw: number; dh: number };

/* ------------------------------------------------------------------ a small piano voice */
let ac: AudioContext | null = null, master: GainNode | null = null, wave: PeriodicWave | null = null;
function note(midi: number) {
  try {
    if (!ac) {
      ac = new AudioContext();
      const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
      master = ac.createGain(); master.gain.value = 0.55;
      master.connect(comp); comp.connect(ac.destination);
      const amps = [0, 1, 0.42, 0.2, 0.12, 0.07, 0.04, 0.02];   // hammer-struck string: strong fundamental, falling partials
      wave = ac.createPeriodicWave(new Float32Array(amps.length), new Float32Array(amps));
    }
    if (ac.state === 'suspended') ac.resume();
    const t = ac.currentTime, f = 440 * Math.pow(2, (midi - 69) / 12);
    const k = (midi - 21) / 87, decay = 3.4 - k * 2.6;
    const env = ac.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.34 - k * 0.12, t + 0.005);
    env.gain.exponentialRampToValueAtTime(0.12, t + 0.35);
    env.gain.exponentialRampToValueAtTime(0.0008, t + decay);
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.4;
    lp.frequency.setValueAtTime(Math.min(14000, f * 9), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(380, f * 2.2), t + decay * 0.5);
    lp.connect(env); env.connect(master!);
    for (const [det, gain] of [[0, 1], [4, 0.5], [-3, 0.35]]) {   // three slightly detuned strings
      const o = ac.createOscillator(); o.setPeriodicWave(wave!); o.frequency.value = f; o.detune.value = det;
      const g = ac.createGain(); g.gain.value = gain; o.connect(g); g.connect(lp);
      o.start(t); o.stop(t + decay + 0.05);
    }
  } catch { /* no audio: the keys still light up */ }
}

/* ------------------------------------------------------------------ the overlay */
export function initPiano(root: HTMLElement, opts: { onExit: () => void; onSong?: (i: number) => void }) {
  const el = root.querySelector<HTMLElement>('[data-piano]')!;
  const book = el.querySelector<HTMLElement>('[data-pn-book]')!;
  const keysEl = el.querySelector<HTMLElement>('[data-pn-keys]')!;
  const spreads = Array.from(book.querySelectorAll<HTMLElement>('[data-pn-spread]'));
  const countEl = el.querySelector<HTMLElement>('[data-pn-count]');
  const cleanups: Array<() => void> = [];
  const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, ev: K | string, fn: (e: never) => void, o?: AddEventListenerOptions) => {
    t.addEventListener(ev, fn as EventListener, o); cleanups.push(() => t.removeEventListener(ev, fn as EventListener, o));
  };
  let song = 0, startedFor = -1, active = false, turning = false;

  // the keys: A0 … C8, white ones side by side, black ones over the gaps after A, C, D, F, G
  const BW = 1400, BH = 155;
  const frag = document.createDocumentFragment();
  let midi = 21;
  for (let i = 0; i < 52; i++) {
    const letter = 'ABCDEFG'[i % 7];
    const w = document.createElement('span'); w.className = 'pk w'; w.dataset.midi = String(midi);
    w.style.left = `${(i / 52) * 100}%`; w.style.width = `${100 / 52}%`;
    frag.append(w);
    if (i < 51 && 'ACDFG'.includes(letter)) {
      const b = document.createElement('span'); b.className = 'pk b'; b.dataset.midi = String(midi + 1);
      b.style.left = `${((i + 1) / 52 - 0.28 / 52) * 100}%`; b.style.width = `${(0.56 / 52) * 100}%`;
      frag.append(b);
    }
    midi += letter === 'B' || letter === 'E' ? 1 : 2;
  }
  keysEl.append(frag);

  // the music signs: small elements animated with transform + opacity only (cheap without a GPU); a cap on how many fly at once
  const notesEl = el.querySelector<HTMLElement>('[data-pn-notes]');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const GLYPHS = ['♪', '♫', '♩', '♬', '♪', '♫'];   // signs every system font set has (no clef: it shows as a box where fonts lack it)
  const HUES = ['gold', 'rose', 'lilac', 'gold', 'pearl'];
  let flying = 0;
  const rand = (a: number, b: number) => a + Math.random() * (b - a);
  const burst = (k: HTMLElement) => {
    if (!notesEl || reduced) return;
    const host = el.getBoundingClientRect(), kr = k.getBoundingClientRect(), br = book.getBoundingClientRect();
    const x0 = kr.left + kr.width / 2 - host.left, y0 = kr.top + kr.height * 0.35 - host.top;
    const toBook = br.left + br.width / 2 - host.left - x0;   // the signs lean towards the songbook
    const spawn = (cls: string, text: string, kf: Keyframe[], dur: number, delay: number) => {
      const n = document.createElement('span'); n.className = cls; n.textContent = text;
      n.style.left = `${x0}px`; n.style.top = `${y0}px`;
      notesEl.append(n); flying++;
      const a = n.animate(kf, { duration: dur, delay, easing: 'cubic-bezier(.22,.61,.36,1)', fill: 'backwards' });
      a.onfinish = a.oncancel = () => { n.remove(); flying--; };
    };
    // a soft bloom where the key was struck
    spawn('pn-bloom', '', [{ transform: 'translate(-50%,-50%) scale(0.2)', opacity: 0.9 }, { transform: 'translate(-50%,-50%) scale(1.6)', opacity: 0 }], 700, 0);
    const count = flying > 34 ? 1 : flying > 18 ? 2 : 3;
    for (let i = 0; i < count; i++) {
      // up past the songbook into the dark above it, leaning towards the book on the way
      const up = Math.max(rand(300, 520), y0 - Math.max(40, br.top - host.top - 60)), dx = toBook * rand(0.2, 0.5) + rand(-110, 110), wob = rand(30, 70) * (Math.random() < 0.5 ? -1 : 1);
      const sc = rand(0.8, 1.35), rot = rand(-35, 35), dur = rand(1900, 3000);
      const at = (fx: number, fy: number, s: number, r: number) => `translate(-50%,-50%) translate(${fx.toFixed(1)}px, ${fy.toFixed(1)}px) scale(${s.toFixed(2)}) rotate(${r.toFixed(1)}deg)`;
      spawn(`pn-note ${HUES[Math.floor(Math.random() * HUES.length)]}`, GLYPHS[Math.floor(Math.random() * GLYPHS.length)], [
        { transform: at(0, 0, 0.25, 0), opacity: 0 },
        { transform: at(dx * 0.12 + wob * 0.5, -up * 0.16, sc, rot * 0.2), opacity: 1, offset: 0.14 },
        { transform: at(dx * 0.4 - wob, -up * 0.45, sc * 1.08, -rot * 0.4), opacity: 0.72, offset: 0.4 },   // a twinkle
        { transform: at(dx * 0.62 + wob * 0.6, -up * 0.66, sc, rot * 0.5), opacity: 1, offset: 0.58 },
        { transform: at(dx * 0.85 - wob * 0.3, -up * 0.86, sc * 0.92, -rot * 0.2), opacity: 0.75, offset: 0.8 },
        { transform: at(dx + wob * 0.4, -up, sc * 0.6, rot), opacity: 0 },
      ], dur, i * 90);
    }
    // sparks: tiny points of light that rise faster and wink out
    for (let i = 0; i < (flying > 30 ? 2 : 5); i++) {
      const up = rand(90, 220), dx = rand(-70, 70) + toBook * 0.15;
      spawn('pn-spark', '', [
        { transform: 'translate(-50%,-50%) translate(0px,0px) scale(0.4)', opacity: 0 },
        { transform: `translate(-50%,-50%) translate(${(dx * 0.3).toFixed(1)}px, ${(-up * 0.3).toFixed(1)}px) scale(1)`, opacity: 1, offset: 0.25 },
        { transform: `translate(-50%,-50%) translate(${(dx * 0.7).toFixed(1)}px, ${(-up * 0.7).toFixed(1)}px) scale(0.7)`, opacity: 0.3, offset: 0.6 },
        { transform: `translate(-50%,-50%) translate(${dx.toFixed(1)}px, ${(-up).toFixed(1)}px) scale(0.2)`, opacity: 0 },
      ], rand(700, 1300), rand(0, 220));
    }
  };

  const press = (k: HTMLElement) => {
    note(Number(k.dataset.midi));
    burst(k);
    k.classList.remove('is-down'); void k.offsetWidth; k.classList.add('is-down');
    const sp = spreads[song];
    const id = sp?.dataset.track;
    if (id && startedFor !== song) {   // her recording of the song on the page, once per page
      startedFor = song;
      const bus = window.__ilysia;
      if (bus && (bus.current() !== id || bus.audio.paused)) bus.play(id);
    }
  };
  let down = false;
  on(keysEl, 'pointerdown', (e: PointerEvent) => {
    const k = (e.target as HTMLElement).closest<HTMLElement>('.pk'); if (!k) return;
    e.preventDefault(); down = true; press(k);
  });
  on(keysEl, 'pointerover', (e: PointerEvent) => { if (!down) return; const k = (e.target as HTMLElement).closest<HTMLElement>('.pk'); if (k) press(k); });
  on(window, 'pointerup', () => { down = false; });
  on(window, 'pointercancel', () => { down = false; });
  on(keysEl, 'animationend', (e: AnimationEvent) => (e.target as HTMLElement).classList.remove('is-down'));

  // pages
  const show = (i: number) => {
    spreads.forEach((s, k) => { const cur = k === i; s.classList.toggle('is-current', cur); s.setAttribute('aria-hidden', String(!cur)); s.inert = !cur; });
    if (countEl) countEl.textContent = `${i + 1} / ${spreads.length}`;
  };
  const turn = (d: number) => {
    const next = (song + d + spreads.length) % spreads.length;
    if (turning || next === song) return;
    turning = true;
    const from = spreads[song], to = spreads[next];
    const leaf = from.querySelector<HTMLElement>(d > 0 ? '.pn-r' : '.pn-l')!;
    const land = to.querySelector<HTMLElement>(d > 0 ? '.pn-l' : '.pn-r')!;
    const fold = d > 0 ? 'left center' : 'right center';
    leaf.style.transformOrigin = fold;
    const a = leaf.animate([{ transform: 'scaleX(1)', filter: 'brightness(1)' }, { transform: 'scaleX(0)', filter: 'brightness(0.8)' }], { duration: 200, easing: 'ease-in' });
    a.onfinish = () => {
      song = next; show(song); opts.onSong?.(song);
      land.style.transformOrigin = d > 0 ? 'right center' : 'left center';
      const b = land.animate([{ transform: 'scaleX(0)', filter: 'brightness(0.8)' }, { transform: 'scaleX(1)', filter: 'brightness(1)' }], { duration: 220, easing: 'ease-out' });
      b.onfinish = () => { turning = false; };
    };
  };
  on(el.querySelector('[data-pn-prev]')!, 'click', () => turn(-1));
  on(el.querySelector('[data-pn-next]')!, 'click', () => turn(1));
  on(book, 'click', (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest('a, button')) return;
    const pg = t.closest<HTMLElement>('.pn-page'); if (!pg) return;
    turn(pg.classList.contains('pn-r') ? 1 : -1);
  });
  on(el.querySelector('[data-pn-back]')!, 'click', () => opts.onExit());
  on(document, 'keydown', (e: KeyboardEvent) => {
    if (!active || document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') { e.preventDefault(); opts.onExit(); }
    if (e.key === 'ArrowRight') { e.preventDefault(); e.stopImmediatePropagation(); turn(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopImmediatePropagation(); turn(-1); }
  }, { capture: true });
  show(0);

  let lastQ: Quads | null = null, lastBox: Box | null = null;
  const place = () => {
    if (!lastQ || !lastBox) return;
    const B = lastBox, P = (pts: number[][]) => pts.map(([x, y]) => [B.ox + x * B.dw, B.oy + y * B.dh]);
    book.style.transform = quadMatrix(520, 340, P(lastQ.sheet));
    keysEl.style.transform = quadMatrix(BW, BH, P(lastQ.keys));
  };
  return {
    get song() { return song; },
    get active() { return active; },
    /** the camera has arrived at the keys: lay the pages and keys over the picture */
    show(q: Quads, box: Box) {
      lastQ = q; lastBox = box; place();
      active = true; startedFor = -1;
      el.classList.add('is-on'); el.setAttribute('aria-hidden', 'false');
      el.querySelector<HTMLElement>('[data-pn-next]')?.focus({ preventScroll: true });
    },
    /** the picture moved (resize) */
    move(q: Quads, box: Box) { lastQ = q; lastBox = box; place(); },
    /** standing up: take them away at once (the camera moves next) */
    hide() { active = false; down = false; el.classList.remove('is-on'); el.setAttribute('aria-hidden', 'true'); },
    destroy() { cleanups.forEach((f) => f()); keysEl.textContent = ''; },
  };
}
