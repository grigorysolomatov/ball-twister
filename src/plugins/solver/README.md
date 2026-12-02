# Bot ("Watch it solve") plugin

Developer plugin. A neural bot plays the board on screen toward the
level's target. Switch: `SOLVER_ENABLED` in `../config.js`. Delete this
folder (and the switch) to remove it; a failed import is ignored.

- `core.js` pure logic: model move order, successors, move choice
  (1-step value lookahead / greedy / sample), rollout with a 60-move
  cap and no revisits. Tested in `test/solver.test.js`.
- `solver.js`, `solver.css` the panel (Bot button on the play screen),
  heat map of the policy, onnxruntime-web session.
- `model/model.onnx` the network. Inputs `cur`, `tgt` (N x 49 floats,
  row-major, 1 = ball); outputs `policy` (N x 50 logits, move =
  pivot * 2 + dir, dir 0 = clockwise) and `value` (N x 31 logits over
  distance 0..30).
- `vendor/` onnxruntime-web 1.22.0 (wasm backend, single thread; needs
  no cross-origin isolation, so it works on GitHub Pages and phones).
- `export_onnx.py`, `export-model.sh` checkpoint -> model.onnx.

Swap the model: `./export-model.sh /path/to/best.pt [--fp16]`, bump
`VERSION` in `sw.js`, commit `model/model.onnx`.

Boards the bot touched never count for stats, streaks or the daily
histogram (`game.bot` in `src/ui/app.js`).
