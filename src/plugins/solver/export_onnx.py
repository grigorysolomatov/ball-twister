"""Export a checkpoint to model.onnx (fp32, optional fp16 weights).

usage: python export_onnx.py <checkpoint.pt> <out dir> <neural dir> [--fp16]
Reads neural/model.py (never writes there).
"""
import os, sys
import numpy as np
import torch

ck_path, out, neural = sys.argv[1:4]
fp16 = '--fp16' in sys.argv
sys.path.insert(0, neural)
from model import Net  # noqa

ck = torch.load(ck_path, map_location='cpu', weights_only=False)
net = Net(**ck['cfg']).eval()
net.load_state_dict(ck['model'])
g = torch.Generator().manual_seed(0)
cur = torch.randint(0, 2, (8, 49), generator=g).float()
tgt = torch.randint(0, 2, (8, 49), generator=g).float()
path = os.path.join(out, 'model.onnx')
torch.onnx.export(net, (cur, tgt), path, input_names=['cur', 'tgt'],
                  output_names=['policy', 'value'], opset_version=17,
                  dynamo=False,
                  dynamic_axes={k: {0: 'batch'} for k in
                                ('cur', 'tgt', 'policy', 'value')})
if fp16:
    import onnx
    from onnxruntime.transformers.float16 import convert_float_to_float16
    m = convert_float_to_float16(onnx.load(path), keep_io_types=True)
    onnx.save(m, path)
import onnxruntime as ort
s = ort.InferenceSession(path)
p, v = s.run(None, {'cur': cur.numpy(), 'tgt': tgt.numpy()})
with torch.no_grad():
    tp, tv = net(cur, tgt)
print('cfg', ck['cfg'], 'fp16', fp16)
print('onnx max abs diff policy/value',
      float(np.abs(p - tp.numpy()).max()), float(np.abs(v - tv.numpy()).max()))
print('argmax agree', bool((p.argmax(1) == tp.numpy().argmax(1)).all()))
print('bytes', os.path.getsize(path))
