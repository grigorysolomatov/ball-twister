// Sound effects: small MP3 buffers decoded once and played through Web
// Audio for low latency. The context is unlocked on the first touch
// because iOS keeps it suspended until a user gesture.

const NAMES = ['select', 'deselect', 'grab', 'tick', 'snap', 'twist',
  'undo', 'shuffle', 'solved', 'click', 'open', 'close', 'level',
  'restart'];
// Base gain per sound; ticks stay quiet.
const GAIN = { tick: 0.35, select: 0.6, deselect: 0.5, grab: 0.6,
  snap: 0.7, twist: 0.7, undo: 0.6, shuffle: 0.6, solved: 0.7,
  click: 0.5, open: 0.45, close: 0.45, level: 0.6, restart: 0.5 };

let ac = null;
let muted = false;
let loading = null;
const buffers = {};

function context() {
  if (ac) return ac;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    ac = new AC();
  } catch (err) {
    ac = null;
  }
  return ac;
}

function load() {
  if (loading) return loading;
  const c = context();
  if (!c) return Promise.resolve();
  loading = Promise.all(NAMES.map((name) =>
    fetch(`sounds/${name}.mp3`)
      .then((r) => r.arrayBuffer())
      // Callback form: older Safari has no promise-based decode.
      .then((data) => new Promise((ok, fail) =>
        c.decodeAudioData(data, ok, fail)))
      .then((buf) => { buffers[name] = buf; })
      .catch(() => {})));
  return loading;
}

function unlock() {
  const c = context();
  if (c && c.state === 'suspended') c.resume().catch(() => {});
  load();
}

export function initSound(settings) {
  muted = settings.sound === false;
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);
}

export function setMuted(m) {
  muted = !!m;
}

export function isMuted() {
  return muted;
}

export function play(name, opts) {
  if (muted || !buffers[name] || !ac) return;
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  const src = ac.createBufferSource();
  const gain = ac.createGain();
  const vol = (opts && opts.volume !== undefined) ? opts.volume : 1;
  gain.gain.value = (GAIN[name] || 0.5) * vol;
  src.buffer = buffers[name];
  src.connect(gain);
  gain.connect(ac.destination);
  src.start();
}
