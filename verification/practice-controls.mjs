import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createApp } from '../server/app.js';
import { DEFAULT_CONNECTIONS } from '../server/connections.js';
import { encodeWav } from '../server/audio.js';

// Real UI and project API, isolated disk library, no TTS call. No production data.
const temp = await mkdtemp(path.join(os.tmpdir(), 'script-glow-practice-'));
const source = [
  'SCENE 1\n\nThe kitchen is dark and the kettle is cold.\n\nDAVID: I waited up for you tonight.\n\nELIZABETH: You did not have to wait for me.\n\nDAVID: I know that. I wanted to wait.\n',
  'SCENE 2\n\nELIZABETH: The house is quiet without anyone else in it.\n',
  'SCENE 3\n\nDAVID stands at the window and says nothing at all.\n\nELIZABETH: You can come back inside now.\n',
].join('\n');
const preferences = { source, name: 'Listen only', role: 'DAVID', cast: { DAVID: 'ActorVoice', ELIZABETH: 'Stock-Amber' }, guesses: {}, genders: {}, manualVoices: { DAVID: true, ELIZABETH: true }, sceneId: 'scene-1', gap: 0, directions: true, hide: false, follow: true, loop: false, rate: 1, mode: 'full' };
const app = createApp({ cacheDir: path.join(temp, 'cache'), projectsDir: path.join(temp, 'projects'), previewDir: path.join(temp, 'previews'), connections: DEFAULT_CONNECTIONS, serviceFetch: async url => {
  if (url.endsWith('/health')) return Buffer.from('{}');
  if (url.endsWith('/v1/voices')) return Buffer.from(JSON.stringify(['default', 'ActorVoice', 'Stock-Amber']));
  if (url.endsWith('/v1/tts')) return encodeWav(Buffer.alloc(48000, 8));
  throw new Error(`Unexpected service call ${url}`);
} });
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  const created = await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ preferences }) });
  assert.equal(created.status, 201);
  // Installed Chrome matches what the actor runs; the bundled build keeps this runnable on a machine without it.
  browser = await chromium.launch({ channel: 'chrome', headless: true }).catch(() => chromium.launch({ headless: true }));
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })).newPage();
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  // Poll from Node on a plain timer. The studio replaces whole panels on a poll of its own, so a
  // condition watched from inside the page can be missed even when the page is in the wanted state.
  const until = async (what, check, timeout = 90000) => {
    const deadline = Date.now() + timeout;
    for (;;) {
      if (await page.evaluate(check)) return;
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}: ${await page.evaluate(() => JSON.stringify({ save: document.querySelector('#project-save-status')?.textContent, job: document.querySelector('.job-error')?.textContent, notice: document.querySelector('.notice')?.textContent, button: document.querySelector('[data-action="render"]')?.textContent }))}`);
      await page.waitForTimeout(250);
    }
  };
  const saved = () => until('the project to save', () => document.querySelector('#project-save-status')?.textContent === 'Saved locally');
  const shown = () => page.locator('.dialogue > p').allInnerTexts();
  const visible = selector => page.locator(selector).first().evaluate(node => getComputedStyle(node).visibility);

  await page.goto(base); await saved();
  const total = await page.locator('.dialogue').count();
  assert.equal(total, 3);
  assert.equal((await shown()).length, 3, 'Dialogue is readable before listen only');

  await page.locator('#listen-only').check({ force: true }); await saved();
  assert.deepEqual(await shown(), [], 'Listen only leaves no dialogue text on the page');
  assert.equal(await page.locator('.hidden-line').count(), total, 'Every character is covered, not only the actor');
  assert.equal(await visible('.character-label'), 'hidden', 'Character names cannot be read ahead');
  assert.equal(await visible('.direction'), 'hidden', 'Stage directions are hidden too');
  assert.equal(await page.locator('.direction').evaluate(node => node.getBoundingClientRect().height > 0), true, 'Hidden text keeps its space so the page does not jump');
  assert.equal(await page.locator('#hide-lines').isDisabled(), true, 'Hide my lines is included in listen only');

  await page.evaluate(() => document.querySelector('.hidden-line').click());
  assert.deepEqual(await shown(), ['I waited up for you tonight.'], 'One line reveals without leaving listen only');
  assert.equal(await page.locator('.dialogue:not(.listening) .character-label').first().evaluate(node => getComputedStyle(node).visibility), 'visible');

  await page.reload(); await saved();
  assert.equal(await page.locator('#listen-only').isChecked(), true, 'Listen only survives a reload');
  assert.deepEqual(await shown(), [], 'A reload re-hides a revealed line');

  await page.locator('#listen-only').uncheck({ force: true }); await saved();
  assert.equal((await shown()).length, 3, 'Turning listen only off restores the script');

  // Scene tabs mark every scene the actor is in, including a silent appearance.
  const marked = await page.locator('.scenes .scene-tab[data-action="scene"]').evaluateAll(tabs => tabs.map(tab => tab.classList.contains('has-role')));
  assert.deepEqual(marked, [true, false, true], 'Speaking and unspoken scenes are marked; a scene without the actor is not');
  assert.match(await page.locator('.scene-tab.has-role small').first().innerText(), /· YOU/, 'The mark is readable, not colour alone');
  await page.locator('#my-role').selectOption('ELIZABETH'); await saved();
  assert.deepEqual(await page.locator('.scenes .scene-tab[data-action="scene"]').evaluateAll(tabs => tabs.map(tab => tab.classList.contains('has-role'))), [true, true, true], 'Changing the actor moves the marks');
  await page.locator('#my-role').selectOption('DAVID'); await saved();

  // Speed must not shorten the silence the actor speaks into.
  // Make audio is disabled while the studio saves, and the panel is re-rendered on a poll, so
  // wait for the button to be offered and press it exactly once. Pressing again restarts the job.
  await until('Make audio to be offered', () => {
    const button = document.querySelector('[data-action="render"]');
    if (!button || button.disabled) return false;
    if (!window.__pressedRender) { window.__pressedRender = true; button.click(); }
    return true;
  }, 30000);
  await until('the render to publish audio', () => !!document.querySelector('a[download][href$="-full.wav"]'));
  await page.evaluate(() => document.querySelector('[data-action="mode-practice"]').click());
  await page.locator('#playback-rate').selectOption('1.5');
  const duration = await page.locator('#scene-audio').evaluate(node => node.duration || 0);
  assert.ok(duration > 0, 'The mocked render produced playable audio');
  let sawTurn = false, sawOther = false;
  for (let at = 0.05; at < duration; at += 0.2) {
    const state = await page.locator('#scene-audio').evaluate((node, time) => {
      node.currentTime = time; node.dispatchEvent(new Event('timeupdate'));
      return { rate: node.playbackRate, turn: !!document.querySelector('.practice-turn'), active: !!document.querySelector('[data-line].active') };
    }, at);
    if (state.turn) { sawTurn = true; assert.equal(state.rate, 1, `The actor's own pause stays at 1x at ${at.toFixed(2)}s`); }
    else if (state.active) { sawOther = true; assert.equal(state.rate, 1.5, `A read line follows the chosen speed at ${at.toFixed(2)}s`); }
  }
  assert.ok(sawTurn && sawOther, 'The sweep covered both the actor\'s turn and a read line');
  await page.evaluate(() => document.querySelector('[data-action="mode-full"]').click());
  const fullRate = await page.locator('#scene-audio').evaluate(node => { node.currentTime = 0.05; node.dispatchEvent(new Event('timeupdate')); return node.playbackRate; });
  assert.equal(fullRate, 1.5, 'Full cast reads the actor aloud, so their line speeds up too');
  await page.locator('#scene-audio').evaluate(node => node.pause());

  assert.deepEqual(errors, []);
  console.log('PASS: listen only hides the scene and reverts; scene tabs mark the actor; practice pauses stay at 1x while read lines follow the speed.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await rm(temp, { recursive: true, force: true });
}
