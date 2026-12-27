import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computerMemory, createApp, memoryAdvice } from '../server/app.js';
import { encodeWav } from '../server/audio.js';
import { CHATTERBOX_MANIFEST, localVoices } from '../server/chatterbox/voices.js';
import { DEFAULT_CONNECTIONS, validateConnections } from '../server/connections.js';
import { createDownloader } from '../server/kokoro/assets.js';

// Fake model files and the fake worker, so no model runs and nothing is downloaded.
const workerFile = fileURLToPath(new URL('./fixtures/fake-kokoro-worker.js', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const FILES = { 'config.json': Buffer.from('{}'), 'onnx/model_q4.onnx': Buffer.from('model v1') };
const manifestOf = files => ({ version: 1, base: 'https://example.invalid/model', folders: true, files: Object.entries(files).map(([file, bytes]) => ({ path: file, size: bytes.length, sha256: sha(bytes) })) });
const json = (base, route, method = 'GET', body = undefined) => fetch(base + route, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
const engine = { engine: 'chatterbox-local', model: '' }, GB = 1024 ** 3;
// A recording of the given length. tone makes one recording differ from another.
const recording = (seconds, tone = 40) => { const pcm = Buffer.alloc(Math.round(seconds * 24000) * 2); for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(Math.round(8000 * Math.sin(i / tone)), i * 2); return encodeWav(pcm); };
const keyOf = wav => sha(wav.subarray(44)).slice(0, 8);

async function start(t, { downloaded = true, files = FILES, voice = engine, casting = DEFAULT_CONNECTIONS.casting, preview, temp, timeoutMs, memory = [16, 12] } = {}) {
  temp ??= await mkdtemp(path.join(os.tmpdir(), 'script-glow-chatterbox-local-'));
  const dir = path.join(temp, 'models'), previewDir = path.join(temp, 'data', 'voice-previews');
  if (downloaded) for (const [file, bytes] of Object.entries(files)) { await mkdir(path.dirname(path.join(dir, file)), { recursive: true }); await writeFile(path.join(dir, file), bytes); }
  if (preview) { await mkdir(previewDir, { recursive: true }); await writeFile(path.join(previewDir, 'actor-preview.wav'), preview); }
  const asked = [];
  const server = createApp({ cacheDir: path.join(temp, 'cache'), previewDir, connectionsFile: path.join(temp, 'connections.json'), secretsFile: path.join(temp, 'secrets.json'),
    connections: { ...DEFAULT_CONNECTIONS, voice, casting }, serviceFetch: async url => { throw new Error(`no network in this test: ${url}`); }, chatterboxDir: dir, memoryNow: () => ({ total: memory[0] * GB, available: memory[1] * GB }),
    chatterbox: { manifest: manifestOf(files), workerFile, timeoutMs, fetch: async url => { asked.push(url); const found = Object.entries(files).find(([file]) => url === `https://example.invalid/model/${file}`); return found ? new Response(found[1]) : new Response('missing', { status: 404 }); } } }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(temp, { recursive: true, force: true, maxRetries: 5 }); });
  const calls = async () => (await readFile(path.join(dir, 'calls.log'), 'utf8').catch(() => '')).split('\n').filter(Boolean);
  return { base: `http://127.0.0.1:${server.address().port}`, calls, asked, temp, dir };
}
async function render(base, voices, text = 'Then open it.') {
  const started = await json(base, '/api/render', 'POST', { scene: { id: 's1', title: 'Kitchen', lines: [{ id: 'a', character: 'ME', text: 'I have the key.', kind: 'dialogue' }, { id: 'b', character: 'PARTNER', text, kind: 'dialogue' }] }, voices, myCharacter: 'ME', gapSeconds: 0, includeDirections: false });
  const body = await started.json();
  if (!started.ok) return { status: 'refused', error: body.error };
  for (let i = 0; i < 500; i++) {
    const job = await (await json(base, `/api/jobs/${body.jobId}`)).json();
    if (['complete', 'error'].includes(job.status)) return job;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('The render did not finish');
}
const mine = (base, name, wav) => fetch(`${base}/api/voices/mine?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
const CAST = { ME: 'Stock-Mica', PARTNER: 'VoiceZero-Alan' };

test('the shipped file list is pinned, and the 16 free voices are usable recordings', async t => {
  assert.match(CHATTERBOX_MANIFEST.base, /^https:\/\/huggingface\.co\/ResembleAI\/chatterbox-turbo-ONNX\/resolve\/[a-f0-9]{40}$/);
  assert.equal(CHATTERBOX_MANIFEST.files.length, 13);
  assert.ok(CHATTERBOX_MANIFEST.files.every(file => /^[a-f0-9]{64}$/.test(file.sha256) && file.size > 0));
  const voices = localVoices(path.join(os.tmpdir(), 'script-glow-no-such-folder'));
  const names = await voices.list();
  assert.equal(names.length, 16);
  const catalog = await readFile(new URL('../src/voice-catalog.ts', import.meta.url), 'utf8');
  for (const name of names) {
    assert.ok(catalog.includes(`'${name}'`), `${name} has a label, a gender and a preview in the app`);
    const seconds = (await voices.recording(name)).pcm.length / 48000;
    assert.ok(seconds > 5 && seconds < 30, `${name}: ${seconds} s`);
  }
});

test('it needs no server and no key, and lists the free voices', async t => {
  assert.equal(validateConnections({ ...DEFAULT_CONNECTIONS, voice: engine }).voice.engine, 'chatterbox-local');
  const { base } = await start(t);
  assert.deepEqual((await (await json(base, '/api/health')).json()).tts, { ok: true, engine: 'chatterbox-local' });
  const listed = await (await json(base, '/api/voices')).json();
  assert.equal(listed.voices.length, 16);
  const checked = await (await json(base, '/api/connections/test', 'POST', { ...DEFAULT_CONNECTIONS, voice: engine, only: 'voice' })).json();
  assert.deepEqual([checked.results[0].ok, checked.results[0].detail], [true, 'Ready. 16 voices on this computer.']);
});

test('the download asks for each file by its path, and a render waits for it', async t => {
  const { base, asked, calls } = await start(t, { downloaded: false });
  assert.match((await render(base, CAST)).error, /Chatterbox is not downloaded\. Download it in Settings/);
  assert.equal((await json(base, '/api/chatterbox/speed', 'POST')).status, 409, 'Nothing to time yet');
  await json(base, '/api/chatterbox/download', 'POST');
  assert.equal((await render(base, CAST)).status, 'complete');
  assert.deepEqual(asked, ['https://example.invalid/model/config.json', 'https://example.invalid/model/onnx/model_q4.onnx']);
  assert.equal((await calls()).length, 2);
  const removed = await (await json(base, '/api/chatterbox', 'DELETE')).json();
  assert.deepEqual([removed.ready, removed.speed], [false, null]);
});

test('a full disk and a damaged file are named as Chatterbox, not as the built-in voices', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'script-glow-chatterbox-disk-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const full = createDownloader({ dir: temp, manifest: manifestOf(FILES), label: 'Chatterbox', fetchImpl: async () => new Response('{}'), openFile: async () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); } });
  await full.start();
  assert.equal(full.state().error, 'There is not enough free disk space for Chatterbox. Free some space, then press Try again.');
  const wrong = createDownloader({ dir: temp, manifest: manifestOf(FILES), label: 'Chatterbox', fetchImpl: async () => new Response('[]') });
  await wrong.start();
  assert.match(wrong.state().error, /damaged/);
});

test('long lines are sent in pieces of at most 300 characters, and spoken lines are reused', async t => {
  const { base, calls } = await start(t);
  const text = Array.from({ length: 12 }, (_, i) => `This is sentence number ${i + 1} of a long speech in the kitchen.`).join(' ');
  assert.equal((await render(base, CAST, text)).status, 'complete');
  const spoken = (await calls()).map(line => line.split('|')[1]);
  assert.ok(spoken.length > 3 && spoken.every(piece => piece.length <= 300));
  assert.equal(spoken.slice(1).join(' '), text, 'Nothing is lost between the pieces');
  assert.equal((await render(base, CAST, text)).status, 'complete');
  assert.equal((await calls()).length, spoken.length, 'The second render comes from the line cache');
});

test('a line that fails stops the render with its reason', async t => {
  const { base } = await start(t);
  const failed = await render(base, CAST, 'fail');
  assert.equal(failed.status, 'error');
  assert.match(failed.error, /^PARTNER .*The model could not read this line\.$/);
  assert.match((await render(base, CAST, 'crash')).error, /Chatterbox stopped twice on this line/);
  const slow = await start(t, { timeoutMs: 400 });
  assert.match((await render(slow.base, CAST, 'hang')).error, /took more than 0.4 seconds on one line.*a paid voice service in Settings is faster/);
});

test('your own voice stays on this computer, is cast for you, and a new recording is never mixed with old audio', async t => {
  const { base, calls, temp } = await start(t);
  const first = recording(6), second = recording(7, 55);
  assert.equal((await mine(base, 'MyVoice', first)).status, 200);
  assert.ok((await (await json(base, '/api/voices')).json()).voices.includes('MyVoice'));
  assert.equal((await (await json(base, '/api/connections')).json()).casting.preferredActorVoice, 'MyVoice');
  const cast = { ...CAST, ME: 'MyVoice' };
  assert.equal((await render(base, cast)).status, 'complete');
  assert.equal((await mine(base, 'MyVoice', second)).status, 200);
  assert.equal((await render(base, cast)).status, 'complete');
  assert.deepEqual((await calls()).filter(line => line.endsWith('I have the key.')), [`${keyOf(first)}|I have the key.`, `${keyOf(second)}|I have the key.`]);
  // A second voice under another name keeps the first one.
  assert.equal((await mine(base, 'Friend', first)).status, 200);
  assert.deepEqual((await readdir(path.join(temp, 'data', 'voices'))).sort(), ['Friend.wav', 'MyVoice.wav']);
});

test('bad names and bad recordings are refused, and nothing is written', async t => {
  const { base, temp } = await start(t);
  for (const name of ['../evil', '', 'my voice', 'default', 'x'.repeat(101)]) assert.equal((await mine(base, name, recording(6))).status, 400, name);
  assert.equal((await mine(base, 'stock-mica', recording(6))).status, 409, 'A free voice is never replaced');
  assert.equal((await mine(base, 'Short', recording(2))).status, 400);
  assert.equal((await mine(base, 'Noise', Buffer.from('not a wav'))).status, 400);
  assert.deepEqual(await readdir(path.join(temp, 'data', 'voices')).catch(() => []), []);
});

test('a voice recorded for a Chatterbox server works without recording it again', async t => {
  const wav = recording(6);
  const { base, calls } = await start(t, { preview: wav, casting: { preferredActorVoice: 'MarianVoice', aliases: {} } });
  assert.ok((await (await json(base, '/api/voices')).json()).voices.includes('MarianVoice'));
  assert.equal((await render(base, { ...CAST, ME: 'MarianVoice' })).status, 'complete');
  assert.equal((await calls())[0], `${keyOf(wav)}|I have the key.`);
  // A name that is not a plain file name is left out, so it can never point outside the folder.
  const odd = await start(t, { preview: wav, casting: { preferredActorVoice: '../../evil', aliases: {} } });
  assert.equal((await (await json(odd.base, '/api/voices')).json()).voices.length, 16);
});

test('the speed check times one line once, keeps the answer, and shares a check already running', async t => {
  const { base, calls } = await start(t);
  assert.equal((await (await json(base, '/api/chatterbox')).json()).speed, null);
  const [one, two] = await Promise.all([json(base, '/api/chatterbox/speed', 'POST'), json(base, '/api/chatterbox/speed', 'POST')]);
  assert.deepEqual([one.status, two.status], [200, 200]);
  assert.equal((await calls()).length, 2, 'One line to load the model, one that is timed');
  const { speed } = await one.json();
  assert.ok(speed > 0);
  assert.equal((await (await json(base, '/api/chatterbox')).json()).speed, speed);
});

test('too little memory is told before the download, and named when the voices keep stopping', async t => {
  const small = await start(t, { downloaded: false, memory: [3.8, 1] });
  assert.deepEqual((await (await json(small.base, '/api/chatterbox')).json()).memory, { gb: 3.8, free: 1, low: true, busy: false });
  const advice = (total, available) => { const { low, busy } = memoryAdvice({ total: total * GB, available: available === null ? null : available * GB }); return low ? 'low' : busy ? 'busy' : 'fine'; };
  assert.equal(advice(3.8, 2.8), 'fine', 'A small computer with enough free is not warned');
  assert.equal(advice(7.6, 1.5), 'busy', 'A computer sold with 8 GB only has to close programs');
  assert.equal(advice(7.6, 2.5), 'fine');
  assert.deepEqual([advice(4, null), advice(8, null)], ['low', 'fine'], 'A Mac is judged by its total');
  const crash = async options => (await render((await start(t, options)).base, CAST, 'crash')).error;
  assert.match(await crash({ memory: [3.8, 1] }), /Chatterbox stopped twice on this line\. This computer has 3\.8 GB of memory and probably ran out of it\..*a paid voice service in Settings/);
  assert.match(await crash(), /stopped twice on this line\. Restart Script Glow/);
  assert.deepEqual(computerMemory({ total: 16 * GB, limit: 4 * GB, available: 3 * GB, platform: 'linux' }), { total: 4 * GB, available: 3 * GB });
  assert.deepEqual(computerMemory({ total: 16 * GB, limit: 0, available: 1 * GB, platform: 'darwin' }), { total: 16 * GB, available: null });
  const { total, available } = computerMemory();
  assert.ok(total > 0 && (available === null || available > 0 && available <= total), 'This computer gives usable numbers');
});
