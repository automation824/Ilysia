"""Cut the first recorded street frame (public/scene/tour/f000.webp) into depth layers, so browsers without
WebGL can look round the village with real parallax (src/scripts/street.ts draws them on a 2D canvas).

Each layer is a band of the shader's depth (maps.png red channel, sharpened with tools/scene-src/depth.png).
A layer is matted so that, composited back to front with no look, the layers rebuild the frame exactly. Each layer
also reaches a little way behind the nearer ones (filled from its own colours), so turning reveals no holes.
The nearer layers are cut into sprites, one per connected region, and packed into an atlas. Each sprite gets a
depth plane, d = a + b*fx + c*fy over the frame's 0..1 coordinates, so the road shears smoothly.

    python3 tools/street_layers.py   ->  public/scene/street/{far.webp, near.webp}, src/data/street.json
"""
import json, os
import numpy as np
import cv2
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'public/scene/street')
FW, FH, PAD = 1280, 720, 48
EDGES = [0.0, 0.14, 0.28, 0.44, 0.56, 1.01]
SOFT = 0.012          # half-width of the soft step between bands (in depth)
MARGIN = 56           # how far (px) a layer reaches behind the nearer ones
NEAR_CAP = 0.6        # the nearest band moves as if it were at this depth

os.makedirs(OUT, exist_ok=True)
frame = np.asarray(Image.open(os.path.join(ROOT, 'public/scene/tour/f000.webp')).convert('RGB')).astype(np.float32) / 255
assert frame.shape[:2] == (FH, FW), frame.shape

# the shader's depth, at frame resolution: depth.png mapped onto maps.png's red channel by a monotone curve
maps = np.asarray(Image.open(os.path.join(ROOT, 'public/scene/maps.png')).convert('RGB')).astype(np.float32) / 255
dfull = np.asarray(Image.open(os.path.join(ROOT, 'tools/scene-src/depth.png')).convert('L')).astype(np.float32) / 255
dsm = cv2.resize(dfull, (maps.shape[1], maps.shape[0]), interpolation=cv2.INTER_AREA)
bins = np.concatenate([np.linspace(0, 0.03, 31), np.linspace(0.035, 1, 194)])
xs, ys = [], []
for a, b in zip(bins[:-1], bins[1:]):
    sel = (dsm >= a) & (dsm < b)
    if sel.sum() > 40:
        xs.append(float(np.median(dsm[sel]))); ys.append(float(np.median(maps[..., 0][sel])))
ys = np.maximum.accumulate(np.array(ys))
dmap = np.interp(dfull, xs, ys).astype(np.float32)
depth = cv2.resize(dmap, (FW, FH), interpolation=cv2.INTER_AREA)
# no in-between depths along silhouettes (they would make thin slivers that drift loose): snap each edge pixel
# to the nearer of the two sides
lo = cv2.erode(depth, np.ones((5, 5), np.uint8)); hi = cv2.dilate(depth, np.ones((5, 5), np.uint8))
edge = (hi - lo) > 0.06
depth = np.where(edge, np.where(depth - lo < hi - depth, lo, hi), depth).astype(np.float32)

# pad (reflect) so layers can slide a little past the frame's edges
img = cv2.copyMakeBorder(frame, PAD, PAD, PAD, PAD, cv2.BORDER_REFLECT_101)
dep = cv2.copyMakeBorder(depth, PAD, PAD, PAD, PAD, cv2.BORDER_REFLECT_101)
H, W = dep.shape
K = len(EDGES) - 1

def step(x):   # smooth 0 -> 1 over [-SOFT, SOFT]
    t = np.clip((x + SOFT) / (2 * SOFT), 0, 1)
    return t * t * (3 - 2 * t)

own = []
for k in range(K):
    lo = step(dep - EDGES[k]) if k > 0 else np.ones_like(dep)
    hi = step(dep - EDGES[k + 1]) if k < K - 1 else np.zeros_like(dep)
    own.append(np.clip(lo - hi, 0, 1))

