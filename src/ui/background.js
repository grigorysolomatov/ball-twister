// Living background: one fixed canvas showing a big grid of muted balls
// at the same cell size as the play board. Random 3x3 ring twists (the
// game's own turn: the eight outer balls rotate a quarter around the
// centre ball, same ease-out motion) happen here and there.
// Background only: pointer-events none, paused while the tab is hidden,
// static pattern under prefers-reduced-motion.
//
// The grid is infinite: a cell's colour is a hash of its lattice
// position plus a map of cells changed by twists or pasted levels. A
// camera (in cell units) pans over it. Level transitions paste the
// level's board just off screen and pan so it lands exactly where the
// play board is drawn (same cell size, same lattice phase).

import { BALL_DARK, BALL_LIGHT, BORDER_RED } from './themes.js';

const DARK_SHARE = 0.25; // about a quarter of the balls are the dark colour
const easeOutQuint = (t) => 1 - (1 - t) ** 5;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t
  : 1 - ((-2 * t + 2) ** 3) / 2);
const BOARD = 7; // cells per board side (core/board.js SIZE)
const PAN_MS = 1000;
const SINK_MS = 2600; // border ring slowly sinks at level start
const RISE_MS = 1400; // and rises again on a win
const key = (r, c) => (r + 32768) * 65536 + (c + 32768);

// Pace per page: twists per second (Poisson: exponential waits, so
// twists clump and pause like buses), twist length (ms), canvas
// opacity, how many may run together. Play stays calm.
const PACE = {
  start: { rate: 1, ms: 800, alpha: 1, max: 4 },
  levels: { rate: 0.5, ms: 900, alpha: 1, max: 2 },
  play: { rate: 0.25, ms: 1000, alpha: 1, max: 1 },
};
const expWait = (rate) => (-Math.log(1 - Math.random()) / rate) * 1000;

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const hex = (rgb) => `rgb(${rgb.join(',')})`;

