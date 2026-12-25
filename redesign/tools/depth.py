import sys, numpy as np, onnxruntime as ort
from PIL import Image, ImageFilter
src, out = sys.argv[1], sys.argv[2]
# model: https://huggingface.co/onnx-community/depth-anything-v2-small (onnx/model_quantized.onnx)
# usage: python3 tools/depth.py tools/scene-src/village.png tools/scene-src/depth.png <path-to-model.onnx>
sess = ort.InferenceSession(sys.argv[3] if len(sys.argv) > 3 else 'depth_small_q.onnx', providers=['CPUExecutionProvider'])
print([(i.name, i.shape) for i in sess.get_inputs()], [(o.name, o.shape) for o in sess.get_outputs()])
im = Image.open(src).convert('RGB')
W, H = im.size
h = 518; w = int(round(W / H * h / 14)) * 14
x = np.asarray(im.resize((w, h), Image.BICUBIC), dtype=np.float32) / 255.0
x = (x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
x = x.transpose(2, 0, 1)[None].astype(np.float32)
d = sess.run(None, {sess.get_inputs()[0].name: x})[0][0]
d = (d - d.min()) / (d.max() - d.min())
img = Image.fromarray((d * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC)
img.save(out); print('depth', img.size, 'range ok')
