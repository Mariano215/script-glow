import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
const pause = ms => new Promise(r => setTimeout(r, ms));
const clip = process.argv[2];
spawn('open', ['-n', '/Applications/Script Glow.app', '--args', '--remote-debugging-port=9333', ...process.argv.slice(3)], { stdio: 'inherit' });
let b; for (let i = 0; i < 60 && !b; i++) { await pause(1000); b = await chromium.connectOverCDP('http://127.0.0.1:9333').catch(() => null); }
await pause(4000);
const page = b.contexts()[0].pages().find(p => p.url().startsWith('http://127.0.0.1'));
const test = (muted) => page.evaluate(async ([clip, muted]) => { const a = new Audio(clip); a.muted = muted; let play = 'pending'; a.play().then(() => play = 'started', e => play = String(e)); await new Promise(r => setTimeout(r, 4000)); return { muted, play, time: a.currentTime, duration: a.duration, paused: a.paused, ready: a.readyState, error: a.error?.message ?? null }; }, [clip, muted]);
const outputs = await page.evaluate(async () => (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput').length);
console.log('PROBE app', JSON.stringify({ outputs, sound: await test(false), muted: await test(true) }));
const base = new URL(page.url()).origin; const c = await chromium.launch({ channel: 'chrome', headless: false, args: ['--autoplay-policy=no-user-gesture-required', ...process.argv.slice(3)] }).catch(e => { console.log('no chrome', e.message.slice(0, 80)); });
if (c) { const p = await c.newPage(); await p.goto(base + clip); const r = await p.evaluate(async () => { const a = document.querySelector('video,audio'); a.play().catch(() => {}); await new Promise(r => setTimeout(r, 4000)); return { time: a.currentTime, paused: a.paused }; }); console.log('PROBE chrome', JSON.stringify(r)); await c.close(); }
await b.close().catch(() => {}); spawn('pkill', ['-f', 'Script Glow.app/Contents']); await pause(3000); process.exit(0);
