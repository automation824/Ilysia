"""Usage: python3 tools/scene_assets.py   (needs numpy + pillow; run tools/depth.py first if village.png changes)

Prepare the homepage 'living painting' assets.

Outputs (into the redesign project):
  public/scene/village.webp      the painting (WebGL texture + no-WebGL fallback)
  public/scene/maps.png          R = depth (near = bright), G = sky mask, B = light glow
  public/scene/maps2.png         R = water mask, G = light cores, B = unused
  public/scene/room-atlas.webp   the photos hung in the room, packed in one texture
  src/data/room.json             frame list: caption, atlas rect, aspect, source key
"""
import sys, json, os, colorsys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = HERE + '/scene-src'
RD = os.path.dirname(HERE)
OUT = RD + '/public/scene'
os.makedirs(OUT, exist_ok=True)

img = Image.open(SRC + '/village.png').convert('RGB')
W, H = img.size
img.save(OUT + '/village.webp', quality=90, method=6)

# ------------------------------------------------------------------ depth: spread mid tones, smooth edges
d = np.asarray(Image.open(SRC + '/depth.png').convert('L'), dtype=np.float32) / 255
d = np.clip(d, 0, 1) ** 0.55
dimg = Image.fromarray((d * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))

rgb = np.asarray(img, dtype=np.float32) / 255
r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
mx, mn = rgb.max(-1), rgb.min(-1)
sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-5), 0)
yy, xx = np.mgrid[0:H, 0:W]

def to_img(m, blur=0):
    im = Image.fromarray((np.clip(m, 0, 1) * 255).astype(np.uint8))
    return im.filter(ImageFilter.GaussianBlur(blur)) if blur else im

# ------------------------------------------------------------------ sky: far, saturated, upper part (no snow, no trees)
raw_d = np.asarray(Image.open(SRC + '/depth.png').convert('L'), dtype=np.float32) / 255
sky = (raw_d < 0.07) & (yy < 0.46 * H) & (sat > 0.28) & (mx < 0.97) & ~((g > r) & (g > b))
sky_img = to_img(sky.astype(np.float32)).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(5))
sky_img = sky_img.filter(ImageFilter.GaussianBlur(4))

# ------------------------------------------------------------------ lights: warm and bright (windows, lamps); not the sunset sky
warm = (r > 0.9) & (g > 0.62) & (b < 0.5) & (sat > 0.5) & (mx > 0.9)
warm &= ~((yy < 0.36 * H) & (xx < 0.45 * W))      # sunset glow on the left horizon
warm &= ~(raw_d > 0.85)                              # very near flowers (pink/orange petals)
core = to_img(warm.astype(np.float32)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(5))
glow = core.filter(ImageFilter.GaussianBlur(14))
glow = Image.fromarray(np.clip(np.asarray(glow, dtype=np.float32) * 2.2, 0, 255).astype(np.uint8))

# ------------------------------------------------------------------ water: river polygon x (saturated or foam), minus green plants
poly = [(275, 620), (330, 616), (362, 640), (402, 690), (398, 722), (372, 752), (332, 772), (302, 810), (272, 832), (238, 852),
        (252, 878), (204, 941), (0, 941), (0, 850), (40, 830), (112, 814), (170, 800), (202, 770), (250, 742), (264, 702), (268, 660)]
pm = Image.new('L', (W, H), 0)
ImageDraw.Draw(pm).polygon(poly, fill=255)
inside = np.asarray(pm) > 0
waterish = ((sat > 0.22) | (mx > 0.86)) & ~((g > r * 1.05) & (g > b * 1.05))
water = to_img((inside & waterish).astype(np.float32), 3)

