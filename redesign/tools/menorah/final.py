# Export the Chanukah window → redesign/public/home/cw-*.webp + redesign/src/data/chanukah.json
import sys, json, os, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '../..'))
sys.path.insert(0, HERE)
from matte import matte, RAW
from PIL import Image, ImageFilter
OUT = os.path.join(ROOT, 'public/home')
M = json.load(open(f'{RAW}/meta.json')); B = M['base']; FW, FH = B['W'], B['H']; P = B['points']
OW = 1200; S = OW / FW; OH = round(FH * S)
LIGHT = 0.6                                       # each candle's added light, scaled so eight together don't wash out
def save(im, name, q=82, alpha=True):
    kw = dict(quality=q, method=6);
    if alpha: kw['alpha_quality'] = 88
    im.save(f'{OUT}/{name}.webp', 'WEBP', **kw); print(name, im.size, os.path.getsize(f'{OUT}/{name}.webp') // 1024, 'KB')
pct = lambda v, t: round(100 * v / t, 3)
# the scene's edges dissolve into the night wall
Y, X = np.mgrid[0:FH, 0:FW].astype(np.float32); u = X / FW; v = Y / FH
ss = lambda e0, e1, x: np.clip((x - e0) / (e1 - e0), 0, 1) ** 2 * (3 - 2 * np.clip((x - e0) / (e1 - e0), 0, 1))
fade = ss(0.0, 0.07, u) * ss(1.0, 0.93, u) * ss(0.0, 0.2, v) * ss(1.0, 0.9, v)
base = np.asarray(matte('base'), np.float32) / 255   # edges fade in CSS (a mask on the scene's group)
save(Image.fromarray((base * 255 + 0.5).astype(np.uint8)).convert('RGBa').resize((OW, OH), Image.LANCZOS).convert('RGBA'), 'cw-base', 82)
b0 = np.asarray(Image.open(f'{RAW}/base-B.png').convert('RGB'), np.float32) / 255
lights = []
for k in range(8):
    lk = np.asarray(Image.open(f'{RAW}/light-{k}-B.png').convert('RGB'), np.float32) / 255
    c = np.clip(lk - b0, 0, 1) * LIGHT
    ys, xs = np.nonzero(c.max(axis=2) > 7 / 255); x0, y0, x1, y1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
    im = Image.fromarray((c[y0:y1, x0:x1] * 255 + 0.5).astype(np.uint8)).resize((max(1, round((x1 - x0) * S)), max(1, round((y1 - y0) * S))), Image.LANCZOS)
    save(im, f'cw-light-{k}', 80, alpha=False)
    lights.append({'l': pct(x0, FW), 't': pct(y0, FH), 'w': pct(x1 - x0, FW), 'h': pct(y1 - y0, FH)})
def sprite(name, out):
    m = matte(name); a = np.asarray(m.split()[3]); ys, xs = np.nonzero(a > 3)
    x0, y0, x1, y1 = xs.min() - 2, ys.min() - 2, xs.max() + 3, ys.max() + 3
    save(m.crop((x0, y0, x1, y1)).convert('RGBa').resize((round((x1 - x0) * S), round((y1 - y0) * S)), Image.LANCZOS).convert('RGBA'), out, 86)
    return x0, y0, x1, y1, {'l': pct(x0, FW), 't': pct(y0, FH), 'w': pct(x1 - x0, FW), 'h': pct(y1 - y0, FH)}
sx0, sy0, sx1, sy1, sham = sprite('shamash', 'cw-shamash')
sham['wick'] = [pct(P['shamWick'][0] - sx0, sx1 - sx0), pct(P['shamWick'][1] - sy0, sy1 - sy0)]
_, _, _, _, front = sprite('shamash-front', 'cw-cup')
# the view through the glass: the village painting, at night, out of focus; fades out at the top like the scene
(gx0, gy_b), (gx1, _), _, _ = P['glass']
vx0, vx1, vy1 = gx0 - 4, gx1 + 4, gy_b + 4
vw_ = 520; vh_ = round(vw_ * (vy1) / (vx1 - vx0))
src = Image.open(os.path.join(ROOT, 'public/scene/village.webp')).convert('RGB')
cw, ch = 860, round(860 * vh_ / vw_); crop = src.crop((90, max(0, 640 - ch), 90 + cw, 640))
a = np.asarray(crop.resize((vw_ * 2, vh_ * 2), Image.LANCZOS), np.float32) / 255
lum = a.max(axis=2, keepdims=True)
warm = np.clip((a[..., :1] + a[..., 1:2] - 2 * a[..., 2:3] - 0.35) * 2.2, 0, 1)   # lit windows and lamps are warm; the dusk sky is not
night = a * np.array([0.13, 0.15, 0.36]) * 0.6 + warm * np.clip(lum - 0.55, 0, 1) ** 1.2 * np.array([2.9, 2.0, 0.9]) * 1.6
im = Image.fromarray((np.clip(night, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(vw_ / 60)).resize((vw_, vh_), Image.LANCZOS)
va = np.asarray(im, np.float32) / 255; vv = np.linspace(0, 1, vh_)[:, None]
alpha = np.ones((vh_, vw_))   # opaque: it is the backdrop of the screen-blended lights
save(Image.fromarray((np.dstack([va, alpha]) * 255 + 0.5).astype(np.uint8)), 'cw-view', 78)
view = {'l': pct(vx0, FW), 't': 0, 'w': pct(vx1 - vx0, FW), 'h': pct(vy1, FH)}
P2 = lambda p: [pct(p[0], FW), pct(p[1], FH)]
data = {'aspect': round(FW / FH, 4), 'w': OW, 'h': OH, 'lights': lights, 'shamash': sham, 'cup': front, 'view': view,
        'wicks': [P2(p) for p in P['wicks']], 'shamWick': P2(P['shamWick']), 'tops': [P2(p) for p in P['candleTop']], 'bases': [P2(p) for p in P['candleBase']]}
json.dump(data, open(os.path.join(ROOT, 'src/data/chanukah.json'), 'w'), separators=(',', ':'))
print(json.dumps(data)[:600])
