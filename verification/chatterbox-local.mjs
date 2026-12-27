// Browser check for Chatterbox on this computer: the welcome's first choice, the download, the speed
// check, your own voice, a scene read by the cast, a slow computer's offer, Remove, and Try again
// after a failed download. The model files and the worker are fakes, so it needs no internet.
//   node verification/chatterbox-local.mjs
// With a folder of real model files the real worker speaks instead:
//   node verification/chatterbox-local.mjs <models>/chatterbox-turbo
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.js';
import { CHATTERBOX_MANIFEST } from '../server/chatterbox/voices.js';
import { DEFAULT_CONNECTIONS } from '../server/connections.js';
import { launch, until } from './lib.mjs';

const real = process.argv[2] && path.resolve(process.argv[2]);
const temp = await mkdtemp(path.join(os.tmpdir(), 'script-glow-chatterbox-local-'));
const file = path.join(temp, 'connections.json'), shots = process.env.SHOTS;
const fakes = { 'config.json': Buffer.from('{}'), 'onnx/model_q4.onnx': Buffer.alloc(3_000_000, 7) };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = real ? CHATTERBOX_MANIFEST : { version: 1, base: 'https://example.invalid/model', folders: true, files: Object.entries(fakes).map(([name, bytes]) => ({ path: name, size: bytes.length, sha256: sha(bytes) })) };
let offline = false;
// Each file arrives in pieces with pauses, so there is progress to show.
const modelFetch = async url => {
  if (offline) throw new TypeError('fetch failed');
  const name = url.slice(manifest.base.length + 1), bytes = real ? await readFile(path.join(real, name)) : fakes[name];
  if (!bytes) return new Response('missing', { status: 404 });
  const step = Math.ceil(bytes.length / 12);
  return new Response(new ReadableStream({ async start(controller) {
    for (let at = 0; at < bytes.length; at += step) { controller.enqueue(bytes.subarray(at, at + step)); await new Promise(resolve => setTimeout(resolve, 150)); }
    controller.close();
  } }));
};
const options = home => ({ cacheDir: path.join(home, 'cache'), projectsDir: path.join(home, 'projects'), previewDir: path.join(home, 'previews'), connectionsFile: path.join(home, 'connections.json'), secretsFile: path.join(home, 'secrets.json'), connections: DEFAULT_CONNECTIONS, firstRunScreen: true, memoryNow: () => ({ total: 16 * 1024 ** 3, available: 12 * 1024 ** 3 }),
  serviceFetch: async url => { throw new Error(`nothing is listening on ${url}`); }, chatterboxDir: path.join(home, 'models', 'chatterbox-turbo'),
  chatterbox: { manifest, fetch: modelFetch, ...(real ? {} : { workerFile: fileURLToPath(new URL('../tests/fixtures/fake-kokoro-worker.js', import.meta.url)) }) } });
