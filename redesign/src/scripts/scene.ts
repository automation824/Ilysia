/**
 * Homepage "living painting" + walk-in tour (WebGL2).
 *  scroll 0 → .33  walk down the street towards the house (depth-aware dolly + mouse parallax)
 *  .27 → .38       the door folds open toward its hinge, warm light pours out
 *  .36 → .485      step through the doorway into warm light
 *  .48 → 1         inside: a timber-framed round room; her photos hang on the walls, scrolling turns you around
 * Painting effects: windows light up one by one (and pulse with the music), stars, cloud shimmer,
 * shooting star, rippling river, blossom petals + fireflies. Without WebGL2 / with reduced motion the
 * section stays a still painting with 2D petals and the DOM room (#inside) is used instead.
 */
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { lenis } from './motion';
import { initPetals } from './petals';
import type { Room } from './room3d';
import { LOOK, LOOK_WALKING, lookCurve } from './look';
import { initPiano } from './piano';
import { T, DREF, SEQ_LOOK_END, bindLook, initNotes, looked, project, streetLayers, streetUI, streetView, walkIn, zdOf, type Anchors, type View } from './street';
import type { WebGLRenderer } from 'three';

type Frame = { caption: string; aspect: number; uv: number[]; full: string };
type Door = { x0: number; x1: number; y0: number; y1: number; archCy: number; imageW: number; imageH: number };

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export const ROOM_START = 0.398;
/** from here on the room can be clicked, dragged round and explored (the first stop sits just before roomIn ends) */
const IN_ROOM = T.walk[0] - 0.003;
/** the wheel only takes you down the street, through the door and in: the section scrolls through T's units up to here
 *  (a short rest inside, then the page goes on). Inside, the walk round the room is its own state (walker). */
const SCROLL_SPAN = 0.48;
/** where you stand on the walk round the room, 0 (the doorway) … 1 (looking back): moved by the arrows, the stop dots
 *  and clicks on photos (not by the wheel), as an eased camera move */
function makeWalker() {
  const w = { target: 0, prog: 0, from: 0, to: 0, t0: 0, dur: 0 };
  return {
    w,
    get moving() { return w.dur > 0 || Math.abs(w.target - w.prog) > 0.0004; },
    /** where it is going (or is) */
    get dest() { return w.dur ? w.to : w.target; },
    go(to: number, durS: number) { w.from = w.target; w.to = clamp(to); w.t0 = performance.now(); w.dur = Math.max(50, durS * 1000); },
    set(v: number) { w.target = w.prog = w.from = w.to = clamp(v); w.dur = 0; },
    /** per frame; hold = wait (turned round by dragging: turn back first) */
    step(now: number, dtMs: number, hold: boolean) {
      if (w.dur) {
        if (hold) w.t0 += dtMs;
        const k = clamp((now - w.t0) / w.dur), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        w.target = w.from + (w.to - w.from) * e;
        if (k >= 1) w.dur = 0;
      }
      if (!hold) w.prog += (w.target - w.prog) * 0.3;
      if (!w.dur && Math.abs(w.target - w.prog) < 0.0002) w.prog = w.target;
    },
  };
}
type Walker = ReturnType<typeof makeWalker>;
/** the tour position in the recorded frames' units: the street by scroll, inside by the walk */
const tourP = (scrollP: number, walk: number) => (scrollP < T.walk[0] ? scrollP : T.walk[0] + walk * (T.walk[1] - T.walk[0]));
const STOP_CAPTIONS: Record<number, string> = { 0: 'Welcome in', 7: 'By the fireplace', 14: 'Thank you for visiting' };

/* ================================================================== shaders */
const VS_QUAD = `#version 300 es
in vec2 aPos; void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }`;

const COMMON = `
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }`;

const FS_SCENE = `#version 300 es
precision highp float;
uniform sampler2D uImg, uMaps, uMaps2;
uniform vec2 uRes, uSpan, uView, uPar;
uniform float uTime, uZoom, uDRef, uLights, uLevel, uDoor, uFade, uHint, uImgAsp, uArchCy, uArchR;
uniform vec4 uDoorRect;
out vec4 o;
${COMMON}
vec2 mapUV(vec2 s, float d){
  float zd = 1.0 + (uZoom - 1.0) * clamp(1.0 + 1.3*(d - uDRef), 0.25, 2.4);
  return uView + (s - 0.5) * uSpan / zd + uPar * (d - 0.4);
}
void main(){
  vec2 s = gl_FragCoord.xy / uRes; s.y = 1.0 - s.y;
  vec2 uv = mapUV(s, uDRef);
  float d = texture(uMaps, uv).r; uv = mapUV(s, d);
  d = texture(uMaps, uv).r;       uv = mapUV(s, d);
  vec3 m = texture(uMaps, uv).rgb;     // depth, sky, light glow
  vec3 m2 = texture(uMaps2, uv).rgb;   // water, light cores
  vec2 suv = uv;
  if (m2.r > 0.01) suv += m2.r * vec2(sin(uv.y*260.0 - uTime*2.6 + noise(uv*90.0)*4.0)*0.0011, sin(uv.x*190.0 + uTime*1.9)*0.0016);
  vec3 col = texture(uImg, suv).rgb;
  if (m2.r > 0.01) col += vec3(1.0, 0.88, 0.7) * pow(noise(uv*vec2(520.0, 900.0) + vec2(0.0, -uTime*3.0)), 10.0) * m2.r * 1.6;

  // dusk -> every window / lamp switches on at its own moment
  float h = hash(floor(uv * vec2(46.0, 26.0)));
  float on = smoothstep(h*0.7, h*0.7 + 0.3, uLights);
  col *= mix(vec3(0.46, 0.48, 0.7), vec3(1.0), 0.3 + 0.7*uLights);
  col *= mix(1.0, 0.5 + 0.5*on, m2.g);
  float flick = 0.9 + 0.07*sin(uTime*6.3 + h*30.0) + 0.04*sin(uTime*14.7 + h*11.0);
  col += vec3(1.0, 0.6, 0.24) * m.b * on * (0.16 + 0.6*uLevel) * flick;
  col += vec3(1.0, 0.86, 0.6) * m2.g * on * (0.1 + 0.3*uLevel) * flick;

  // living sky
  if (m.g > 0.02) {
    vec2 g = uv * vec2(150.0, 84.0); vec2 c = floor(g); float sh = hash(c);
    if (sh > 0.93) {
      vec2 sp = fract(g) - 0.5 - (vec2(hash(c + 3.1), hash(c + 7.7)) - 0.5)*0.6;
      float tw = 0.55 + 0.45*sin(uTime*(1.2 + sh*3.0) + sh*60.0);
      col += vec3(1.0, 0.95, 0.88) * smoothstep(0.09, 0.0, length(sp)) * tw * m.g * 1.3;
    }
    float cl = noise(uv*vec2(7.0, 18.0) + vec2(uTime*0.012, 0.0)) * noise(uv*vec2(13.0, 30.0) - vec2(uTime*0.02, 0.0));
    col += vec3(1.0, 0.62, 0.85) * cl * 0.18 * m.g;
    float cyc = fract(uTime / 9.0);
    vec2 a = vec2(0.1 + 0.45*hash(vec2(floor(uTime / 9.0), 1.0)), 0.05);
    vec2 dir = normalize(vec2(1.0, 0.42));
    vec2 rel = uv - (a + dir*cyc*0.55);
    float along = dot(rel, -dir); float across = abs(rel.x*dir.y - rel.y*dir.x);
    float trail = smoothstep(0.12, 0.0, along) * step(0.0, along) * smoothstep(0.0025, 0.0, across) * smoothstep(0.0, 0.1, cyc) * smoothstep(0.35, 0.2, cyc);
    col += vec3(1.0, 0.92, 0.8) * trail * m.g * 1.5;
  }

  // the door: leaf folds toward the right-hand hinge, warm light inside
  vec2 pp = vec2(uv.x * uImgAsp, uv.y);
  vec2 ac = vec2((uDoorRect.x + uDoorRect.z) * 0.5 * uImgAsp, uArchCy);
  float inDoor = max(step(length(pp - ac), uArchR) * step(uv.y, uArchCy),
                     step(uDoorRect.x, uv.x) * step(uv.x, uDoorRect.z) * step(uArchCy, uv.y) * step(uv.y, uDoorRect.w));
  float dW = uDoorRect.z - uDoorRect.x;
  if (inDoor > 0.5 && uDoor > 0.001) {
    float xr = (uv.x - uDoorRect.x) / dW;
    float leaf = 1.0 - uDoor*0.86;
    if (xr > 1.0 - leaf) {
      col = texture(uImg, vec2(uDoorRect.x + (xr - (1.0 - leaf)) / leaf * dW, uv.y)).rgb * (1.0 - 0.5*uDoor);
    } else {
      float yr = (uv.y - uDoorRect.y) / (uDoorRect.w - uDoorRect.y);
      col = mix(vec3(1.0, 0.88, 0.64), vec3(1.0, 0.7, 0.4), yr) * (0.94 + 0.06*sin(uTime*5.0)) * (1.0 + 0.5*uDoor);
    }
  }
  vec2 dc = vec2((uDoorRect.x + uDoorRect.z)*0.5, (uDoorRect.y + uDoorRect.w)*0.5);
  vec2 q = abs(uv - dc) - vec2(dW*0.5, (uDoorRect.w - uDoorRect.y)*0.5);
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  col += vec3(1.0, 0.72, 0.38) * exp(-max(sd, 0.0)*55.0) * (uHint*0.4 + uDoor*1.1) * (1.0 - inDoor*step(0.001, uDoor));

  col = mix(col, vec3(1.0, 0.94, 0.84), uFade);
  o = vec4(col, 1.0);
}`;

const VS_PARTICLES = `#version 300 es
in vec4 aSeed; in float aKind;
uniform float uTime, uZoom, uOut, uIn, uWind; uniform vec2 uRes, uFocus;
out float vA; out float vKind; out float vRot; out float vFlip; out vec3 vCol;
void main(){
  vec2 pos; float size; vKind = aKind; vRot = 0.0; vFlip = 1.0;
  if (aKind < 0.5) {
    float life = fract(aSeed.w + uTime*mix(0.035, 0.08, aSeed.y));
    pos = vec2(fract(aSeed.x + uTime*0.012 + uWind*0.03*aSeed.z + sin(uTime*0.7 + aSeed.w*30.0)*0.02 + life*0.15), mix(-0.08, 1.08, life));
    size = mix(5.0, 16.0, aSeed.z*aSeed.z);
    vA = uOut * smoothstep(0.0, 0.05, life) * (1.0 - smoothstep(0.9, 1.0, life));
    vRot = uTime*(0.6 + aSeed.y*1.5) + aSeed.w*20.0;
    vFlip = 0.3 + 0.7*abs(cos(uTime*(1.0 + aSeed.y*2.0) + aSeed.x*30.0));
    vCol = mix(vec3(1.0, 0.82, 0.9), vec3(0.97, 0.62, 0.77), aSeed.y);
  } else if (aKind < 1.5) {
    pos = vec2(aSeed.x, 0.55 + 0.42*aSeed.y) + vec2(sin(uTime*0.5 + aSeed.w*40.0), cos(uTime*0.37 + aSeed.z*50.0))*0.025;
    size = mix(3.0, 8.0, aSeed.z);
    vA = uOut * pow(0.5 + 0.5*sin(uTime*(1.0 + aSeed.y*2.0) + aSeed.w*60.0), 3.0);
    vCol = vec3(1.0, 0.78, 0.36);
  } else {
    pos = vec2(fract(aSeed.x + uTime*0.004*(aSeed.y - 0.5)), fract(aSeed.y + uTime*0.006*(aSeed.z - 0.3)));
    size = mix(1.5, 4.5, aSeed.z);
    vA = uIn * (0.25 + 0.35*sin(uTime*(0.8 + aSeed.w) + aSeed.x*40.0));
    vCol = vec3(1.0, 0.86, 0.6);
  }
  float k = (uZoom - 1.0) * (0.35 + aSeed.z*0.9) * step(aKind, 1.5);
  pos = uFocus + (pos - uFocus) * (1.0 + k);
  size *= 1.0 + k*0.6;
  gl_Position = vec4(pos.x*2.0 - 1.0, 1.0 - pos.y*2.0, 0.0, 1.0);
  gl_PointSize = min(size * uRes.y / 900.0, 64.0);
}`;

