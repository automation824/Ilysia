// Record the WebGL tour as an image sequence for browsers without WebGL.
// Usage: npm run build && npx astro preview --port 4321 (in another terminal), then: node tools/export_tour.mjs
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const OUT = new URL('../public/scene/tour/', import.meta.url).pathname;
const BASE = process.env.BASE || 'http://127.0.0.1:4321/';
const W = 1280, H = 720;
// inside the house every frame is a cylindrical panorama, so visitors without WebGL can look around with the
// pointer too: COVER = how far past the view each walking frame reaches (left/right, up/down); the view is 58° tall
// (room3d camera at 16:9). At the stops the 360° panoramas cover the rest (src/scripts/look.ts: the look's range).
const LOOK = { yaw: 0.6, pitch: 0.17 };
const F0 = H / 2 / Math.tan((29 * Math.PI) / 180);
const FC = F0;
const PW = Math.ceil(2 * FC * (Math.atan(W / 2 / F0) + LOOK.yaw)) + 8;
const PH = Math.ceil(2 * FC * (H / 2 / F0 + Math.tan(LOOK.pitch))) + 8;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// frame positions: walk to the door, step through, then 10 frames per stop inside
const ps = [];
for (let i = 0; i < 64; i++) ps.push((0.345 * i) / 63);
for (let i = 1; i <= 5; i++) ps.push(0.345 + (0.043 * i) / 6);
for (let k = 0; k <= 140; k++) ps.push(0.388 + (k / 140) * 0.597);

fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--hide-scrollbars', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
await page.evaluateOnNewDocument(() => sessionStorage.setItem('ilysia-intro', '1'));
await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => window.__scene?.ready() && window.__scene.info, { timeout: 300000 });
page.setDefaultTimeout(300000);
await page.evaluate(() => { document.documentElement.classList.add('export-mode'); window.scrollTo(0, 0); window.__scene.scale(1); });
await sleep(1500);
// the extras inside the house: a 360° panorama at every stop (drag round all the way there) and a turn round each of
// the room's things (a closer look), with the click boxes for both
// sitting down at the piano, from the stops that see it: PN + 1 frames
// each, a = j / PN (the room eases it), plus where the songbook spread and the keys are in the last frame
const PN = 30, PIANO_STOPS = [0, 7, 8];   // the stops that see the piano: the doorway, the fireplace, the photo above it
const STOPS = 15, SW = Math.round(2 * Math.PI * FC), SH = Math.ceil(2 * FC * (H / 2 / F0 + Math.tan(0.35))) + 8;
const ON = 20;
const twoFrames = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
let bytes = 0;
async function boxesFor(m) {   // the inside frames' click boxes (photos, the piano, the room's things)
  for (const f of m.frames) {
    if (!f.pano) continue;
    await page.evaluate((p) => window.__scene.set(p), f.p);
    const r = await page.evaluate((w, h, fc) => window.__scene.panoRects(w, h, fc), m.pano.w, m.pano.h, m.pano.fc);
    delete f.rects; delete f.piano; delete f.objs;
    if (r.rects.length) f.rects = r.rects;
    if (r.piano) f.piano = r.piano;
    if (r.objs.length) f.objs = r.objs;
  }
}
async function extras(m, { pictures = true, stopsToo = true } = {}) {
  const boxes = [];
  for (let k = 0; k < (stopsToo ? STOPS : 0); k++) {
    await page.evaluate((s) => window.__scene.pianoPose(s, 0), k);
    await twoFrames();
    if (pictures) {
      const r = await page.evaluate((w, h, fc) => window.__scene.pano(w, h, fc, true), SW, SH, FC);
      const file = `${OUT}stop-${String(k).padStart(2, '0')}.webp`;
      fs.writeFileSync(file, Buffer.from(r.url.split(',')[1], 'base64')); bytes += fs.statSync(file).size;
      boxes.push({ rects: r.rects, piano: r.piano, objs: r.objs });
    } else {
      const r = await page.evaluate((w, h, fc) => window.__scene.panoRects(w, h, fc, true), SW, SH, FC);
      boxes.push({ rects: r.rects, piano: r.piano, objs: r.objs });
    }
  }
  m.stops = { w: SW, h: SH, fc: +FC.toFixed(3), boxes };
  process.stdout.write('stops ');
  const ids = await page.evaluate(() => Array.from(document.querySelectorAll('[data-cl-item]')).map((e) => e.dataset.clId));
  const only = process.env.OBJ_ONLY ? process.env.OBJ_ONLY.split(',') : null;
  if (pictures) {
    await page.evaluate(() => window.__scene.scale(2)); await sleep(1500);
    for (let i = 0; i < ids.length; i++) {
      if (only && !only.includes(ids[i])) continue;
      for (let j = 0; j <= ON; j++) {
        await page.evaluate((i, o) => window.__scene.objectPose(i, o), i, (j / ON) * 2 - 1);
        await twoFrames(); await sleep(j ? 160 : 700); await twoFrames();
        const file = `${OUT}obj-${ids[i]}-${String(j).padStart(2, '0')}.webp`;
        await page.screenshot({ path: file, type: 'webp', quality: 62, clip: { x: 0, y: 0, width: W, height: H } });
        bytes += fs.statSync(file).size;
      }
      process.stdout.write(`${ids[i]} `);
    }
    await page.evaluate(() => { window.__scene.objectPose(-1, 0); window.__scene.scale(1); }); await sleep(800);
  }
  m.objects = { n: ON, ids };
}
const manifestFile = `${OUT}manifest.json`;
// RECTS_ONLY=1: keep every picture, recompute the click boxes. EXTRAS=1: keep the walk and the piano, record the stops'
// 360° panoramas and the turns round the room's things (and the boxes).
if (process.env.OBJ_ONLY && process.env.EXTRAS) {   // OBJ_ONLY=a,b EXTRAS=1: re-record just those things' turns
  const m = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const stops = m.stops;
  await extras(m, { pictures: true, stopsToo: false });
  m.stops = stops;
  fs.writeFileSync(manifestFile, JSON.stringify(m));
  console.log(`\n${(bytes / 1048576).toFixed(1)} MB new`);
  await browser.close();
  process.exit(0);
}
if (process.env.RECTS_ONLY || process.env.EXTRAS) {
  const m = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  await boxesFor(m);
  // the piano's songbook + keys in its last approach frame (the seat is the same from every stop), and which stops
  await page.evaluate(() => window.__scene.pianoPose(0, 1)); await twoFrames();
  m.piano = { n: PN, stops: PIANO_STOPS, ...(await page.evaluate(() => window.__scene.pianoQuads())) };
  await page.evaluate(() => window.__scene.pianoPose(0, 0));
  await extras(m, { pictures: !!process.env.EXTRAS });
  fs.writeFileSync(manifestFile, JSON.stringify(m));
  console.log('\nboxes:', m.frames.filter((f) => f.pano).length, 'inside frames,', m.frames.filter((f) => f.objs).length, 'see some of the room\'s things;', `${(bytes / 1048576).toFixed(1)} MB new`);
  await browser.close();
  process.exit(0);
}
const frames = [];
for (let i = 0; i < ps.length; i++) {
  await page.evaluate((p) => window.__scene.set(p), ps[i]);
  await sleep(i === 0 || ps[i] > 0.385 ? 420 : 260);
  const file = `${OUT}f${String(i).padStart(3, '0')}.webp`;
  let info = await page.evaluate(() => window.__scene.info());
  let extra = info.rects.length ? { rects: info.rects } : {};
  const pano = info.inRoom ? await page.evaluate((w, h, fc) => window.__scene.pano(w, h, fc), PW, PH, FC) : null;
  if (pano) info = await page.evaluate(() => window.__scene.info());   // focus as placed by pano()
  if (pano) {
    fs.writeFileSync(file, Buffer.from(pano.url.split(',')[1], 'base64'));
    extra = { pano: true, ...(pano.rects.length ? { rects: pano.rects } : {}), ...(pano.piano ? { piano: pano.piano } : {}), ...(pano.objs?.length ? { objs: pano.objs } : {}) };
  } else await page.screenshot({ path: file, type: 'webp', quality: 60, clip: { x: 0, y: 0, width: W, height: H } });
  bytes += fs.statSync(file).size;
  frames.push({ p: +ps[i].toFixed(5), dx: +info.door[0].toFixed(4), dy: +info.door[1].toFixed(4), focus: info.inRoom ? info.focus : -1, room: info.inRoom, ...extra });
  if (i % 20 === 0) process.stdout.write(`${i}/${ps.length} `);
}
let quads = null;
await page.evaluate(() => window.__scene.scale(2));   // the close-ups rendered at twice the size: smoother edges once scaled into the frame
await sleep(1500);
for (const stop of PIANO_STOPS) {
  for (let j = 0; j <= PN; j++) {
    await page.evaluate((s, a) => window.__scene.pianoPose(s, a), stop, j / PN);
    await twoFrames(); await sleep(j ? 160 : 600); await twoFrames();
    const file = `${OUT}piano-${stop}-${String(j).padStart(2, '0')}.webp`;
    await page.screenshot({ path: file, type: 'webp', quality: 62, clip: { x: 0, y: 0, width: W, height: H } });
    bytes += fs.statSync(file).size;
  }
  quads = await page.evaluate(() => window.__scene.pianoQuads());
  process.stdout.write(`piano ${stop} `);
}
await page.evaluate(() => { window.__scene.pianoPose(0, 0); window.__scene.scale(1); });
await sleep(800);
const m = { w: W, h: H, pano: { w: PW, h: PH, fc: +FC.toFixed(3), f0: +F0.toFixed(3), rw: W, rh: H, ...LOOK }, piano: { n: PN, stops: PIANO_STOPS, ...quads }, frames };
await extras(m);
fs.writeFileSync(manifestFile, JSON.stringify(m));
console.log(`\n${frames.length} frames, ${(bytes / 1048576).toFixed(1)} MB`);
await browser.close();
