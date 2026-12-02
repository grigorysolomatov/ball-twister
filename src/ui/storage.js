// localStorage wrapper. All saved state lives under one key.

import { isOldDefaultLook } from './themes.js';

const KEY = 'ball-twister.v1';

function fresh() {
  return {
    records: {},
    levels: {},
    settings: { theme: 'terracotta', tutorialDone: false,
      controls: 'drag', look: null, lookV: 2, swipeHints: 0 },
    chapters: 1,
    practicePlayed: 0,
  };
}

export function load() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY));
    if (data && data.records) {
      const out = { ...fresh(), ...data,
        settings: { ...fresh().settings, ...data.settings } };
      // Look v2: users still on the former default move to the new neutral
      // default; deliberate custom looks are kept.
      if ((data.settings || {}).lookV !== 2) {
        if (isOldDefaultLook(out.settings.look)) out.settings.look = null;
        out.settings.lookV = 2;
      }
      return out;
    }
  } catch (err) { /* fall through to fresh state */ }
  return fresh();
}

export function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (err) { /* storage may be unavailable; play continues */ }
}
