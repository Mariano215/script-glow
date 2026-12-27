// Uses an installed copy of Script Glow the way a new user does, through its own window: the welcome,
// the voice download, the speed check, a PDF, a recording of your own voice and a scene. What happened
// goes to <out>/<name>.json with pictures. Run by .github/workflows/installers.yml.
//   node verification/installers/use.mjs <installed app> <out folder> <name> [first|again]
// first: everything above, on a computer that never had the app. again: it opens and kept its settings.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const [app, out, name, mode = 'first'] = process.argv.slice(2);
const win = process.platform === 'win32', mac = process.platform === 'darwin';
const PORT = 9333, pause = ms => new Promise(resolve => setTimeout(resolve, ms));
mkdirSync(out, { recursive: true });
const report = { name, mode, system: `${process.platform} ${os.release()} ${os.arch()}`, cpu: os.cpus()[0]?.model, memoryGB: +(os.totalmem() / 2 ** 30).toFixed(1), steps: [] };
const began = Date.now();
const note = (step, value) => { report.steps.push({ at: +((Date.now() - began) / 1000).toFixed(1), step, value }); console.log(`[${name}] ${step}: ${typeof value === 'string' ? value : JSON.stringify(value)}`); };

// An ordinary user's PATH has none of the developer tools on this machine.
const env = { ...process.env };
if (win) {
  for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') delete env[key];
  env.Path = ['System32', '', 'System32\\Wbem', 'System32\\WindowsPowerShell\\v1.0'].map(part => path.join(process.env.SystemRoot, part)).join(';');
}
// The release build refuses --inspect, but its window can still be reached this way.
// NO_SOUND_CARD=1: the scene plays on a clock of its own, for a machine whose sound output stands still.
const args = [`--remote-debugging-port=${PORT}`, ...(process.env.NO_SOUND_CARD === '1' ? ['--disable-audio-output'] : [])];
const child = mac ? spawn('open', ['-n', app, '--args', ...args], { stdio: 'inherit' }) : spawn(app, args, { env, stdio: win ? 'ignore' : 'inherit', detached: true });
child.on('error', error => note('could not start', error.message));

