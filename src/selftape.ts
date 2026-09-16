// A self-tape is the actor's own recording, played against the cast audio this app already makes.
// It never leaves the machine: the take is posted to the local project store and nowhere else.

// Casting sites ask for MP4. Chromium builds without the proprietary codecs answer false for the
// H.264 string and true for bare video/mp4, so ask for the best container first and settle down.
export const TAKE_TYPES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm',
];
export const supportedTakeTypes = (supported: (type: string) => boolean): string[] => TAKE_TYPES.filter(type => supported(type));
export const pickTakeType = (supported: (type: string) => boolean): string => supportedTakeTypes(supported)[0] ?? '';
export const takeContainer = (type: string): string => type.startsWith('video/mp4') ? 'video/mp4' : 'video/webm';
// Say so plainly when the file is a WebM: some casting sites refuse it and it needs converting.
export const takeNeedsConverting = (type: string): boolean => !!type && !type.startsWith('video/mp4');
export const takeLabel = (sceneTitle: string, existing: number): string =>
  `${sceneTitle.trim().slice(0, 60) || 'Scene'} · take ${existing + 1}`.slice(0, 100);
export const takeClock = (ms: number): string => {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

export interface Take { file: string; label: string; sceneId: string; ms: number; created: string; bytes: number }
export interface TakeRecording { blob: Blob; type: string; ms: number }

// One context for the life of the page. createMediaElementSource reroutes the element's output
// through this graph permanently, so the context is never closed and the cast is always wired
// back to the speakers as well as into the take.
let mixer: { context: AudioContext; destination: MediaStreamAudioDestinationNode } | null = null;
function castMixer(cast: HTMLAudioElement) {
  if (!mixer) {
    const context = new AudioContext();
    const source = context.createMediaElementSource(cast);
    const destination = context.createMediaStreamDestination();
    source.connect(context.destination);
    source.connect(destination);
    mixer = { context, destination };
  }
  return mixer;
}

export interface TakeRecorder {
  readonly preview: MediaStream;
  readonly type: string;
  readonly recording: boolean;
  readonly elapsed: number;
  start(maxMs: number, onLimit: () => void): void;
  stop(): Promise<TakeRecording>;
  release(): void;
}

// Asks for the camera and microphone. Nothing starts until the caller presses record, and every
// exit path releases the devices.
export async function openRecorder(cast: HTMLAudioElement): Promise<TakeRecorder> {
  const candidates = supportedTakeTypes(candidate => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(candidate));
  if (!candidates.length) throw new Error('This browser cannot record video. Chrome and Edge can.');
  // A device held by another program can leave this request pending for ever. Give up rather
  // than leave the actor looking at a button that never comes back.
  let stalled: ReturnType<typeof setTimeout> | undefined;
  const camera = await Promise.race([
    navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: { echoCancellation: true, noiseSuppression: true },
    }),
    new Promise<MediaStream>((resolve, reject) => { stalled = setTimeout(() => reject(new Error('The camera did not answer. Close anything else using it, then try again.')), 15000); }),
  ]).finally(() => clearTimeout(stalled));
  let microphone: MediaStreamAudioSourceNode | undefined;
  let recorder: MediaRecorder | undefined;
  let startedAt = 0;
  let limit: ReturnType<typeof setTimeout> | undefined;
  const chunks: Blob[] = [];
  try {
    const { context, destination } = castMixer(cast);
    void context.resume().catch(() => { /* a blocked context still records the microphone */ });
    microphone = context.createMediaStreamSource(camera);
    microphone.connect(destination);
    const mixed = new MediaStream([...camera.getVideoTracks(), ...destination.stream.getAudioTracks()]);
    // isTypeSupported can be optimistic, so keep trying until one actually builds.
    for (const candidate of candidates) {
      try { recorder = new MediaRecorder(mixed, { mimeType: candidate, videoBitsPerSecond: 4_000_000 }); break; } catch { /* try the next container */ }
    }
    if (!recorder) throw new Error('This browser could not start a recording in any supported format.');
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
  } catch (error) {
    camera.getTracks().forEach(track => track.stop());
    microphone?.disconnect();
    throw error;
  }
  const active = recorder;
  const source = microphone;
  const type = active.mimeType || candidates[0];
  return {
    preview: camera,
    type,
    get recording() { return active.state === 'recording'; },
    get elapsed() { return startedAt ? Date.now() - startedAt : 0; },
    start(maxMs, onLimit) {
      if (active.state === 'recording') return;
      chunks.length = 0;
      startedAt = Date.now();
      active.start(1000);
      limit = setTimeout(() => { onLimit(); }, maxMs);
    },
    stop() {
      clearTimeout(limit);
      const ms = startedAt ? Date.now() - startedAt : 0;
      startedAt = 0;
      if (active.state === 'inactive') return Promise.resolve({ blob: new Blob(chunks, { type: takeContainer(type) }), type, ms });
      return new Promise<TakeRecording>(resolve => {
        active.addEventListener('stop', () => resolve({ blob: new Blob(chunks, { type: takeContainer(type) }), type, ms }), { once: true });
        active.stop();
      });
    },
    release() {
      clearTimeout(limit);
      startedAt = 0;
      if (active.state !== 'inactive') active.stop();
      source.disconnect();
      camera.getTracks().forEach(track => track.stop());
    },
  };
}
