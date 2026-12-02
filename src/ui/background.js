// Living background: one fixed canvas showing a big grid of muted balls
// at the same cell size as the play board. Random 3x3 ring twists (the
// game's own turn: the eight outer balls rotate a quarter around the
// centre ball, same ease-out motion) happen here and there.
// Background only: pointer-events none, paused while the tab is hidden,
// static pattern under prefers-reduced-motion.

const DARK_SHARE = 0.25; // about a quarter of the balls are the dark colour
const easeOutQuint = (t) => 1 - (1 - t) ** 5;

// Pace per page: gap between twists (ms), twist length (ms), canvas
// opacity, how many may run together. Play stays calm.
const PACE = {
  start: { gap: [380, 900], ms: 800, alpha: 1, max: 4 },
  levels: { gap: [1500, 2800], ms: 900, alpha: 0.7, max: 2 },
  play: { gap: [3000, 5000], ms: 1000, alpha: 0.4, max: 1 },
};

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const hex = (rgb) => `rgb(${rgb.join(',')})`;

function parseColour(s) {
  const m = /^#?([0-9a-f]{6})$/i.exec((s || '').trim());
  if (!m) return [244, 236, 224];
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

// Muted pair derived from the page background: a barely-there light and
// a soft charcoal, both close to the background in contrast.
export function bgColours(bg) {
  const rgb = parseColour(bg);
  const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  if (lum > 0.5) {
    return { light: mix(rgb, [255, 253, 248], 0.7),
      dark: mix(rgb, [46, 43, 41], 0.27) };
  }
  return { light: mix(rgb, [236, 232, 226], 0.2),
    dark: mix(rgb, [0, 0, 0], 0.4) };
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
export function cellSize(w, h) {
  const avail = Math.min(w, 430) - 40;
  const board = Math.min(avail, 342, 0.46 * h);
  return Math.max(14, (board - 16) / 7);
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
  let cols = 0; let rows = 0; let grid = new Uint8Array(0);
  let sprites = null; let ballD = 0;
  let active = []; let timer = 0; let raf = 0;
  const stats = { twists: 0 };

  const rnd = (a, b) => a + Math.random() * (b - a);
  const idx = (r, c) => r * cols + c;

  function colours() {
    return bgColours(getComputedStyle(root).getPropertyValue('--bg'));
  }

  function build() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cell = cellSize(W, H);
    const scale = parseFloat(getComputedStyle(root)
      .getPropertyValue('--ball-scale')) || 0.84;
    ballD = cell * scale;
    const odd = (n) => (n % 2 ? n : n + 1);
    cols = odd(Math.ceil(W / cell) + 4);
    rows = odd(Math.ceil(H / cell) + 4);
    grid = new Uint8Array(cols * rows);
    for (let i = 0; i < grid.length; i++) {
      grid[i] = Math.random() < DARK_SHARE ? 1 : 0;
    }
    active = [];
    paintSprites();
  }

  function paintSprites() {
    const c = colours();
    sprites = [sprite(c.light, ballD, dpr), sprite(c.dark, ballD, dpr)];
  }

  // Centre of cell (r, c) in CSS pixels; the grid centre is the screen
  // centre, so the play board's centre column lines up with a column.
  const px = (c) => W / 2 + (c - (cols - 1) / 2) * cell;
  const py = (r) => H / 2 + (r - (rows - 1) / 2) * cell;

  function draw(now) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const moving = new Set();
    for (const a of active) {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) moving.add(idx(a.r + dr, a.c + dc));
      }
    }
    const h = ballD / 2;
    for (let r = 0; r < rows; r++) {
      const y = py(r);
      if (y < -cell || y > H + cell) continue;
      for (let c = 0; c < cols; c++) {
        const x = px(c);
        if (x < -cell || x > W + cell || moving.has(idx(r, c))) continue;
        ctx.drawImage(sprites[grid[idx(r, c)]], x - h, y - h, ballD, ballD);
      }
    }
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
          ctx.drawImage(sprites[grid[idx(a.r + dr, a.c + dc)]],
            x - h, y - h, ballD, ballD);
        }
      }
    }
  }

  function commit(a) {
    // dir +1 is clockwise on screen: (dr, dc) -> (dc, -dr).
    const old = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) old.push(grid[idx(a.r + dr, a.c + dc)]);
    }
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nr = a.dir > 0 ? dc : -dc;
        const nc = a.dir > 0 ? -dr : dr;
        grid[idx(a.r + nr, a.c + nc)] = old[(dr + 1) * 3 + dc + 1];
      }
    }
  }

  function frame(now) {
    raf = 0;
    const done = active.filter((a) => now - a.t0 >= a.ms);
    for (const a of done) commit(a);
    active = active.filter((a) => !done.includes(a));
    draw(now);
    if (active.length) raf = requestAnimationFrame(frame);
  }

  function pickPivot() {
    for (let tries = 0; tries < 30; tries++) {
      const r = 1 + Math.floor(Math.random() * (rows - 2));
      const c = 1 + Math.floor(Math.random() * (cols - 2));
      const x = px(c); const y = py(r);
      if (x < 0 || x > W || y < 0 || y > H) continue;
      if (active.some((a) => Math.abs(a.r - r) < 3 && Math.abs(a.c - c) < 3)) {
        continue;
      }
      let n = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) n += grid[idx(r + dr, c + dc)];
      }
      if (n === 0 || n === 9) continue; // a twist you could see
      // Mixed ring, not rotation-symmetric: check edge/corner ring.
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

  function schedule(first) {
    clearTimeout(timer);
    timer = 0;
    if (!on || still.matches || document.hidden) return;
    const pace = PACE[page] || PACE.start;
    timer = setTimeout(() => {
      twist();
      schedule(false);
    }, first ? rnd(150, 400) : rnd(...pace.gap));
  }

  // Several twists spread over the screen shortly after load or a page
  // change, so the idea reads at once.
  function burst() {
    const pace = PACE[page] || PACE.start;
    for (let i = 0; i < pace.max; i++) {
      setTimeout(() => on && !document.hidden && !still.matches && twist(),
        i * 260 + rnd(0, 120));
    }
  }

  function applyPage() {
    const pace = PACE[page] || PACE.start;
    cv.style.opacity = on ? String(pace.alpha) : '0';
  }

  function stop() {
    clearTimeout(timer); timer = 0;
    cancelAnimationFrame(raf); raf = 0;
    for (const a of active) commit(a);
    active = [];
  }

  function refresh() {
    root.classList.toggle('bg-off', !on);
    cv.hidden = !on;
    applyPage();
    if (!on) { stop(); return; }
    build();
    draw(performance.now());
    schedule(true);
    if (!still.matches) burst();
  }

  let resizeT = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeT);
    resizeT = requestAnimationFrame(() => {
      if (!on) return;
      stop(); build(); draw(performance.now()); schedule(false);
    });
  });
  document.addEventListener('visibilitychange', () => {
    if (!on) return;
    if (document.hidden) { stop(); } else { draw(performance.now()); schedule(true); }
  });
  document.addEventListener('bt:page', (ev) => {
    page = ev.detail;
    applyPage();
    if (on) { schedule(true); if (!still.matches) burst(); }
  });
  still.addEventListener && still.addEventListener('change', refresh);
  // Theme changes set CSS variables on <html>; recolour when --bg moves.
  let lastBg = colours();
  new MutationObserver(() => {
    const c = colours();
    if (hex(c.light) === hex(lastBg.light) && hex(c.dark) === hex(lastBg.dark)) {
      return;
    }
    lastBg = c;
    if (on) { paintSprites(); draw(performance.now()); }
  }).observe(root, { attributes: true, attributeFilter: ['style'] });

  refresh();
  return {
    stats,
    get enabled() { return on; },
    set(v) { on = !!v; refresh(); },
  };
}
