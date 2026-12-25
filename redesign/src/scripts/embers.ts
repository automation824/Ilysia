/**
 * Candle-ember particles + flickering glow for the hero (raw WebGL1, no deps).
 * - particles rise, sway and flicker like sparks from candle flames
 * - they drift away from the pointer
 * - glow + speed respond to the music level published by the player (window.__ilysia.level)
 * Returns a cleanup function.
 */
declare global {
  interface Window {
    __ilysia?: {
      level: number;
      bins: Uint8Array | null;
      audio: HTMLAudioElement;
      current: () => string | null;
      play: (id?: string) => Promise<void> | void;
      toggle: (id?: string) => Promise<void> | void;
      seek: (id: string, ratio: number) => void;
    };
  }
}

const VERT_P = `
attribute vec4 aSeed;
uniform float uTime; uniform vec2 uRes; uniform vec2 uMouse; uniform float uLevel; uniform float uDpr;
varying float vAlpha; varying float vHue;
void main(){
  float speed = mix(0.018, 0.075, aSeed.y) * (1.0 + uLevel * 1.4);
  float life = fract(aSeed.w + uTime * speed);
  float y = mix(-0.06, 1.06, life);
  float sway = sin(uTime * (0.5 + aSeed.y) + aSeed.w * 6.2831) * 0.018
             + sin(uTime * 0.21 + aSeed.x * 11.0) * 0.045 * life;
  vec2 p = vec2(aSeed.x + sway, y);
  float aspect = uRes.x / uRes.y;
  vec2 d = (p - uMouse) * vec2(aspect, 1.0);
  float dist = length(d);
  p += (d / max(dist, 1e-4)) * vec2(1.0 / aspect, 1.0) * 0.07 * smoothstep(0.22, 0.0, dist);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
  float flick = 0.7 + 0.3 * sin(uTime * (2.5 + aSeed.y * 6.0) + aSeed.w * 40.0);
  vAlpha = smoothstep(0.0, 0.1, life) * (1.0 - smoothstep(0.55, 1.0, life)) * flick * (0.6 + uLevel * 0.7);
  vHue = aSeed.z;
  float s = aSeed.z * aSeed.z * aSeed.z;
  gl_PointSize = (1.4 + s * 9.0) * uDpr * (1.0 + uLevel * 0.6);
}`;

const FRAG_P = `
precision mediump float;
varying float vAlpha; varying float vHue;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float a = exp(-dot(c, c) * 16.0) * vAlpha;
  vec3 col = mix(vec3(1.0, 0.43, 0.18), vec3(1.0, 0.82, 0.52), vHue);
  gl_FragColor = vec4(col * a, a);
}`;

const VERT_Q = `attribute vec2 aPos; void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }`;
const FRAG_Q = `
precision mediump float;
uniform vec2 uRes; uniform vec2 uCenter; uniform float uTime; uniform float uLevel;
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 d = (uv - uCenter) * vec2(uRes.x / uRes.y, 1.0);
  float r = dot(d, d);
  float flick = 0.92 + 0.05 * sin(uTime * 7.3) + 0.03 * sin(uTime * 13.1 + 1.7);
  float g = exp(-r * 4.2) * (0.13 + uLevel * 0.32) * flick;
  gl_FragColor = vec4(vec3(1.0, 0.64, 0.3) * g, g);
}`;

function compile(gl: WebGLRenderingContext, vs: string, fs: string) {
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
  return p;
}

