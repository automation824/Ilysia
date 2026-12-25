/**
 * Privacy page:
 * - the map's connecting lines (drawn between "You" and each destination, redrawn on resize; the hovered
 *   destination's line lights up)
 * - the keepsake box of notes: the three things the site keeps in your browser are index cards; pointing at a tab
 *   lifts its card (one photograph of the 3D box per card) and says what it remembers; the names are HTML laid on the
 *   tabs with a projective matrix3d (quads in data/notebox.json, carried on each tab)
 * - "See what happens when you…": a little token runs along the line to where your information goes (and back,
 *   for browsing); once by itself when the map comes into view, then whenever you press one
 * - the contents list (current section + reading bar)
 */
import { quadMatrix } from './quad';
import NB from '../data/notebox.json';

const NS = 'http://www.w3.org/2000/svg';
const ICONS: Record<string, string> = {
  site: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 15h5',
  forms: 'M4 6h16v12H4zM4 7l8 6 8-6',
  videos: 'M9 7v10l8-5z',
  links: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
};

export function initPrivacy(root: HTMLElement): () => void {
  const offs: Array<() => void> = [];
  const map = root.querySelector<HTMLElement>('[data-map]');
  const svg = root.querySelector<SVGSVGElement>('[data-map-lines]');
  const you = root.querySelector<HTMLElement>('[data-map-you]');
  const dests = Array.from(root.querySelectorAll<HTMLElement>('[data-dest]'));
  const paths = new Map<string, SVGPathElement>();

  const draw = () => {
    if (!map || !svg || !you || getComputedStyle(svg).display === 'none') return;
    const m = map.getBoundingClientRect();
    const y = you.getBoundingClientRect();
    svg.setAttribute('viewBox', `0 0 ${m.width} ${m.height}`);
    svg.replaceChildren();
    const x1 = y.right - m.left, y1 = y.top - m.top + y.height / 2;
    dests.forEach((d) => {
      const r = d.getBoundingClientRect();
      const x2 = r.left - m.left, y2 = r.top - m.top + r.height / 2;
      const dx = (x2 - x1) * 0.55;
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', `M${x1.toFixed(1)} ${y1.toFixed(1)}C${(x1 + dx).toFixed(1)} ${y1.toFixed(1)} ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`);
      if (d.classList.contains('is-hot') || d.classList.contains('is-live')) p.classList.add('is-hot');
      svg.append(p);
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', x2.toFixed(1)); c.setAttribute('cy', y2.toFixed(1)); c.setAttribute('r', '3.5');
      svg.append(c);
      paths.set(d.dataset.dest!, p);
    });
    const c0 = document.createElementNS(NS, 'circle');
    c0.setAttribute('cx', x1.toFixed(1)); c0.setAttribute('cy', y1.toFixed(1)); c0.setAttribute('r', '4.5');
    svg.append(c0);
  };
  if (map) {
    const ro = new ResizeObserver(() => draw());
    ro.observe(map);
    offs.push(() => ro.disconnect());
    document.fonts?.ready.then(draw);
    dests.forEach((d) => {
      const on = (v: boolean) => { d.classList.toggle('is-hot', v); paths.get(d.dataset.dest!)?.classList.toggle('is-hot', v || d.classList.contains('is-live')); };
      d.addEventListener('pointerenter', () => on(true));
      d.addEventListener('pointerleave', () => on(false));
      d.addEventListener('focusin', () => on(true));
      d.addEventListener('focusout', () => on(false));
    });
  }

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------- the keepsake box */
  const nbox = root.querySelector<HTMLElement>('[data-nbox]');
  if (nbox) {
    const imgs = Array.from(nbox.querySelectorAll<HTMLImageElement>('[data-nb-img]'));
    const tabs = Array.from(nbox.querySelectorAll<HTMLElement>('[data-nb-tab]'));
    const hots = Array.from(nbox.querySelectorAll<HTMLButtonElement>('[data-nb-hot]'));
    const capK = root.querySelector<HTMLElement>('[data-nb-k]')!, capW = root.querySelector<HTMLElement>('[data-nb-what]')!;
    const rows = Array.from(root.querySelectorAll<HTMLElement>('#browser .tr:not(.th)'));
    const cap0 = [capK.textContent!, capW.textContent!];
    const LW = 120, LH = 30;
    let lifted = -1, pinned = -1;
    // a label quad: the tab's slanted top corners pushed back out to a rectangle on the card's plane
    const labelQuad = (q: number[][], k: number) => {
      const [bl, br, tr, tl] = q.map(([x, y]) => [x * k, y * k]);
      const ext = (a: number[], b: number[], f: number) => [a[0] + (a[0] - b[0]) * f, a[1] + (a[1] - b[1]) * f];
      const f = 0.3 / 3.7;
      return [ext(tl, tr, f), ext(tr, tl, f), br, bl];
    };
    const place = (all = false) => {
      const k = nbox.clientWidth / NB.w || 1;
      tabs.forEach((t, i) => {
        const qs = JSON.parse(t.dataset.quads!);
        t.style.transform = quadMatrix(LW, LH, labelQuad(qs[lifted === i ? 1 : 0], k));
        if (all) {   // the hotspot covers the tab both down and lifted
          const xs = [...qs[0], ...qs[1]].map((p: number[]) => p[0] * k), ys = [...qs[0], ...qs[1]].map((p: number[]) => p[1] * k);
          const x0 = Math.min(...xs) - 4, x1 = Math.max(...xs) + 4, y0 = Math.min(...ys) - 4, y1 = Math.max(...ys) + 6;
          Object.assign(hots[i].style, { left: `${x0}px`, top: `${y0}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` });
        }
      });
    };
    const lift = (i: number) => {
      if (i === lifted) return;
      lifted = i;
      imgs.forEach((im) => im.classList.toggle('is-on', im.dataset.nbImg === (i < 0 ? 'rest' : String(i))));
      place();
      if (i < 0) { capK.textContent = cap0[0]; capW.textContent = cap0[1]; }
      else {
        const cells = rows[i]?.querySelectorAll('[role="cell"]');
        capK.textContent = tabs[i].textContent!.trim();
        capW.textContent = cells ? `${cells[1].textContent}. ${cells[2].textContent}.` : '';
      }
    };
    hots.forEach((t, i) => {
      t.addEventListener('pointerenter', () => lift(i));
      t.addEventListener('pointerleave', () => lift(pinned));
      t.addEventListener('focus', () => lift(i));
      t.addEventListener('blur', () => lift(pinned));
      // a tap or click keeps the card up (a second one puts it back); the table below has the details too
      t.addEventListener('click', () => { pinned = pinned === i ? -1 : i; hots.forEach((h, j) => h.setAttribute('aria-pressed', String(j === pinned))); lift(pinned === -1 ? i : pinned); if (pinned === -1) setTimeout(() => { if (pinned === -1) lift(-1); }, 900); });
    });
    // the lifted pictures are small; fetch them once the page is idle
    const warm = () => imgs.forEach((im) => { im.loading = 'eager'; im.decode?.().catch(() => {}); });
    const idle = (window as any).requestIdleCallback as ((cb: () => void) => number) | undefined;
    const h = idle ? idle(warm) : window.setTimeout(warm, 1500);
    offs.push(() => (idle ? (window as any).cancelIdleCallback?.(h) : clearTimeout(h)));
    place(true);
    const ro = new ResizeObserver(() => place(true)); ro.observe(nbox);
    offs.push(() => ro.disconnect());
  }

  /* ---------------- try it: where does it go? */
  const tryBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-try-act]'));
  const say = root.querySelector<HTMLElement>('[data-try-say]');
  const token = root.querySelector<HTMLElement>('[data-token]');
  if (map && token && say && tryBtns.length) {
    const say0 = say.textContent;
    let raf = 0, auto = true, active = '';
    const autoT: number[] = [];
    const clearRun = () => { cancelAnimationFrame(raf); token.style.opacity = '0'; dests.forEach((d) => d.classList.remove('is-live', 'is-land')); paths.forEach((p) => p.classList.remove('is-hot')); };
    const run = (id: string) => {
      clearRun();
      active = id;
      tryBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tryAct === id)));
      const btn = tryBtns.find((b) => b.dataset.tryAct === id)!;
      say.textContent = btn.dataset.say!;
      const dest = dests.find((d) => d.dataset.dest === id);
      const path = paths.get(id);
      dest?.classList.add('is-live');
      path?.classList.add('is-hot');
      if (reduced || !path || getComputedStyle(map.querySelector('[data-map-lines]')!).display === 'none') return;
      token.innerHTML = `<svg viewBox="0 0 24 24"><path d="${ICONS[id]}"/></svg>`;
      const len = path.getTotalLength();
      const back = id === 'site';                // pages come to you; everything else goes out from you
      const trips = back ? 2 : 1, dur = back ? 850 : 1100, gap = dur + 120;   // one after the other
      const t0 = performance.now();
      const step = (now: number) => {
        let any = false, shown = false;
        for (let k = 0; k < trips; k++) {
          const t = (now - t0 - k * gap) / dur;
          if (t < 0) { any = true; continue; }
          if (t > 1) continue;
          any = true;
          if (shown) continue;                     // one token on screen; the next trip follows it
          shown = true;
          const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
          const pt = path.getPointAtLength(len * (back ? 1 - e : e));
          token.style.transform = `translate(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px)`;
          token.style.opacity = String(Math.min(1, t * 6, (1 - t) * 6));
        }
        if (!shown) token.style.opacity = '0';
        if (any) raf = requestAnimationFrame(step);
        else if (!back) { dest?.classList.add('is-land'); }
      };
      raf = requestAnimationFrame(step);
    };
    tryBtns.forEach((b) => b.addEventListener('click', () => {
      auto = false; autoT.forEach(clearTimeout);
      if (active === b.dataset.tryAct && b.getAttribute('aria-pressed') === 'true') { clearRun(); active = ''; b.setAttribute('aria-pressed', 'false'); say.textContent = say0; return; }
      run(b.dataset.tryAct!);
    }));
    // once by itself, the first time the map is well in view
    if (!reduced) {
      const io = new IntersectionObserver(([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        tryBtns.forEach((b, i) => autoT.push(window.setTimeout(() => { if (auto) run(b.dataset.tryAct!); }, 900 + i * 2300)));
        autoT.push(window.setTimeout(() => { if (auto) { clearRun(); active = ''; tryBtns.forEach((b) => b.setAttribute('aria-pressed', 'false')); say.textContent = say0; } }, 900 + tryBtns.length * 2300 + 600));
      }, { threshold: 0.55 });
      io.observe(map);
      offs.push(() => io.disconnect());
    }
    offs.push(() => { clearRun(); autoT.forEach(clearTimeout); });
  }

  // contents: the section being read, and how far down the page you are
  const links = Array.from(root.querySelectorAll<HTMLAnchorElement>('[data-toc-link]'));
  const secs = Array.from(root.querySelectorAll<HTMLElement>('[data-sec]'));
  const bar = root.querySelector<HTMLElement>('[data-toc-bar]');
  const text = root.querySelector<HTMLElement>('.pv-text');
  if (links.length && secs.length) {
    const visible = new Set<string>();
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => (e.isIntersecting ? visible.add(e.target.id) : visible.delete(e.target.id)));
      const current = secs.find((s) => visible.has(s.id))?.id;
      if (current) links.forEach((a) => { const on = a.dataset.tocLink === current; a.classList.toggle('is-on', on); if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    }, { rootMargin: '-25% 0px -55% 0px' });
    secs.forEach((s) => io.observe(s));
    offs.push(() => io.disconnect());
    let queued = false;
    const onScroll = () => {
      if (queued || !bar || !text) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        const r = text.getBoundingClientRect();
        const p = Math.min(1, Math.max(0, (innerHeight * 0.4 - r.top) / Math.max(1, r.height - innerHeight * 0.3)));
        bar.style.transform = `scaleX(${p.toFixed(3)})`;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    offs.push(() => window.removeEventListener('scroll', onScroll));
  }

  return () => offs.forEach((fn) => fn());
}
