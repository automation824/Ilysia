// Render the Chanukah window (menorah.html + menorah.js, three.js) in headless Chrome.
//   node tools/menorah/shoot.cjs                      → base + light-0..7 + shamash + shamash-front
//   node tools/menorah/shoot.cjs base,light-0         → only these
// Writes tools/menorah/raw/<name>-{W,B}.png (over white / over black, for the alpha matte) + meta.json.
// Then: python3 tools/menorah/final.py  → public/home/cw-*.webp + src/data/chanukah.json
const path = require('path');
const fs = require('fs');
const http = require('http');
const HERE = __dirname;
const ROOT = path.resolve(HERE, '../..');
const puppeteer = require(path.join(ROOT, 'node_modules/puppeteer-core'));
const RAW = path.join(HERE, 'raw');
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };

// a tiny static server: the bench from this folder, three.js from node_modules
function serve() {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = u.startsWith('/three/') ? path.join(ROOT, 'node_modules', u) : path.join(HERE, u);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv)));
}

(async () => {
  const names = (process.argv[2] || 'base,light-0,light-1,light-2,light-3,light-4,light-5,light-6,light-7,shamash,shamash-front').split(',');
  fs.mkdirSync(RAW, { recursive: true });
  const srv = await serve();
  const port = srv.address().port;
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'], protocolTimeout: 1800000 });
  try {
    const [p] = await b.pages();
    p.on('pageerror', (e) => console.log('pageerror', e.message));
    await p.goto(`http://127.0.0.1:${port}/menorah.html?h=${process.env.H || 1300}`, { waitUntil: 'load', timeout: 120000 });
    await p.waitForFunction('window.ready === true', { timeout: 120000 });
    const mp = path.join(RAW, 'meta.json');
    const metas = fs.existsSync(mp) ? JSON.parse(fs.readFileSync(mp, 'utf8')) : {};
    for (const n of names) {
      const out = await p.evaluate(async (n) => window.shoot(n), n);
      fs.writeFileSync(path.join(RAW, `${n}-W.png`), Buffer.from(out.objW.split(',')[1], 'base64'));
      fs.writeFileSync(path.join(RAW, `${n}-B.png`), Buffer.from(out.objB.split(',')[1], 'base64'));
      metas[n] = out.meta;
      console.log(n, `${out.meta.W}x${out.meta.H}`);
    }
    fs.writeFileSync(mp, JSON.stringify(metas, null, 1));
  } finally {
    await b.close();
    srv.close();
  }
})();
