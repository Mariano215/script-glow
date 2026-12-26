// Chatterbox on this computer, end to end in the packed app with the real model: download the files
// (or reuse them), check the speed, add a recording as your own voice, and make a scene with it and
// a free voice. Build first: npm run dist:dir
// SCRIPT_GLOW_TEST_HOME keeps the downloaded files between runs (CI caches that folder).
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';
import { decodeWav, SAMPLE_RATE } from '../server/audio.js';
import { DEFAULT_CONNECTIONS } from '../server/connections.js';

const candidates = { win32: ['release/win-unpacked/Script Glow.exe'], linux: ['release/linux-unpacked/script-glow', 'release/linux-unpacked/Script Glow'],
  darwin: ['release/mac-arm64/Script Glow.app/Contents/MacOS/Script Glow', 'release/mac/Script Glow.app/Contents/MacOS/Script Glow'] }[process.platform];
const executablePath = candidates.find(file => existsSync(file));
assert.ok(executablePath, 'No packed app found. Run: npm run dist:dir');
const home = process.env.SCRIPT_GLOW_TEST_HOME || mkdtempSync(path.join(os.tmpdir(), 'script-glow-chatterbox-desktop-'));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const json = { 'Content-Type': 'application/json' };
const app = await electron.launch({ executablePath, env: { ...process.env, SCRIPT_GLOW_HOME: home } });
try {
  const page = await app.firstWindow();
  await page.waitForSelector('.topbar');
  const base = new URL(page.url()).origin;
  const call = async (route, options) => {
    const response = await fetch(base + route, options);
    const body = await response.json();
    assert.ok(response.ok, `${route}: ${body.error}`);
    return body;
  };
  const post = (route, body = {}) => call(route, { method: 'POST', headers: json, body: JSON.stringify(body) });
  await call('/api/connections', { method: 'PUT', headers: json, body: JSON.stringify({ ...DEFAULT_CONNECTIONS, voice: { engine: 'chatterbox-local', model: '' } }) });
  const began = Date.now();
  await post('/api/chatterbox/download');
  let files;
  for (;;) {
    files = await call('/api/chatterbox');
    if (files.ready || files.status === 'error') break;
    assert.ok(Date.now() - began < 20 * 60000, 'The download took more than 20 minutes');
    await pause(1000);
  }
  assert.equal(files.ready, true, files.error);
  console.log(`Files ready after ${((Date.now() - began) / 1000).toFixed(0)} s.`);
  const { speed } = await post('/api/chatterbox/speed');
  console.log(`Speed: one second of speech takes ${speed.toFixed(2)} s on ${os.cpus().length} processors (${process.platform} ${process.arch}).`);

  const sample = readFileSync(fileURLToPath(new URL('../server/chatterbox/voices/VoiceZero-Ruth.wav', import.meta.url)));
  await call('/api/voices/mine?name=MyVoice', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: sample });
  assert.equal((await call('/api/voices')).voices.length, 17, '16 free voices and your own');
  const lines = [['ME', "I'd've told you, if you'd asked."], ['PARTNER', 'Wait. You knew?'], ['ME', 'Meet me at 3:15, not a minute later.'], ['PARTNER', 'No.']]
    .map(([character, text], i) => ({ id: `l${i}`, character, text, kind: 'dialogue' }));
  const started = Date.now();
  const { jobId } = await post('/api/render', { scene: { id: 'e2e', title: 'End to end', lines }, voices: { ME: 'MyVoice', PARTNER: 'Stock-Granite' }, myCharacter: 'ME', gapSeconds: 0.2, includeDirections: false });
  let job;
  for (;;) {
    job = await call(`/api/jobs/${jobId}`);
    if (['complete', 'error'].includes(job.status)) break;
    await pause(250);
  }
  assert.equal(job.status, 'complete', job.error);
  const wav = Buffer.from(await (await fetch(base + job.result.fullUrl)).arrayBuffer()), pcm = decodeWav(wav);
  if (process.env.SAVE_WAV) writeFileSync(process.env.SAVE_WAV, wav);
  assert.equal(job.result.cues.length, lines.length);
  for (const cue of job.result.cues) {
    const part = pcm.subarray(Math.round(cue.start * SAMPLE_RATE) * 2, Math.round(cue.end * SAMPLE_RATE) * 2);
    let sum = 0;
    for (let at = 0; at < part.length; at += 2) sum += part.readInt16LE(at) ** 2;
    const rms = Math.sqrt(sum / (part.length / 2));
    assert.ok(cue.end - cue.start > 0.3 && rms > 200, `${cue.lineId} is not speech: ${(cue.end - cue.start).toFixed(2)} s, rms ${Math.round(rms)}`);
  }
  console.log(`PASS: Chatterbox in the packed app. ${lines.length} lines, ${job.result.duration.toFixed(1)} s of audio, in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
} finally {
  await app.close();
  if (!process.env.SCRIPT_GLOW_TEST_HOME) rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
