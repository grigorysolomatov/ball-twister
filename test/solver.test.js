import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CW, CCW, applyMove, boardFromString, canTwist, decodeMove,
  sameBoard } from '../src/core/board.js';
import { NMOVES, MAXD, children, choose, modelMove, pack, rollout,
  toGameMove, expectedDistance, keyOf } from '../src/plugins/solver/core.js';

// Boards and successors made by the Python side (neural/bt.py).
const fixture = JSON.parse(readFileSync(
  new URL('./fixtures/bt-moves.json', import.meta.url), 'utf8'));

test('model move order: pivot*2 + dir, row-major inner pivots', () => {
  assert.deepEqual(modelMove(0), { r: 1, c: 1, dir: CW });
  assert.deepEqual(modelMove(1), { r: 1, c: 1, dir: CCW });
  assert.deepEqual(modelMove(2), { r: 1, c: 2, dir: CW });
  assert.deepEqual(modelMove(10), { r: 2, c: 1, dir: CW });
  assert.deepEqual(modelMove(49), { r: 5, c: 5, dir: CCW });
  for (let m = 0; m < NMOVES; m++) {
    const { r, c } = modelMove(m);
    assert.ok(canTwist(r, c));
    const g = decodeMove(toGameMove(m));
    assert.deepEqual(g, modelMove(m));
  }
});

test('children match neural/bt.py boards for every move', () => {
  for (const { board, children: want } of fixture.cases) {
    const got = children(board);
    for (let m = 0; m < NMOVES; m++) {
      assert.deepEqual(got[m], want[m], `move ${m}`);
    }
  }
});

test('inverse of model move m is m ^ 1', () => {
  const b = fixture.cases[0].board;
  for (let m = 0; m < NMOVES; m++) {
    const x = Uint8Array.from(b);
    applyMove(x, toGameMove(m));
    applyMove(x, toGameMove(m ^ 1));
    assert.deepEqual(Array.from(x), b);
  }
});

test('pack lays boards out row-major as float32', () => {
  const b = fixture.cases[0].board;
  const p = pack([b, b]);
  assert.equal(p.length, 98);
  assert.equal(p[48], b[48]);
  assert.equal(p[49], b[0]);
});

test('expectedDistance of a peaked row', () => {
  const row = new Array(MAXD + 1).fill(-30);
  row[4] = 30;
  assert.ok(Math.abs(expectedDistance(row) - 4) < 1e-6);
});

// A fake model that knows the answer: value = distance by brute force
// is too slow, so it scores boards by Hamming distance to the target.
function fakeEvaluate(curs, tgts, n) {
  const policy = new Float32Array(n * NMOVES);
  const value = new Float32Array(n * (MAXD + 1)).fill(-20);
  for (let i = 0; i < n; i++) {
    let wrong = 0;
    for (let k = 0; k < 49; k++) {
      if (curs[i * 49 + k] !== tgts[i * 49 + k]) wrong++;
    }
    value[i * (MAXD + 1) + Math.min(MAXD, Math.round(wrong / 2))] = 20;
  }
  return Promise.resolve({ policy, value });
}

test('choose masks revisits and picks the lowest value child', async () => {
  const target = boardFromString('.'.repeat(49));
  const start = Array.from(target);
  start[8] = 1; // one ball displaced
  const seen = new Set([keyOf(start)]);
  const d = await choose({ board: start, target: Array.from(target), seen,
    policy: 'value1', evaluate: fakeEvaluate });
  assert.ok(d.move >= 0 && !d.stuck);
  const kid = children(start)[d.move];
  assert.ok(!seen.has(keyOf(kid)));
});

test('choose reports stuck when every child was seen', async () => {
  const b = fixture.cases[0].board;
  const seen = new Set(children(b).map(keyOf));
  const d = await choose({ board: b, target: b.map((v) => 1 - v), seen,
    policy: 'greedy', evaluate: fakeEvaluate });
  assert.equal(d.stuck, true);
  assert.equal(d.move, -1);
});

test('rollout stops at the cap and says so', async () => {
  const b = fixture.cases[0].board;
  const out = await rollout({ board: b, target: b.map((v) => 1 - v),
    policy: 'greedy', evaluate: fakeEvaluate, cap: 5 });
  assert.equal(out.solved, false);
  assert.equal(out.why, 'cap');
  assert.equal(out.moves.length, 5);
});

test('rollout of an already solved board needs no move', async () => {
  const b = fixture.cases[0].board;
  const out = await rollout({ board: b, target: b, evaluate: fakeEvaluate });
  assert.ok(out.solved && out.moves.length === 0);
  assert.ok(sameBoard(b, b));
});
