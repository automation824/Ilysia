# Phone copies of the recorded house-tour frames: public/scene/tour/f*.webp → public/scene/tour/m/f*.webp at 3/4 size.
# Same framing and aspect, so the page draws them exactly like the full frames (scene.ts picks m/ on small screens).
# Run after tools/export_tour.mjs:  python3 tools/tour_small.py
import glob, os
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'scene', 'tour')
OUT = os.path.join(ROOT, 'm')
os.makedirs(OUT, exist_ok=True)
SCALE, Q = 0.75, 66
total_in = total_out = 0
for f in sorted(glob.glob(os.path.join(ROOT, 'f*.webp'))):
    im = Image.open(f).convert('RGB')
    w, h = round(im.width * SCALE), round(im.height * SCALE)
    dst = os.path.join(OUT, os.path.basename(f))
    im.resize((w, h), Image.LANCZOS).save(dst, 'WEBP', quality=Q, method=6)
    total_in += os.path.getsize(f); total_out += os.path.getsize(dst)
print(f'{len(glob.glob(os.path.join(OUT, "f*.webp")))} frames  {total_in / 1e6:.1f} MB → {total_out / 1e6:.1f} MB')