function parseColour(s) {
  const m = /^#?([0-9a-f]{6})$/i.exec((s || '').trim());
  if (!m) return [244, 236, 224];
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

// Grid pair derived from the page background: the board's two colours
// pulled a little towards the page (the canvas also draws them at part
// opacity), so the board balls read as the foreground.
export function bgColours(bg) {
  const rgb = parseColour(bg);
  const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  // Neutral grey page: grid balls are exactly the board's pair, so grid
  // and board read equally crisp.
  if (lum > 0.4 && lum < 0.75) return { light: BALL_LIGHT, dark: BALL_DARK };
  if (lum > 0.5) {
    return { light: mix(rgb, BALL_LIGHT, 0.8), dark: mix(rgb, BALL_DARK, 0.7) };
  }
  return { light: mix(rgb, BALL_LIGHT, 0.2), dark: mix(rgb, [0, 0, 0], 0.4) };
}

function sprite(rgb, d, dpr) {
  const px = Math.max(2, Math.round(d * dpr));
  const cv = document.createElement('canvas');
  cv.width = cv.height = px;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(px * 0.38, px * 0.32, px * 0.04,
    px / 2, px / 2, px / 2);
  grad.addColorStop(0, hex(mix(rgb, [255, 255, 255], 0.22)));
  grad.addColorStop(0.55, hex(rgb));
  grad.addColorStop(1, hex(mix(rgb, [0, 0, 0], 0.1)));
  g.fillStyle = grad;
  g.beginPath();
  g.arc(px / 2, px / 2, px / 2, 0, Math.PI * 2);
  g.fill();
  return cv;
}

// Same cell size as the play board (style.css: .board width, 8px pad).
// The board plus its one-cell border ring (9 cells) must fit the width.
export function cellSize(w, h) {
  const byW = (Math.min(w, 430) - 16) / (BOARD + 2);
  const byH = (0.46 * h - 16) / BOARD;
  return Math.max(14, Math.min(byW, byH, (342 - 16) / BOARD));
}

export function createBackground({ enabled = true } = {}) {
  const cv = document.createElement('canvas');
  cv.id = 'bgcanvas';
  cv.setAttribute('aria-hidden', 'true');
  document.body.prepend(cv);
  const ctx = cv.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const root = document.documentElement;

  let on = enabled;
  let page = 'start';
  let W = 0; let H = 0; let dpr = 1; let cell = 40;
  // Infinite grid: hashed base pattern + overrides. The camera (u, v) is
  // the lattice position shown at the screen centre, in cell units.
  const ov = new Map();
  let seed = (Math.random() * 2 ** 31) | 0;
  let camU = 0; let camV = 0;
  let prot = null; // pasted level region {r0, c0}: no twists inside
  let pan = null;
  let sprites = null; let ballD = 0;
  // Board region (prot) draws in full colour, its border ring empty;
  // the rest of the grid at gridA. `hole`: the real board is on top, so
  // the canvas leaves the 7x7 empty (twists would show the stale copy).
  let boardSp = null; let redSp = null; let accSp = null;
  let gridA = PACE.start.alpha; let ringA = 0; let held = 0;
  let sinkT = false; let lastT0 = 0; let heldT = 0;
  let ghost = null; let hole = false; let lastT = 0;
  let active = []; let timer = 0; let raf = 0;
  const stats = { twists: 0, pans: 0 };

  const rnd = (a, b) => a + Math.random() * (b - a);

  function get(r, c) {
    const v = ov.get(key(r, c));
    if (v !== undefined) return v;
    let x = (Math.imul(r, 374761393) + Math.imul(c, 668265263) + seed) | 0;
    x = Math.imul(x ^ (x >>> 13), 1274126177);
    x ^= x >>> 16;
    return (x >>> 0) / 4294967296 < DARK_SHARE ? 1 : 0;
  }
  const put = (r, c, v) => ov.set(key(r, c), v);

  function colours() {
    return bgColours(getComputedStyle(root).getPropertyValue('--bg'));
  }

  function build() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cell = cellSize(W, H);
    setCell();
    setBall();
  }

  function setCell() {
    root.style.setProperty('--cell', `${cell}px`);
    root.style.setProperty('--board-w', `${cell * BOARD + 16}px`);
  }

  function setBall() {
    const scale = parseFloat(getComputedStyle(root)
      .getPropertyValue('--ball-scale')) || 0.84;
    ballD = cell * scale;
    paintSprites();
  }

  function paintSprites() {
    const c = colours();
    sprites = [sprite(c.light, ballD, dpr), sprite(c.dark, ballD, dpr)];
    boardSp = [sprite(BALL_LIGHT, ballD, dpr), sprite(BALL_DARK, ballD, dpr)];
    redSp = sprite(BORDER_RED, ballD, dpr);
    accSp = sprite(parseColour(getComputedStyle(root)
      .getPropertyValue('--accent')), ballD, dpr);
  }

  // Centre of lattice cell (r, c) in CSS pixels under the camera.
  const px = (c) => W / 2 + (c - camU) * cell;
  const py = (r) => H / 2 + (r - camV) * cell;

  function draw(now) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const moving = new Set();
    for (const a of active) {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) moving.add(key(a.r + dr, a.c + dc));
      }
    }
    const h = ballD / 2;
    const reg = prot || ghost;
    const rg = reg ? { r0: reg.r0 - 1, r1: reg.r0 + BOARD,
      c0: reg.c0 - 1, c1: reg.c0 + BOARD } : null;
    const r0 = Math.floor(camV - H / 2 / cell - 1);
    const r1 = Math.ceil(camV + H / 2 / cell + 1);
    const c0 = Math.floor(camU - W / 2 / cell - 1);
    const c1 = Math.ceil(camU + W / 2 / cell + 1);
    for (let r = r0; r <= r1; r++) {
      const y = py(r);
      for (let c = c0; c <= c1; c++) {
        if (moving.has(key(r, c))) continue;
        const x = px(c) - h;
        if (rg && r >= rg.r0 && r <= rg.r1 && c >= rg.c0 && c <= rg.c1) {
          const edge = r === rg.r0 || r === rg.r1 || c === rg.c0
            || c === rg.c1;
          if (!edge) { // the board itself
            if (!prot || hole) continue;
            ctx.globalAlpha = 1;
            ctx.drawImage(boardSp[get(r, c)], x, y - h, ballD, ballD);
            continue;
          }
          // Border ring: the balls sink into the coffee (ringA 0..1).
          sunk(sprites[get(r, c)], px(c), y);
          continue;
        }
        ctx.globalAlpha = gridA;
        ctx.drawImage(sprites[get(r, c)], x, y - h, ballD, ballD);
      }
    }
    ctx.globalAlpha = gridA;
    for (const a of active) {
      const t = Math.min(1, (now - a.t0) / a.ms);
      const th = easeOutQuint(t) * a.dir * Math.PI / 2;
      const cx = px(a.c); const cy = py(a.r);
      const cs = Math.cos(th); const sn = Math.sin(th);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const ox = dc * cell; const oy = dr * cell;
          const x = cx + ox * cs - oy * sn;
          const y = cy + ox * sn + oy * cs;
          ctx.drawImage(sprites[get(a.r + dr, a.c + dc)],
            x - h, y - h, ballD, ballD);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  function commit(a) {
    // dir +1 is clockwise on screen: (dr, dc) -> (dc, -dr).
    const old = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) old.push(get(a.r + dr, a.c + dc));
    }
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nr = a.dir > 0 ? dc : -dc;
        const nc = a.dir > 0 ? -dr : dr;
        put(a.r + nr, a.c + nc, old[(dr + 1) * 3 + dc + 1]);
      }
    }
  }

  function finishPan() {
    if (!pan) return;
    const p = pan;
    pan = null;
    camU = p.to.u; camV = p.to.v;
    applyPage();
    if (p.done) p.done();
  }

  // A ball sinking into the surface: it shrinks a little, slides down
  // and the background colour closes over it until nothing is left.
  function sunk(sp, cx, cy) {
    const t = ringA * ringA * (3 - 2 * ringA); // smoothstep
    if (t > 0.995) return;
    const d = ballD * (1 - 0.3 * t);
    ctx.globalAlpha = gridA;
    ctx.drawImage(sp, cx - d / 2, cy - d / 2 + ballD * 0.08 * t, d, d);
    if (t > 0.005) {
      ctx.globalAlpha = gridA * t;
      ctx.fillStyle = getBg();
      ctx.beginPath();
      ctx.arc(cx, cy + ballD * 0.08 * t, d / 2 + 1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  let bgCss = '';
  const getBg = () => bgCss
    || (bgCss = getComputedStyle(root).getPropertyValue('--bg').trim());

  // Ease grid opacity, ring opacity and the held (accent) tint.
  function easeFx(now) {
    const k = 1 - Math.exp(-Math.min(100, now - (lastT || now)) / 140);
    lastT = now;
    const step = (v, t) => (Math.abs(t - v) < 0.01 ? t : v + (t - v) * k);
    const dt = Math.min(100, now - (lastT0 || now));
    lastT0 = now;
    gridA = step(gridA, gridTarget());
    const rt = prot && sinkT ? 1 : 0;
    ringA = rt > ringA ? Math.min(rt, ringA + dt / SINK_MS)
      : Math.max(rt, ringA - dt / RISE_MS);
    held = step(held, heldT);
    if (!prot && ghost && ringA === 0) ghost = null;
    if (!busy0()) lastT0 = 0;
    const busy = gridA !== gridTarget() || ringA !== rt
      || held !== heldT;
    if (!busy) lastT = 0;
    return busy;
  }

  const busy0 = () => ringA !== (prot && sinkT ? 1 : 0);
  const gridTarget = () => (pan ? 1 : (PACE[page] || PACE.start).alpha);

  function kick() {
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function frame(now) {
    raf = 0;
    if (pan) {
      const t = Math.min(1, (now - pan.t0) / pan.ms);
      const e = easeInOut(t);
      camU = pan.from.u + (pan.to.u - pan.from.u) * e;
      camV = pan.from.v + (pan.to.v - pan.from.v) * e;
      if (t >= 1) finishPan();
    }
    const done = active.filter((a) => now - a.t0 >= a.ms);
    for (const a of done) commit(a);
    active = active.filter((a) => !done.includes(a));
    const fading = easeFx(now);
    draw(now);
    if (active.length || pan || fading) raf = requestAnimationFrame(frame);
  }

  // A twist's 3x3 must not touch the board or its border ring (the
  // 9x9 around it).
  const hitsProt = (r, c) => {
    const g = prot || ghost;
    return g && r + 1 >= g.r0 - 1 && r - 1 <= g.r0 + BOARD
      && c + 1 >= g.c0 - 1 && c - 1 <= g.c0 + BOARD;
  };

  function pickPivot() {
    for (let tries = 0; tries < 30; tries++) {
      const r = Math.round(camV + (Math.random() - 0.5) * H / cell);
      const c = Math.round(camU + (Math.random() - 0.5) * W / cell);
      if (hitsProt(r, c)) continue;
      if (active.some((a) => Math.abs(a.r - r) < 3 && Math.abs(a.c - c) < 3)) {
        continue;
      }
      let n = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) n += get(r + dr, c + dc);
      }
      if (n === 0 || n === 9) continue; // a twist you could see
      return { r, c };
    }
    return null;
  }

  function twist() {
    const pace = PACE[page] || PACE.start;
    if (active.length >= pace.max) return;
    const p = pickPivot();
    if (!p) return;
    active.push({ ...p, dir: Math.random() < 0.5 ? 1 : -1,
      t0: performance.now(), ms: pace.ms * rnd(0.85, 1.15) });
    stats.twists++;
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function schedule() {
    clearTimeout(timer);
    timer = 0;
    if (!on || still.matches || document.hidden) return;
    const pace = PACE[page] || PACE.start;
    timer = setTimeout(() => {
      twist();
      schedule();
    }, expWait(pace.rate));
  }

  function applyPage() {
    const pace = PACE[page] || PACE.start;
    cv.style.opacity = on ? '1' : '0';
    if (pace) kick();
  }

  function stop() {
    clearTimeout(timer); timer = 0;
    cancelAnimationFrame(raf); raf = 0;
    finishPan();
    for (const a of active) commit(a);
    active = [];
  }

  function refresh() {
    root.classList.toggle('bg-off', !on);
    cv.hidden = !on;
    applyPage();
    if (!on) { stop(); prot = null; ghost = null; return; }
    gridA = gridTarget();
    build();
    draw(performance.now());
    schedule();
  }

  // --- level transitions ----------------------------------------------

  function boardRect() {
    const el = document.getElementById('board');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + 8, y: r.top + 8, cell: (r.width - 16) / BOARD };
  }

  // Camera that shows lattice cell (r0, c0) at the board's first slot.
  function camFor(rect, r0, c0) {
    return { u: c0 - (rect.x + rect.cell / 2 - W / 2) / cell,
      v: r0 - (rect.y + rect.cell / 2 - H / 2) / cell };
  }

  function startPan(to, ms, done) {
    finishPan();
    stats.pans++;
    pan = { t0: performance.now(), ms, from: { u: camU, v: camV }, to,
      done };
    applyPage();
    if (!raf) raf = requestAnimationFrame(frame);
  }

  // Write the finished (or current) board back into the grid so it
  // stays behind when the camera leaves.
  function release(board) {
    if (prot && board) {
      for (let i = 0; i < board.length; i++) {
        put(prot.r0 + Math.floor(i / BOARD), prot.c0 + (i % BOARD),
          board[i] ? 1 : 0);
      }
    }
    if (prot) { ghost = { r0: prot.r0, c0: prot.c0 }; kick(); }
    prot = null;
    hole = false; sinkT = false;
  }

  // The real board is now drawn over the grid: stop drawing the pasted
  // copy under it.
  function settle() {
    if (!prot) return;
    hole = true;
    draw(performance.now());
  }

  // Paste `board` (49 colours) just off screen and pan so it lands on
  // the play board. Resolves true when a pan ran and the camera is
  // home (false: instant, reduced motion); null when the animated
  // background is off.
  function panIn(board) {
    if (!on || document.hidden) return null;
    const rect = boardRect();
    if (!rect) return null;
    if (Math.abs(rect.cell - cell) > 0.05) { cell = rect.cell; setBall(); }
    finishPan();
    // Flush running twists so pasted cells are not rewritten later.
    for (const a of active) commit(a);
    active = [];
    const horiz = Math.random() < 0.5;
    const sgn = Math.random() < 0.5 ? -1 : 1;
    const dx = horiz ? sgn * W : rnd(-0.25, 0.25) * W;
    const dy = horiz ? rnd(-0.25, 0.25) * H : sgn * 0.8 * H;
    const r0 = Math.round(camV + dy / cell
      + (rect.y + rect.cell / 2 - H / 2) / cell);
    const c0 = Math.round(camU + dx / cell
      + (rect.x + rect.cell / 2 - W / 2) / cell);
    prot = { r0, c0 };
    ghost = null; hole = false; ringA = 0; sinkT = false;
    for (let i = 0; i < board.length; i++) {
      put(r0 + Math.floor(i / BOARD), c0 + (i % BOARD), board[i] ? 1 : 0);
    }
    const to = camFor(rect, r0, c0);
    return new Promise((resolve) => {
      if (still.matches) {
        camU = to.u; camV = to.v;
        draw(performance.now());
        resolve(false);
        return;
      }
      startPan(to, PAN_MS, () => resolve(true));
    });
  }

  // Leaving play: the board stays behind, the camera drifts to a
  // nearby random area.
  function panAway(board) {
    release(board);
    if (!on || still.matches || document.hidden) return;
    const horiz = Math.random() < 0.5;
    const sgn = Math.random() < 0.5 ? -1 : 1;
    const du = horiz ? sgn * 0.9 * W / cell : rnd(-3, 3);
    const dv = horiz ? rnd(-3, 3) : sgn * 0.7 * H / cell;
    startPan({ u: camU + du, v: camV + dv }, 900);
  }

  let resizeT = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeT);
    resizeT = requestAnimationFrame(() => {
      if (!on) return;
      stop(); build();
      const rect = prot && page === 'play' ? boardRect() : null;
      if (rect) {
        const to = camFor(rect, prot.r0, prot.c0);
        camU = to.u; camV = to.v;
      }
      draw(performance.now()); schedule();
    });
  });
  document.addEventListener('visibilitychange', () => {
    if (!on) return;
    if (document.hidden) { stop(); } else { draw(performance.now()); schedule(); }
  });
  document.addEventListener('bt:peek', (ev) => {
    heldT = ev.detail ? 1 : 0;
    kick();
  });
  document.addEventListener('bt:page', (ev) => {
    page = ev.detail;
    applyPage();
    if (on) schedule();
  });
  still.addEventListener && still.addEventListener('change', refresh);
  // Theme changes set CSS variables on <html>; recolour when --bg moves.
  let lastBg = colours();
  new MutationObserver(() => {
    const c = colours();
    if (hex(c.light) === hex(lastBg.light) && hex(c.dark) === hex(lastBg.dark)) {
      return;
    }
    lastBg = c; bgCss = '';
    if (on) { paintSprites(); draw(performance.now()); }
  }).observe(root, { attributes: true, attributeFilter: ['style'] });

  cell = cellSize(window.innerWidth, window.innerHeight);
  setCell();
  refresh();
  return {
    stats,
    panIn, panAway, release, settle,
    // Border ring sinks below the surface (level start) or rises (win).
    submerge() { sinkT = true; hole = true; kick(); },
    emerge() { sinkT = false; kick(); },
    get enabled() { return on; },
    get panning() { return !!pan; },
    cancelPan() { finishPan(); },
    // Test/inspection hook: where the pasted region is, in screen px.
    debug() {
      return { camU, camV, cell, W, H, prot, pan: !!pan,
        region: prot ? { x: px(prot.c0) - cell / 2, y: py(prot.r0) - cell / 2 }
          : null };
    },
    set(v) { on = !!v; refresh(); },
  };
}