let browser, page, failed = false;
const shot = async label => { try { await page.screenshot({ path: path.join(out, `${name}-${label}.jpg`), type: 'jpeg', quality: 50 }); } catch (error) { console.log(`no picture for ${label}: ${error.message}`); } };
const text = selector => page.evaluate(target => [...document.querySelectorAll(target)].map(element => element.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean), selector);
const until = async (what, check, limit) => { const end = Date.now() + limit; for (;;) { const value = await check(); if (value) return value; if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`); await pause(500); } };
const press = selector => page.evaluate(target => { const element = document.querySelector(target); if (!element) throw new Error(`Nothing matches ${target}`); if (element.disabled) throw new Error(`${target} is disabled`); element.click(); }, selector);
try {
  await until('the app to open', async () => { try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`); return true; } catch { return false; } }, 120000);
  page = await until('the window', () => browser.contexts().flatMap(context => context.pages()).find(item => item.url().startsWith('http://127.0.0.1')), 60000);
  page.on('pageerror', error => { failed = true; note('page error', error.message); });
  await page.waitForSelector('.topbar', { timeout: 60000 });
  note('window open', `${((Date.now() - began) / 1000).toFixed(1)} s after starting it`);
  const base = new URL(page.url()).origin, call = async route => (await fetch(base + route)).json();
  if (mode === 'again') {
    await until('the voices', async () => (await call('/api/voices')).voices?.length >= 17, 60000);
    const { firstRun, voice, casting } = await call('/api/connections');
    note('settings kept', { firstRun, voice, casting });
    assert.ok(!firstRun && voice.engine === 'chatterbox-local' && casting.preferredActorVoice, 'The second start kept the voices and the recording');
    assert.equal((await call('/api/chatterbox')).ready, true, 'The voices are not downloaded twice');
    await shot('1-second-start');
  } else {
    await page.waitForSelector('dialog.first-run[open]', { timeout: 60000 });
    note('welcome choices', await text('dialog.first-run [data-choice] strong'));
    await shot('1-welcome');
    execFileSync(process.execPath, [fileURLToPath(new URL('../pdf-import.mjs', import.meta.url))], { env: { ...process.env, APP_URL: base }, stdio: ['ignore', 'ignore', 'inherit'] });
    note('PDF import', 'works');
    let started = Date.now();
    await press('dialog.first-run [data-choice="local"]');
    const files = await until('the download', async () => { const state = await call('/api/chatterbox'); return (state.ready || state.status === 'error') && state; }, 20 * 60000);
    if (!files.ready) throw new Error(`The voice download failed: ${files.error}`);
    note('voice download', `${Math.round((Date.now() - started) / 1000)} s`);
    // Ends with a time, or with the reason why the voices do not work here.
    const speed = await until('the speed check', async () => (await call('/api/chatterbox')).speed ?? ((await text('.notice.error')).join(' ') || null), 7 * 60000);
    note('speed check', speed);
    await shot('2-voices-ready');
    if (typeof speed !== 'number') throw new Error(`The voices do not work: ${speed}`);
    // Your own voice, from an .m4a file, which is what phones and Windows Sound Recorder save.
    await page.evaluate(() => { location.hash = '#settings'; });
    await page.waitForSelector('#voice-file', { state: 'attached', timeout: 30000 });
    await page.setInputFiles('#voice-file', fileURLToPath(new URL('./recording.m4a', import.meta.url)));
    await page.waitForSelector('[data-action="voice-save"]:not([disabled])', { timeout: 30000 });
    await press('[data-action="voice-save"]');
    await until('the recording to be saved', async () => (await text('#set-mine .callout')).some(line => /Saved as/.test(line)), 60000);
    note('own voice', 'saved');
    await shot('3-own-voice');
    // The sample scene, with the button a new user presses.
    await page.evaluate(() => { location.hash = '#rehearsal'; });
    await page.waitForSelector('[data-action="render"]:not([disabled])', { timeout: 60000 });
    started = Date.now();
    await press('[data-action="render"]');
    const end = await until('the audio', async () => { const error = await text('.job-error'); return error.length ? error.join(' ') : (await text('.job-complete')).length ? 'made' : null; }, 25 * 60000);
    note('scene audio', `${end}, ${Math.round((Date.now() - started) / 1000)} s`);
    await shot('4-scene');
    if (end !== 'made') throw new Error(`The scene was not made: ${end}`);
    await press('[data-action="play"]');
    await until('the scene to play', async () => /0:0[1-9]/.test((await text('#current-time'))[0] ?? ''), 30000);
    note('playback', 'the scene plays');
    await shot('5-playing');
  }
} catch (error) {
  failed = true; note('stopped', error.message);
  if (page) { await shot('stopped'); note('on screen', await text('dialog, .notice, .job-error').catch(() => [])); }
}
report.ok = !failed; note('outcome', failed ? 'FAILED' : 'PASSED');
writeFileSync(path.join(out, `${name}.json`), JSON.stringify(report, null, 1));
// Close the way a user does, then make sure this copy is gone.
try { const session = await Promise.race([browser.newBrowserCDPSession(), pause(3000)]); await Promise.race([session.send('Browser.close'), pause(3000)]); } catch { /* already gone */ }
await pause(4000);
try { if (win) execFileSync('taskkill', ['/F', '/T', '/IM', 'Script Glow.exe'], { stdio: 'ignore' }); else execFileSync('pkill', ['-f', mac ? 'Script Glow.app/Contents' : 'script-glow.*--remote-debugging-port'], { stdio: 'ignore' }); } catch { /* it closed by itself */ }
process.exit(failed ? 1 : 0);
