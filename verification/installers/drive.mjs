// TEMPORARY, for the branch test/real-installers only. Uses an installed copy of Script Glow the way
// a new user does, through its own window, and writes what happened to <out>/<name>.json plus pictures.
// node drive.mjs <installed app> <out folder> <name> [look|full|again]
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const [exe, out, name, mode = 'full'] = process.argv.slice(2);
const win = process.platform === 'win32', mac = process.platform === 'darwin';
const PORT = 9333, pause = ms => new Promise(resolve => setTimeout(resolve, ms));
mkdirSync(out, { recursive: true });
const report = { name, mode, system: `${process.platform} ${os.release()} ${os.arch()}`, cpus: os.cpus().length, cpu: os.cpus()[0]?.model, memoryGB: +(os.totalmem() / 2 ** 30).toFixed(1), steps: [] };
const began = Date.now();
const note = (step, value) => { report.steps.push({ at: +((Date.now() - began) / 1000).toFixed(1), step, value }); console.log(`RESULT [${name}] ${step}: ${typeof value === 'string' ? value : JSON.stringify(value)}`); };

// An ordinary user's PATH has none of the developer tools on this machine.
const env = { ...process.env };
if (win) { for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') delete env[key]; env.Path = ['System32', '', 'System32\\Wbem', 'System32\\WindowsPowerShell\\v1.0'].map(part => path.join(process.env.SystemRoot, part)).join(';'); }
const args = [`--remote-debugging-port=${PORT}`];
const child = mac ? spawn('open', ['-n', exe, ...(process.env.SCRIPT_GLOW_HOME ? ['--env', `SCRIPT_GLOW_HOME=${process.env.SCRIPT_GLOW_HOME}`] : []), '--args', ...args], { stdio: 'inherit' })
  : spawn(exe, process.platform === 'linux' ? [...args, '--no-sandbox'] : args, { env, stdio: 'ignore', detached: true });
child.on('error', error => note('could not start', error.message));

let peak = 0, sampling = false;
const sample = () => {
  if (sampling) return; sampling = true;
  try {
    const mb = win ? +execFileSync('powershell', ['-NoProfile', '-Command', "[math]::Round(((Get-Process 'Script Glow' -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum)/1MB)"]).toString()
      : Math.round(execFileSync('ps', ['-axo', 'rss=,command=']).toString().split('\n').filter(line => /Script Glow|script-glow/.test(line) && !/drive\.mjs/.test(line)).reduce((sum, line) => sum + parseInt(line, 10), 0) / 1024);
    if (mb > peak) peak = mb;
  } catch { /* the app is starting or gone */ } finally { sampling = false; }
};
const sampler = setInterval(sample, 4000);

let browser, page, failed = false;
const shot = async label => { try { await page.screenshot({ path: path.join(out, `${name}-${label}.jpg`), type: 'jpeg', quality: 45 }); } catch (error) { console.log(`no picture for ${label}: ${error.message}`); } };
const text = selector => page.evaluate(target => [...document.querySelectorAll(target)].map(element => element.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean), selector);
const until = async (what, check, limit) => { const end = Date.now() + limit; for (;;) { const value = await check(); if (value) return value; if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`); await pause(500); } };
const press = selector => page.evaluate(target => { const element = document.querySelector(target); if (!element) throw new Error(`Nothing matches ${target}`); if (element.disabled) throw new Error(`${target} is disabled`); element.click(); }, selector);
try {
  await until('the app to open', async () => { try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`); return true; } catch { return false; } }, 120000);
  page = await until('the window', () => browser.contexts().flatMap(context => context.pages()).find(item => item.url().startsWith('http://127.0.0.1')), 60000);
  page.on('pageerror', error => note('page error', error.message));
  await page.waitForSelector('.topbar', { timeout: 60000 });
  note('window open', `${((Date.now() - began) / 1000).toFixed(1)} s after starting it`);
  const base = new URL(page.url()).origin, call = async route => (await fetch(base + route)).json();
  await pause(3000);
  const choices = await text('dialog.first-run [data-choice] strong');
  note('welcome choices', choices);
  await shot('1-first-screen');
  if (mode === 'look') { note('notices', await text('.notice')); }
  if (mode === 'again') {
    const { firstRun, voice, casting } = await call('/api/connections');
    note('settings kept', { firstRun, voice, mine: casting?.preferredActorVoice, voices: (await call('/api/voices')).voices?.length });
  }
  if (mode === 'full') {
    try { execFileSync(process.execPath, [fileURLToPath(new URL('../pdf-import.mjs', import.meta.url))], { env: { ...process.env, APP_URL: base } }); note('PDF import', 'works'); } catch (error) { failed = true; note('PDF import', `FAILED ${error.stderr}`); }
    if (choices.length) {
      const started = Date.now();
      await press('dialog.first-run [data-choice="local"]');
      await pause(3000); await shot('2-downloading');
      const files = await until('the download', async () => { const state = await call('/api/chatterbox'); return (state.ready || state.status === 'error') && state; }, 20 * 60000);
      note('download', { ready: files.ready, error: files.error, seconds: Math.round((Date.now() - started) / 1000) });
      if (!files.ready) throw new Error(`download: ${files.error}`);
      await pause(2000);
    }
    await until('the speed check to end', async () => !(await text('.notice')).some(line => /Checking how fast/.test(line)), 7 * 60000);
    const { speed } = await call('/api/chatterbox');
    note('speed check', { speed, notices: await text('.notice') });
    if (speed === null) failed = true;
    await shot('3-voices-ready');
    // Your own voice, from an .m4a file, which is what phones and Windows Sound Recorder save.
    await page.evaluate(() => { location.hash = '#settings'; });
    await page.waitForSelector('#voice-file', { state: 'attached', timeout: 30000 });
    await page.setInputFiles('#voice-file', fileURLToPath(new URL('./recording.m4a', import.meta.url)));
    await until('the recording to be read', async () => (await text('.voice-recorder .callout')).length, 30000);
    note('recording file', await text('.voice-recorder .callout'));
    if (await page.$('[data-action="voice-save"]')) {
      await press('[data-action="voice-save"]');
      await until('the recording to be saved', async () => (await text('#set-mine .callout')).some(line => /Saved as|could not|failed/i.test(line)), 60000).catch(error => note('recording save', error.message));
      note('recording save', await text('#set-mine .callout'));
    } else failed = true;
    await shot('4-own-voice');
    // The sample scene, with the button a new user presses.
    await page.evaluate(() => { location.hash = '#rehearsal'; });
    await page.waitForSelector('[data-action="render"]', { timeout: 30000 });
    await until('Make audio to be ready', () => page.evaluate(() => !document.querySelector('[data-action="render"]').disabled), 60000);
    const lines = await page.evaluate(() => document.querySelector('#player-status')?.textContent);
    const started = Date.now();
    await press('[data-action="render"]');
    await pause(4000); await shot('5-making-audio');
    const end = await until('the audio', async () => { const error = await text('.job-error'); const label = (await text('[data-action="render"]'))[0]; return error.length ? { error } : /again/.test(label) ? { made: true } : null; }, 25 * 60000);
    note('make audio', { ...end, before: lines, seconds: Math.round((Date.now() - started) / 1000) });
    await shot('6-scene');
    if (end.error) failed = true;
    else {
      await press('[data-action="play"]'); await pause(5000);
      note('player', await text('.player')); await shot('7-playing');
    }
  }
} catch (error) { failed = true; note('stopped', error.message); if (page) { await shot('stopped'); note('on screen', await text('dialog, .notice, .job-error').catch(() => [])); } }
clearInterval(sampler); sample();
note('peak memory, MB', peak);
report.ok = !failed; note('outcome', failed ? 'FAILED' : 'PASSED');
writeFileSync(path.join(out, `${name}.json`), JSON.stringify(report, null, 1));
// Close the way a user does, then make sure this copy, and only this app, is gone.
try { const session = await Promise.race([browser.newBrowserCDPSession(), pause(3000)]); await Promise.race([session.send('Browser.close'), pause(3000)]); } catch { /* already gone */ }
await pause(4000);
try { if (win) execFileSync('taskkill', ['/F', '/T', '/IM', 'Script Glow.exe'], { stdio: 'ignore' }); else execFileSync('pkill', ['-f', mac ? 'Script Glow.app/Contents' : '^[^ ]*linux-unpacked/script-glow'], { stdio: 'ignore' }); note('closing', 'some of its processes stayed and had to be stopped'); } catch { note('closing', 'closed cleanly'); }
await pause(2000);
process.exit(failed && process.env.EXPECT_FAILURE !== '1' ? 1 : 0);
