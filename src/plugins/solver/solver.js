// "Watch it solve": developer plugin. A neural bot (ONNX model run with
// onnxruntime-web in the browser) plays the current board toward the
// level's target with the normal twist animation. Self-contained: see
// README.md in this folder. Draws on the app only through `api`.

import { CW, SIZE, canTwist, sameBoard } from '../../core/board.js';
import { CAP, NMOVES, choose, keyOf, modelMove, MAXD } from './core.js';

const MODEL_URL = new URL('./model/model.onnx', import.meta.url).href;
const VENDOR = new URL('./vendor/', import.meta.url).href;
// ms between moves; Faster steps through them.
const SPEEDS = [700, 350, 150, 50];

export function install(api) {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('./solver.css', import.meta.url).href;
  document.head.appendChild(css);

  const play = document.getElementById('play');
  const board = document.getElementById('board');

  // --- UI ---------------------------------------------------------------
  const open = document.createElement('button');
  open.type = 'button';
  open.id = 'bot-open';
  open.className = 'bot-open';
  open.textContent = 'Bot';
  play.appendChild(open);

  const panel = document.createElement('div');
  panel.id = 'bot';
  panel.className = 'bot';
  panel.hidden = true;
  panel.innerHTML = `
    <p id="bot-line" class="bot-line"></p>
    <p id="bot-sub" class="bot-sub"></p>
    <div class="bot-row">
      <button type="button" id="bot-go" class="primary">Solve</button>
      <button type="button" id="bot-step">Step</button>
      <button type="button" id="bot-fast">Speed 1</button>
      <button type="button" id="bot-stop">Stop</button>
    </div>
    <div class="bot-row">
      <button type="button" id="bot-rand">Random scramble</button>
      <select id="bot-depth" aria-label="Scramble turns">
        <option>3</option><option>6</option><option>10</option>
        <option>20</option><option selected>40</option>
        <option>100</option>
      </select>
      <button type="button" id="bot-heat" class="on">Heat map</button>
    </div>
    <div class="bot-row">
      <select id="bot-policy" aria-label="Move choice">
        <option value="value1">Lookahead (best)</option>
        <option value="greedy">Greedy policy</option>
        <option value="sample">Sample (temp 1)</option>
      </select>
    </div>`;
  play.appendChild(panel);
  const $ = (id) => panel.querySelector(`#${id}`);

  // Heat map overlay: per pivot, a clockwise and a counter-clockwise
  // arrow whose opacity is the policy probability.
  const SVGNS = 'http://www.w3.org/2000/svg';
  const heat = document.createElementNS(SVGNS, 'svg');
  heat.setAttribute('class', 'bot-heat');
  heat.setAttribute('viewBox', `0 0 ${SIZE} ${SIZE}`);
  heat.hidden = true;
  const arrows = [];
  for (let m = 0; m < NMOVES; m++) {
    const { r, c, dir } = modelMove(m);
    const t = document.createElementNS(SVGNS, 'text');
    t.setAttribute('x', c + (dir === CW ? 0.72 : 0.28));
    t.setAttribute('y', r + 0.5);
    t.setAttribute('class', 'bot-arrow');
    t.textContent = dir === CW ? '\u21bb' : '\u21ba';
    t.style.opacity = 0;
    heat.appendChild(t);
    arrows.push(t);
  }
  const pick = document.createElementNS(SVGNS, 'rect');
  pick.setAttribute('class', 'bot-pick');
  pick.setAttribute('width', 3);
  pick.setAttribute('height', 3);
  pick.setAttribute('rx', 0.3);
  pick.style.display = 'none';
  heat.appendChild(pick);
  board.appendChild(heat);

  // --- state ------------------------------------------------------------
  const st = { running: false, busy: false, speed: 0, policy: 'value1',
    showHeat: true, seen: new Set(), moves: 0, runId: 0, timer: 0,
    session: null, shown: false, failed: '' };
  let model = null; // { ort, session }

  function say(line, sub) {
    $('bot-line').textContent = line || '';
    $('bot-sub').textContent = sub === undefined ? $('bot-sub').textContent
      : sub;
  }

  function showHeat(probs, move) {
    heat.hidden = !st.showHeat || !probs;
    if (!probs) return;
    let hi = 0;
    for (const p of probs) if (p > hi) hi = p;
    arrows.forEach((t, m) => {
      t.style.opacity = Math.min(1, probs[m] / Math.max(hi, 1e-9)) ** 1.5;
    });
    if (move >= 0) {
      const { r, c } = modelMove(move);
      pick.setAttribute('x', c - 1);
      pick.setAttribute('y', r - 1);
      pick.style.display = '';
    } else pick.style.display = 'none';
  }

  function clearHeat() {
    heat.hidden = true;
    pick.style.display = 'none';
  }

  // --- model --------------------------------------------------------------
  async function loadModel() {
    if (model) return model;
    say('Loading the bot\u2026', '');
    const ort = await import(`${VENDOR}ort.wasm.min.mjs`);
    ort.env.wasm.wasmPaths = VENDOR;
    ort.env.wasm.numThreads = 1; // no cross-origin isolation on Pages
    ort.env.wasm.proxy = false;
    const session = await ort.InferenceSession.create(MODEL_URL,
      { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    model = { ort, session };
    return model;
  }

  async function evaluate(curs, tgts, n) {
    const { ort, session } = await loadModel();
    const out = await session.run({
      cur: new ort.Tensor('float32', curs, [n, 49]),
      tgt: new ort.Tensor('float32', tgts, [n, 49]),
    });
    return { policy: out.policy.data, value: out.value.data };
  }
  // Used by the headless checks.
  window.__btBot = { evaluate, loadModel, state: st, stepNow: () => step() };

  // --- bot loop -------------------------------------------------------------
  const sess = () => api.session();
  const cur = () => Array.from(sess().board);
  const tgt = () => Array.from(sess().target);

  function parText() {
    const sol = api.level() && api.level().solution;
    return sol ? ` \u00b7 scramble was ${sol.length} turns` : '';
  }

  function status(left, note) {
    const s = sess();
    const turns = s.moves.length;
    const solved = s.solved();
    const l = solved ? 'Solved'
      : left === undefined ? 'Ready'
        : `Bot thinks ~${Math.max(0, Math.round(left))} moves left`;
    say(l, `Bot moves ${st.moves} \u00b7 turns on board ${turns}${parText()}`
      + (note ? ` \u00b7 ${note}` : ''));
  }

  function buttons() {
    $('bot-go').textContent = st.running ? 'Pause' : 'Solve';
    $('bot-go').disabled = st.busy && !st.running;
    $('bot-step').disabled = st.running || st.busy;
    $('bot-fast').textContent = `Speed ${st.speed + 1}`;
  }

  // One decision and one animated move. Returns false when it stopped.
  async function step() {
    if (st.busy) return false;
    const s = sess();
    if (s !== st.session) { // new board or restart: new attempt
      st.session = s;
      st.seen = new Set([keyOf(cur())]);
      st.moves = 0;
      st.failed = '';
    }
    if (s.solved()) { status(); return false; }
    if (st.moves >= CAP) {
      status(undefined, `hit the ${CAP}-move cap without solving`);
      say(`Gave up: hit the ${CAP}-move cap`);
      return false;
    }
    st.busy = true;
    buttons();
    const id = st.runId;
    try {
      // Revisit mask follows the live board, not only the bot's moves.
      st.seen.add(keyOf(cur()));
      const d = await choose({ board: cur(), target: tgt(), seen: st.seen,
        policy: st.policy, evaluate });
      if (id !== st.runId) return false;
      showHeat(d.probs, d.move);
      status(d.left);
      if (d.stuck) {
        say('Stuck: every move leads back to a board it has seen');
        return false;
      }
      const { r, c, dir } = modelMove(d.move);
      api.botTwist(r, c, dir, Math.min(600, SPEEDS[st.speed] * 0.85));
      st.moves++;
      st.seen.add(keyOf(cur()));
      status(d.left);
      return true;
    } catch (err) {
      say('Bot error', String(err && err.message || err));
      return false;
    } finally {
      st.busy = false;
      buttons();
    }
  }

  function tick() {
    clearTimeout(st.timer);
    if (!st.running) return;
    const id = st.runId;
    step().then((ok) => {
      if (id !== st.runId) return;
      if (!ok) { st.running = false; buttons(); return; }
      st.timer = setTimeout(tick, SPEEDS[st.speed]);
    });
  }

  function pause() {
    st.running = false;
    clearTimeout(st.timer);
    buttons();
  }

  function stop() {
    pause();
    st.runId++;
    clearHeat();
    panel.hidden = true;
    open.hidden = false;
    play.classList.remove('botmode');
  }

  function reset() { // a different level or a restart
    pause();
    st.runId++;
    st.session = null;
    st.moves = 0;
    clearHeat();
    panel.hidden = true;
    open.hidden = false;
    play.classList.remove('botmode');
  }

  // --- wiring ---------------------------------------------------------------
  open.onclick = () => {
    api.taint();
    open.hidden = true;
    panel.hidden = false;
    play.classList.add('botmode');
    status();
    buttons();
  };
  $('bot-go').onclick = () => {
    if (st.running) { pause(); return; }
    if (sess().solved()) { say('Already solved: scramble it first'); return; }
    st.running = true;
    buttons();
    tick();
  };
  $('bot-step').onclick = () => { step(); };
  $('bot-fast').onclick = () => {
    st.speed = (st.speed + 1) % SPEEDS.length;
    buttons();
  };
  $('bot-stop').onclick = stop;
  $('bot-rand').onclick = () => {
    pause();
    st.session = null;
    st.moves = 0;
    clearHeat();
    api.randomScramble(+$('bot-depth').value);
    status();
  };
  $('bot-heat').onclick = (ev) => {
    st.showHeat = !st.showHeat;
    ev.target.classList.toggle('on', st.showHeat);
    if (!st.showHeat) clearHeat();
  };
  $('bot-policy').onchange = (ev) => { st.policy = ev.target.value; };

  document.addEventListener('bt:play', (ev) => {
    reset();
    open.hidden = ev.detail === 'tutorial';
  });
  document.addEventListener('bt:page', (ev) => {
    if (ev.detail !== 'play') reset();
  });
}
