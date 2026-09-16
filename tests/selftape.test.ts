import test from 'node:test';
import assert from 'node:assert/strict';
import { pickTakeType, supportedTakeTypes, takeContainer, takeNeedsConverting, takeLabel, takeClock, TAKE_TYPES } from '../src/selftape.ts';

test('the recorder asks for MP4 first and settles for what the browser can actually produce', () => {
  assert.equal(pickTakeType(() => true), TAKE_TYPES[0], 'A browser with H.264 records what casting sites accept');
  assert.equal(pickTakeType(type => !type.includes('codecs')), 'video/mp4', 'A Chromium without the codec strings still writes MP4');
  assert.equal(pickTakeType(type => type.startsWith('video/webm')), 'video/webm;codecs=vp9,opus');
  assert.equal(pickTakeType(() => false), '', 'A browser that cannot record says so instead of guessing');
  assert.deepEqual(supportedTakeTypes(type => !type.includes('codecs')), ['video/mp4', 'video/webm'], 'Every usable container is kept, so a refused one can fall back');
  assert.deepEqual(supportedTakeTypes(() => false), []);
});

test('the container and the warning follow the chosen type', () => {
  assert.equal(takeContainer(TAKE_TYPES[0]), 'video/mp4');
  assert.equal(takeContainer('video/webm;codecs=vp9,opus'), 'video/webm');
  assert.equal(takeNeedsConverting('video/webm'), true, 'A WebM take is flagged because some casting sites refuse it');
  assert.equal(takeNeedsConverting(TAKE_TYPES[0]), false);
  assert.equal(takeNeedsConverting(''), false, 'With no recording there is nothing to warn about');
});

test('a take is named after its scene and numbered from the takes already kept', () => {
  assert.equal(takeLabel('INT. KITCHEN - DAY', 0), 'INT. KITCHEN - DAY · take 1');
  assert.equal(takeLabel('  ', 2), 'Scene · take 3', 'An untitled scene still gets a plain name');
  assert.ok(takeLabel('x'.repeat(200), 9).length <= 100, 'The name stays inside the limit the server accepts');
});

test('the clock reads as minutes and seconds', () => {
  assert.equal(takeClock(0), '0:00');
  assert.equal(takeClock(9500), '0:10');
  assert.equal(takeClock(65000), '1:05');
  assert.equal(takeClock(-5), '0:00');
});
