# Preview the Chanukah window: night wall, the blurred village through the glass, the scene, lit candles (screen),
# the shamash + its cup front, simple flames. python3 menprev.py out.png [lit indices comma list]
import sys, os, json, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '../..'))
sys.path.insert(0, HERE)
from matte import matte, RAW
from PIL import Image, ImageFilter, ImageDraw
M = json.load(open(f'{RAW}/meta.json'))
def view(W, H):
    v = Image.open(os.path.join(ROOT, 'public/scene/village.webp')).convert('RGB').crop((120, 300, 980, 700))
    v = v.resize((W, round(W * v.height / v.width)))
    a = np.asarray(v, np.float32) / 255
    lum = a.max(axis=2, keepdims=True)
    night = a * np.array([0.25, 0.28, 0.55]) * 0.7 + np.clip(lum - 0.72, 0, 1) ** 1.5 * np.array([2.6, 1.9, 1.0]) * 1.8
    v = Image.fromarray((np.clip(night, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(W / 90))
    out = Image.new('RGB', (W, H), (14, 16, 48)); out.paste(v.resize((W, round(W * v.height / v.width))), (0, round(H * 0.08))); return out
if __name__ == '__main__':
    lit = [int(x) for x in sys.argv[2].split(',')] if len(sys.argv) > 2 and sys.argv[2] else []
    m = M['base']; W, H = m['W'], m['H']
    bg = Image.new('RGBA', (W, H), (29, 33, 96, 255)); bg.paste(view(W, H), (0, 0))
    # outside the glass is wall: keep the view only in the window opening (roughly)
    base = matte('base'); bg.alpha_composite(base)
    b0 = np.asarray(Image.open(f'{RAW}/base-B.png').convert('RGB'), np.float32) / 255
    out = np.asarray(bg.convert('RGB'), np.float32) / 255
    for k in lit:
        try: lk = np.asarray(Image.open(f'{RAW}/light-{k}-B.png').convert('RGB'), np.float32) / 255
        except FileNotFoundError: continue
        c = np.clip(lk - b0, 0, 1); out = 1 - (1 - out) * (1 - c)
    im = Image.fromarray((out * 255).astype(np.uint8)).convert('RGBA')
    im.alpha_composite(matte('shamash')); im.alpha_composite(matte('shamash-front'))
    d = ImageDraw.Draw(im)
    P = m['points']
    for k in lit + [-1]:
        x, y = P['shamWick'] if k < 0 else P['wicks'][k]
        s = W / 630
        d.ellipse((x - 3 * s, y - 11 * s, x + 3 * s, y + 1 * s), fill=(255, 214, 140, 255))
        d.ellipse((x - 1.4 * s, y - 6 * s, x + 1.4 * s, y), fill=(255, 255, 240, 255))
    im.convert('RGB').save(sys.argv[1])
