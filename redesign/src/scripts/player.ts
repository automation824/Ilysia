/**
 * Persistent audio player (components/Player.astro). The player element is kept across page navigations
 * (transition:persist), so this module runs once and keeps playing between pages.
 * - any element with [data-play="<trackId>"] toggles that track
 * - any [data-wave="<trackId>"] / [data-seek] / [data-time-cur] on a page mirrors progress
 * - publishes a smoothed music level (and spectrum) on window.__ilysia for the page visuals
 * The pocket record player: the record spins while playing, the tonearm follows the song's position, the
 * glow behind the record follows the music, the waveform seeks (click or drag, with a time tip), previous /
 * next, "On this record" panel. Minimising keeps the music playing (the sleeve shows the title + a ring).
 */
type Track = { id: string; title: string; src: string; duration: number; peaks: number[]; spotify: string };

const root = document.querySelector<HTMLElement>('[data-player]');
const ARM_REST = -24, ARM_START = -2, ARM_END = 22;   // degrees: off the record, outer groove, inner groove

export function initPlayer() {
  if (!root || root.dataset.ready) return;
  root.dataset.ready = '1';

  const { tracks, art } = JSON.parse(root.dataset.payload || '{}') as { tracks: Track[]; art: string };
  const q = <T extends Element = HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const audio = q<HTMLAudioElement>('[data-audio]');
  const titleEl = q('[data-p-title]');
  const timeEl = q('[data-p-time]');
  const durEl = q('[data-p-dur]');
  const waveEl = q('[data-p-wave]');
  const dimEl = q('[data-w-dim]');
  const litEl = q('[data-w-lit]');
  const tipEl = q('[data-w-tip]');
  const armEl = q<SVGSVGElement>('[data-p-arm]');
  const glowEl = q('[data-p-glow]');
  const ringEl = q<SVGCircleElement>('[data-l-ring]');
  const lk = q('[data-l-k]');
  const lt = q('[data-l-t]');
  const queueBtn = q<HTMLButtonElement>('[data-p-queue]');
  const queueBox = q('[data-p-queuebox]');

  let current: Track | null = null;
  let actx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let bins: Uint8Array<ArrayBuffer> | null = null;

  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const byId = (id: string) => tracks.find((t) => t.id === id) || tracks[0];
  const indexOf = () => Math.max(0, tracks.findIndex((t) => t.id === current?.id));
  const dur = () => audio.duration || current?.duration || 0;

  function buildBars(el: HTMLElement, peaks: number[], n: number) {
    const step = peaks.length / n;
    el.innerHTML = Array.from({ length: n }, (_, i) => {
      const p = peaks[Math.floor(i * step)];
      return `<i style="height:${Math.max(8, p * 100)}%"></i>`;
    }).join('');
  }

  /* a title too long for the deck drifts sideways while it plays */
  function fitTitle() {
    requestAnimationFrame(() => {
      const wrap = titleEl.parentElement!;
      const over = titleEl.scrollWidth - wrap.clientWidth;
      root!.classList.toggle('is-long', over > 4);
      root!.style.setProperty('--mq', `${Math.max(0, over + 12)}px`);
      root!.style.setProperty('--mq-t', `${Math.max(6, over / 14)}s`);
    });
  }

  function setTrack(t: Track) {
    current = t;
    audio.src = t.src;
    titleEl.textContent = t.title;
    durEl.textContent = fmt(t.duration);
    buildBars(dimEl, t.peaks, 56);
    buildBars(litEl, t.peaks, 56);
    root!.classList.add('has-track');
    root!.querySelectorAll<HTMLElement>('[data-p-pick]').forEach((b) => {
      b.classList.toggle('is-current', b.dataset.pPick === t.id);
      if (b.dataset.pPick === t.id) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
    fitTitle();
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title, artist: 'Ilysia Pierce', album: 'Blessed',
        artwork: [{ src: art, sizes: '512x512', type: 'image/jpeg' }],
      });
    }
  }

  function ensureAnalyser() {
    if (actx) { actx.state === 'suspended' && actx.resume(); return; }
    try {
      actx = new AudioContext();
      const src = actx.createMediaElementSource(audio);
      analyser = actx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.75;
      src.connect(analyser);
      analyser.connect(actx.destination);
      bins = new Uint8Array(analyser.frequencyBinCount);
    } catch { /* level stays 0 — visuals just don't react */ }
  }

  const open = (v: boolean) => {
    root!.classList.toggle('is-active', v);
    if (v) document.documentElement.style.setProperty('--player-space', '90px');
    else { document.documentElement.style.removeProperty('--player-space'); showQueue(false); }
    if (v) fitTitle();
  };

  async function play(id?: string, expand = true) {
    const t = id ? byId(id) : current || tracks[0];
    if (!current || current.id !== t.id) setTrack(t);
    if (expand) open(true);
    ensureAnalyser();
    document.querySelectorAll<HTMLVideoElement>('video').forEach((v) => v.pause());
    try { await audio.play(); } catch { /* blocked: UI stays paused */ }
  }

  function toggle(id?: string) {
    if (id && current?.id !== id) return play(id);
    audio.paused ? play(id) : audio.pause();
  }

  function seekTo(id: string, ratio: number) {
    const t = byId(id);
    if (!current || current.id !== t.id) setTrack(t);
    const go = () => { audio.currentTime = Math.max(0, Math.min(1, ratio)) * (audio.duration || t.duration); syncProgress(); };
    audio.readyState >= 1 ? go() : audio.addEventListener('loadedmetadata', go, { once: true });
    play(t.id);
  }

  const next = (expand = true) => play(tracks[(indexOf() + 1) % tracks.length].id, expand);
  const prev = () => {
    if (audio.currentTime > 3) { audio.currentTime = 0; syncProgress(); return; }
    play(tracks[(indexOf() - 1 + tracks.length) % tracks.length].id);
  };

  // a small bus for page visuals (embers, voice lines, the turntable): level + spectrum + controls
  window.__ilysia = {
    level: 0,
    bins: null,
    audio,
    current: () => current?.id ?? null,
    play: (id?: string) => play(id),
    toggle: (id?: string) => toggle(id),
    seek: (id: string, ratio: number) => seekTo(id, ratio),
  };

  // ------------------------------------------------------------ UI sync
  function syncButtons() {
    const playing = !audio.paused;
    root!.classList.toggle('is-playing', playing);
    document.querySelectorAll<HTMLElement>('[data-play]').forEach((b) => {
      const on = playing && b.dataset.play === current?.id;
      b.classList.toggle('is-playing', on);
      b.setAttribute('aria-pressed', String(on));
    });
    q('[data-p-toggle]').setAttribute('aria-label', playing ? 'Pause' : 'Play');
    // the sleeve says what is playing
    lk.textContent = current ? (playing ? 'Now playing' : 'Paused') : 'Listen to';
    lt.textContent = current ? current.title : 'Blessed';
    q('[data-player-launch]').setAttribute('aria-label', current ? `${playing ? 'Now playing' : 'Paused'}: ${current.title}. Open the player` : 'Listen to Blessed');
    if (!playing) glowEl.style.opacity = '0';
  }

  function syncProgress() {
    if (!current) return;
    const d = dur();
    const p = d ? Math.min(1, audio.currentTime / d) : 0;
    timeEl.textContent = fmt(audio.currentTime);
    waveEl.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    waveEl.setAttribute('aria-valuetext', `${fmt(audio.currentTime)} of ${fmt(d)}`);
    litEl.style.setProperty('--p', `${(p * 100).toFixed(2)}%`);
    ringEl.style.setProperty('--ring', String(100 - p * 100));
    armEl.style.setProperty('--arm', `${ARM_START + (ARM_END - ARM_START) * p}deg`);
    const mark = (el: Element) => {
      const bars = el.children;
      const lit = Math.round(p * bars.length);
      for (let i = 0; i < bars.length; i++) bars[i].classList.toggle('on', i < lit);
    };
    document.querySelectorAll(`[data-wave="${current.id}"] [data-seek]`).forEach(mark);
    document.querySelectorAll(`[data-time-cur="${current.id}"]`).forEach((el) => (el.textContent = fmt(audio.currentTime)));
  }

  audio.addEventListener('play', syncButtons);
  audio.addEventListener('pause', syncButtons);
  audio.addEventListener('timeupdate', syncProgress);
  audio.addEventListener('loadedmetadata', () => {
    durEl.textContent = fmt(dur());
    // the file's own length (the listed one can differ by a second)
    const row = root!.querySelector(`[data-p-pick="${current?.id}"] .q-d`);
    if (row && audio.duration) row.textContent = fmt(audio.duration);
  });
  // the next song starts by itself, without opening a minimised player
  audio.addEventListener('ended', () => next(root!.classList.contains('is-active')));

  // ------------------------------------------------------------ events (delegated, so they work on every page)
  document.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    const btn = el.closest<HTMLElement>('[data-play]');
    if (btn) { e.preventDefault(); toggle(btn.dataset.play); return; }
    const seek = el.closest<HTMLElement>('[data-seek]');
    if (seek) {
      const r = seek.getBoundingClientRect();
      seekTo(seek.dataset.seek!, ((e as MouseEvent).clientX - r.left) / r.width);
    }
    // a click anywhere else closes "On this record"
    if (!queueBox.hidden && !el.closest('[data-p-queuebox], [data-p-queue]')) showQueue(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !queueBox.hidden) { showQueue(false); queueBtn.focus(); return; }
    const seek = (e.target as HTMLElement).closest?.('[data-seek], [data-p-wave]');
    if (!seek || !current || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'Home') audio.currentTime = 0;
    else if (e.key === 'End') audio.currentTime = Math.max(0, dur() - 1);
    else audio.currentTime += e.key === 'ArrowRight' ? 5 : -5;
    syncProgress();
  });

  q('[data-player-launch]').addEventListener('click', () => {
    if (current && !audio.paused) open(true);
    else play();
  });
  q('[data-p-toggle]').addEventListener('click', () => toggle());
  q('[data-p-next]').addEventListener('click', () => next());
  q('[data-p-prev]').addEventListener('click', prev);
  q('[data-p-close]').addEventListener('click', () => { open(false); q<HTMLElement>('[data-player-launch]').focus(); });
  root.querySelectorAll<HTMLElement>('[data-p-pick]').forEach((b) => b.addEventListener('click', () => {
    if (current?.id === b.dataset.pPick) toggle(); else play(b.dataset.pPick);
  }));

  function showQueue(v: boolean) {
    queueBox.hidden = !v;
    queueBtn.setAttribute('aria-expanded', String(v));
  }
  queueBtn.addEventListener('click', () => showQueue(queueBox.hidden));

  // the waveform: hover shows the time under the pointer; click or drag to seek
  const ratioAt = (x: number) => { const r = waveEl.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)); };
  const hover = (x: number) => {
    const k = ratioAt(x);
    waveEl.style.setProperty('--tx', `${(k * 100).toFixed(2)}%`);
    tipEl.textContent = fmt(k * (dur() || tracks[0].duration));
    waveEl.classList.add('is-hover');
  };
  let dragging = false;
  waveEl.addEventListener('pointerdown', (e) => {
    if (!current) return;
    dragging = true;
    waveEl.setPointerCapture(e.pointerId);
    hover(e.clientX);
  });
  waveEl.addEventListener('pointermove', (e) => {
    hover(e.clientX);
    if (dragging) litEl.style.setProperty('--p', `${(ratioAt(e.clientX) * 100).toFixed(2)}%`);
  });
  waveEl.addEventListener('pointerup', (e) => {
    if (!dragging || !current) return;
    dragging = false;
    seekTo(current.id, ratioAt(e.clientX));
  });
  waveEl.addEventListener('pointercancel', () => { dragging = false; });
  waveEl.addEventListener('pointerleave', () => { if (!dragging) waveEl.classList.remove('is-hover'); });

  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    ms.setActionHandler('play', () => play(undefined, false));
    ms.setActionHandler('pause', () => audio.pause());
    ms.setActionHandler('nexttrack', () => next(false));
    ms.setActionHandler('previoustrack', () => prev());
    try { ms.setActionHandler('seekto', (d) => { if (d.seekTime != null) { audio.currentTime = d.seekTime; syncProgress(); } }); } catch { /* not supported */ }
  }

  // ------------------------------------------------------------ music level for the visuals (+ the glow)
  let glowShown = -1;
  (function loop() {
    let target = 0;
    if (analyser && bins && !audio.paused) {
      analyser.getByteFrequencyData(bins);
      window.__ilysia!.bins = bins;
      let sum = 0;
      for (let i = 2; i < 40; i++) sum += bins[i];
      target = Math.min(1, (sum / (38 * 255)) * 1.6);
    }
    const lvl = window.__ilysia!.level;
    window.__ilysia!.level = lvl + (target - lvl) * 0.2;
    if (!audio.paused && root!.classList.contains('is-active')) {
      const g = Math.round((0.2 + window.__ilysia!.level * 0.8) * 50) / 50;   // only small steps reach the style
      if (g !== glowShown) { glowShown = g; glowEl.style.opacity = String(g); }
    } else glowShown = -1;
    requestAnimationFrame(loop);
  })();

  // pages swapped in by the router: reflect current state on their buttons/waveforms
  document.addEventListener('astro:page-load', () => { syncButtons(); syncProgress(); });
  armEl.style.setProperty('--arm', `${ARM_REST}deg`);
}