# ------------------------------------------------------------------ pack (half resolution is plenty for smooth maps)
half = (W // 2, H // 2)
maps = Image.merge('RGB', [dimg.resize(half, Image.BILINEAR), sky_img.resize(half, Image.BILINEAR), glow.resize(half, Image.BILINEAR)])
maps.save(OUT + '/maps.png', optimize=True)
maps2 = Image.merge('RGB', [water.resize(half, Image.BILINEAR), core.filter(ImageFilter.GaussianBlur(2)).resize(half, Image.BILINEAR), Image.new('L', half, 0)])
maps2.save(OUT + '/maps2.png', optimize=True)

# debug preview
prev = Image.new('RGB', (W // 2, H * 2), 'black')
prev.paste(img.resize(half), (0, 0))
prev.paste(Image.merge('RGB', [sky_img, glow, water]).resize(half), (0, H // 2))
prev.paste(dimg.convert('RGB').resize(half), (0, H))
blend = Image.blend(img.resize(half), Image.merge('RGB', [glow, water, sky_img]).resize(half), 0.6)
prev.paste(blend, (0, H + H // 2))
prev.save(SRC + '/maps-preview.png')

# ------------------------------------------------------------------ room photo atlas
CONTENT = RD + '/src/assets/content/'
PHOTOS = RD + '/src/assets/photos/'
keys = [k for _, k in json.load(open(SRC + '/gallery-keys.json'))]
pick = [
    ('photos/hero-portrait.jpg', 'There’s Something About Those Candles', 'p', 0.30),
    (keys[69], 'Recording Blessed', 'l', 0.35),
    (keys[0], 'Valley Opera & Performing Arts', 'p', 0.30),
    (keys[99], 'StandWithUs — A Night to Honor Heroes', 'p', 0.30),
    ('photos/stage-menorah.jpg', 'Hanukkah at Temple of the Arts', 'l', 0.45),
    (keys[46], 'On stage', 'l', 0.40),
    (keys[110], 'Voiceover production', 'l', 0.40),
    (keys[48], 'In concert', 'l', 0.45),
    (keys[115], 'Israel Festival', 'l', 0.35),
    (keys[128], '“Irina,” a new musical about Irina Sendler', 'p', 0.30),
    (keys[121], 'Kindred Spirits', 'l', 0.35),
    (keys[25], 'With friends', 'p', 0.30),
]
CELL_H = 640
SIZES = {'p': (512, 640), 'l': (854, 640)}
atlas = Image.new('RGB', (4096, 2048), (40, 30, 24))
x = y = 0
frames = []
for src, caption, orient, fy in pick:
    path = (PHOTOS + src[7:]) if src.startswith('photos/') else (CONTENT + src)
    ph = Image.open(path).convert('RGB')
    cw, ch = SIZES[orient]
    # cover-crop with a vertical focus (faces sit in the upper part)
    s = max(cw / ph.width, ch / ph.height)
    rs = ph.resize((max(cw, round(ph.width * s)), max(ch, round(ph.height * s))), Image.LANCZOS)
    ox = (rs.width - cw) // 2
    oy = int(max(0, min(rs.height - ch, rs.height * fy - ch * 0.4)))
    cell = rs.crop((ox, oy, ox + cw, oy + ch))
    if x + cw > 4096:
        x = 0; y += CELL_H + 8
    atlas.paste(cell, (x, y))
    frames.append({'src': src, 'caption': caption, 'aspect': round(cw / ch, 4),
                   'uv': [round(x / 4096, 5), round(y / 2048, 5), round(cw / 4096, 5), round(ch / 2048, 5)]})
    x += cw + 8
assert y + CELL_H <= 2048, 'atlas overflow'
atlas.save(OUT + '/room-atlas.webp', quality=84, method=6)
json.dump({'door': {'x0': 1373, 'x1': 1457, 'y0': 503, 'y1': 742, 'archCy': 548, 'imageW': W, 'imageH': H}, 'frames': frames},
          open(RD + '/src/data/room.json', 'w'), indent=1, ensure_ascii=False)
for f in ['village.webp', 'maps.png', 'maps2.png', 'room-atlas.webp']:
    print(f, round(os.path.getsize(OUT + '/' + f) / 1024), 'KB')
print('frames', len(frames), 'atlas rows used to y =', y + CELL_H)