const FS_PARTICLES = `#version 300 es
precision mediump float;
in float vA; in float vKind; in float vRot; in float vFlip; in vec3 vCol;
out vec4 o;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  if (vKind < 0.5) {
    float cs = cos(vRot), sn = sin(vRot);
    c = mat2(cs, -sn, sn, cs) * c; c.x /= vFlip;
    float a = smoothstep(0.48, 0.4, length(c * vec2(1.6, 1.0))) * (1.0 - smoothstep(0.08, 0.0, length(c - vec2(0.0, -0.46)))) * vA;
    o = vec4(vCol * (0.9 + 0.2*(0.5 - c.y)) * a, a);
  } else {
    float a = exp(-dot(c, c)*18.0) * vA;
    o = vec4(vCol * a, 0.0);
  }
}`;

/* ================================================================== GL helpers */
function program(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
  const u = new Proxy({} as Record<string, WebGLUniformLocation | null>, { get: (c, k: string) => (k in c ? c[k] : (c[k] = gl.getUniformLocation(p, k))) });
  return { p, u };
}
function loadImage(src: string) {
  return new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.decoding = 'async'; i.onload = () => res(i); i.onerror = rej; i.src = src; });
}
function texture(gl: WebGL2RenderingContext, img: HTMLImageElement, opts: { data?: boolean; mip?: boolean; mirror?: boolean } = {}) {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, opts.data ? gl.NONE : gl.BROWSER_DEFAULT_WEBGL);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
  const wrap = opts.mirror ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  if (opts.mip) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
  else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  return t;
}

/* ================================================================== walking by click: buttons, stop dots, arrow keys */
const KEY_PHOTO = [-1, 0, 1, 2, 3, 4, 5, -1, 6, 7, 8, 9, 10, 11, -1];
const STOPS = KEY_PHOTO.length;
const stopWalk = (k: number) => k / (STOPS - 1);
const stopOfPhoto = (i: number) => KEY_PHOTO.indexOf(i);
// phones and tablets have no arrow keys: the hint speaks of swiping and tapping there
const TIP = matchMedia('(pointer: coarse)').matches
  ? 'Swipe to look around · tap a photo to walk to it · scroll on to leave the house'
  : 'Drag to look around · click a photo or use ← → to walk · scroll on to leave the house';
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** dragging on the picture turns you round (any distance); a press that does not move stays a click. Horizontal
 *  drags work on touch screens too (the canvas is touch-action: pan-y, so vertical swipes still scroll). */
function bindDrag(canvas: HTMLCanvasElement, opts: { enabled: () => boolean; fovX: () => number; onMove: () => void }, cleanups: Array<() => void>) {
  const st = { yaw: 0, pitch: 0, active: false, moved: false, suppress: false, x: 0, y: 0, sx: 0, sy: 0, id: -1 };
  const down = (e: PointerEvent) => {
    if (!opts.enabled() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    Object.assign(st, { active: true, moved: false, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, id: e.pointerId });
  };
  const move = (e: PointerEvent) => {
    if (!st.active || e.pointerId !== st.id) return;
    const dx = e.clientX - st.x, dy = e.clientY - st.y; st.x = e.clientX; st.y = e.clientY;
    if (!st.moved && Math.hypot(e.clientX - st.sx, e.clientY - st.sy) > 6) { st.moved = true; canvas.classList.add('is-dragging'); }
    if (!st.moved) return;
    const k = opts.fovX() / Math.max(1, canvas.getBoundingClientRect().width);
    st.yaw = wrapAngle(st.yaw - dx * k); st.pitch = clamp(st.pitch + dy * k, -0.35, 0.35);
    opts.onMove();
  };
  const up = (e: PointerEvent) => {
    if (!st.active || e.pointerId !== st.id) return;
    st.active = false; canvas.classList.remove('is-dragging');
    if (st.moved) { st.suppress = true; setTimeout(() => (st.suppress = false), 60); }
  };
  canvas.addEventListener('pointerdown', down); window.addEventListener('pointermove', move, { passive: true });
  window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  cleanups.push(() => { canvas.removeEventListener('pointerdown', down); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); });
  return st;
}
/** while walking (scroll, keys, a photo click) turn back to the way the walk faces; true = still turned too far to walk */
function settleTurn(st: { yaw: number; pitch: number; active: boolean }, dtMs: number, walking: boolean) {
  if (st.active || !walking) return false;
  const k = 1 - Math.exp(-(dtMs / 1000) * 7);
  st.yaw -= st.yaw * k; st.pitch -= st.pitch * k;
  if (Math.abs(st.yaw) < 0.002) st.yaw = 0;
  return Math.abs(st.yaw) > 0.3;
}

/** the card for a closer look at one of the room's things (live and recorded tour) */
function bindCloser(root: HTMLElement, onExit: () => void, cleanups: Array<() => void>) {
  const el = root.querySelector<HTMLElement>('[data-closer]');
  const items = el ? Array.from(el.querySelectorAll<HTMLElement>('[data-cl-item]')) : [];
  const names = Array.from(root.querySelectorAll<HTMLElement>('.cl-name')).map((n) => n.textContent ?? '');
  let on = false;
  const back = el?.querySelector('[data-cl-back]');
  back?.addEventListener('click', onExit);
  const onKey = (e: KeyboardEvent) => { if (on && e.key === 'Escape' && !document.querySelector('dialog[open]')) { e.preventDefault(); onExit(); } };
  document.addEventListener('keydown', onKey);
  cleanups.push(() => { back?.removeEventListener('click', onExit); document.removeEventListener('keydown', onKey); });
  return {
    names,
    get on() { return on; },
    show(i: number) { items.forEach((it, k) => it.classList.toggle('is-current', k === i)); el?.classList.add('is-on'); el?.setAttribute('aria-hidden', 'false'); on = true; },
    hide() { el?.classList.remove('is-on'); el?.setAttribute('aria-hidden', 'true'); on = false; },
  };
}
/** the hover label by the pointer (the piano, the room's things) */
const showHint = (hintEl: HTMLElement | null, canvas: HTMLElement, e: MouseEvent, text: string | null) => {
  if (!hintEl) return;
  hintEl.classList.toggle('is-on', !!text);
  if (!text) return;
  if (hintEl.textContent !== text) hintEl.textContent = text;
  const r = canvas.getBoundingClientRect();
  hintEl.style.transform = `translate(${e.clientX - r.left + 18}px, ${e.clientY - r.top + 16}px)`;
};

function bindRoomNav(root: HTMLElement, walker: Walker, inside: () => boolean, goInside: () => void, onMove: () => void, cleanups: Array<() => void>) {
  const dots = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-stop]'));
  const ui = root.querySelector<HTMLElement>('[data-room-ui]');
  const current = () => Math.round(walker.dest * (STOPS - 1));
  const goStop = (k: number) => {
    k = clamp(Math.round(k), 0, STOPS - 1);
    if (!inside()) goInside();
    const dist = Math.abs(k - current());
    walker.go(stopWalk(k), Math.min(4, 1 + dist * 0.35));
    onMove();
  };
  const step = (d: number) => (!inside() ? goStop(0) : goStop(current() + d));
  const on = (el: Element | null, fn: () => void) => { if (!el) return; el.addEventListener('click', fn); cleanups.push(() => el.removeEventListener('click', fn)); };
  on(root.querySelector('[data-room-prev]'), () => step(-1));
  on(root.querySelector('[data-room-next]'), () => step(1));
  dots.forEach((b) => on(b, () => goStop(+b.dataset.stop!)));
  const onKey = (e: KeyboardEvent) => {
    if (!ui?.classList.contains('is-on') || document.querySelector('dialog[open]')) return;
    if ((e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]')) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
  };
  document.addEventListener('keydown', onKey);
  cleanups.push(() => document.removeEventListener('keydown', onKey));
  let last = -1;
  return {
    goStop,
    update() { const c = current(); if (c !== last) { dots.forEach((b, i) => b.classList.toggle('is-current', i === c)); last = c; } },
  };
}

/** where the street's things are on the stage, for the music and the door: the view v, shown over box (CSS px) */
function streetAnchors(v: View, box: { ox: number; oy: number; dw: number; dh: number }, door: Door, show: number): Anchors {
  return {
    proj: (u, w, d) => { const s = project(v, u, w, d); return [box.ox + s[0] * box.dw, box.oy + s[1] * box.dh]; },
    unit: (d) => (zdOf(v, d) / v.span[0]) * box.dw,
    show,
    door: { u: (door.x0 + door.x1) / 2 / door.imageW, w: (door.y0 + door.y1) / 2 / door.imageH, hw: (door.x1 - door.x0) / 2 / door.imageW, hh: (door.y1 - door.y0) / 2 / door.imageH, d: v.dRef },
  };
}

/* ================================================================== pre-rendered tour (no WebGL) */
type SeqFrame = { p: number; dx: number; dy: number; focus: number; room: boolean; pano?: boolean; rects?: { i: number; r: number[] }[]; piano?: number[]; objs?: { i: number; r: number[] }[] };
/** the recorded approach to the piano from the stops that see it (piano-<stop>-<jj>.webp, j = 0…n), and where the songbook
 *  spread and the keyboard are in the last frame (0..1 of the rw × rh frame) */
type SeqPiano = { n: number; stops: number[]; sheet: number[][]; keys: number[][] };
type SeqBoxes = { rects?: { i: number; r: number[] }[]; piano?: number[] | null; objs?: { i: number; r: number[] }[] };
/** at every stop a full 360° panorama (stop-<kk>.webp, same projection), with the boxes in it; the room's things:
 *  n + 1 frames turning round each (obj-<id>-<jj>.webp) */
type SeqStops = { w: number; h: number; fc: number; boxes: SeqBoxes[] };
type SeqObjects = { n: number; ids: string[] };
/** inside the house each recorded frame is a cylindrical panorama (fc px per radian across, fc·tan(elevation) up,
 *  centred on where the camera looks); the view is cut out of it in perspective (f0 = the recording's focal length
 *  at rw × rh) and turned by the pointer up to yaw / pitch */
