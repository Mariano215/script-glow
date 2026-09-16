import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createApp } from '../server/app.js';
import { DEFAULT_CONNECTIONS } from '../server/connections.js';

// Real UI and project API, isolated disk library, a synthetic camera. No production data, no TTS.
const temp = await mkdtemp(path.join(os.tmpdir(), 'script-glow-tape-'));
const source = 'SCENE 1\n\nDAVID: I waited up for you tonight.\n\nELIZABETH: You did not have to wait.\n';
const preferences = { source, name: 'Self tape', role: 'DAVID', cast: { DAVID: 'ActorVoice', ELIZABETH: 'Stock-Amber' }, guesses: {}, genders: {}, manualVoices: { DAVID: true, ELIZABETH: true }, sceneId: 'scene-1', gap: 0, directions: false, hide: false, follow: true, loop: false, rate: 1, mode: 'full' };
const app = createApp({ cacheDir: path.join(temp, 'cache'), projectsDir: path.join(temp, 'projects'), previewDir: path.join(temp, 'previews'), connections: DEFAULT_CONNECTIONS, serviceFetch: async url => {
  if (url.endsWith('/health')) return Buffer.from('{}');
  if (url.endsWith('/v1/voices')) return Buffer.from(JSON.stringify(['default', 'ActorVoice', 'Stock-Amber']));
  throw new Error(`A self-tape must never call a service: ${url}`);
} });
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  const created = await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ preferences }) });
  assert.equal(created.status, 201);
  const project = (await created.json()).id;
  const args = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];
  browser = await chromium.launch({ channel: 'chrome', headless: true, args }).catch(() => chromium.launch({ headless: true, args }));
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', permissions: ['camera', 'microphone'] });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.accept());
  // Poll from Node: the studio replaces whole panels on a poll of its own.
  const until = async (what, check, timeout = 60000) => {
    const deadline = Date.now() + timeout;
    for (;;) {
      if (await page.evaluate(check)) return;
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}: ${await page.evaluate(() => document.querySelector('.selftape-screen .notice')?.textContent || document.querySelector('.tape-controls')?.textContent || 'no message on the page')}`);
      await page.waitForTimeout(250);
    }
  };
  const press = action => page.evaluate(name => document.querySelector(`[data-action="${name}"]`).click(), action);
  const takeFiles = async () => (await readdir(path.join(temp, 'projects', project, 'takes')).catch(() => [])).filter(name => /\.(webm|mp4)$/.test(name));

  await page.goto(base);
  await until('the project to save', () => document.querySelector('#project-save-status')?.textContent === 'Saved locally');
  await page.evaluate(() => { location.hash = '#selftape'; });
  await until('the self-tape screen', () => { const tape = document.querySelector('.selftape-screen'); return !!tape && !tape.hidden; });
  assert.match(await page.locator('.tape-off').innerText(), /camera is off/, 'The camera is off until the actor turns it on');
  assert.equal(await page.evaluate(() => document.querySelector('#tape-preview').srcObject), null);

  // This headless build leaves the first request to its synthetic camera pending for several
  // seconds. Warm it up here so the check measures the app, not the fake device.
  await page.evaluate(() => navigator.mediaDevices.getUserMedia({ video: true, audio: true })
    .then(stream => stream.getTracks().forEach(track => track.stop()))
    .catch(() => {})).catch(() => {});
  await press('camera-on');
  await until('the camera to open', () => !!document.querySelector('#tape-preview')?.srcObject);
  assert.equal(await page.locator('.tape-frame.is-recording').count(), 0, 'Opening the camera does not start recording');
  assert.equal(await page.evaluate(() => document.querySelector('#tape-preview').srcObject.getVideoTracks().length), 1);
  assert.match(await page.locator('.tape-note').innerText(), /headphones/i, 'The note warns about the cast coming back through the microphone');

  await press('record-start');
  await until('the countdown', () => !!document.querySelector('.tape-countdown'));
  await until('recording to start', () => !!document.querySelector('.tape-frame.is-recording'), 15000);
  assert.match(await page.locator('.tape-live').innerText(), /REC/, 'A recording says so on screen');
  await page.waitForTimeout(2500);
  await press('record-stop');
  await until('the take to be kept', () => document.querySelectorAll('.take-row').length === 1, 30000);
  assert.deepEqual(errors, []);
  assert.equal((await takeFiles()).length, 1, 'The recording is on this machine, in this project');
  assert.match(await page.locator('.take-name').inputValue(), / · take 1$/, 'A take is named after its scene and numbered');
  assert.match(await page.locator('.take-meta').innerText(), /0:0[123]/, 'The take is as long as it was recorded');
  assert.equal(await page.evaluate(() => !!document.querySelector('#tape-preview')?.srcObject), true, 'The camera stays ready for another take');

  await page.evaluate(() => { const name = document.querySelector('.take-name'); name.value = 'The good one'; name.dispatchEvent(new Event('change', { bubbles: true })); });
  await until('the new name to be kept', () => document.querySelector('.take-name')?.value === 'The good one');
  await page.reload();
  await until('the saved take to be listed again', () => document.querySelectorAll('.take-row').length === 1);
  assert.equal(await page.locator('.take-name').inputValue(), 'The good one', 'The name survives a reload');

  await page.evaluate(() => { location.hash = '#selftape'; });
  await until('the self-tape screen', () => { const tape = document.querySelector('.selftape-screen'); return !!tape && !tape.hidden; });
  assert.equal(await page.evaluate(() => document.querySelector('#tape-preview').srcObject), null, 'A reload leaves the camera off until it is asked for again');
  await press('take-play');
  await until('the take to open for review', () => !!document.querySelector('.tape-review'));
  assert.equal(await page.evaluate(() => document.querySelector('.tape-review').getAttribute('src').startsWith('/api/projects/')), true, 'A take plays back from this machine');

  // A take is left out of an ordinary project backup.
  const backup = await fetch(`${base}/api/projects/${project}/backup`);
  const bytes = Buffer.from(await backup.arrayBuffer());
  assert.ok(bytes.length < 4096, `A backup with no renders stays small, so no take was packed into it (${bytes.length} bytes)`);

  await press('take-delete');
  await until('the take to be deleted', () => document.querySelectorAll('.take-row').length === 0);
  assert.deepEqual(await takeFiles(), [], 'Deleting removes the recording from the disk');

  await press('camera-on');
  await until('the camera to open again', () => !!document.querySelector('#tape-preview')?.srcObject);
  await press('camera-off');
  await until('the camera to be released', () => !document.querySelector('#tape-preview')?.srcObject);
  await press('camera-on');
  await until('the camera to open once more', () => !!document.querySelector('#tape-preview')?.srcObject);
  const live = await page.evaluate(() => { window.__tracks = document.querySelector('#tape-preview').srcObject.getTracks(); return window.__tracks.length; });
  assert.ok(live >= 1);
  await page.evaluate(() => { location.hash = '#rehearsal'; });
  await until('every device to be released on leaving', () => window.__tracks.every(track => track.readyState === 'ended'));

  assert.deepEqual(errors, []);
  console.log('PASS: camera off by default; countdown and recording indicator; take kept, named, renamed, replayed and deleted; left out of backups; devices released.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await rm(temp, { recursive: true, force: true });
}
