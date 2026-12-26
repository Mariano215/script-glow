// Runs Chatterbox Turbo for server/kokoro/client.js, one line at a time, in order. The files come
// from the folder in argv[2] (downloaded by server/kokoro/assets.js); nothing is fetched from the
// network. Each request carries the recording to copy: { id, voice: { key, pcm }, text }, where pcm
// is 16-bit mono at 24 kHz and key names that exact recording.
import path from 'node:path';
import { AutoTokenizer, ChatterboxModel, Tensor, env } from '@huggingface/transformers';
import { floatToPcm } from '../kokoro/pcm.js';

const dir = process.argv[2] ?? '.';
env.allowRemoteModels = false;
env.localModelPath = `${path.dirname(dir)}${path.sep}`;
// Chatterbox Turbo's own settings. Always taking the likeliest sound (do_sample: false) is not an
// option: in tests, most lines over 200 characters then repeated themselves and never ended.
const SETTINGS = { do_sample: true, temperature: 0.8, top_k: 1000, top_p: 0.95, repetition_penalty: 1.2 };
// 25 steps make one second of speech, and speech uses up to 2 steps for each character. A line that
// needs far more than that is not ending by itself.
const stepLimit = text => 60 + Math.ceil(text.length * 3.3);
let loading = null;
const voices = new Map();
function load() {
  const name = path.basename(dir);
  loading ??= Promise.all([ChatterboxModel.from_pretrained(name, { dtype: 'q4', device: 'cpu' }), AutoTokenizer.from_pretrained(name)])
    .catch(error => { loading = null; throw error; });
  return loading;
}
// The model reads a recording once and keeps what it needs to copy that voice.
async function encoded(model, { key, pcm }) {
  if (!voices.has(key)) {
    const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength), samples = new Float32Array(pcm.byteLength / 2);
    for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
    voices.set(key, await model.encode_speech(new Tensor('float32', samples, [1, samples.length])));
  }
  return voices.get(key);
}
async function speak(voice, text) {
  const [model, tokenizer] = await load();
  const reference = await encoded(model, voice);
  const limit = stepLimit(text);
  // Each try comes out a little different, so one that does not end is worth a second.
  for (let left = 2; left > 0; left--) {
    let steps = 0;
    const streamer = { put() { steps++; }, end() {} };
    const audio = await model.generate({ ...tokenizer(text), ...reference, ...SETTINGS, max_new_tokens: limit, streamer });
    // Never pass on speech that was cut off. The first call to put() is the text itself.
    if (steps > limit) continue;
    // Throws on NaN or silence.
    const pcm = floatToPcm(audio.data);
    return new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.length);
  }
  throw new Error('it did not come to an end. Split it into shorter sentences, or reword it.');
}

// The desktop app starts this file as an Electron utility process (messages on process.parentPort);
// plain Node forks it with child_process.
const port = process.parentPort;
const reply = message => port ? port.postMessage(message) : process.send(message);
let queue = Promise.resolve();
function receive({ id, voice, text }) {
  queue = queue.then(async () => {
    try { reply({ id, pcm: await speak(voice, text) }); }
    catch (error) { reply({ id, error: `Chatterbox could not read this line: ${error.message}` }); }
  });
}
if (port) { port.on('message', event => receive(event.data)); reply({ ready: true }); }
else if (process.send) {
  process.on('message', receive);
  // Under plain Node the worker goes when the server does.
  process.on('disconnect', () => process.exit(0));
  reply({ ready: true });
}