type SeqPano = { w: number; h: number; fc: number; f0: number; rw: number; rh: number; yaw: number; pitch: number };
function initSequence(root: HTMLElement, el: {
  frames: Frame[]; canvas: HTMLCanvasElement; petalsCanvas: HTMLCanvasElement | null; copy: HTMLElement | null; hint: HTMLElement | null;
  roomUI: HTMLElement | null; capEl: HTMLElement | null; idxEl: HTMLElement | null; tipEl: HTMLElement | null; door: Door;
}): () => void {
  const html = document.documentElement;
  const ctx = el.canvas.getContext('2d');
  const cleanups: Array<() => void> = [];
  if (!ctx) { html.classList.add('scene-static'); if (el.petalsCanvas) cleanups.push(initPetals(el.petalsCanvas, { count: 34 })); return () => cleanups.forEach((f) => f()); }
  html.classList.add('seq-tour');
  ScrollTrigger.refresh();
  // the recorded frames already contain the WebGL petals + fireflies; an extra live layer only costs frames on CPU-only machines
  if (el.petalsCanvas) el.petalsCanvas.style.display = 'none';
  const viewBtn = root.querySelector<HTMLElement>('[data-room-view]');
  const countEl = root.querySelector<HTMLElement>('.room-count');
  let list: SeqFrame[] = [];
  let pano: SeqPano | null = null;
  let pianoM: SeqPiano | null = null;
  let stopsM: SeqStops | null = null, objM: SeqObjects | null = null;
  const imgs: (HTMLImageElement | null)[] = [];
  // looking around inside with the pointer (fine pointers only): target, eased, and what is on screen
  const look = { tx: 0, ty: 0, x: 0, y: 0, dx: 9, dy: 9, t: 0 };
  if (matchMedia('(pointer: fine)').matches) {
    const onLook = (e: PointerEvent) => { look.tx = (e.clientX / innerWidth - 0.5) * 2; look.ty = (e.clientY / innerHeight - 0.5) * 2; start(); };
    const onOut = (e: MouseEvent) => { if (!e.relatedTarget) { look.tx = look.ty = 0; start(); } };
    window.addEventListener('pointermove', onLook, { passive: true }); document.addEventListener('mouseout', onOut);
    cleanups.push(() => { window.removeEventListener('pointermove', onLook); document.removeEventListener('mouseout', onOut); });
  }
  let target = 0, prog = 0, raf = 0, running = false, shown = -1, alive = true, W = 1, H = 1;
  const pz = { stop: -1, wait: -1, waitUntil: 0, dir: 0, t: 0, last: 0, drawn: -1, at: 0 };
  let cleared = false;   // the canvas was resized (and so cleared): whatever is up must be drawn again
  let drawn3 = '';       // the look the street's depth layers were last drawn for
  const resize = () => { const r = el.canvas.getBoundingClientRect(); W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height)); el.canvas.width = W; el.canvas.height = H; shown = -1; pz.drawn = -1; cleared = true; drawn3 = ''; start(); };
  resize();
  const ro = new ResizeObserver(resize); ro.observe(el.canvas); cleanups.push(() => ro.disconnect());
  const st = ScrollTrigger.create({ trigger: root, start: 'top top', end: 'bottom bottom', onUpdate: (s) => { target = s.progress * SCROLL_SPAN; start(); } });
  cleanups.push(() => st.kill());
  const scrollToProgress = (p: number, duration = 3.2) => { const y = st.start + (st.end - st.start) * (p / SCROLL_SPAN); lenis ? lenis.scrollTo(y, { duration }) : window.scrollTo({ top: y, behavior: 'smooth' }); };
  const walker = makeWalker();
  const nav = bindRoomNav(root, walker, () => target >= IN_ROOM, () => scrollToProgress(ROOM_START, 1.6), () => start(), cleanups);
  let lastBox = { ox: 0, oy: 0, dw: 1, dh: 1 };
  // the piano: walk to the nearest stop that sees it (the first photo, or the look back), turn to face it, play the
  // recorded approach, then lay the live songbook and keys over the last frame. Getting up plays it backwards.
  const pathBms = new Map<number, ImageBitmap[]>();
  const loading = new Set<number>();
  const hintEl = root.querySelector<HTMLElement>('[data-piano-hint]');
  const pianoUI = initPiano(root, { onExit: () => leavePiano() });
  cleanups.push(() => pianoUI.destroy());
  const loadPath = (s: number) => {
    if (!pianoM || loading.has(s)) return;
    loading.add(s);
    Promise.all(Array.from({ length: pianoM.n + 1 }, (_, j) => loadImage(`/scene/tour/piano-${s}-${String(j).padStart(2, '0')}.webp`).then((im) => createImageBitmap(im))))
      .then((bms) => { if (alive) { pathBms.set(s, bms); start(); } else bms.forEach((b) => b.close()); })
      .catch(() => loading.delete(s));
  };
  const pianoStop = () => {
    const s = Math.round(walker.dest * (STOPS - 1));
    return pianoM!.stops.reduce((a, b) => (Math.abs(b - s) < Math.abs(a - s) ? b : a));
  };
  const enterPiano = () => {
    if (!pianoM || pz.stop >= 0 || pz.wait >= 0) return;
    const s = pianoStop();
    loadPath(s);
    pz.wait = s; pz.waitUntil = performance.now() + 7000;
    hintEl?.classList.remove('is-on');
    if (target < IN_ROOM) scrollToProgress(ROOM_START, 1.6);
    if (Math.abs(walker.dest - stopWalk(s)) > 0.0005) walker.go(stopWalk(s), Math.min(4, 1 + Math.abs(walker.dest * (STOPS - 1) - s) * 0.35));
    lenis?.stop();
    start();
  };
  const leavePiano = () => { if (pz.stop < 0 || pz.dir === -1) return; pianoUI.hide(); pz.dir = -1; pz.last = performance.now(); start(); };
  const dropPiano = () => { pianoUI.hide(); pz.stop = -1; pz.wait = -1; pz.dir = 0; pz.drawn = -1; root.classList.remove('is-piano'); lenis?.start(); shown = -1; start(); };
  const onWheel = (e: WheelEvent) => {
    if (oz.i >= 0) { e.preventDefault(); leaveObject(); return; }
    if (pz.stop < 0 && pz.wait < 0) return;
    e.preventDefault();
    if (pz.stop >= 0) leavePiano(); else { pz.wait = -1; lenis?.start(); }
  };
  window.addEventListener('wheel', onWheel, { passive: false });
  cleanups.push(() => window.removeEventListener('wheel', onWheel));
  // turning round by dragging: anywhere within the frame's own panorama, all the way round when standing at a stop
  const drag = bindDrag(el.canvas, {
    enabled: () => prog >= IN_ROOM && !!list[shown]?.pano && pz.stop < 0 && pz.wait < 0 && oz.i < 0,
    fovX: () => 2 * Math.atan(W / 2 / Math.max(1, pano ? pano.f0 * Math.max(W / pano.rw, H / pano.rh) : W)),
    onMove: () => { hintEl?.classList.remove('is-on'); start(); },
  }, cleanups);
  const stopBm = new Map<number, ImageBitmap>(), stopLoading = new Set<number>();
  const loadStop = (k: number) => {
    if (!stopsM || stopBm.has(k) || stopLoading.has(k)) return;
    stopLoading.add(k);
    loadImage(`/scene/tour/stop-${String(k).padStart(2, '0')}.webp`).then((im) => createImageBitmap(im)).then((bm) => {
      stopLoading.delete(k);
      if (!alive) { bm.close(); return; }
      // keep three at most (each is big): drop the one farthest from this
      while (stopBm.size >= 3) { let far = -1; for (const j of stopBm.keys()) if (far < 0 || Math.abs(j - k) > Math.abs(far - k)) far = j; stopBm.get(far)!.close(); stopBm.delete(far); }
      stopBm.set(k, bm); start();
    }).catch(() => stopLoading.delete(k));
  };
  // a closer look at the room's things: the recorded turn round each, entered with a zoom-dissolve from the view
  const oz = { i: -1, phase: 0, t: 0, last: 0, at: 0, orbit: 0, j: -1, px: 0, py: 0, snap: null as ImageBitmap | null };
  const objBms = new Map<number, ImageBitmap[]>(), objLoading = new Set<number>();
  const closer = bindCloser(root, () => leaveObject(), cleanups);
  const loadObj = (i: number) => {
    if (!objM || objBms.has(i) || objLoading.has(i)) return;
    objLoading.add(i);
    Promise.all(Array.from({ length: objM.n + 1 }, (_, j) => loadImage(`/scene/tour/obj-${objM!.ids[i]}-${String(j).padStart(2, '0')}.webp`).then((im) => createImageBitmap(im))))
      .then((bms) => { objLoading.delete(i); if (alive) { objBms.set(i, bms); start(); } else bms.forEach((b) => b.close()); })
      .catch(() => objLoading.delete(i));
  };
  const enterObject = (i: number, e: MouseEvent) => {
    if (!objM || oz.i >= 0) return;
    const r = el.canvas.getBoundingClientRect();
    Object.assign(oz, { i, phase: 1, t: 0, last: performance.now(), at: target, orbit: 0, j: -1, px: e.clientX - r.left, py: e.clientY - r.top });
    loadObj(i);
    hintEl?.classList.remove('is-on'); root.classList.add('is-closer'); lenis?.stop();
    createImageBitmap(el.canvas).then((b) => { oz.snap?.close(); oz.snap = b; start(); }).catch(() => {});
  };
  const leaveObject = () => {
    if (oz.i < 0 || oz.phase === 3) return;
    closer.hide(); oz.phase = 3; oz.t = 0; oz.last = performance.now(); root.classList.remove('is-closer'); lenis?.start();
    const bms = objBms.get(oz.i); if (bms && oz.j >= 0) createImageBitmap(bms[oz.j]).then((b) => { oz.snap?.close(); oz.snap = b; }).catch(() => {});
    start();
  };
  const dropObject = () => { closer.hide(); oz.i = -1; oz.phase = 0; oz.snap?.close(); oz.snap = null; root.classList.remove('is-closer'); lenis?.start(); shown = -1; start(); };
  // the street: look round (the first frame as depth layers), music from the windows, the door to click
  const progY = (p: number) => st.start + (st.end - st.start) * (p / SCROLL_SPAN);
  const doorC = [(el.door.x0 + el.door.x1) / 2 / el.door.imageW, (el.door.y0 + el.door.y1) / 2 / el.door.imageH];
  const doorRect = [el.door.x0 / el.door.imageW, el.door.y0 / el.door.imageH, el.door.x1 / el.door.imageW, el.door.y1 / el.door.imageH];
  let anchors: Anchors | null = null, inView = true, frameW = 1280, frameH = 720;
  const notesCanvas = root.querySelector<HTMLCanvasElement>('[data-notes]');
  const canvas3 = root.querySelector<HTMLCanvasElement>('[data-street3d]');
  const layers3 = canvas3 ? streetLayers(canvas3) : null;
  const notes = notesCanvas ? initNotes(notesCanvas, {
    anchors: () => anchors, live: () => alive && inView && !document.hidden && prog < T.fade[1] && !html.classList.contains('intro'),
    target: () => (layers3?.shown && layers3.ctx ? { ctx: layers3.ctx, scale: layers3.scale, before: () => layers3.paint(true) } : null),
  }) : null;
  const openDoor = () => {
    if (prog >= T.door[1]) { scrollToProgress(ROOM_START); return; }
    notes?.burst(); sLook.reset();
    if (list.length) { aheadTo = indexFor(tourP(ROOM_START, walker.w.target)); pumpRef(); }   // fetch the whole way in now: the walk takes ~4 s
    walkIn(Math.max(prog, target), ROOM_START, progY, lenis);
  };
  const sLook = bindLook(el.canvas, { enabled: () => target < T.door[0] && prog < T.door[0] && !html.classList.contains('intro'), wake: () => start(), openDoor }, cleanups);
  const sui = streetUI(root, { hover: (on) => notes?.hover(on) }, cleanups);
  const io = new IntersectionObserver(([e]) => { inView = e.isIntersecting; if (inView) { notes?.wake(); start(); } });
  io.observe(root);
  const onIntro = () => { notes?.wake(); start(); };
  document.addEventListener('ilysia:intro-done', onIntro, { once: true });
  cleanups.push(() => { io.disconnect(); notes?.dispose(); layers3?.dispose(); document.removeEventListener('ilysia:intro-done', onIntro); });
  root.querySelectorAll<HTMLElement>('[data-door-go]').forEach((a) => { const go = (e: Event) => { e.preventDefault(); openDoor(); }; a.addEventListener('click', go); cleanups.push(() => a.removeEventListener('click', go)); });
  const skip = root.querySelector<HTMLAnchorElement>('[data-scene-skip]');
  if (skip) { const go = (e: Event) => { e.preventDefault(); const n = root.nextElementSibling as HTMLElement | null; if (n) (lenis ? lenis.scrollTo(n, { duration: 1.6 }) : n.scrollIntoView({ behavior: 'smooth' })); }; skip.addEventListener('click', go); cleanups.push(() => skip.removeEventListener('click', go)); }
  let focus = -1;
  const view = () => { if (focus >= 0) document.dispatchEvent(new CustomEvent('ilysia:view', { detail: focus })); };
  const inR = (r: number[], x: number, y: number) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];
  /** where a pointer is in the picture on screen (0..1 of the panorama shown), and that picture's boxes */
  const hitPoint = (e: MouseEvent) => {
    const f = list[shown], r = el.canvas.getBoundingClientRect();
    if (!f || prog < IN_ROOM) return null;
    if (f.pano && pano) return { boxes: cur.boxes, at: panoPoint(e.clientX - r.left, e.clientY - r.top) };
    return { boxes: f as SeqBoxes, at: [(e.clientX - r.left - lastBox.ox) / lastBox.dw, (e.clientY - r.top - lastBox.oy) / lastBox.dh] };
  };
  const photoAt = (e: MouseEvent) => {
    const h = hitPoint(e); if (!h?.boxes.rects) return -1;
    return h.boxes.rects.find((o) => inR(o.r, h.at[0], h.at[1]))?.i ?? -1;
  };
  const pianoAt = (e: MouseEvent) => {
    if (!list[shown]?.pano || !pianoM || pz.stop >= 0 || pz.wait >= 0 || oz.i >= 0) return false;
    const h = hitPoint(e);
    return !!h?.boxes.piano && inR(h.boxes.piano, h.at[0], h.at[1]) && photoAt(e) < 0;
  };
  const objectAt = (e: MouseEvent) => {
    if (!list[shown]?.pano || !objM || pz.stop >= 0 || pz.wait >= 0 || oz.i >= 0) return -1;
    const h = hitPoint(e); if (!h?.boxes.objs || photoAt(e) >= 0) return -1;
    // the smallest box under the pointer (the lamp in front of the wall, not the wall's)
    let best = -1, area = Infinity;
    for (const o of h.boxes.objs) if (inR(o.r, h.at[0], h.at[1])) { const a = (o.r[2] - o.r[0]) * (o.r[3] - o.r[1]); if (a < area) { area = a; best = o.i; } }
    return best;
  };
  const onClick = (e: MouseEvent) => {
    if (drag.suppress) { drag.suppress = false; return; }   // that was a drag
    if (oz.i >= 0) { if (oz.phase === 2) leaveObject(); return; }
    if (pz.stop >= 0) { if (pz.dir === 0) leavePiano(); return; }
    if (pianoAt(e)) { enterPiano(); return; }
    const oi = objectAt(e); if (oi >= 0) { enterObject(oi, e); return; }
    const i = photoAt(e); if (i < 0) return; if (i === focus && !walker.moving) view(); else nav.goStop(stopOfPhoto(i));
  };
  const onHover = (e: MouseEvent) => {
    if (drag.active && drag.moved) return;
    const onPiano = pianoAt(e), oi = onPiano ? -1 : objectAt(e);
    if (oi >= 0) loadObj(oi);   // fetch its turn-round while the pointer rests on it
    const free = pz.stop < 0 && oz.i < 0 && !!list[shown]?.pano && prog >= IN_ROOM;
    el.canvas.style.cursor = onPiano || oi >= 0 || (pz.stop < 0 && oz.i < 0 && photoAt(e) >= 0) ? 'pointer' : free ? 'grab' : '';
    showHint(hintEl, el.canvas, e, onPiano ? '♪ Play the piano' : oi >= 0 ? `Look closer · ${closer.names[oi]}` : null);
  };
  const onLeaveCanvas = () => hintEl?.classList.remove('is-on');
  el.canvas.addEventListener('mouseleave', onLeaveCanvas); cleanups.push(() => el.canvas.removeEventListener('mouseleave', onLeaveCanvas));
  viewBtn?.addEventListener('click', view); el.canvas.addEventListener('click', onClick); el.canvas.addEventListener('mousemove', onHover);
  cleanups.push(() => { viewBtn?.removeEventListener('click', view); el.canvas.removeEventListener('click', onClick); el.canvas.removeEventListener('mousemove', onHover); });

  const indexFor = (p: number) => { let lo = 0, hi = list.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].p < p) lo = m + 1; else hi = m; } return lo > 0 && Math.abs(list[lo - 1].p - p) < Math.abs(list[lo].p - p) ? lo - 1 : lo; };
  // frames are decoded ahead of time off the main thread (ImageBitmap) in a window around the visitor,
  // so drawing is a plain copy; far-away frames are released again to keep memory in check
  const bitmaps = new Map<number, ImageBitmap>();
  const pending = new Set<number>();
  const WINDOW = 10;
  let pumpRef: () => void = () => {}, pumpTo = -1, aheadTo = -1;   // the frame loader (set once the manifest is in), the frame it last loaded around, and how far a walk-in will go
  const ensureBitmaps = (center: number) => {
    for (let d = 0; d <= WINDOW; d++) for (const i of [center + d, center - d]) {
      const im = imgs[i];
      if (i < 0 || i >= list.length || !im || !im.complete || !im.naturalWidth || bitmaps.has(i) || pending.has(i) || pending.size > 3) continue;
      pending.add(i);
      createImageBitmap(im).then((bm) => { pending.delete(i); if (!alive) { bm.close(); return; } bitmaps.set(i, bm); if (Math.abs(i - indexFor(tourP(prog, walker.w.prog))) < 3) { shown = -1; start(); } ensureBitmaps(indexFor(tourP(target, walker.w.target))); }).catch(() => pending.delete(i));
    }
    for (const [i, bm] of bitmaps) if (Math.abs(i - center) > WINDOW + 5) { bm.close(); bitmaps.delete(i); }
  };
  const nearestLoaded = (i: number) => { for (let d = 0; d < list.length; d++) { if (bitmaps.has(i - d)) return i - d; if (bitmaps.has(i + d)) return i + d; } return -1; };
  function draw(i: number) {
    const f = list[i], im = bitmaps.get(i)!;
    const iw = im.width, ih = im.height, s = Math.max(W / iw, H / ih);
    const dw = iw * s, dh = ih * s;
    const cx = f.room ? 0.5 : lerp(0.735, f.dx, smooth(0.03, 0.25, f.p));
    const ox = clamp(W / 2 - cx * dw, W - dw, 0), oy = (H - dh) / 2;
    ctx!.drawImage(im, ox, oy, dw, dh);
    el.canvas.classList.add('is-ready');
    return { ox, oy, dw, dh };
  }
  function drawFlat(im: ImageBitmap) {
    const s = Math.max(W / im.width, H / im.height), dw = im.width * s, dh = im.height * s, ox = (W - dw) / 2, oy = (H - dh) / 2;
    ctx!.drawImage(im, ox, oy, dw, dh);
    return { ox, oy, dw, dh };
  }
  // the perspective view through the panorama: per screen column a = atan(x / F) is the angle off the middle,
  // so the column comes from panorama column fc·(yaw + a), stretched over fc·(y + F·tan pitch) / √(x² + F²)
  // what the room view is cut from: the frame's own panorama (±79°), or standing at a stop its 360° one (wraps)
  type Src = { bm: ImageBitmap | null; P: { w: number; h: number; fc: number }; wrap: boolean; boxes: SeqBoxes; key: string };
  let cur: Src = { bm: null, P: { w: 1, h: 1, fc: 1 }, wrap: false, boxes: {}, key: '' };
  const drawn = { yaw: 9, tp: 9, key: '' };
  const lk = { scale: LOOK_WALKING };   // the pointer look: wide (×1) standing at a stop with its 360° panorama, narrow otherwise
  const panoView = (src: Src = cur) => {
    const P = src.P, F = pano!.f0 * Math.max(W / pano!.rw, H / pano!.rh);
    let yaw = drag.yaw + LOOK.yaw * lookCurve(look.dx) * lk.scale;
    const tmax = P.h / 2 / P.fc - H / 2 / F;
    const tp = clamp(Math.tan(clamp(drag.pitch - LOOK.pitch * lookCurve(look.dy), -1.2, 1.2)), -tmax, tmax);
    if (!src.wrap) { const ymax = P.w / 2 / P.fc - Math.atan(W / 2 / F); yaw = clamp(yaw, -ymax, ymax); }
    return { P, F, yaw, tp };
  };
  function drawPano(src: Src) {
    const im = src.bm!, { P, F, yaw, tp } = panoView(src);
    const fc = P.fc * (im.width / P.w), cu = im.width / 2, cv = im.height / 2, IW = im.width;
    for (let x0 = 0, s = 4; x0 < W; x0 += s) {
      // strips as wide as keeps the stretch error under ~1 px: wide in the middle, 4 px at the edges
      const xm = Math.abs(x0 + 2 - W / 2);
      s = Math.min(W - x0, Math.max(4, Math.min(40, Math.floor((1.1 * (xm * xm + F * F)) / (xm * (H / 2 + F * Math.abs(tp)) + 1)))));
      const xa = x0 - W / 2, xb = xa + s, R = Math.hypot(xa + s / 2, F);
      let u0 = cu + fc * (yaw + Math.atan(xa / F));
      const du = fc * (Math.atan(xb / F) - Math.atan(xa / F));
      const v0 = cv - (fc * (H / 2 + F * tp)) / R, v1 = cv - (fc * (-H / 2 + F * tp)) / R;
      if (!src.wrap) { ctx!.drawImage(im, u0, v0, du, v1 - v0, x0, 0, s, H); continue; }
      u0 = ((u0 % IW) + IW) % IW;
      if (u0 + du <= IW) ctx!.drawImage(im, u0, v0, du, v1 - v0, x0, 0, s, H);
      else { const a = IW - u0, sa = (s * a) / du; ctx!.drawImage(im, u0, v0, a, v1 - v0, x0, 0, sa, H); ctx!.drawImage(im, 0, v0, du - a, v1 - v0, x0 + sa, 0, s - sa, H); }
    }
    el.canvas.classList.add('is-ready');
    return { ox: 0, oy: 0, dw: W, dh: H };
  }
  /** a canvas point → where it is in the panorama on screen (0..1), for clicking photos and things */
  const panoPoint = (sx: number, sy: number) => {
    const { P, F, yaw, tp } = panoView(), x = sx - W / 2, y = H / 2 - sy;
    let u = 0.5 + (P.fc * (yaw + Math.atan(x / F))) / P.w;
    if (cur.wrap) u = ((u % 1) + 1) % 1;
    return [u, 0.5 - (P.fc * (y + F * tp)) / Math.hypot(x, F) / P.h];
  };
  /** the stop the camera stands exactly at (the walk rests at each stop for a while), or −1 */
  const stopAt = () => {
    const w = walker.w.prog * (STOPS - 1), k = Math.floor(w), fr = w - k;
    return fr <= 0.17 ? k : fr >= 0.83 ? Math.min(STOPS - 1, k + 1) : -1;
  };
  let lastT = 0;
  function frame() {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const tNow = performance.now(), dtMs = lastT ? Math.min(100, tNow - lastT) : 16; lastT = tNow;
    // turned round by dragging? turn back to the way the walk faces before walking on
    const walking = walker.moving;
    // the wide look only where the whole room was recorded (a stop's 360° panorama); turn back in before walking on
    const kNow = list.length && pano ? stopAt() : -1;
    lk.scale += ((!walking && kNow >= 0 && stopBm.has(kNow) ? 1 : LOOK_WALKING) - lk.scale) * (1 - Math.exp((-dtMs / 1000) * 6));
    const frameYawMax = pano ? pano.w / 2 / pano.fc - Math.atan(W / 2 / (pano.f0 * Math.max(W / pano.rw, H / pano.rh))) : 1;
    const lookOut = walking && Math.abs(LOOK.yaw * lookCurve(look.dx) * lk.scale) > frameYawMax;
    const held = settleTurn(drag, dtMs, walking) || lookOut;
    walker.step(tNow, dtMs, held);
    prog += (target - prog) * 0.2;
    if (Math.abs(target - prog) < 0.0003) prog = target;
    if (prog < T.fade[0]) walker.set(0);   // back out in the street: the next visit starts at the door
    const settled = prog === target && !walker.moving;
    if (!list.length) return;
    const want = indexFor(tourP(prog, walker.w.prog));
    const cT = indexFor(tourP(target, walker.w.target));
    if (cT !== pumpTo) pumpRef();
    ensureBitmaps(cT);
    const i = nearestLoaded(want);
    if (i < 0) return;
    const f = list[i];
    const now = performance.now();
    // looking round the street: the first frame's depth layers, over the frames, while the look is off-centre
    const sl = sLook.step(dtMs);
    const lookK = 1 - smooth(0, SEQ_LOOK_END, prog);
    const lx = sl.x * lookK, ly = sl.y * lookK;
    let v3: View | null = null, box3: { ox: number; oy: number; dw: number; dh: number } | null = null;
    if (layers3 && !f.room) {
      if (prog < 0.08) layers3.load();
      if (layers3.ready && prog < SEQ_LOOK_END + 0.003 && Math.abs(lx) + Math.abs(ly) > 0.0006) {
        const s3 = Math.max(W / frameW, H / frameH), dw = frameW * s3, dh = frameH * s3;
        box3 = { ox: clamp(W / 2 - 0.735 * dw, W - dw, 0), oy: (H - dh) / 2, dw, dh };
        v3 = looked(streetView(0, frameW / frameH, doorC, DREF), lx, ly);
        const k3 = `${W}x${H}:${lx.toFixed(4)},${ly.toFixed(4)}`;
        if (k3 !== drawn3) {
          layers3.set(v3, box3, W, H); drawn3 = k3;
          // the music's frame loop paints it (with the music over it); else, or the first time, now
          if (!layers3.shown || !notes?.running) layers3.paint(true);
        }
        layers3.show(true);
      } else layers3.show(false);
    } else layers3?.show(false);
    // at the piano: the recorded approach, then the still last frame under the live songbook and keys
    if (pz.stop >= 0 && pianoM) {
      if (Math.abs(target - pz.at) > 0.004 || walker.moving) dropPiano();   // scrolled away (scrollbar, touch) or walked on
      else {
        const bms = pathBms.get(pz.stop)!;
        if (pz.dir) { pz.t = clamp(pz.t + ((now - pz.last) / 1000 / 1.4) * pz.dir); pz.last = now; }
        const j = Math.round(pz.t * pianoM.n);
        if (j !== pz.drawn) {
          const box = drawFlat(bms[j]); pz.drawn = j;
          if (pianoUI.active) pianoUI.move(pianoM, box);
          if (pz.dir === 1 && pz.t >= 1) { pz.dir = 0; pianoUI.show(pianoM, box); }
        } else if (pz.dir === 1 && pz.t >= 1) { pz.dir = 0; const s = Math.max(W / bms[j].width, H / bms[j].height); pianoUI.show(pianoM, { ox: (W - bms[j].width * s) / 2, oy: (H - bms[j].height * s) / 2, dw: bms[j].width * s, dh: bms[j].height * s }); }
        if (pz.dir === -1 && pz.t <= 0) dropPiano();
        else { if (!pz.dir) running = false; return; }
      }
    }
    // a closer look: zoom-dissolve in, turn round it with the pointer, dissolve back out
    if (oz.i >= 0 && objM) {
      const bms = objBms.get(oz.i);
      if (Math.abs(target - oz.at) > 0.004 || walker.moving) { dropObject(); }
      else if (oz.phase === 1) {
        if (!bms || !oz.snap) { if (oz.snap) { ctx!.drawImage(oz.snap, 0, 0, W, H); } return; }   // still loading: hold the view
        oz.t = clamp(oz.t + (now - oz.last) / 700); oz.last = now;
        const e = smooth(0, 1, oz.t), mid = Math.round(objM.n / 2), sc = 1 + e * 0.9;
        drawFlat(bms[mid]); oz.j = mid;
        ctx!.globalAlpha = 1 - e; ctx!.drawImage(oz.snap, oz.px - oz.px * sc, oz.py - oz.py * sc, W * sc, H * sc); ctx!.globalAlpha = 1;
        if (oz.t >= 1) { oz.phase = 2; closer.show(oz.i); }
        return;
      } else if (oz.phase === 2) {
        oz.orbit += (look.tx - oz.orbit) * 0.12;
        const j = clamp(Math.round(((oz.orbit + 1) / 2) * objM.n), 0, objM.n);
        if (j !== oz.j || cleared) { drawFlat(bms![j]); oz.j = j; cleared = false; }
        if (Math.abs(look.tx - oz.orbit) < 0.002) running = false;
        return;
      } else if (oz.phase === 3) {
        oz.t = clamp(oz.t + (now - oz.last) / 550); oz.last = now;
        shown = -1; drawn.key = '';   // the room is drawn again below, the close-up fading off over it
        if (oz.t >= 1) dropObject();
      }
    }
    if (pz.wait >= 0) {   // walking to the piano's stop and turning to face it
      if (now > pz.waitUntil) { pz.wait = -1; lenis?.start(); }
      else if (settled && Math.abs(walker.w.prog - stopWalk(pz.wait)) < 0.0008 && pathBms.has(pz.wait) && Math.abs(look.x) < 0.02 && Math.abs(look.y) < 0.02) {
        pz.stop = pz.wait; pz.wait = -1; pz.dir = 1; pz.t = 0; pz.last = now; pz.drawn = -1; pz.at = target; root.classList.add('is-piano');
      }
    }
    if (f.piano && pianoM && pz.stop < 0) loadPath(pianoStop());   // the piano is in view: fetch its approach
    // ease the look towards the pointer (only where the frame is a panorama; elsewhere back to straight ahead)
    const k = 1 - Math.exp(-Math.min(0.1, (now - (look.t || now)) / 1000) * 7);
    look.t = now;
    const gate = f.pano && pano && pz.wait < 0 && oz.i < 0 ? 1 : 0;
    look.x += (look.tx * gate - look.x) * k; look.y += (look.ty * gate - look.y) * k;
    const lookBusy = Math.abs(look.tx * gate - look.x) > 0.001 || Math.abs(look.ty * gate - look.y) > 0.001;
    const turning = (!drag.active && walking && (drag.yaw !== 0 || drag.pitch !== 0)) || Math.abs(lk.scale - (kNow >= 0 && stopBm.has(kNow) && !walking ? 1 : LOOK_WALKING)) > 0.002;
    if (settled && !pending.size && !lookBusy && pz.wait < 0 && !turning && !drag.active && oz.i < 0 && !sLook.busy) running = false;
    // the source: standing at a stop with its 360° panorama loaded, that one (drag round freely); else the frame's
    let src: Src | null = null;
    if (f.pano && pano) {
      const k = stopAt();
      if (stopsM) {
        const kT = Math.round(walker.dest * (STOPS - 1));
        loadStop(kT);
        if (k >= 0 && settled) { loadStop(k); if (k > 0) loadStop(k - 1); if (k < STOPS - 1) loadStop(k + 1); }
      }
      src = k >= 0 && stopsM && stopBm.has(k) ? { bm: stopBm.get(k)!, P: stopsM, wrap: true, boxes: stopsM.boxes[k] ?? {}, key: `s${k}` }
        : { bm: bitmaps.get(i)!, P: pano, wrap: false, boxes: f, key: `f${i}` };
      if (!src.wrap) {   // nothing to see past the frame's own edge: do not wind up turns that cannot show
        const ymax = pano.w / 2 / pano.fc - Math.atan(W / 2 / (pano.f0 * Math.max(W / pano.rw, H / pano.rh)));
        drag.yaw = clamp(drag.yaw, -ymax, ymax);
      }
    }
    look.dx = look.x; look.dy = look.y;
    const v = src ? panoView(src) : null;
    const viewMoved = !!v && (Math.abs(v.yaw - drawn.yaw) > 0.0004 || Math.abs(v.tp - drawn.tp) > 0.0004 || src!.key !== drawn.key);
    let box = { ox: 0, oy: 0, dw: W, dh: H };
    if (i !== shown || viewMoved) {
      if (src && v) { cur = src; drawn.yaw = v.yaw; drawn.tp = v.tp; drawn.key = src.key; box = drawPano(src); } else box = draw(i);
      shown = i; lastBox = box;
      if (oz.phase === 3 && oz.snap) { const e = smooth(0, 1, oz.t), sc = 1 - e * 0.12; ctx!.globalAlpha = 1 - e; ctx!.drawImage(oz.snap, (W - W * sc) / 2, (H - H * sc) / 2, W * sc, H * sc); ctx!.globalAlpha = 1; }
    } else if (!f.pano) { const im = bitmaps.get(i)!; const s = Math.max(W / im.width, H / im.height); const cx = f.room ? 0.5 : lerp(0.735, f.dx, smooth(0.03, 0.25, f.p)); box = { dw: im.width * s, dh: im.height * s, ox: clamp(W / 2 - cx * im.width * s, W - im.width * s, 0), oy: (H - im.height * s) / 2 }; }
    if (el.copy) { const o = 1 - smooth(T.copyOut[0], T.copyOut[1], prog); el.copy.style.opacity = String(o); el.copy.style.transform = `translateY(${(1 - o) * -40}px)`; el.copy.style.visibility = o < 0.01 ? 'hidden' : 'visible'; root.style.setProperty('--scrim-o', (0.25 + 0.75 * o).toFixed(3)); }
    if (!f.room) {
      anchors = streetAnchors(v3 ?? streetView(f.p, frameW / frameH, doorC, DREF), box3 ?? box, el.door, 1 - smooth(T.door[1] - 0.03, T.through[1], prog));
      const [hx, hy] = anchors.proj(doorC[0], doorC[1], DREF);
      if (el.hint) {
        const mx = W < H ? 0.8 : 0.9, off = Math.max(0, hx / W - mx - 0.16, 0.04 - hx / W);   // looked away from the door: let the hint go
        const o = (1 - smooth(0.2, 0.28, prog)) * (1 - smooth(0, 0.08, off));
        el.hint.style.left = `${clamp(hx / W, 0.12, mx) * 100}%`;
        el.hint.style.top = `${clamp(hy / H, 0.15, 0.85) * 100}%`;
        el.hint.style.opacity = String(o); el.hint.style.pointerEvents = o > 0.3 ? 'auto' : 'none';
      }
      const [x0, y0] = anchors.proj(doorRect[0], doorRect[1], DREF), [x1, y1] = anchors.proj(doorRect[2], doorRect[3], DREF);
      sui.place(x0, y0, x1, y1, prog < T.door[0] - 0.01, prog < 0.015);
    } else {
      anchors = null; sui.place(0, 0, 0, 0, false, false);
      if (el.hint) { el.hint.style.opacity = '0'; el.hint.style.pointerEvents = 'none'; }
    }
    notes?.wake();
    focus = f.focus;
    const walk = walker.w.prog;
    const caption = focus >= 0 ? el.frames[focus].caption : STOP_CAPTIONS[Math.round(walk * 14)] ?? '';
    if (el.capEl && caption && el.capEl.textContent !== caption) el.capEl.textContent = caption;
    if (focus >= 0 && el.idxEl) el.idxEl.textContent = String(focus + 1).padStart(2, '0');
    countEl?.classList.toggle('is-off', focus < 0); viewBtn?.classList.toggle('is-off', focus < 0);
    el.roomUI?.classList.toggle('is-on', prog > T.roomIn[1] - 0.01);
    nav.update();
    if (el.tipEl && el.tipEl.textContent !== TIP) el.tipEl.textContent = TIP;
  }
  function start() { if (running) return; running = true; raf = requestAnimationFrame(frame); }
  cleanups.push(() => { running = false; cancelAnimationFrame(raf); });

  // load on demand: only the frames around where the visitor is, more of them ahead than behind, every 4th first,
  // then every 2nd, then the rest; never the whole tour up front. Before the walk starts only the first few
  // frames come, after the page itself has loaded. Phones get smaller frames (tour/m/, same framing).
  const small = matchMedia('(max-width: 760px)').matches;
  fetch('/scene/tour/manifest.json').then((r) => r.json()).then((m: { w?: number; h?: number; frames: SeqFrame[]; pano?: SeqPano; piano?: SeqPiano; stops?: SeqStops; objects?: SeqObjects }) => {
    if (!alive) return;
    list = m.frames;
    frameW = m.w ?? 1280; frameH = m.h ?? 720;
    pano = m.pano ?? null;
    pianoM = m.piano ?? null;
    stopsM = m.stops ?? null; objM = m.objects ?? null;
    for (let i = 0; i < list.length; i++) imgs.push(null);
    let active = 0, ready = false;
    const pump = () => {
      if (!ready) return;
      const c = indexFor(tourP(target, walker.w.target));
      const started = target > 0.0005 || prog > 0.0005;
      const ahead = started ? 30 : 6, behind = started ? 8 : 0;
      if (aheadTo >= 0 && c >= aheadTo) aheadTo = -1;
      pumpTo = c;
      while (alive && active < (aheadTo >= 0 ? 6 : 4)) {
        let best = -1, bestK = 1e9;
        for (let i = Math.max(0, c - behind); i <= Math.min(list.length - 1, Math.max(c + ahead, aheadTo)); i++) {
          if (imgs[i]) continue;
          const k = Math.abs(i - c) * (i < c ? 2 : 1) + (i % 4 === 0 ? 0 : i % 2 === 0 ? 8 : 16);
          if (k < bestK) { bestK = k; best = i; }
        }
        if (best < 0) return;
        const i = best, name = `f${String(i).padStart(3, '0')}.webp`;
        const im = new Image(); im.decoding = 'async'; imgs[i] = im; active++;
        im.onload = () => { active--; const c2 = indexFor(tourP(target, walker.w.target)); if (Math.abs(i - c2) <= WINDOW) ensureBitmaps(c2); pump(); };
        im.onerror = () => {
          if (small && im.src.includes('/tour/m/')) { im.src = `/scene/tour/${name}`; return; }   // no phone copy: the full one
          active--; pump();
        };
        im.src = `/scene/tour/${small ? 'm/' : ''}${name}`;
      }
    };
    pumpRef = pump;
    const go = () => { if (ready || !alive) return; ready = true; pump(); start(); };
    if (document.readyState === 'complete') go();
    else { window.addEventListener('load', go, { once: true }); setTimeout(go, 3000); }
    start();
  }).catch(() => { html.classList.remove('seq-tour'); html.classList.add('scene-static'); });

  return () => { alive = false; cleanups.forEach((f) => f()); bitmaps.forEach((b) => b.close()); bitmaps.clear(); pathBms.forEach((l) => l.forEach((b) => b.close())); objBms.forEach((l) => l.forEach((b) => b.close())); stopBm.forEach((b) => b.close()); oz.snap?.close(); html.classList.remove('seq-tour'); root.classList.remove('is-piano', 'is-closer'); };
}

