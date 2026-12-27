// Starts the packed desktop app and checks the window, the first-run screen, PDF import and
// where the data goes. Build first: npm run dist:dir
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright';

const candidates = process.platform === 'win32'
  ? ['release/win-unpacked/Script Glow.exe']
  : process.platform === 'linux'
    // Both spellings: electron-builder names the Linux binary after the package, and has named it
    // after the product before. Which one this version writes is not worth pinning the check on.
    ? ['release/linux-unpacked/script-glow', 'release/linux-unpacked/Script Glow']
    : ['release/mac-arm64/Script Glow.app/Contents/MacOS/Script Glow', 'release/mac/Script Glow.app/Contents/MacOS/Script Glow'];
const executablePath = candidates.find(file => existsSync(file));
assert.ok(executablePath, 'No packed app found. Run: npm run dist:dir');
// Built-in voices: the worker and every package it imports sit outside app.asar, sharp is the empty
// stub, the LGPL image library is absent, and the license notices sit next to the app.
const resources = process.platform === 'darwin' ? path.join(path.dirname(executablePath), '..', 'Resources') : path.join(path.dirname(executablePath), 'resources');
for (const file of ['app.asar.unpacked/server/kokoro/worker.js', 'app.asar.unpacked/server/kokoro/g2p.js', 'app.asar.unpacked/server/chatterbox/worker.js', 'app.asar.unpacked/node_modules/@huggingface/transformers/package.json', 'app.asar.unpacked/node_modules/onnxruntime-node/package.json', 'app.asar.unpacked/node_modules/number-to-words/package.json', 'app.asar.unpacked/node_modules/sharp/index.js', 'THIRD_PARTY_NOTICES.md', 'onnxruntime-1.23.2-ThirdPartyNotices.txt'])
  assert.ok(existsSync(path.join(resources, file)), `${file} is in the packed app`);
assert.equal(existsSync(path.join(resources, 'app.asar.unpacked', 'node_modules', '@img')), false, 'No sharp image library is packed');
// What the Node runtime never loads stays out (desktop/builder.cjs): the browser runtime, the web
// builds of transformers.js, and onnxruntime's binaries for other systems and processors.
const unpacked = path.join(resources, 'app.asar.unpacked', 'node_modules');
assert.equal(existsSync(path.join(unpacked, 'onnxruntime-web')), false, 'onnxruntime-web is not packed');
assert.deepEqual(readdirSync(path.join(unpacked, '@huggingface', 'transformers', 'dist')).sort(), ['transformers.node.cjs', 'transformers.node.mjs']);
const runtimes = path.join(unpacked, 'onnxruntime-node', 'bin', 'napi-v6');
assert.deepEqual(readdirSync(runtimes), [process.platform], 'Only this system\'s onnxruntime is packed');
assert.deepEqual(readdirSync(path.join(runtimes, process.platform)), [process.arch], 'Only this processor\'s onnxruntime is packed');
// And not onnxruntime's GPU providers, 343 MB the package does not carry: its install script
// downloads them on Linux x64, package.json's "allowScripts" denies it, and nothing here asks for
// anything but the CPU provider.
assert.deepEqual(readdirSync(path.join(runtimes, process.platform, process.arch)).filter(file => /providers_(cuda|tensorrt)/.test(file)), [], 'No onnxruntime GPU provider is packed');
// Windows only has these when another program installed them (desktop/builder.cjs).
if (process.platform === 'win32') for (const file of ['msvcp140.dll', 'msvcp140_1.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'])
  assert.ok(existsSync(path.join(runtimes, process.platform, process.arch, file)), `${file} is beside the voice engine`);
const home = mkdtempSync(path.join(os.tmpdir(), 'script-glow-desktop-'));
const app = await electron.launch({ executablePath, env: { ...process.env, SCRIPT_GLOW_HOME: home } });
try {
  const page = await app.firstWindow();
  await page.waitForSelector('.topbar');
  assert.match(await page.title(), /^Script Glow/);
  const base = new URL(page.url()).origin;
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/, 'The window shows the app on a loopback port');
  await page.waitForSelector('dialog.first-run[open]');
  execFileSync(process.execPath, ['verification/pdf-import.mjs'], { env: { ...process.env, APP_URL: base }, stdio: 'inherit' });
  await page.waitForFunction(() => document.querySelector('#project-save-status')?.textContent === 'Saved locally');
  assert.ok(existsSync(path.join(home, 'data', 'projects')), 'Projects are kept in the user folder');
  console.log('PASS: the packed app starts, shows the welcome, its PDF worker extracts text, it honors SCRIPT_GLOW_HOME, and the built-in voice runtime and notices are packed.');
} finally {
  await app.close();
  rmSync(home, { recursive: true, force: true });
}
