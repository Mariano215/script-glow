import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createProjectStore, MAX_TAKES } from '../server/projects.js';

const preferences = () => ({ source: 'INT. ROOM - DAY\n\nDAVID\nHello.', name: 'Takes', role: 'DAVID', cast: { DAVID: 'MyVoice' }, guesses: {}, genders: {}, manualVoices: {}, sceneId: 'scene-1', gap: 0, directions: false, hide: false, follow: true, loop: false, rate: 1, mode: 'full' });
const body = (...chunks) => Readable.from(chunks.map(chunk => Buffer.from(chunk)));

async function fixture(run) {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'script-glow-takes-'));
  try { await run(createProjectStore(path.join(temp, 'projects'), path.join(temp, 'cache')), temp); }
  finally { await rm(temp, { recursive: true, force: true }); }
}

test('a take is stored, listed, renamed and removed without touching the project manifest', () => fixture(async store => {
  const project = await store.create({ preferences: preferences() });
  assert.deepEqual(await store.takes(project.id), []);
  const take = await store.addTake(project.id, body('a take'), { type: 'video/webm', sceneId: 'scene-1', label: 'Scene 1 · take 1', ms: 4200 });
  assert.match(take.file, /^[a-f0-9-]{36}\.webm$/, 'The name on disk is generated, never sent by the browser');
  assert.equal(take.bytes, 6);
  assert.equal(take.ms, 4200);
  const listed = await store.takes(project.id);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].label, 'Scene 1 · take 1');
  const { path: file } = await store.takePath(project.id, take.file);
  assert.equal(await readFile(file, 'utf8'), 'a take');
  assert.equal((await store.renameTake(project.id, take.file, 'The good one')).label, 'The good one');
  const before = await store.get(project.id);
  await store.deleteTake(project.id, take.file);
  assert.deepEqual(await store.takes(project.id), []);
  await assert.rejects(() => store.takePath(project.id, take.file), /not found/);
  const after = await store.get(project.id);
  assert.deepEqual(after.renders, before.renders, 'Deleting a take leaves the renders alone');
  assert.equal(after.preferences.source, before.preferences.source);
}));

test('a take is refused when the container, the project, the name or the recording is wrong', () => fixture(async store => {
  const project = await store.create({ preferences: preferences() });
  await assert.rejects(() => store.addTake(project.id, body('x'), { type: 'text/html' }), /video\/webm or video\/mp4/);
  await assert.rejects(() => store.addTake(project.id, body('x'), { type: 'video/webm', label: 'x'.repeat(101) }), /Invalid take details/);
  await assert.rejects(() => store.addTake(project.id, body(''), { type: 'video/webm' }), /empty/);
  await assert.rejects(() => store.addTake('not-a-project', body('x'), { type: 'video/webm' }), /Invalid project id/);
  await assert.rejects(() => store.takePath(project.id, '../../project.json'), /not found/);
  await assert.rejects(() => store.takePath(project.id, 'take.webm'), /not found/);
  await assert.rejects(() => store.deleteTake(project.id, '../project.json'), /not found/);
  assert.deepEqual(await store.takes(project.id), [], 'No refused take leaves a file behind');
}));

test('a damaged index still lists the takes it can read, and the cap refuses instead of deleting', () => fixture(async (store, temp) => {
  const project = await store.create({ preferences: preferences() });
  const keep = await store.addTake(project.id, body('one'), { type: 'video/webm', label: 'Keeper' });
  const index = path.join(temp, 'projects', project.id, 'takes', 'index.json');
  await writeFile(index, JSON.stringify([{ file: keep.file, label: 'Keeper' }, { file: 'not-a-name', label: 'Bad' }, 'rubbish']));
  assert.deepEqual((await store.takes(project.id)).map(item => item.label), ['Keeper']);
  await writeFile(index, 'not json at all');
  assert.deepEqual(await store.takes(project.id), [], 'An unreadable index hides nothing that a later take cannot re-record');
  const entries = [];
  for (let n = 0; n < MAX_TAKES; n++) entries.push(await store.addTake(project.id, body(`take ${n}`), { type: 'video/webm', label: `Take ${n}` }));
  await assert.rejects(() => store.addTake(project.id, body('one more'), { type: 'video/webm' }), /Delete one before recording another/);
  assert.equal((await store.takes(project.id)).length, MAX_TAKES, 'The cap refuses the new take rather than dropping an old one');
}));