/* ================================================================== the scene */
export function initScene(root: HTMLElement): () => void {
  const html = document.documentElement;
  const { door, frames, songs = [] } = JSON.parse(root.dataset.payload || '{}') as { door: Door; frames: Frame[]; songs?: { title: string; credit: string }[] };
  const canvas = root.querySelector<HTMLCanvasElement>('[data-scene-canvas]')!;
  const petalsCanvas = root.querySelector<HTMLCanvasElement>('[data-petals]');
  const copy = root.querySelector<HTMLElement>('[data-scene-copy]');
  const hint = root.querySelector<HTMLElement>('[data-door-hint]');
  const roomUI = root.querySelector<HTMLElement>('[data-room-ui]');
  const capEl = root.querySelector<HTMLElement>('[data-room-caption]');
  const idxEl = root.querySelector<HTMLElement>('[data-room-index]');
  const tipEl = root.querySelector<HTMLElement>('[data-room-tip]');
  const cleanups: Array<() => void> = [];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = matchMedia('(pointer: coarse)').matches;

  const gl = reduced ? null : canvas.getContext('webgl2', { alpha: false, antialias: false, depth: true, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });

  /* ---------------------------------------------------------------- reduced motion: still painting + the framed wall */
  if (reduced) {
    html.classList.add('scene-static');
    return () => html.classList.remove('scene-static');
  }
  /* ---------------------------------------------------------------- no WebGL: the same tour, pre-rendered, played by scroll */
  if (!gl) return initSequence(root, { frames, canvas, petalsCanvas, copy, hint, roomUI, capEl, idxEl, tipEl, door });

  /* ---------------------------------------------------------------- tour mode */
  html.classList.add('gl-tour');
  let progs: ReturnType<typeof program>[];
  try {
    progs = [program(gl, VS_QUAD, FS_SCENE), program(gl, VS_PARTICLES, FS_PARTICLES)];
  } catch (e) {
    console.warn('scene: shader error, using the still painting', e);
    html.classList.remove('gl-tour');
    if (petalsCanvas) cleanups.push(initPetals(petalsCanvas, { count: 34 }));
    return () => cleanups.forEach((f) => f());
  }
  const [P_SCENE, P_PART] = progs;
  let room: Room | null = null;
  let renderer: WebGLRenderer | null = null;
  const flash = root.querySelector<HTMLElement>('[data-flash]');
  const countEl = root.querySelector<HTMLElement>('.room-count');
  ScrollTrigger.refresh();

  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
  const software = /swiftshader|llvmpipe|softpipe|software/i.test(gpuName);
  const maxScale = software ? 0.75 : Math.min(1.5, window.devicePixelRatio || 1);
  let scale = software ? 0.55 : Math.min(1, window.devicePixelRatio || 1);
  const minFrame = software ? 1000 / 30 : 0;

  // geometry
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const small = innerWidth < 700;
  const counts = [small ? 60 : 110, small ? 18 : 34, small ? 40 : 80];
  const total = counts[0] + counts[1] + counts[2];
  const seeds = new Float32Array(total * 5);
  for (let i = 0, k = 0; k < 3; k++) for (let n = 0; n < counts[k]; n++, i++) {
    seeds.set([Math.random(), Math.random(), Math.random(), Math.random(), k], i * 5);
  }
  const pbuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, pbuf);
  gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);

  // state
  let W = 1, H = 1, cssW = 1, cssH = 1, raf = 0, running = false, ready = false, lastDraw = 0, ema = 16;
  let target = 0, prog = 0, lights = 0, lightsStart = -1;
  const mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, vx: 0, wind: 0 };
  const imgAsp = door.imageW / door.imageH;
  const doorC = [((door.x0 + door.x1) / 2) / door.imageW, ((door.y0 + door.y1) / 2) / door.imageH];
  const doorRect = [door.x0 / door.imageW, door.y0 / door.imageH, door.x1 / door.imageW, door.y1 / door.imageH];
  let dRef = 0.45;
  let locked = false;
  const pn = { a: 0, dir: 0, last: 0, at: 0, show: false, move: false, cssW: 0, cssH: 0 };
  let lastDoor = [0.85, 0.66];
  let focusIdx = 0;
  let tex: WebGLTexture[] = [];
  const t0 = performance.now();

  function resize() {
    const r = canvas.getBoundingClientRect();
    cssW = r.width; cssH = r.height;
    W = Math.max(1, Math.round(r.width * scale));
    H = Math.max(1, Math.round(r.height * scale));
    if (renderer) renderer.setSize(W, H, false); else { canvas.width = W; canvas.height = H; }
    room?.setSize(W, H);
    if (r.width !== pn.cssW || r.height !== pn.cssH) { pn.cssW = r.width; pn.cssH = r.height; pn.move = true; }
  }
  resize();
  const ro = new ResizeObserver(resize); ro.observe(canvas);
  cleanups.push(() => ro.disconnect());

  // scroll progress through the section
  const st = ScrollTrigger.create({ trigger: root, start: 'top top', end: 'bottom bottom', onUpdate: (s) => { target = s.progress * SCROLL_SPAN; } });
  cleanups.push(() => st.kill());
  const walker = makeWalker();
  const scrollToProgress = (p: number, duration = 3.4) => {
    const y = st.start + (st.end - st.start) * (p / SCROLL_SPAN);
    if (lenis) lenis.scrollTo(y, { duration, easing: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2) });
    else window.scrollTo({ top: y, behavior: 'smooth' });
  };
  // the street: look round, music from the windows, the door to click
  const progY = (p: number) => st.start + (st.end - st.start) * (p / SCROLL_SPAN);
  let anchors: Anchors | null = null, doorHover = 0, doorHoverT = 0;
  const notesCanvas = root.querySelector<HTMLCanvasElement>('[data-notes]');
  const notes = notesCanvas ? initNotes(notesCanvas, { anchors: () => anchors, live: () => running && lights > 0.4 && prog < T.fade[1] && !html.classList.contains('intro') }) : null;
  if (notes) cleanups.push(() => notes.dispose());
  const openDoor = () => {
    lights = Math.max(lights, 1);
    if (prog >= T.door[1]) { scrollToProgress(ROOM_START); return; }
    notes?.burst(); look.reset(); walkIn(Math.max(prog, target), ROOM_START, progY, lenis);
  };
  const look = bindLook(canvas, { enabled: () => target < T.door[0] && prog < T.door[0] && !html.classList.contains('intro'), wake: () => {}, openDoor }, cleanups);
  const sui = streetUI(root, { hover: (on) => { doorHoverT = on ? 1 : 0; notes?.hover(on); } }, cleanups);
  root.querySelectorAll<HTMLElement>('[data-door-go]').forEach((a) => {
    const go = (e: Event) => { e.preventDefault(); openDoor(); };
    a.addEventListener('click', go);
    cleanups.push(() => a.removeEventListener('click', go));
  });
  const skip = root.querySelector<HTMLAnchorElement>('[data-scene-skip]');
  if (skip) {
    const go = (e: Event) => { e.preventDefault(); const next = root.nextElementSibling as HTMLElement | null; if (next) (lenis ? lenis.scrollTo(next, { duration: 1.6 }) : next.scrollIntoView({ behavior: 'smooth' })); };
    skip.addEventListener('click', go); cleanups.push(() => skip.removeEventListener('click', go));
  }

  // pointer: parallax outside, look-around inside; wind for the petals
  const onMove = (e: PointerEvent) => {
    const nx = e.clientX / innerWidth, ny = e.clientY / innerHeight;
    mouse.wind = clamp(mouse.wind + (nx - mouse.tx) * 6, -2, 2);
    mouse.tx = nx; mouse.ty = ny;
  };
  const onOut = (e: MouseEvent) => { if (!e.relatedTarget) { mouse.tx = 0.5; mouse.ty = 0.5; } };
  if (!coarse) {
    window.addEventListener('pointermove', onMove, { passive: true }); document.addEventListener('mouseout', onOut);
    cleanups.push(() => { window.removeEventListener('pointermove', onMove); document.removeEventListener('mouseout', onOut); });
  }

  // open the focused photo (button or click on the wall)
  const view = () => document.dispatchEvent(new CustomEvent('ilysia:view', { detail: focusIdx }));
  const viewBtn = root.querySelector('[data-room-view]');
  viewBtn?.addEventListener('click', view);
  const nav = bindRoomNav(root, walker, () => target >= IN_ROOM, () => scrollToProgress(ROOM_START, 1.6), () => {}, cleanups);
  const photoAt = (e: MouseEvent) => {
    if (!room || prog < IN_ROOM) return -1;
    const r = canvas.getBoundingClientRect();
    return room.pick((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  // the piano: click it to sit down (the camera glides to the keys), Esc / the button / a click beside it to get up
  const hintEl = root.querySelector<HTMLElement>('[data-piano-hint]');
  const pianoUI = initPiano(root, { onExit: () => leavePiano(), onSong: (i) => room?.setSong(i) });
  cleanups.push(() => pianoUI.destroy());
  const enterPiano = () => {
    if (!room || pn.dir === 1 || pianoUI.active) return;
    pn.dir = 1; pn.last = performance.now(); pn.at = target;
    root.classList.add('is-piano'); hintEl?.classList.remove('is-on'); canvas.style.cursor = '';
    lenis?.stop();
  };
  const leavePiano = () => {
    if (pn.a <= 0 || pn.dir === -1) return;
    pianoUI.hide(); pn.dir = -1; pn.last = performance.now();
    root.classList.remove('is-piano'); lenis?.start();
  };
  // a closer look at the room's things: click one, the camera glides there and the mouse turns you round it
  const ob = { i: -1, a: 0, dir: 0, last: 0, at: 0, orbit: 0, tilt: 0, fixed: false };
  const closer = bindCloser(root, () => leaveObject(), cleanups);
  const enterObject = (i: number) => {
    if (!room || ob.dir === 1 || pn.a > 0 || pn.dir) return;
    ob.i = i; ob.dir = 1; ob.last = performance.now(); ob.at = target; ob.orbit = 0; ob.tilt = 0;
    root.classList.add('is-closer'); hintEl?.classList.remove('is-on'); canvas.style.cursor = '';
    lenis?.stop();
  };
  const leaveObject = () => {
    if (ob.i < 0 || ob.dir === -1) return;
    closer.hide(); ob.dir = -1; ob.last = performance.now();
    root.classList.remove('is-closer'); lenis?.start();
  };
  const fovX = () => 2 * Math.atan(Math.tan(((W / H < 1 ? 70 : 58) * Math.PI) / 360) * (W / H));
  const lk = { scale: 1 };   // the pointer look narrows while walking, opens again at rest
  const drag = bindDrag(canvas, { enabled: () => !!room && prog >= IN_ROOM && pn.a <= 0 && !pn.dir && ob.i < 0, fovX, onMove: () => hintEl?.classList.remove('is-on') }, cleanups);
  const onWheel = (e: WheelEvent) => {
    if (ob.i >= 0) { e.preventDefault(); leaveObject(); return; }
    if (pn.a <= 0 && pn.dir !== 1) return; e.preventDefault(); if (pn.dir !== 1) leavePiano();
  };
  window.addEventListener('wheel', onWheel, { passive: false });
  cleanups.push(() => window.removeEventListener('wheel', onWheel));
  const pianoAt = (e: MouseEvent) => {
    if (!room || prog < IN_ROOM || pn.a > 0 || pn.dir) return false;
    const r = canvas.getBoundingClientRect();
    return room.pianoHit((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  const objectAt = (e: MouseEvent) => {
    if (!room || prog < IN_ROOM || pn.a > 0 || pn.dir || ob.i >= 0) return -1;
    const r = canvas.getBoundingClientRect();
    return room.objectHit((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  const onCanvasClick = (e: MouseEvent) => {
    if (drag.suppress) { drag.suppress = false; return; }   // that was a drag
    if (ob.i >= 0) { if (ob.dir === 0) leaveObject(); return; }
    if (pn.a > 0 || pn.dir) { if (pianoUI.active) leavePiano(); return; }
    if (pianoAt(e)) { enterPiano(); return; }
    const oi = objectAt(e); if (oi >= 0) { enterObject(oi); return; }
    const i = photoAt(e); if (i < 0) return; if (i === focusIdx && !walker.moving) view(); else nav.goStop(stopOfPhoto(i));
  };
  let hoverQueued = false, hoverEvt: MouseEvent | null = null;
  const onCanvasHover = (e: MouseEvent) => {
    hoverEvt = e; if (hoverQueued) return; hoverQueued = true;
    requestAnimationFrame(() => {
      hoverQueued = false; if (!hoverEvt) return;
      if (drag.active && drag.moved) return;
      const onPiano = pianoAt(hoverEvt), oi = onPiano ? -1 : objectAt(hoverEvt);
      canvas.style.cursor = onPiano || oi >= 0 || (pn.a <= 0 && ob.i < 0 && photoAt(hoverEvt) >= 0) ? 'pointer' : ob.i < 0 && pn.a <= 0 ? 'grab' : '';
      showHint(hintEl, canvas, hoverEvt, onPiano ? '♪ Play the piano' : oi >= 0 ? `Look closer · ${closer.names[oi]}` : null);
    });
  };
  const onLeaveCanvas = () => hintEl?.classList.remove('is-on');
  canvas.addEventListener('mouseleave', onLeaveCanvas); cleanups.push(() => canvas.removeEventListener('mouseleave', onLeaveCanvas));
  canvas.addEventListener('click', onCanvasClick);
  canvas.addEventListener('mousemove', onCanvasHover);
  cleanups.push(() => { viewBtn?.removeEventListener('click', view); canvas.removeEventListener('click', onCanvasClick); canvas.removeEventListener('mousemove', onCanvasHover); });

  // lights switch on after the opening animation (or right away on later visits)
  const startLights = () => { if (lightsStart < 0) lightsStart = performance.now(); };
  if (html.classList.contains('intro')) { document.addEventListener('ilysia:intro-done', startLights, { once: true }); setTimeout(startLights, 4200); }

  /* -------------------------------------------------------------- per-frame */
  function frame(now: number) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (!ready || now - lastDraw < minFrame - 2) return;
    const dt = lastDraw ? now - lastDraw : 16;
    lastDraw = now;
    ema = ema * 0.92 + dt * 0.08;
    // adaptive resolution
    if (locked) { /* recording: fixed resolution */ }
    else if (ema > (software ? 42 : 30) && scale > 0.36) { scale = Math.max(0.36, scale * 0.86); resize(); ema = 24; }
    else if (ema < (software ? 36 : 18) && scale < maxScale) { scale = Math.min(maxScale, scale * 1.04); resize(); }

    const t = (now - t0) / 1000;
    // turned round by dragging? turn back to the way the walk faces before walking on
    const held = settleTurn(drag, dt, walker.moving);
    walker.step(now, dt, held);
    prog += (target - prog) * 0.14;
    if (Math.abs(target - prog) < 0.0002) prog = target;
    if (prog < T.fade[0]) walker.set(0);   // back out in the street: the next visit starts at the door
    if (lightsStart >= 0) lights = Math.max(lights, clamp((now - lightsStart) / 3200));
    if (prog > 0.02) lights = Math.max(lights, Math.min(1, lights + 0.02));
    mouse.x += (mouse.tx - mouse.x) * 0.06; mouse.y += (mouse.ty - mouse.y) * 0.06;
    mouse.wind *= 0.95;
    const level = window.__ilysia?.level ?? 0;

    const approach = smooth(T.approach[0], T.approach[1], prog);
    const aspect = W / H;
    // the street camera, turned by the look (pointer, drag, keys) until the door begins to open
    const sl = look.step(dt);
    const lookK = 1 - smooth(T.approach[0] + 0.03, T.door[0], prog);
    const v0 = streetView(prog, aspect, doorC, dRef);
    v0.par = coarse ? [Math.sin(t * 0.3) * 0.006, Math.cos(t * 0.23) * 0.004] : [Math.sin(t * 0.3) * 0.003, Math.cos(t * 0.23) * 0.002];
    const v = looked(v0, sl.x * lookK, sl.y * lookK);
    const { zoom, span, vx, vy, par } = v;
    const doorOpen = smooth(T.door[0], T.door[1], prog);
    const fade = smooth(T.fade[0], T.fade[1], prog);
    const roomMix = smooth(T.roomIn[0], T.roomIn[1], prog);
    if (flash) flash.style.opacity = prog >= T.fade[1] ? String(1 - roomMix) : '0';
    const inRoom = prog >= T.fade[1];
    const doorScreen = project(v, doorC[0], doorC[1], dRef);
    lastDoor = doorScreen;

    gl!.viewport(0, 0, W, H);
    gl!.bindVertexArray(null); gl!.disable(gl!.DEPTH_TEST); gl!.disable(gl!.CULL_FACE);
    gl!.disable(gl!.BLEND);
    gl!.bindBuffer(gl!.ARRAY_BUFFER, quad);
    if (!inRoom) {
      const { p, u } = P_SCENE;
      gl!.useProgram(p);
      const loc = gl!.getAttribLocation(p, 'aPos');
      gl!.enableVertexAttribArray(loc); gl!.vertexAttribPointer(loc, 2, gl!.FLOAT, false, 0, 0);
      [tex[0], tex[1], tex[2]].forEach((tx, i) => { gl!.activeTexture(gl!.TEXTURE0 + i); gl!.bindTexture(gl!.TEXTURE_2D, tx); });
      gl!.uniform1i(u.uImg, 0); gl!.uniform1i(u.uMaps, 1); gl!.uniform1i(u.uMaps2, 2);
      gl!.uniform2f(u.uRes, W, H); gl!.uniform2f(u.uSpan, span[0], span[1]); gl!.uniform2f(u.uView, vx, vy); gl!.uniform2f(u.uPar, par[0], par[1]);
      gl!.uniform1f(u.uTime, t); gl!.uniform1f(u.uZoom, zoom); gl!.uniform1f(u.uDRef, dRef); gl!.uniform1f(u.uLights, lights);
      gl!.uniform1f(u.uLevel, level); gl!.uniform1f(u.uDoor, doorOpen); gl!.uniform1f(u.uFade, fade);
      doorHover += (doorHoverT - doorHover) * 0.12;
      gl!.uniform1f(u.uHint, Math.max((0.5 + 0.5 * Math.sin(t * 2.4)) * (1 - approach), doorHover * 1.5)); gl!.uniform1f(u.uImgAsp, imgAsp);
      gl!.uniform1f(u.uArchCy, door.archCy / door.imageH); gl!.uniform1f(u.uArchR, (door.x1 - door.x0) / 2 / door.imageH);
      gl!.uniform4f(u.uDoorRect, doorRect[0], doorRect[1], doorRect[2], doorRect[3]);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
      gl!.disableVertexAttribArray(loc);
    } else if (room && renderer) {
      renderer.resetState();
      const walk = walker.w.prog;
      if (pn.dir) {
        pn.a = clamp(pn.a + ((now - pn.last) / 1000 / 1.4) * pn.dir); pn.last = now;
        if (pn.dir === 1 && pn.a >= 1) { pn.dir = 0; pn.show = true; }
        if (pn.dir === -1 && pn.a <= 0) pn.dir = 0;
      }
      if (pn.a > 0 && (Math.abs(target - pn.at) > 0.004 || walker.moving)) leavePiano();   // scrolled away (scrollbar, touch) or walked on
      room.setPiano(pn.a);
      if (ob.dir) {
        ob.a = clamp(ob.a + ((now - ob.last) / 1000 / 1.3) * ob.dir); ob.last = now;
        if (ob.dir === 1 && ob.a >= 1) { ob.dir = 0; closer.show(ob.i); }
        if (ob.dir === -1 && ob.a <= 0) { ob.dir = 0; ob.i = -1; }
      }
      if (ob.i >= 0 && !ob.fixed) {
        if (Math.abs(target - ob.at) > 0.004 || walker.moving) leaveObject();
        if (!coarse) { ob.orbit += ((mouse.tx - 0.5) * 2 - ob.orbit) * 0.06; ob.tilt += (-(mouse.ty - 0.5) * 2 - ob.tilt) * 0.06; }
      }
      room.setFocus(ob.i, ob.a, ob.orbit, ob.tilt);
      lk.scale += ((walker.moving ? LOOK_WALKING : 1) - lk.scale) * (1 - Math.exp((-dt / 1000) * 6));
      const lookYaw = coarse ? 0 : LOOK.yaw * lookCurve((mouse.x - 0.5) * 2) * lk.scale;
      const lookPitch = coarse ? 0 : -LOOK.pitch * lookCurve((mouse.y - 0.5) * 2);
      room.setTurn(drag.yaw + lookYaw, drag.pitch + lookPitch);
      room.update(t, walk, 0.5, 0.5, level);   // the pointer's look is in setTurn above
      room.render(renderer);
      if (pn.show || (pn.move && pianoUI.active)) {
        const r = canvas.getBoundingClientRect(), box = { ox: 0, oy: 0, dw: r.width, dh: r.height };
        if (pn.show) pianoUI.show(room.pianoQuads(), box); else pianoUI.move(room.pianoQuads(), box);
        pn.show = pn.move = false;
      }
      gl!.bindVertexArray(null); gl!.disable(gl!.DEPTH_TEST); gl!.disable(gl!.CULL_FACE); gl!.depthMask(true);
      focusIdx = room.focus();
      const stop = Math.round(walk * 14);
      const caption = focusIdx >= 0 ? frames[focusIdx].caption : STOP_CAPTIONS[stop] ?? '';
      if (capEl && caption && capEl.textContent !== caption) capEl.textContent = caption;
      if (focusIdx >= 0 && idxEl) idxEl.textContent = String(focusIdx + 1).padStart(2, '0');
      countEl?.classList.toggle('is-off', focusIdx < 0);
      viewBtn?.classList.toggle('is-off', focusIdx < 0);
      if (tipEl && tipEl.textContent !== TIP) tipEl.textContent = TIP;
      nav.update();
    } else {
      gl!.clearColor(1, 0.94, 0.84, 1); gl!.clear(gl!.COLOR_BUFFER_BIT);
    }

    // particles: petals + fireflies outside, dust motes inside
    {
      const { p, u } = P_PART;
      gl!.useProgram(p);
      gl!.enable(gl!.BLEND); gl!.blendFunc(gl!.ONE, gl!.ONE_MINUS_SRC_ALPHA);
      gl!.bindBuffer(gl!.ARRAY_BUFFER, pbuf);
      const aS = gl!.getAttribLocation(p, 'aSeed'), aK = gl!.getAttribLocation(p, 'aKind');
      gl!.enableVertexAttribArray(aS); gl!.vertexAttribPointer(aS, 4, gl!.FLOAT, false, 20, 0);
      gl!.enableVertexAttribArray(aK); gl!.vertexAttribPointer(aK, 1, gl!.FLOAT, false, 20, 16);
      gl!.uniform1f(u.uTime, t); gl!.uniform1f(u.uZoom, inRoom ? 1 : zoom);
      gl!.uniform1f(u.uOut, inRoom ? 0 : 1 - fade); gl!.uniform1f(u.uIn, inRoom ? roomMix : 0); gl!.uniform1f(u.uWind, mouse.wind);
      gl!.uniform2f(u.uRes, W, H); gl!.uniform2f(u.uFocus, clamp(doorScreen[0]), clamp(doorScreen[1]));
      gl!.drawArrays(gl!.POINTS, 0, total);
      gl!.disableVertexAttribArray(aS); gl!.disableVertexAttribArray(aK);
    }

    // DOM overlay
    if (copy) { const o = 1 - smooth(T.copyOut[0], T.copyOut[1], prog); copy.style.opacity = String(o); copy.style.transform = `translateY(${(1 - o) * -40}px)`; copy.style.visibility = o < 0.01 ? 'hidden' : 'visible'; root.style.setProperty('--scrim-o', (0.25 + 0.75 * o).toFixed(3)); }
    if (hint) {
      const mx = aspect < 1 ? 0.8 : 0.9, off = Math.max(0, doorScreen[0] - mx - 0.16, 0.04 - doorScreen[0]);
      const o = (1 - smooth(0.2, 0.28, prog)) * (lights > 0.5 ? 1 : 0) * (1 - smooth(0, 0.08, off));
      hint.style.left = `${clamp(doorScreen[0], 0.12, mx) * 100}%`; hint.style.top = `${clamp(doorScreen[1], 0.15, 0.85) * 100}%`;
      hint.style.opacity = String(o); hint.style.pointerEvents = o > 0.3 ? 'auto' : 'none';
    }
    roomUI?.classList.toggle('is-on', prog > T.roomIn[1] - 0.01);
    // the music and the door to click (the street only)
    if (!inRoom && ready) {
      anchors = streetAnchors(v, { ox: 0, oy: 0, dw: cssW, dh: cssH }, door, (1 - smooth(T.door[1] - 0.03, T.through[1], prog)) * smooth(0.45, 0.8, lights));
      const [x0, y0] = anchors.proj(doorRect[0], doorRect[1], dRef), [x1, y1] = anchors.proj(doorRect[2], doorRect[3], dRef);
      sui.place(x0, y0, x1, y1, prog < T.door[0] - 0.01 && lights > 0.5, prog < 0.015 && lights > 0.6);
    } else { anchors = null; sui.place(0, 0, 0, 0, false, false); }
    notes?.wake();
  }

  (window as unknown as { __scene?: object }).__scene = {
    set(p: number) {   // p in the recorded frames' units: up to T.walk[0] the street, beyond it that far round the room
      if (p <= T.walk[0]) { target = prog = p; walker.set(0); } else { target = prog = Math.max(ROOM_START, T.walk[0] + 0.004); walker.set((p - T.walk[0]) / (T.walk[1] - T.walk[0])); }
      lights = 1; mouse.x = mouse.tx = 0.5; mouse.y = mouse.ty = 0.5; look.zero();
    },
    scale(v: number) { scale = v; locked = true; resize(); },
    ready: () => ready && !!room,
    info: () => ({ prog, walk: walker.w.prog, focus: focusIdx, door: lastDoor, inRoom: prog >= T.fade[1], rects: room && prog >= T.fade[1] ? room.photoRects() : [] }),
    /** for tools/export_tour.mjs: stand at a stop, a share of the way to the piano (0 = at the stop, 1 = at the keys) */
    pianoPose(stop: number, a: number) { target = prog = ROOM_START; walker.set(stopWalk(stop)); lights = 1; mouse.x = mouse.tx = 0.5; mouse.y = mouse.ty = 0.5; pn.a = a; pn.dir = 0; pn.at = target; ob.i = -1; ob.a = 0; ob.dir = 0; drag.yaw = drag.pitch = 0; },
    /** for tools/export_tour.mjs: the close look at the room's thing i, turned round it by orbit (−1…1); i < 0 = off */
    objectPose(i: number, orbit: number) { if (prog < IN_ROOM) { target = prog = ROOM_START; walker.set(stopWalk(7)); } lights = 1; mouse.x = mouse.tx = 0.5; mouse.y = mouse.ty = 0.5; pn.a = 0; pn.dir = 0; ob.i = i; ob.a = i < 0 ? 0 : 1; ob.dir = 0; ob.at = target; ob.orbit = orbit; ob.tilt = 0; ob.fixed = i >= 0; drag.yaw = drag.pitch = 0; },
    pianoQuads: () => room?.pianoQuads() ?? null,
    /** debugging: what is under a screen point (0..1) */
    hit: (x: number, y: number) => (room ? { piano: room.pianoHit(x, y), obj: room.objectHit(x, y), photo: room.pick(x, y), turn: [drag.yaw, drag.pitch] } : null),
    /** for tools/export_tour.mjs (RECTS_ONLY): just the boxes in the panorama around the camera at the current position */
    panoRects(pw: number, ph: number, fc: number, full = false) {
      if (!room) return null;
      room.setPiano(0); room.setFocus(-1, 0, 0, 0); room.setTurn(0, 0);
      room.update((performance.now() - t0) / 1000, walker.w.prog, 0.5, 0.5, 0);
      return room.panoRects(pw, ph, fc, full);
    },
    /** for tools/export_tour.mjs: the panorama around the camera, as WebP, with the photos' boxes in it */
    pano(pw: number, ph: number, fc: number, full = false) {
      if (!room || !renderer) return null;
      renderer.resetState();
      // place the camera for the current position now (the frame loop may not have run since set())
      room.setPiano(0); room.setFocus(-1, 0, 0, 0); room.setTurn(0, 0);
      room.update((performance.now() - t0) / 1000, walker.w.prog, 0.5, 0.5, 0);
      const r = room.panorama(renderer, pw, ph, fc, full), { canvas: c, rects } = r;
      renderer.resetState();
      return { url: c.toDataURL('image/webp', 0.62), rects, piano: r.piano, objs: r.objs };
    },
  };
  const start = () => { if (running) return; running = true; raf = requestAnimationFrame(frame); };
  const stop = () => { running = false; cancelAnimationFrame(raf); };
  const io = new IntersectionObserver(([e]) => (e.isIntersecting && !document.hidden ? start() : stop()));
  io.observe(root);
  const onVis = () => (document.hidden ? stop() : root.getBoundingClientRect().bottom > 0 && start());
  document.addEventListener('visibilitychange', onVis);
  cleanups.push(() => { stop(); io.disconnect(); document.removeEventListener('visibilitychange', onVis); });

  // textures (the still painting stays visible until they are ready)
  Promise.all(['/scene/village.webp', '/scene/maps.png', '/scene/maps2.png', '/scene/room-atlas.webp'].map(loadImage))
    .then(([img, maps, maps2, atlas]) => {
      tex = [texture(gl, img, { mirror: true }), texture(gl, maps, { data: true, mirror: true }), texture(gl, maps2, { data: true, mirror: true })];
      // depth at the door, so the walk keeps the door steady while near things rush past
      const c = document.createElement('canvas'); c.width = maps.naturalWidth; c.height = maps.naturalHeight;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(maps, 0, 0);
      dRef = g.getImageData(Math.round(doorC[0] * c.width), Math.round(doorC[1] * c.height), 1, 1).data[0] / 255;
      ready = true;
      canvas.classList.add('is-ready');
      Promise.all([import('three'), import('./room3d')]).then(([THREE, mod]) => {
        renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: false });
        renderer.setPixelRatio(1);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.02;
        room = mod.buildRoom(atlas, frames, img, songs);
        room.setAA(!software);
        resize();
      }).catch((e) => console.warn('scene: 3D room failed', e));
      if (!html.classList.contains('intro')) startLights();
    })
    .catch((e) => { console.warn('scene: textures failed, still painting stays', e); });

  return () => {
    cleanups.forEach((f) => f());
    tex.forEach((t) => gl.deleteTexture(t));
    room?.dispose();
    delete (window as unknown as { __scene?: object }).__scene;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    html.classList.remove('gl-tour');
  };
}
