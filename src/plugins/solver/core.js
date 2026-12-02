// Pure logic of the "Watch it solve" bot: move mapping, successor
// boards and move choice. No DOM, no model runtime (an `evaluate`
// function is passed in), so node --test can check it.
//
// Model move order (neural/bt.py): m = pivot * 2 + dir, pivot =
// (r - 1) * 5 + (c - 1) for inner cell (r, c), dir 0 = clockwise,
// 1 = counter-clockwise. Board input: 49 floats, row-major, 1 = ball.

import { CELLS, CW, CCW, applyMove, encodeMove, sameBoard }
  from '../../core/board.js';

export const NMOVES = 50;
export const MAXD = 30; // value head classes 0..MAXD
export const CAP = 60;

// Model move -> { r, c, dir } with dir CW (+1) or CCW (-1).
export function modelMove(m) {
  const pivot = m >> 1;
  return { r: 1 + Math.floor(pivot / 5), c: 1 + (pivot % 5),
    dir: m & 1 ? CCW : CW };
}

// Game quarter-move (board.js encodeMove) for a model move.
export function toGameMove(m) {
  const { r, c, dir } = modelMove(m);
  return encodeMove(r, c, dir);
}

// The 50 successor boards of `board`, in model move order.
export function children(board) {
  const out = [];
  for (let m = 0; m < NMOVES; m++) {
    const b = Array.from(board);
    applyMove(b, toGameMove(m));
    out.push(b);
  }
  return out;
}

export const keyOf = (board) => Array.from(board).join('');

export function softmax(xs, temp = 1) {
  let hi = -Infinity;
  for (const x of xs) if (x > hi) hi = x;
  const e = xs.map((x) => Math.exp((x - hi) / temp));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / s);
}

// Expected distance from one row of value-head logits.
export function expectedDistance(logits) {
  const p = softmax(Array.from(logits));
  let d = 0;
  for (let i = 0; i < p.length; i++) d += p[i] * i;
  return d;
}

// Pack boards (arrays of 49 numbers) into one Float32Array.
export function pack(boards) {
  const out = new Float32Array(boards.length * CELLS);
  boards.forEach((b, i) => out.set(b, i * CELLS));
  return out;
}

// One decision. evaluate(curs, tgts, n) -> { policy: Float32Array n*50,
// value: Float32Array n*(MAXD+1) } for n boards given as packed arrays.
//
// policy: 'value1' (1-step value lookahead, default), 'sample'
// (softmax of the policy, temp 1) or 'greedy' (policy argmax).
// `seen` is a Set of board keys already on this attempt's path; moves
// into it are masked. Returns { move, probs, left, stuck } where probs
// is the policy softmax over the 50 moves, left the value head's
// expected distance of the current board.
export async function choose({ board, target, seen, policy = 'value1',
  rng = Math.random, temp = 1, evaluate }) {
  const kids = children(board);
  const all = policy === 'value1' ? [board, ...kids] : [board];
  const n = all.length;
  const res = await evaluate(pack(all), pack(all.map(() => target)), n);
  const logits = Array.from(res.policy.subarray(0, NMOVES));
  const probs = softmax(logits);
  const V = MAXD + 1;
  const left = expectedDistance(res.value.subarray(0, V));
  const masked = kids.map((b) => seen.has(keyOf(b)));
  if (masked.every(Boolean)) return { move: -1, probs, left, stuck: true };
  let score;
  if (policy === 'value1') {
    score = kids.map((b, i) => {
      const ed = sameBoard(b, target) ? -1
        : expectedDistance(res.value.subarray((i + 1) * V, (i + 2) * V));
      return -ed + 1e-3 * Math.log(Math.max(probs[i], 1e-12));
    });
  } else score = logits;
  let move = -1;
  if (policy === 'sample') {
    const p = softmax(score.map((s, i) => (masked[i] ? -1e9 : s)), temp);
    let u = rng();
    for (let i = 0; i < NMOVES; i++) {
      if (masked[i]) continue;
      move = i;
      u -= p[i];
      if (u <= 0) break;
    }
  } else {
    let best = -Infinity;
    for (let i = 0; i < NMOVES; i++) {
      if (!masked[i] && score[i] > best) { best = score[i]; move = i; }
    }
  }
  return { move, probs, left, stuck: false };
}

// Whole attempt without any UI (used by tests and headless checks).
export async function rollout({ board, target, policy, rng, evaluate,
  cap = CAP }) {
  const b = Array.from(board);
  const seen = new Set([keyOf(b)]);
  const moves = [];
  while (!sameBoard(b, target) && moves.length < cap) {
    const d = await choose({ board: b, target, seen, policy, rng, evaluate });
    if (d.stuck) return { solved: false, moves, why: 'stuck' };
    applyMove(b, toGameMove(d.move));
    seen.add(keyOf(b));
    moves.push(d.move);
  }
  return { solved: sameBoard(b, target), moves, why: moves.length >= cap
    ? 'cap' : 'ok' };
}