export function initEmbers(canvas: HTMLCanvasElement, anchor?: HTMLElement | null): () => void {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl) return () => {};

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = matchMedia('(max-width: 900px)').matches;
  const COUNT = small ? 120 : 260;

  let pProg: WebGLProgram, qProg: WebGLProgram;
  try {
    pProg = compile(gl, VERT_P, FRAG_P);
    qProg = compile(gl, VERT_Q, FRAG_Q);
  } catch {
    return () => {};
  }

  // particles: (x, speed, size/hue, phase)
  const seeds = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) {
    seeds[i * 4] = Math.random();
    seeds[i * 4 + 1] = Math.random();
    seeds[i * 4 + 2] = Math.random();
    seeds[i * 4 + 3] = Math.random();
  }
  const pBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, pBuf);
  gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
  const qBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, qBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  const U = (p: WebGLProgram, n: string) => gl.getUniformLocation(p, n);
  const pu = { time: U(pProg, 'uTime'), res: U(pProg, 'uRes'), mouse: U(pProg, 'uMouse'), level: U(pProg, 'uLevel'), dpr: U(pProg, 'uDpr') };
  const qu = { time: U(qProg, 'uTime'), res: U(qProg, 'uRes'), center: U(qProg, 'uCenter'), level: U(qProg, 'uLevel') };
  const aSeed = gl.getAttribLocation(pProg, 'aSeed');
  const aPos = gl.getAttribLocation(qProg, 'aPos');

  const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
  let W = 1, H = 1;
  const center = [0.7, 0.55];
  const mouse = { x: -1, y: -1, tx: -1, ty: -1 };
  let level = 0;

  function resize() {
    const r = canvas.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width * dpr));
    H = Math.max(1, Math.round(r.height * dpr));
    canvas.width = W; canvas.height = H;
    gl!.viewport(0, 0, W, H);
    if (anchor) {
      const a = anchor.getBoundingClientRect();
      center[0] = (a.left + a.width / 2 - r.left) / r.width;
      center[1] = 1 - (a.top + a.height * 0.42 - r.top) / r.height;
    }
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  const onMove = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    mouse.tx = (e.clientX - r.left) / r.width;
    mouse.ty = 1 - (e.clientY - r.top) / r.height;
  };
  window.addEventListener('pointermove', onMove, { passive: true });

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);

  let raf = 0, visible = true, running = false;
  const t0 = performance.now();

  function frame(now: number) {
    const t = (now - t0) / 1000;
    const target = window.__ilysia?.level ?? 0;
    level += (target - level) * 0.12;
    mouse.x += (mouse.tx - mouse.x) * 0.08;
    mouse.y += (mouse.ty - mouse.y) * 0.08;

    gl!.clearColor(0, 0, 0, 0);
    gl!.clear(gl!.COLOR_BUFFER_BIT);

    gl!.useProgram(qProg);
    gl!.bindBuffer(gl!.ARRAY_BUFFER, qBuf);
    gl!.enableVertexAttribArray(aPos);
    gl!.vertexAttribPointer(aPos, 2, gl!.FLOAT, false, 0, 0);
    gl!.uniform2f(qu.res, W, H);
    gl!.uniform2f(qu.center, center[0], center[1]);
    gl!.uniform1f(qu.time, t);
    gl!.uniform1f(qu.level, level);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    gl!.disableVertexAttribArray(aPos);

    gl!.useProgram(pProg);
    gl!.bindBuffer(gl!.ARRAY_BUFFER, pBuf);
    gl!.enableVertexAttribArray(aSeed);
    gl!.vertexAttribPointer(aSeed, 4, gl!.FLOAT, false, 0, 0);
    gl!.uniform1f(pu.time, t);
    gl!.uniform2f(pu.res, W, H);
    gl!.uniform2f(pu.mouse, mouse.x, mouse.y);
    gl!.uniform1f(pu.level, level);
    gl!.uniform1f(pu.dpr, dpr);
    gl!.drawArrays(gl!.POINTS, 0, COUNT);
    gl!.disableVertexAttribArray(aSeed);

    if (running) raf = requestAnimationFrame(frame);
  }

  function start() {
    if (running || reduced) return;
    running = true;
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    visible && !document.hidden ? start() : stop();
  });
  io.observe(canvas);
  const onVis = () => (visible && !document.hidden ? start() : stop());
  document.addEventListener('visibilitychange', onVis);

  if (reduced) frame(t0 + 8000); // one still frame
  else start();

  return () => {
    stop();
    io.disconnect();
    ro.disconnect();
    window.removeEventListener('pointermove', onMove);
    document.removeEventListener('visibilitychange', onVis);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  };
}