const app = createApp(options(temp));
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await launch();
const long = real ? 120000 : 15000;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.accept());
  const shot = async name => { if (shots) { await mkdir(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${name}.png`) }); } };
  const see = (text, timeout = 15000) => page.locator('.notice', { hasText: text }).first().waitFor({ timeout });

  await page.goto(`${base}/#rehearsal`);
  await until(page, 'the welcome', () => !!document.querySelector('dialog.first-run[open]'));
  assert.equal(await page.locator('dialog.first-run [data-choice]').first().getAttribute('data-choice'), 'local', 'Chatterbox on this computer comes first');
  assert.match(await page.locator('[data-choice="local"]').innerText(), /Recommended[\s\S]*Can copy your own voice\. Downloads about \d+ MB once/);
  await shot('1-welcome');

  // A computer with too little memory, in its own app: the welcome says so and no longer recommends these
  // voices, and every download button carries the same warning.
  let smallTotal = 3.8;
  const smallHome = path.join(temp, 'small'), smallApp = createApp({ ...options(smallHome), memoryNow: () => ({ total: smallTotal * 1024 ** 3, available: 1024 ** 3 }) }).listen(0, '127.0.0.1');
  await new Promise(resolve => smallApp.once('listening', resolve));
  await page.goto(`http://127.0.0.1:${smallApp.address().port}/#rehearsal`);
  await until(page, 'the welcome on a small computer', () => !!document.querySelector('dialog.first-run[open]'));
  assert.match(await page.locator('[data-choice="local"]').innerText(), /This computer has 3\.8 GB of memory\. These voices use up to 2\.5 GB/);
  assert.doesNotMatch(await page.locator('[data-choice="local"]').innerText(), /Recommended/);
  assert.match(await page.locator('[data-choice="hosted"]').innerText(), /Better for this computer/);
  await shot('1b-welcome-low-memory');
  offline = true;
  await page.click('[data-choice="local"]');
  await see('internet connection');
  offline = false;
  // As on the next day: nothing downloaded and no error to show.
  await fetch(`http://127.0.0.1:${smallApp.address().port}/api/chatterbox`, { method: 'DELETE' });
  await page.reload();
  await see('This computer has 3.8 GB of memory');
  await shot('1c-low-memory');
  await page.click('.notice [data-action="chatter-other"]');
  await page.waitForSelector('#service-engine-chatterbox-local:checked');
  assert.match(await page.locator('#set-voices .kokoro-panel').innerText(), /3\.8 GB of memory[\s\S]*works better here\. You can still try/);
  await shot('1d-low-memory-settings');
  // More memory, but other programs use it: only the advice to close them.
  smallTotal = 7.6;
  await page.reload();
  await until(page, 'the advice', () => document.querySelector('#set-voices .kokoro-panel')?.textContent.includes('Only 1 GB of memory is free right now'));
  assert.doesNotMatch(await page.locator('#set-voices .kokoro-panel').innerText(), /works better here/);
  await page.goto(`${base}/#rehearsal`);
  await until(page, 'the welcome again', () => !!document.querySelector('dialog.first-run[open]'));
  smallApp.close();

  // One click: the engine is saved, the files arrive, and the speed is told on the same screen.
  await page.click('[data-choice="local"]');
  await see('Downloading the voices');
  await shot('2-downloading');
  assert.equal(JSON.parse(await readFile(file, 'utf8')).voice.engine, 'chatterbox-local');
  await see('One minute of speech takes this computer about', long);
  await shot('3-ready');
  console.log(await page.locator('.notice', { hasText: 'The voices are ready' }).innerText());
  await page.click('[data-action="chatter-note-close"]');
  assert.equal(await page.locator('.notice', { hasText: 'The voices are ready' }).count(), 0, 'Got it closes the note');

  // Your own voice, from a file. It stays on this computer and is cast for your role.
  await page.goto(`${base}/#settings`);
  await page.waitForSelector('#service-engine-chatterbox-local:checked');
  await shot('4-settings');
  await page.setInputFiles('#voice-file', fileURLToPath(new URL('../server/chatterbox/voices/VoiceZero-Ruth.wav', import.meta.url)));
  await page.locator('[data-action="voice-save"]').waitFor();
  assert.match(await page.locator('.voice-recorder').innerText(), /saves the recording on this computer as MyVoice\. It is never sent anywhere/);
  await page.click('[data-action="voice-save"]');
  await until(page, 'the voice saved', () => document.querySelector('.voice-recorder')?.textContent.includes('Saved as MyVoice'));
  assert.deepEqual(await readdir(path.join(temp, 'voices')), ['MyVoice.wav']);
  await page.goto(`${base}/#cast`);
  await until(page, 'your voice in the cast', () => [...document.querySelectorAll('select[data-cast]')].some(select => select.value === 'MyVoice'));
  assert.ok(await page.locator('select[data-cast]').first().locator('option').count() >= 17, '16 free voices and yours');

  // A scene, read by the cast.
  await page.goto(`${base}/#rehearsal`);
  await page.click('.render-button');
  await until(page, 'both tracks', () => document.querySelector('.job-complete')?.textContent.includes('Both tracks ready'), long * 2);
  await shot('5-scene-made');

  // A slow computer is offered the whole scene before rehearsing. A scene that has audio is not.
  await page.route('**/api/chatterbox', async route => { const answer = await route.fetch(); await route.fulfill({ response: answer, json: { ...await answer.json(), speed: null } }); });
  await page.route('**/api/chatterbox/speed', async route => { const state = await (await fetch(`${base}/api/chatterbox`)).json(); await route.fulfill({ json: { ...state, speed: 4 } }); });
  await page.reload();
  await see('That is slower than speech, so make the audio before you rehearse');
  await page.locator('.scene-tab').nth(2).click();
  await see('This scene takes about');
  const offer = page.locator('.notice [data-action="chatter-make"]');
  assert.equal(await offer.innerText(), 'Make this scene’s audio now');
  await shot('6-slow-computer');
  await offer.click();
  await until(page, 'the scene made from the offer', () => document.querySelector('.job-complete')?.textContent.includes('Both tracks ready'), long * 2);
  await page.unroute('**/api/chatterbox'); await page.unroute('**/api/chatterbox/speed');

  // Phone width: the page does not scroll sideways.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`${base}/#settings`); await page.reload();
  await page.waitForSelector('#service-engine-chatterbox-local:checked');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'No sideways scroll at 390 px');
  await shot('7-settings-phone');
  await page.setViewportSize({ width: 1280, height: 900 });

  // Remove, then a download without internet, then Try again.
  await page.click('[data-action="chatter-remove"]');
  await page.locator('[data-action="chatter-download"]').first().waitFor();
  assert.equal(await stat(path.join(temp, 'models', 'chatterbox-turbo')).catch(() => null), null, 'The files are gone');
  assert.deepEqual(await readdir(path.join(temp, 'voices')), ['MyVoice.wav'], 'Your recording stays');
  offline = true;
  await page.click('#set-voices [data-action="chatter-download"]');
  await until(page, 'the reason', () => document.querySelector('#set-voices [role="alert"]')?.textContent.includes('internet connection'));
  await shot('8-no-internet');
  offline = false;
  await page.click('#set-voices [data-action="chatter-download"]');
  await until(page, 'Ready again', () => document.querySelector('label.engine-card:has(#service-engine-chatterbox-local)')?.textContent.includes('Ready'), long);
  await until(page, 'the speed on the card', () => document.querySelector('#set-voices')?.textContent.includes('One minute of speech'), long);

  // The voices cannot start, as on a Windows computer without the Visual C++ files. The reason is on
  // screen at once, and again when audio is asked for, also in a small laptop window.
  if (!real) {
    await page.click('[data-action="chatter-remove"]');
    await page.locator('[data-action="chatter-download"]').first().waitFor();
    await mkdir(path.join(temp, 'models', 'chatterbox-turbo'), { recursive: true });
    await writeFile(path.join(temp, 'models', 'chatterbox-turbo', 'cannot-start'), '');
    await page.click('#set-voices [data-action="chatter-download"]');
    await until(page, 'the reason in Settings', () => document.querySelector('#set-voices [role="alert"]')?.textContent.includes('Chatterbox could not start on this computer'), long);
    await shot('9-cannot-start-settings');
    await page.setViewportSize({ width: 1024, height: 655 });
    await page.goto(`${base}/#rehearsal`);
    await see('Chatterbox could not start on this computer');
    await shot('10-cannot-start');
    await page.locator('#script-source, [data-action="edit"]').first().click();
    await page.fill('#script-source', 'SCENE 1\n\nELENA: A line nobody has read yet.\n\nMARCUS: Nor this one.\n');
    await page.locator('.editor-dialog button[value="save"], .editor-dialog [data-action="save-script"], .editor-dialog .button.primary').first().click();
    await until(page, 'Make audio', () => document.querySelector('.render-button')?.disabled === false);
    await page.evaluate(() => scrollTo(0, 0));
    await page.click('[data-action="play"]');
    await until(page, 'the reason for the failed audio, in view', () => { const box = document.querySelector('.job-error')?.getBoundingClientRect(); return !!box && box.top >= 0 && box.bottom <= document.querySelector('.player').getBoundingClientRect().top; }, long);
    assert.match(await page.locator('#player-status').innerText(), /could not be made/);
    await shot('11-audio-failed');
  }
  assert.deepEqual(errors, [], 'No errors in the page');
  console.log(`PASS: Chatterbox on this computer works from the welcome to a finished scene (${real ? 'real model' : 'fake model'}).`);
} finally {
  await browser.close();
  server.close();
  await rm(temp, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(0);
