// The voices Chatterbox can copy on this computer: 16 free recordings that ship with the app, and
// the ones the actor recorded, which stay in data/voices.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readFile, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeWav } from '../audio.js';
import { writeWhole } from '../connections.js';

export const CHATTERBOX_MANIFEST = JSON.parse(readFileSync(new URL('./manifest.json', import.meta.url), 'utf8'));
// The worker and every package it imports are unpacked from app.asar (desktop/builder.cjs).
export const CHATTERBOX_WORKER = fileURLToPath(new URL('./worker.js', import.meta.url)).replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
const STOCK = fileURLToPath(new URL('./voices/', import.meta.url));
const NAME = /^([A-Za-z0-9_-]{1,100})\.wav$/;
const names = async dir => (await readdir(dir).catch(error => { if (error.code === 'ENOENT') return []; throw error; })).map(file => NAME.exec(file)?.[1]).filter(Boolean).sort();
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

// The names match the ones a Chatterbox server uses, so a cast chosen on one works on the other.
export function localVoices(ownDir) {
  return {
    async list() { const stock = await names(STOCK); return [...stock, ...(await names(ownDir)).filter(name => !stock.some(taken => same(taken, name)))]; },
    // The recording, and a key that changes with it, so a new recording never reuses old audio.
    async recording(name) {
      const stock = (await names(STOCK)).includes(name);
      const pcm = decodeWav(await readFile(path.join(stock ? STOCK : ownDir, `${name}.wav`)));
      return { key: createHash('sha256').update(pcm).digest('hex'), pcm: new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.length) };
    },
    async save(name, wav) {
      // Where file names ignore case, writing myvoice over MyVoice would keep the old spelling.
      for (const old of await names(ownDir)) if (old !== name && same(old, name)) await unlink(path.join(ownDir, `${old}.wav`));
      await writeWhole(path.join(ownDir, `${name}.wav`), wav, 0o600);
    },
  };
}
