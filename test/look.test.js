import test from 'node:test';
import assert from 'node:assert/strict';
import { isOldDefaultLook, PRESETS, DEFAULT_LOOK } from '../src/ui/themes.js';
import { bgColours } from '../src/ui/background.js';

test('default look is neutral; old default is detected', () => {
  assert.equal(DEFAULT_LOOK, PRESETS.neutral);
  assert.ok(isOldDefaultLook(PRESETS.terracotta));
  assert.ok(!isOldDefaultLook(PRESETS.mono));
  assert.ok(!isOldDefaultLook(null));
});

test('grid colours are neutral greys', () => {
  const c = bgColours('#e2e2e2');
  for (const rgb of [c.light, c.dark]) assert.equal(new Set(rgb).size, 1);
  assert.ok(c.light[0] - c.dark[0] > 40);
});
