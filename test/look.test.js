import test from 'node:test';
import assert from 'node:assert/strict';
import { isOldDefaultLook, PRESETS, DEFAULT_LOOK, BALL_LIGHT, BALL_DARK,
  BORDER_RED } from '../src/ui/themes.js';
import { bgColours } from '../src/ui/background.js';

test('default look is neutral; old default is detected', () => {
  assert.equal(DEFAULT_LOOK, PRESETS.neutral);
  assert.ok(isOldDefaultLook(PRESETS.terracotta));
  assert.ok(!isOldDefaultLook(PRESETS.mono));
  assert.ok(!isOldDefaultLook(null));
});

test('grid colours are warm black and white, board stronger', () => {
  const c = bgColours('#f1eee8');
  assert.ok(c.light[0] - c.dark[0] > 100);
  assert.ok(c.light[0] < BALL_LIGHT[0] + 1 && c.dark[0] > BALL_DARK[0] - 1);
  assert.ok(BORDER_RED[0] > 150 && BORDER_RED[1] < 100);
});
