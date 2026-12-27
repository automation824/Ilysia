# Chanukah window renders: difference matte (over white vs over black), scale to output, → WebP; or a preview sheet on the page colour
import sys, json, os, numpy as np
from PIL import Image
RAW = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'raw')
def matte(name):
    w = np.asarray(Image.open(f'{RAW}/{name}-W.png').convert('RGB'), np.float32) / 255
    b = np.asarray(Image.open(f'{RAW}/{name}-B.png').convert('RGB'), np.float32) / 255
    a = np.clip(1 - (w - b).max(axis=2), 0, 1)
    c = np.where(a[..., None] > 1e-3, b / np.maximum(a[..., None], 1e-3), 0)
    return Image.fromarray((np.dstack([np.clip(c, 0, 1), a]) * 255 + 0.5).astype(np.uint8))
if __name__ == '__main__':
    mode = sys.argv[1]
    names = sys.argv[2].split(',')
    if mode == 'sheet':
        ims = [matte(n) for n in names]
        tw = 600; ims = [i.convert('RGBa').resize((tw, round(i.height * tw / i.width)), Image.LANCZOS).convert('RGBA') for i in ims]
        cols = min(3, len(ims)); rows = (len(ims) + cols - 1) // cols
        sheet = Image.new('RGBA', (cols * tw, rows * ims[0].height), (248, 239, 230, 255))
        for k, im in enumerate(ims): sheet.alpha_composite(im, ((k % cols) * tw, (k // cols) * im.height))
        sheet.convert('RGB').save(sys.argv[3])
    else:   # webp out_dir out_w
        out, ow = sys.argv[3], int(sys.argv[4]); os.makedirs(out, exist_ok=True)
        for n in names:
            im = matte(n).convert('RGBa'); oh = round(im.height * ow / im.width)
            im.resize((ow, oh), Image.LANCZOS).convert('RGBA').save(f'{out}/{n}.webp', 'WEBP', quality=80, method=6, alpha_quality=85)
