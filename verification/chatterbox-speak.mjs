// Speaks lines with the real Chatterbox worker and model files, in the free voices or in one given
// recording, and saves them as WAV files to listen to:
//   node verification/chatterbox-speak.mjs <models>/chatterbox-turbo [recording.wav]
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decodeWav, encodeWav, SAMPLE_RATE } from '../server/audio.js';
import { CHATTERBOX_WORKER, localVoices } from '../server/chatterbox/voices.js';
import { createKokoroClient } from '../server/kokoro/client.js';

const [dir, recording] = process.argv.slice(2), started = performance.now();
assert.ok(dir, 'Usage: node verification/chatterbox-speak.mjs <models>/chatterbox-turbo [recording.wav]');
const client = createKokoroClient({ workerFile: CHATTERBOX_WORKER, args: [path.resolve(dir)], timeoutMs: 180000, label: 'Chatterbox' });
const out = mkdtempSync(path.join(os.tmpdir(), 'script-glow-chatterbox-speak-'));
const free = localVoices(out);
const LINES = ['No.', 'Wait. You knew?', "I'd've told you, if you'd asked.", 'Meet me at 3:15, not a minute later.', 'Tomorrow, and tomorrow, and tomorrow, creeps in this petty pace from day to day.',
  'I kept every letter you sent me. I read them on the train, and in the rain, and once, God help me, in the middle of my own wedding. And you want to stand there, in my kitchen, with that coat still on, and tell me you never meant a single word of it?'];
const voices = recording ? [[path.basename(recording, '.wav'), { key: 'given', pcm: new Uint8Array(decodeWav(readFileSync(recording))) }]]
  : await Promise.all((await free.list()).map(async name => [name, await free.recording(name)]));
let failed = 0;
for (const [i, [name, voice]] of voices.entries()) for (const [j, text] of LINES.entries()) {
  // Every voice speaks two of the lines; one given recording speaks them all.
  if (!recording && j % 3 !== i % 3) continue;
  const began = performance.now();
  try {
    const pcm = await client.speak(voice, text);
    const seconds = pcm.length / 2 / SAMPLE_RATE, file = path.join(out, `${name}-${j}.wav`);
    writeFileSync(file, encodeWav(pcm));
    const expected = text.length / 15;
    const odd = seconds < expected * 0.4 || seconds > expected * 2.5 + 1.5;
    if (odd) failed++;
    console.log(`${odd ? 'ODD LENGTH ' : ''}${name} ${j}: ${seconds.toFixed(1)} s of audio in ${((performance.now() - began) / 1000).toFixed(1)} s`);
  } catch (error) { failed++; console.log(`${name} ${j}: FAILED ${error.message}`); }
}
void client.stop();
console.log(`${out} (${Math.round((performance.now() - started) / 1000)} s in all)`);
assert.equal(failed, 0, `${failed} lines failed or have an odd length`);
console.log('PASS: every line was spoken in full.');
