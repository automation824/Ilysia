/**
 * Falling cherry-blossom petals on a plain 2D canvas: no WebGL needed, cheap on CPU-only machines.
 * Used on inner-page heroes and as the homepage fallback. Returns a cleanup function.
 */
type Petal = { x: number; y: number; vx: number; vy: number; r: number; vr: number; s: number; ph: number; vph: number; sprite: number; z: number };

function sprite(color: string, edge: string, size: number) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.translate(size / 2, size / 2);
  const grad = g.createLinearGradient(0, -size / 2, 0, size / 2);
  grad.addColorStop(0, color);
  grad.addColorStop(1, edge);
  g.fillStyle = grad;
  g.beginPath(); // petal: rounded teardrop with a small notch at the tip
  g.moveTo(0, size * 0.42);
  g.bezierCurveTo(size * 0.42, size * 0.18, size * 0.3, -size * 0.38, size * 0.06, -size * 0.42);
  g.lineTo(0, -size * 0.34);
  g.lineTo(-size * 0.06, -size * 0.42);
  g.bezierCurveTo(-size * 0.3, -size * 0.38, -size * 0.42, size * 0.18, 0, size * 0.42);
  g.fill();
  return c;
}

export function initPetals(canvas: HTMLCanvasElement, opts: { count?: number; opacity?: number } = {}): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = matchMedia('(max-width: 700px)').matches;
  const N = Math.round((opts.count ?? 28) * (small ? 0.55 : 1));
  const sprites = [
    sprite('#ffd6e4', '#f3a7c2', 40), sprite('#ffc4d8', '#e98aab', 40),
    sprite('#fde8ef', '#f6b9cf', 40), sprite('#f6c8f0', '#c9a3e8', 40),
  ];
  let W = 0, H = 0, raf = 0, running = false, last = performance.now();
  let wind = 0, windT = 0, px = -1;
  const petals: Petal[] = [];
  const spawn = (p: Partial<Petal> = {}): Petal => {
    const z = 0.45 + Math.random() * 0.75; // depth: bigger = nearer
    return {
      x: Math.random() * W, y: -20 - Math.random() * H * 0.3,
      vx: 12 + Math.random() * 22, vy: (26 + Math.random() * 30) * z,
      r: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 1.6,
      s: (8 + Math.random() * 9) * z, ph: Math.random() * 6.28, vph: 1.5 + Math.random() * 2.5,
      sprite: (Math.random() * sprites.length) | 0, z, ...p,
    };
  };
  function resize() {
    const r = canvas.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
    canvas.width = W; canvas.height = H; // 1x pixels: plenty for soft petals, light on the CPU
  }
  resize();
  for (let i = 0; i < N; i++) petals.push(spawn({ y: Math.random() * H }));

  function draw(dt: number) {
    ctx!.clearRect(0, 0, W, H);
    windT += (wind - windT) * 0.04;
    wind *= 0.96;
    for (const p of petals) {
      p.ph += p.vph * dt;
      p.x += (p.vx + windT * p.z + Math.sin(p.ph) * 18) * dt;
      p.y += p.vy * dt;
      p.r += p.vr * dt;
      if (p.y > H + 30 || p.x > W + 40 || p.x < -60) Object.assign(p, spawn({ x: Math.random() * W * 1.1 - W * 0.1 }));
      const flip = 0.25 + 0.75 * Math.abs(Math.cos(p.ph));
      ctx!.setTransform(Math.cos(p.r) * flip, Math.sin(p.r) * flip, -Math.sin(p.r), Math.cos(p.r), p.x, p.y);
      ctx!.globalAlpha = (opts.opacity ?? 0.9) * Math.min(1, 0.45 + p.z * 0.5);
      ctx!.drawImage(sprites[p.sprite], -p.s / 2, -p.s / 2, p.s, p.s);
    }
    ctx!.setTransform(1, 0, 0, 1, 0, 0);
  }
  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    draw(dt);
    if (running) raf = requestAnimationFrame(frame);
  }
  const start = () => { if (running || reduced) return; running = true; last = performance.now(); raf = requestAnimationFrame(frame); };
  const stop = () => { running = false; cancelAnimationFrame(raf); };

  const onMove = (e: PointerEvent) => {
    if (px >= 0) wind = Math.max(-260, Math.min(260, wind + (e.clientX - px) * 4));
    px = e.clientX;
  };
  window.addEventListener('pointermove', onMove, { passive: true });
  const ro = new ResizeObserver(resize); ro.observe(canvas);
  const io = new IntersectionObserver(([e]) => (e.isIntersecting && !document.hidden ? start() : stop()));
  io.observe(canvas);
  const onVis = () => (document.hidden ? stop() : start());
  document.addEventListener('visibilitychange', onVis);
  if (reduced) draw(0);

  return () => { stop(); io.disconnect(); ro.disconnect(); window.removeEventListener('pointermove', onMove); document.removeEventListener('visibilitychange', onVis); };
}
