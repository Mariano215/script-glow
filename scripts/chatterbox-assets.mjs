// Writes what the built-in Chatterbox needs in the repository. Run it by hand when the model or the
// free voices change, then commit the result:
//   node scripts/chatterbox-assets.mjs manifest <folder with the model files>
//   node scripts/chatterbox-assets.mjs voices [ffmpeg]
// manifest: server/chatterbox/manifest.json, the size and SHA-256 of each model file.
// voices: server/chatterbox/voices/*.wav, the 16 CC0 reference recordings listed in stock-voices.json
// and expanded-voices.json, each checked against its pinned SHA-256 and saved as 24 kHz mono.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeWav, encodeWav } from '../server/audio.js';
import { hashFile } from '../server/kokoro/assets.js';

const REPO = 'ResembleAI/chatterbox-turbo-ONNX', REVISION = 'd21799bd0354adb85e348b8a0442a8405110a2cf';
const here = file => fileURLToPath(new URL(file, import.meta.url));
const [task, given] = process.argv.slice(2);

if (task === 'manifest' && given) {
  const found = (await readdir(given, { recursive: true })).map(file => file.split(path.sep).join('/'))
    .filter(file => /^([a-z_]+\.json|onnx\/[a-z_]+_q4\.onnx(_data)?)$/.test(file)).sort();
  const files = [];
  for (const file of found) files.push({ path: file, size: (await stat(path.join(given, file))).size, sha256: await hashFile(path.join(given, file)) });
  const manifest = { version: 1, base: `https://huggingface.co/${REPO}/resolve/${REVISION}`, folders: true, source: { repo: REPO, revision: REVISION, license: 'MIT' }, files };
  await writeFile(here('../server/chatterbox/manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`${files.length} files, ${Math.round(files.reduce((sum, file) => sum + file.size, 0) / 1e6)} MB`);
} else if (task === 'voices') {
  const stock = JSON.parse(await readFile(here('./stock-voices.json'), 'utf8')), more = JSON.parse(await readFile(here('./expanded-voices.json'), 'utf8'));
  const list = [...stock.voices.map(voice => ({ id: voice.id, sha256: voice.sha256, url: `https://raw.githubusercontent.com/n33kos/kokoro-voices/${stock.revision}/samples/${voice.sample}.wav` })),
    ...more.voices.map(voice => ({ id: voice.id, sha256: voice.sourceSha256, url: voice.url }))];
  await mkdir(here('../server/chatterbox/voices/'), { recursive: true });
  for (const { id, sha256, url } of list) {
    const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`${id}: HTTP ${response.status}`);
    let bytes = Buffer.from(await response.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error(`${id}: checksum mismatch`);
    if (url.endsWith('.flac')) {
      const converted = spawnSync(given ?? 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-f', 's16le', '-ar', '24000', '-ac', '1', 'pipe:1'], { input: bytes, maxBuffer: 20 * 1024 * 1024 });
      if (converted.error || converted.status !== 0) throw new Error(`${id}: FFmpeg failed: ${converted.error?.message ?? converted.stderr}`);
      bytes = encodeWav(converted.stdout);
    }
    const pcm = decodeWav(bytes);
    await writeFile(here(`../server/chatterbox/voices/${id}.wav`), encodeWav(pcm));
    console.log(`${id}: ${(pcm.length / 48000).toFixed(1)} s`);
  }
} else throw new Error('Usage: node scripts/chatterbox-assets.mjs manifest <model folder> | voices [ffmpeg]');
