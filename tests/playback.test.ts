import test from 'node:test';
import assert from 'node:assert/strict';
import { cueRate } from '../src/playback.ts';

test('practice keeps the actor\'s own pause at 1x; every other cue follows the chosen speed', () => {
  const practice = { rate: 1.5, mode: 'practice' as const, role: 'DAVID' };
  assert.equal(cueRate(practice, 'DAVID'), 1, 'The silent span the actor speaks into is never compressed');
  assert.equal(cueRate(practice, 'ELIZABETH'), 1.5);
  assert.equal(cueRate(practice, undefined), 1.5, 'Gaps between cues are not the actor\'s turn');
  assert.equal(cueRate({ ...practice, role: '' }, ''), 1.5, 'An unset role does not freeze the whole scene at 1x');
  const full = { rate: 1.5, mode: 'full' as const, role: 'DAVID' };
  assert.equal(cueRate(full, 'DAVID'), 1.5, 'Full cast reads the actor\'s line aloud, so it speeds up with the rest');
  assert.equal(cueRate({ ...practice, rate: 0.75 }, 'DAVID'), 1, 'A slower rate does not stretch the pause either');
  assert.equal(cueRate({ ...practice, rate: 0.75 }, 'ELIZABETH'), 0.75);
});
