#!/usr/bin/env bash
# Swap the bot's model: export-model.sh <checkpoint.pt> [--fp16]
# Writes model/model.onnx next to this script (CPU, seconds), checks it
# against the torch network, and prints the size. Then bump VERSION in
# sw.js, run the tests and commit model/model.onnx.
# Use --fp16 when the file is over ~10 MB (the 16x192 net is ~28 MB fp32).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
ck=$(readlink -f "${1:?usage: export-model.sh <checkpoint.pt> [--fp16]}")
shift
cd "$here"
uv run --no-project --with torch --with onnx --with onnxscript \
  --with onnxruntime --with numpy \
  --index-url https://download.pytorch.org/whl/cpu \
  --extra-index-url https://pypi.org/simple \
  python export_onnx.py "$ck" model "$here/../../../neural" "$@"