def pushpull(rgb, known):
    """fill the unknown pixels from the known ones (a smooth pyramid fill)"""
    levels = []
    c, w = rgb * known[..., None], known.astype(np.float32)
    while min(c.shape[:2]) > 4:
        levels.append((c, w))
        c = cv2.resize(c, (max(1, c.shape[1] // 2), max(1, c.shape[0] // 2)), interpolation=cv2.INTER_AREA)
        w = cv2.resize(w, (max(1, w.shape[1] // 2), max(1, w.shape[0] // 2)), interpolation=cv2.INTER_AREA)
    acc = c / np.maximum(w, 1e-6)[..., None]
    for c, w in reversed(levels):
        up = cv2.resize(acc, (c.shape[1], c.shape[0]), interpolation=cv2.INTER_LINEAR)
        ww = np.clip(w * 4, 0, 1)[..., None]
        acc = (c / np.maximum(w, 1e-6)[..., None]) * ww + up * (1 - ww)
    return acc

def fillfrom(rgb, known):
    """what lies behind the nearer things: the band's own colours carried on into the hidden part (Telea), over a
    smooth pyramid fill further in"""
    base = pushpull(rgb, known)
    m = (~known).astype(np.uint8) * 255
    t = cv2.inpaint((np.clip(rgb * known[..., None] + base * (~known)[..., None], 0, 1) * 255).astype(np.uint8), m, 7, cv2.INPAINT_TELEA)
    return t.astype(np.float32) / 255

# which band shows on top at each pixel, and how solid it is there
band = np.argmax(np.stack(own), 0)
alphas = []
for k in range(K):
    if k == 0:
        alphas.append(np.ones_like(dep)); continue
    if k == K - 1:
        alphas.append(own[k]); continue
    # its own band (soft at the far side), and solid a MARGIN behind every nearer band
    # behind a nearer thing, this layer carries on only where it is the visible surface nearest across that
    # thing's edge (behind the roof's edge the sky carries on, not some tree further along)
    near = dep >= EDGES[k] + SOFT * 0.5
    hidden = (band > k).astype(np.uint8)
    dist, lab = cv2.distanceTransformWithLabels(hidden, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    lb = np.zeros(lab.max() + 1, np.int32); zero = hidden == 0
    lb[lab[zero]] = band[zero]
    mine = (lb[lab] == k) & (hidden > 0)
    ramp = np.clip((MARGIN - dist) / 10, 0, 1)
    alphas.append(np.maximum(own[k], np.where(near & mine & (dist <= MARGIN), ramp, 0)))
topk = np.zeros(dep.shape, np.int32)
for k in range(K):
    topk[own[k] > 1e-4] = k
topa = np.take_along_axis(np.stack(alphas), topk[None], 0)[0]
weak = topa < 0.5          # a faint top layer: it and the layers down to a solid one keep the frame's own colour
A = np.stack(alphas)
support = np.zeros(dep.shape, np.int32)
for k in range(K):
    support[(A[k] > 0.99) & (k < topk)] = k

layers = []      # (rgb, alpha)
comp = np.zeros_like(img)
for k in range(K):
    # the colours to carry on from: well inside the band, clear of the fringe nearer things leave on it
    core = (own[k] > 0.97) & (cv2.distanceTransform((band <= k).astype(np.uint8), cv2.DIST_L2, 3) > 3)
    rgb = fillfrom(img, core) if core.any() else img.copy()
    alpha = alphas[k]
    a3 = alpha[..., None]
    solved = np.clip((img - (1 - a3) * comp) / np.maximum(a3, 1e-4), 0, 1)
    top = topk == k
    rgb = np.where((top & ~weak)[..., None], solved, rgb)
    rgb = np.where((weak & (support <= k) & (k <= topk))[..., None], img, rgb)
    comp = rgb * a3 + comp * (1 - a3)
    layers.append((rgb, alpha))

err = np.abs(comp - img)[PAD:-PAD, PAD:-PAD]
print('rebuild error: mean %.4f  p99 %.4f  max %.4f' % (err.mean(), np.percentile(err, 99), err.max()))

def plane(mask, k):
    yy, xx = np.nonzero(mask)
    if len(xx) < 50:
        return [float(np.mean([EDGES[k], EDGES[k + 1]])), 0.0, 0.0]
    fx = (xx - PAD) / FW; fy = (yy - PAD) / FH; d = dep[yy, xx]
    A = np.stack([np.ones_like(fx), fx, fy], 1)
    coef, *_ = np.linalg.lstsq(A, d, rcond=None)
    a, b, c = coef
    if k == K - 1:
        return [NEAR_CAP, 0.0, 0.0]
    lim = 0.25    # keep the shear gentle: houses must not lean
    b, c = float(np.clip(b, -lim, lim)), float(np.clip(c, -lim, lim))
    a = float(np.mean(d - b * fx - c * fy))
    return [a, b, c]

def to8(rgb, alpha=None):
    out = (np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)
    if alpha is None:
        return out
    return np.dstack([out, (np.clip(alpha, 0, 1) * 255 + 0.5).astype(np.uint8)])

# the far layer: opaque, the whole padded frame
far_rgb, _ = layers[0]
Image.fromarray(to8(far_rgb)).save(os.path.join(OUT, 'far.webp'), quality=88, method=6)
data = {'fw': FW, 'fh': FH, 'pad': PAD, 'far': {'w': W, 'h': H}, 'layers': [], 'sprites': [], 'atlas': None}

# the nearer layers: rows of tiles that hold something, drawn as runs. street.ts gives every run of a layer the
# same scale and every row the same vertical mapping, so the runs stay plain scale + translate (Chrome then draws
# them without antialiased edges, and neighbouring rows meet exactly); the plane's shear becomes a sub-pixel step
# from one row to the next
T = 64
sprites = []
layer8 = {}
data['layers'] = [{'plane': [round(v, 5) for v in plane(own[0] > 0.5, 0)], 'dm': round(float(dep[own[0] > 0.5].mean()), 4)}]
for k in range(1, K):
    rgb, alpha = layers[k]
    data['layers'].append({'plane': [round(v, 5) for v in plane(own[k] > 0.5, k)], 'dm': NEAR_CAP if k == K - 1 else round(float(dep[own[k] > 0.5].mean()), 4)})
    img8 = layer8[k] = to8(rgb, alpha)
    occ = cv2.dilate((alpha > 0.004).astype(np.uint8), np.ones((7, 7), np.uint8))
    for ty in range(0, H, T):
        row = [occ[ty:ty + T, tx:tx + T].any() for tx in range(0, W, T)]
        tx = 0
        while tx < len(row):
            if not row[tx]:
                tx += 1; continue
            t0 = tx
            while tx < len(row) and row[tx]: tx += 1
            x0, x1 = t0 * T, min(W, tx * T)
            y0, y1 = ty, min(H, ty + T)
            sprites.append({'k': k, 'x': x0, 'y': y0, 'w': x1 - x0, 'h': y1 - y0})

# shelf-pack the sprites into one atlas. Each cell carries 8px of the layer round the sprite, so WebP's blocks and
# halved colour never smear the gutter into the part that is drawn
B = 8
for s_ in sprites:
    cx0, cy0 = max(0, s_['x'] - B), max(0, s_['y'] - B)
    cx1, cy1 = min(W, s_['x'] + s_['w'] + B), min(H, s_['y'] + s_['h'] + B)
    s_['cell'] = (cx0, cy0, cx1 - cx0, cy1 - cy0)
sprites.sort(key=lambda s_: -s_['cell'][3])
AW = W + 2 * B + 16
x = y = shelf = 0
for s_ in sprites:
    cw, ch = s_['cell'][2], s_['cell'][3]
    if x + cw > AW:
        x = 0; y += (shelf + 7) // 8 * 8; shelf = 0
    s_['cx'], s_['cy'] = x, y
    s_['ax'], s_['ay'] = x + s_['x'] - s_['cell'][0], y + s_['y'] - s_['cell'][1]
    x += (cw + 7) // 8 * 8; shelf = max(shelf, ch)
AH = (y + shelf + 7) // 8 * 8
atlas = np.zeros((AH, AW, 4), np.uint8)
for s_ in sprites:
    cx0, cy0, cw, ch = s_['cell']
    atlas[s_['cy']:s_['cy'] + ch, s_['cx']:s_['cx'] + cw] = layer8[s_['k']][cy0:cy0 + ch, cx0:cx0 + cw]
Image.fromarray(atlas).save(os.path.join(OUT, 'near.webp'), quality=88, alpha_quality=100, method=6)
sprites.sort(key=lambda s: (s['k'], s['y']))
data['atlas'] = {'w': AW, 'h': AH}
data['sprites'] = [[s[k] for k in ('k', 'x', 'y', 'w', 'h', 'ax', 'ay')] for s in sprites]
area = sum(s['w'] * s['h'] for s in sprites) / (FW * FH)
print('sprites', len(sprites), 'area (frames)', round(area, 2), 'atlas', AW, AH)
with open(os.path.join(ROOT, 'src/data/street.json'), 'w') as f:
    json.dump(data, f, separators=(',', ':'))
for fn in ('far.webp', 'near.webp'):
    print(fn, os.path.getsize(os.path.join(OUT, fn)) // 1024, 'KB')
