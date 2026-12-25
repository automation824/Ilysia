/**
 * Gallery grid view = a light table of slide mounts (pages/gallery.astro, [data-lt]).
 * - A loupe follows the pointer over the slides and shows the photo under it about 2.6× closer (the 840 px
 *   copy from the slide's srcset, mapped the way object-fit: cover shows it in the window). Fine pointers only.
 * - Slides settle onto the table as their rows come into view (with motion).
 * Clicking a slide opens it in the projector (projector.ts); filters are in ui.ts gallery().
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

const ZOOM = 2.6;

export function initLightTable(table: HTMLElement): () => void {
  const offs: Array<() => void> = [];
  const html = document.documentElement;

  /* ---------- the loupe */
  const loupe = table.querySelector<HTMLElement>('[data-loupe]');
  const lens = table.querySelector<HTMLElement>('[data-loupe-img]');
  if (loupe && lens && matchMedia('(pointer: fine)').matches) {
    let cur: HTMLAnchorElement | null = null, raf = 0, cx = 0, cy = 0;
    const R = 89;   // inner radius (190 px across, 6 px rim)
    const paint = () => {
      raf = 0;
      const el = document.elementFromPoint(cx, cy)?.closest<HTMLAnchorElement>('.tile') ?? null;
      const img = el?.querySelector('img');
      if (!el || !img || !table.contains(el)) { loupe.classList.remove('is-on'); cur = null; return; }
      if (el !== cur) {
        cur = el;
        const mid = (img.getAttribute('srcset') || '').split(',').map((x) => x.trim().split(' ')[0])[1] || img.currentSrc || img.src;
        lens.style.backgroundImage = `url("${mid}")`;
      }
      const t = table.getBoundingClientRect(), w = img.getBoundingClientRect();
      // the photo as object-fit: cover shows it inside the window
      const nw = Number(el.dataset.w) || w.width, nh = Number(el.dataset.h) || w.height;
      const k = Math.max(w.width / nw, w.height / nh);
      const dw = nw * k, dh = nh * k, ox = (w.width - dw) / 2, oy = (w.height - dh) / 2;
      const ix = cx - w.left - ox, iy = cy - w.top - oy;
      lens.style.backgroundSize = `${(dw * ZOOM).toFixed(0)}px ${(dh * ZOOM).toFixed(0)}px`;
      lens.style.backgroundPosition = `${(R - ix * ZOOM).toFixed(1)}px ${(R - iy * ZOOM).toFixed(1)}px`;
      loupe.style.transform = `translate(${(cx - t.left).toFixed(1)}px, ${(cy - t.top).toFixed(1)}px)`;
      loupe.classList.add('is-on');
    };
    const onMove = (e: PointerEvent) => { cx = e.clientX; cy = e.clientY; if (!raf) raf = requestAnimationFrame(paint); };
    const onLeave = () => { loupe.classList.remove('is-on'); cur = null; };
    const onScroll = () => { if (loupe.classList.contains('is-on') && !raf) raf = requestAnimationFrame(paint); };
    table.addEventListener('pointermove', onMove, { passive: true });
    table.addEventListener('pointerleave', onLeave);
    addEventListener('scroll', onScroll, { passive: true });
    offs.push(() => { cancelAnimationFrame(raf); table.removeEventListener('pointermove', onMove); table.removeEventListener('pointerleave', onLeave); removeEventListener('scroll', onScroll); });
  }

  /* ---------- slides settle onto the table */
  if (html.classList.contains('js-motion')) {
    const tiles = Array.from(table.querySelectorAll<HTMLElement>('.tile'));
    gsap.set(tiles, { opacity: 0, y: -18 });
    const batch = ScrollTrigger.batch(tiles, {
      start: 'top 92%', once: true,
      onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, duration: 0.7, ease: 'back.out(1.6)', stagger: 0.035, overwrite: true, clearProps: 'transform,opacity' }),
    });
    offs.push(() => batch.forEach((st) => st.kill()));
  }
  return () => offs.forEach((f) => f());
}
