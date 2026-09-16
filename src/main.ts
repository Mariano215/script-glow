// Local project boundary: imported text and backups are untrusted; escape UI text,
// use server-issued UUID paths, retain recovery drafts, and never overwrite a
// newer preference revision. Completed audio is published by the local API only.
import './style.css';
import './screenplay.css';
import './casting.css';
import './projects.css';
import './studio.css';
import { highlightDefaults, readHighlights, highlightedCharacter, lineHidden, safeColor, type HighlightPreferences } from './highlights';
import { parseScript, sceneIncludes, spokenLines, SAMPLE, type Scene } from './parser';
import { buildEnd, buildNext, buildTargets, cueAt, cueRate, firstLetters, loopRange, shouldWait, stepCue, type Cue } from './playback';
import { openRecorder, takeClock, takeContainer, takeLabel, takeNeedsConverting, type Take, type TakeRecorder } from './selftape';
import { inferCharacters, assignCast, resolvedGender, voiceGenders, voiceOwners, validGuesses, withNameGuesses, type NameGuesses, type GenderChoice } from './casting';
import { voiceCatalog } from './voice-catalog';
import { openHelp } from './help';

interface RenderResult { fullUrl: string; practiceUrl: string; duration: number; cues: Cue[] }
interface Job { id: string; status: 'queued' | 'running' | 'complete' | 'error'; completed: number; total: number; error?: string; result?: RenderResult }
interface Preferences extends HighlightPreferences { source: string; name: string; role: string; cast: Record<string, string>; guesses: NameGuesses; genders: Record<string, GenderChoice>; manualVoices: Record<string, boolean>; sceneId: string; gap: number; directions: boolean; hide: boolean; listen: boolean; hint: boolean; wait: boolean; build: boolean; buildRepeats: number; loopA: string; loopB: string; tapeOverlay: boolean; tapeX: number; tapeY: number; follow: boolean; loop: boolean; rate: number; mode: 'full' | 'practice' }
const defaults: Preferences = { ...highlightDefaults, source: SAMPLE, name: 'The Last Light', role: 'MARCUS', cast: {}, guesses: {}, genders: {}, manualVoices: {}, sceneId: 'scene-1', gap: 1, directions: false, hide: false, listen: false, hint: false, wait: false, build: false, buildRepeats: 2, loopA: '', loopB: '', tapeOverlay: false, tapeX: 50, tapeY: 78, follow: true, loop: false, rate: 1, mode: 'full' };
function restored(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem('script-glow:v1') || '{}') as Partial<Preferences>;
    return { ...defaults, ...saved, ...readHighlights(saved), guesses: validGuesses(saved.guesses), source: typeof saved.source === 'string' ? saved.source : SAMPLE, cast: saved.cast && typeof saved.cast === 'object' ? saved.cast : {}, hide: saved.hide === true, listen: saved.listen === true, hint: saved.hint === true, wait: saved.wait === true, build: saved.build === true, buildRepeats: [1, 2, 3, 4, 5].includes(Number(saved.buildRepeats)) ? Number(saved.buildRepeats) : 2, loopA: typeof saved.loopA === 'string' ? saved.loopA : '', loopB: typeof saved.loopB === 'string' ? saved.loopB : '', tapeOverlay: saved.tapeOverlay === true, tapeX: tapePercent(saved.tapeX, 50), tapeY: tapePercent(saved.tapeY, 78), gap: Math.min(5, Math.max(0, Number(saved.gap ?? 1))), rate: [0.75, 1, 1.25, 1.5].includes(Number(saved.rate)) ? Number(saved.rate) : 1 };
  } catch { return { ...defaults }; }
}
let prefs = restored();
let parsed = parseScript(prefs.source);
let profiles = inferCharacters(prefs.source, parsed);
let voices: string[] = [];
let castingConfig = { preferredActorVoice: '', aliases: {} as Record<string, string>, previewUrl: '' };
let profileReady = false;
const SCREENS = ['rehearsal', 'cast', 'selftape', 'projects'] as const;
type Screen = typeof SCREENS[number];
// The script can sit over the camera so the actor's eyeline stays near the lens. Its place is
// kept as a percentage of the frame, so it lands in the same spot on any screen size.
const tapePercent = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? Math.min(98, Math.max(2, value)) : fallback;
const screenFromHash = (): Screen => SCREENS.find(name => location.hash === `#${name}`) ?? 'rehearsal';
let screen: Screen = screenFromHash();
// Self-tape state. The camera is off until the actor turns it on and is released on every exit.
const TAKE_LIMIT_MS = 5 * 60 * 1000;
let recorder: TakeRecorder | null = null;
let takes: Take[] = [];
let countdown = 0;
let takeNotice = '';
let takeError = false;
let reviewing = '';
let takeBusy = false;
let clockTimer: ReturnType<typeof setInterval> | undefined;
let modeBeforeTake: 'full' | 'practice' | null = null;
// Additive rehearsal state: which block is being learned, and which pass through it.
let buildStep = 0;
let buildPass = 1;
let buildDone = false;
const buildList = () => buildTargets(result?.cues, prefs.role);
const restartBuild = () => { buildStep = 0; buildPass = 1; buildDone = false; };
let ttsOnline = false;
let connectionChecked = false;
let notice = '';
let noticeError = false;
let importing = false;
let aiLoading = false;
let aiMessage = '';
let aiSource = prefs.source;
let aiEpoch = 0;
let stagedGuesses: NameGuesses = {};
let job: Job | null = null;
let result: RenderResult | null = null;
interface ProjectSummary { id: string; name: string; updatedAt: string; renderCount: number }
interface ProjectDocument { id: string; revision: number; createdAt: string; updatedAt: string; preferences: Preferences; renders: { key: string; result: RenderResult }[]; warnings?: string[] }
interface RecoveryDraft { id: string; revision: number; synced: string; preferences: Preferences; migrating?: boolean }
let projectId = '';
let projectRevision = 0;
let projectList: ProjectSummary[] = [];
let libraryReady = false;
let libraryBusy = true;
let libraryError = '';
let saveError = '';
let saveConflict = false;
let lastSynced = '';
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let savePromise: Promise<boolean> | null = null;
const projectMarkerKey = 'script-glow:project:v1';
const legacyWasPresent = (() => { try { return !!localStorage.getItem('script-glow:v1'); } catch { return false; } })();
const renderStorageKey = 'script-glow:renders:v1';
let cacheSource = prefs.source;
function isRenderResult(value: unknown): value is RenderResult {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<RenderResult>;
  const localAudio = (url: unknown) => typeof url === 'string' && /^(?:\/audio|\/api\/projects\/[a-f0-9-]{36}\/audio)\/[a-zA-Z0-9-]+-(full|practice)\.wav$/.test(url);
  if (!localAudio(candidate.fullUrl) || !localAudio(candidate.practiceUrl) || typeof candidate.duration !== 'number' || !Number.isFinite(candidate.duration) || candidate.duration <= 0 || candidate.duration > 86400 || !Array.isArray(candidate.cues) || candidate.cues.length > 5000) return false;
  const duration = candidate.duration;
  return candidate.cues.every((value: unknown) => {
    if (!value || typeof value !== 'object') return false;
    const cue = value as Partial<Cue>;
    return typeof cue.lineId === 'string' && cue.lineId.length <= 300 && typeof cue.character === 'string' && cue.character.length <= 300 && typeof cue.start === 'number' && Number.isFinite(cue.start) && cue.start >= 0 && typeof cue.end === 'number' && Number.isFinite(cue.end) && cue.end >= cue.start && cue.end <= duration + 0.01;
  });
}
function restoredRenders(): Map<string, RenderResult> {
  const restored = new Map<string, RenderResult>();
  try {
    const raw = localStorage.getItem(renderStorageKey);
    if (!raw || raw.length > 1_000_000) return restored;
    const stored: unknown = JSON.parse(raw);
    if (!stored || typeof stored !== 'object' || !('source' in stored) || stored.source !== prefs.source || !('entries' in stored) || !Array.isArray(stored.entries)) return restored;
    for (const entry of stored.entries.slice(-20)) {
      if (Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' && entry[0].length <= 500_000 && isRenderResult(entry[1])) restored.set(entry[0], entry[1]);
    }
  } catch { /* A malformed audio index must never prevent opening the saved script. */ }
  return restored;
}
const completedScenes = restoredRenders();
function persistRenders() {
  const entries = [...completedScenes.entries()].slice(-20);
  while (entries.length) {
    const serialized = JSON.stringify({ source: prefs.source, entries });
    if (serialized.length <= 1_000_000) {
      try { localStorage.setItem(renderStorageKey, serialized); return; } catch { /* Keep script preferences intact; evict only optional audio references. */ }
    }
    entries.shift();
  }
  try { localStorage.removeItem(renderStorageKey); } catch { /* Browser storage can be unavailable. Audio remains usable this session. */ }
}
let generation = 0;
let revealed = new Set<string>();
let activeLine = '';
let loadedMode: Preferences['mode'] | null = null;
let audioLoadVersion = 0;
let displayedSceneId = '';
let displayedSource = '';
const app = document.querySelector<HTMLDivElement>('#app')!;
const audio = document.querySelector<HTMLAudioElement>('#scene-audio')!;
const currentCue = (at = audio.currentTime) => cueAt(result?.cues, at);
// A marked exchange and the element's own loop cannot both run: one repeats a span, the other the file.
const markedRange = () => prefs.loop && prefs.loopA && prefs.loopB ? loopRange(result?.cues, prefs.loopA, prefs.loopB) : null;
const applyRate = () => { audio.playbackRate = cueRate(prefs, currentCue()?.character); audio.loop = prefs.loop && !prefs.build && !markedRange(); };
// The app pauses on the actor's silent turn and waits to be released; resuming skips that span.
let waitingFor = '';
let resumedLine = '';
function releaseWait() {
  const cue = result?.cues.find(item => item.lineId === waitingFor);
  resumedLine = waitingFor; waitingFor = '';
  if (cue) audio.currentTime = cue.end;
  void audio.play().catch(error => flash(`Playback could not start: ${error.message}`, true));
}
let previewAudio: HTMLAudioElement | null = null;
let previewVoice = '';
let previewVersion = 0;
let previewMessage = '';
let previewLoading = false;
const fileInput = document.querySelector<HTMLInputElement>('#file-input')!;
const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const pretty = (value: string) => value.toLowerCase().replace(/\b\w/g, char => char.toUpperCase());
const time = (seconds: number) => `${Math.floor((seconds || 0) / 60)}:${String(Math.floor((seconds || 0) % 60)).padStart(2, '0')}`;
const icon = (name: string, size = 20) => {
  const paths: Record<string, string> = { play: '<path d="m9 5 11 7-11 7Z"/>', pause: '<path d="M8 5v14M16 5v14"/>', upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/>', download: '<path d="M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4"/>', edit: '<path d="m15 4 5 5M4 20l5-1L21 7l-5-5L4 14Z"/>', chevron: '<path d="m9 5 7 7-7 7"/>', back: '<path d="M5 4v16m15-16L8 12l12 8Z"/>', forward: '<path d="M19 4v16M4 4l12 8L4 20Z"/>', loop: '<path d="m16 2 4 4-4 4M4 11V9a3 3 0 0 1 3-3h13M8 22l-4-4 4-4m12-1v2a3 3 0 0 1-3 3H4"/>', book: '<path d="M12 5c-3-2-6-2-10-1v15c4-1 7-1 10 1 3-2 6-2 10-1V4c-4-1-7-1-10 1Zm0 0v15"/>', check: '<path d="m5 12 4 4L20 5"/>', close: '<path d="m6 6 12 12M18 6 6 18"/>', wave: '<path d="M3 10v4m4-8v12m5-16v20m5-16v12m4-8v4"/>', eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>' };
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.book}</svg>`;
};
function persist() {
  try {
    localStorage.setItem('script-glow:v1', JSON.stringify(prefs));
    if (projectId) localStorage.setItem(projectMarkerKey, JSON.stringify({ id: projectId, revision: projectRevision, synced: lastSynced, preferences: prefs }));
  } catch { notice = 'Browser recovery storage is full. Check Saved locally before closing this tab.'; noticeError = true; }
  if (libraryReady && !libraryBusy && JSON.stringify(prefs) !== lastSynced && !saveConflict) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { void saveProjectNow(); }, 350);
  }
  updateSaveUI();
}
function saveLabel() {
  if (libraryError) return 'Library unavailable — browser recovery only';
  if (libraryBusy || !libraryReady) return 'Opening local library…';
  if (saveConflict) return 'Save conflict — keep this draft as a new project';
  if (saveError) return 'Save failed — changes kept in this browser';
  return savePromise || JSON.stringify(prefs) !== lastSynced ? 'Saving to disk…' : 'Saved locally';
}
function updateSaveUI() {
  const status = document.querySelector('#project-save-status');
  if (status) { status.textContent = saveLabel(); status.classList.toggle('save-error', !!(saveError || libraryError || saveConflict)); }
  const retry = document.querySelector<HTMLButtonElement>('[data-action="retry-save"]');
  if (retry) retry.hidden = !(saveError || libraryError);
  const copy = document.querySelector<HTMLButtonElement>('[data-action="recover-project"]');
  if (copy) copy.hidden = !saveConflict;
}
async function saveProjectNow(): Promise<boolean> {
  clearTimeout(saveTimer);
  if (savePromise) return savePromise;
  if (!libraryReady || !projectId || saveConflict) return false;
  saveError = '';
  savePromise = (async () => {
    try {
      while (JSON.stringify(prefs) !== lastSynced) {
        const snapshot = JSON.stringify(prefs);
        const document = await api<ProjectDocument>(`/api/projects/${projectId}`, { method: 'PUT', body: JSON.stringify({ revision: projectRevision, preferences: JSON.parse(snapshot) as Preferences }) });
        projectRevision = document.revision; lastSynced = snapshot;
        const summary = projectList.find(item => item.id === projectId);
        if (summary) { summary.name = document.preferences.name; summary.updatedAt = document.updatedAt; }
        persist();
      }
      return true;
    } catch (error) {
      saveError = error instanceof Error ? error.message : 'Could not save the project.';
      saveConflict = error instanceof Error && 'status' in error && error.status === 409;
      return false;
    }
  })();
  updateSaveUI();
  const success = await savePromise;
  savePromise = null; updateSaveUI();
  return success;
}
async function refreshProjectList() {
  const listing = await api<{ projects: ProjectSummary[]; warnings?: string[] }>('/api/projects');
  projectList = listing.projects;
  if (listing.warnings?.length) { notice = listing.warnings.join(' '); noticeError = true; }
}
function adoptProject(document: ProjectDocument) {
  libraryReady = false;
  prefs = { ...defaults, ...document.preferences, ...readHighlights(document.preferences), guesses: validGuesses(document.preferences.guesses) };
  projectId = document.id; projectRevision = document.revision; lastSynced = JSON.stringify(prefs);
  // Takes belong to one project: drop the old list, release the camera, and read the new one.
  takes = []; reviewing = ''; takeNotice = ''; takeError = false; void closeCamera(); void loadTakes().then(render);
  saveError = ''; saveConflict = false; libraryError = ''; aiEpoch++; stagedGuesses = {}; aiMessage = '';
  parsed = parseScript(prefs.source); cacheSource = prefs.source;
  completedScenes.clear();
  for (const entry of document.renders) if (typeof entry.key === 'string' && isRenderResult(entry.result)) completedScenes.set(entry.key, entry.result);
  castDefaults(); invalidate(true);
  if (document.warnings?.length) { notice = document.warnings.join(' '); noticeError = true; }
  libraryReady = true;
}
async function createProject(preferences: Preferences, id: string = crypto.randomUUID()) {
  return api<ProjectDocument>('/api/projects', { method: 'POST', body: JSON.stringify({ id, preferences }) });
}
async function migrateRenders(id: string, entries: [string, RenderResult][]) {
  let missing = 0;
  for (const [key, legacyResult] of entries) {
    if (!legacyResult.fullUrl.startsWith('/audio/')) continue;
    try { await api(`/api/projects/${id}/renders`, { method: 'POST', body: JSON.stringify({ key, result: legacyResult }) }); }
    catch (error) { if (error instanceof Error && 'status' in error && error.status === 404) missing++; else throw error; }
  }
  return missing;
}
async function openLibrary() {
  if (libraryReady) return;
  libraryBusy = true; libraryError = ''; render();
  const legacyEntries = [...completedScenes.entries()];
  try {
    let marker: RecoveryDraft | null = null;
    try { marker = JSON.parse(localStorage.getItem(projectMarkerKey) || 'null') as RecoveryDraft | null; } catch { /* Keep the legacy draft available. */ }
    await refreshProjectList();
    if (marker?.id && projectList.some(item => item.id === marker.id)) {
      const missing = marker.migrating ? await migrateRenders(marker.id, legacyEntries) : 0;
      const saved = await api<ProjectDocument>(`/api/projects/${marker.id}`);
      const pending = !marker.migrating && marker.preferences && typeof marker.synced === 'string' && JSON.stringify(marker.preferences) !== marker.synced;
      adoptProject(saved);
      if (missing) { notice = `${missing} old cached render(s) could not be found. Your script is saved; render those scenes again.`; noticeError = true; }
      if (pending) {
        prefs = { ...defaults, ...marker.preferences, guesses: validGuesses(marker.preferences.guesses) };
        parsed = parseScript(prefs.source); castDefaults(); invalidate(true);
        if (marker.revision !== saved.revision) { saveConflict = true; saveError = 'Another tab changed this project. Save your recovered draft as a new project.'; }
      }
    } else if (legacyWasPresent || marker?.preferences) {
      const id = marker?.id && /^[a-f0-9-]{36}$/.test(marker.id) ? marker.id : crypto.randomUUID();
      try { localStorage.setItem(projectMarkerKey, JSON.stringify({ id, revision: 0, synced: '', preferences: prefs, migrating: true })); } catch { /* Existing source stays in memory. */ }
      const created = await createProject(prefs, id);
      const missing = await migrateRenders(created.id, legacyEntries);
      adoptProject(await api<ProjectDocument>(`/api/projects/${created.id}`));
      notice = missing ? `Project saved. ${missing} old cached render(s) are no longer available; render those scenes again.` : 'Existing script and available completed renders saved in your local project library.';
      noticeError = missing > 0;
    } else if (projectList.length) adoptProject(await api<ProjectDocument>(`/api/projects/${projectList[0].id}`));
    else adoptProject(await createProject(prefs));
    await refreshProjectList();
  } catch (error) {
    libraryError = error instanceof Error ? error.message : 'Local library unavailable.';
    notice = `${libraryError} Your browser draft has not been discarded. Retry the library connection.`; noticeError = true;
  } finally { libraryBusy = false; persist(); render(); }
}
async function switchProject(id: string) {
  if (!id || id === projectId || busy() || libraryBusy) return;
  if (recorder?.recording && !confirm('A take is still recording. Switch project and lose it?')) return;
  libraryBusy = true; render();
  try {
    if (!await saveProjectNow()) throw new Error(saveError || 'Save the current project before switching.');
    const document = await api<ProjectDocument>(`/api/projects/${encodeURIComponent(id)}`);
    notice = ''; noticeError = false; adoptProject(document);
  }
  catch (error) { flash(error instanceof Error ? error.message : 'Could not open project.', true); }
  finally { libraryBusy = false; persist(); render(); void guessNames(); }
}
async function saveRecoveryCopy() {
  if (libraryBusy || busy()) return;
  libraryBusy = true; render();
  try {
    const copy = await createProject({ ...prefs, name: `${prefs.name.slice(0, 85)} — recovered` });
    adoptProject(copy); await refreshProjectList();
    notice = 'Draft saved as a separate project. The other version is unchanged.'; noticeError = false;
  } catch (error) { flash(error instanceof Error ? error.message : 'Could not save recovery copy.', true); }
  finally { libraryBusy = false; persist(); render(); }
}
async function restoreProject(file: File) {
  if (libraryBusy || busy()) return;
  if (file.size > 4 * 1024 ** 3) { flash('Choose a Script Glow backup smaller than 4 GiB.', true); return; }
  libraryBusy = true; render();
  try {
    if (!await saveProjectNow()) throw new Error(saveError || 'Finish saving the current project before restoring a backup.');
    const restored = await api<ProjectDocument>('/api/projects/restore', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file, signal: AbortSignal.timeout(600000) });
    notice = 'Backup restored as a new project. Existing projects were not changed.'; noticeError = false;
    adoptProject(restored); await refreshProjectList();
  } catch (error) { flash(error instanceof Error ? error.message : 'Backup restore failed.', true); }
  finally { libraryBusy = false; persist(); render(); void guessNames(); }
}
window.addEventListener('beforeunload', event => {
  if (libraryBusy || libraryError || savePromise || libraryReady && JSON.stringify(prefs) !== lastSynced) { event.preventDefault(); event.returnValue = ''; }
});
function scene(): Scene | undefined {
  if (prefs.sceneId === 'full-script' && parsed.scenes.length) return { id: 'full-script', title: prefs.name, lines: parsed.scenes.flatMap(item => [
    { id: `heading-${item.id}`, character: 'Narrator', text: item.title, kind: 'direction' as const, format: 'heading' as const }, ...item.lines,
  ]) };
  return parsed.scenes.find(item => item.id === prefs.sceneId) || parsed.scenes[0];
}
function renderInputs(current: Scene) {
  // What the engine is asked to say, not what the page shows: parentheticals are notes.
  current = { ...current, lines: spokenLines(current.lines) };
  return { scene: current, ...(current.id === 'full-script' ? { scope: 'script' } : {}), voices: Object.fromEntries(Object.entries(prefs.cast).sort(([a], [b]) => a.localeCompare(b))), myCharacter: prefs.role, gapSeconds: prefs.gap, includeDirections: prefs.directions };
}
function busy() { return job?.status === 'queued' || job?.status === 'running'; }
// Switching scope or saving the script cancels the running job, so ask first.
function mayCancelRender() { return !busy() || confirm('Audio is still being made. Stop it and switch?'); }
const castCharacters = () => [...parsed.characters, ...(prefs.directions && !parsed.characters.includes('Narrator') ? ['Narrator'] : [])];
function castDefaults() {
  if (aiSource !== prefs.source) { aiSource = prefs.source; aiEpoch++; stagedGuesses = {}; aiMessage = ''; }
  profiles = withNameGuesses(inferCharacters(prefs.source, parsed), prefs.guesses);
  if (!parsed.characters.includes(prefs.role)) prefs.role = parsed.characters[0] || '';
  if (prefs.highlightCharacter && prefs.highlightCharacter !== '@role' && !parsed.characters.includes(prefs.highlightCharacter)) prefs.highlightCharacter = '@role';
  if (!voices.length || !profileReady) return;
  prefs.cast = assignCast(castCharacters(), voices, prefs.role, prefs.cast, profiles, prefs.genders, prefs.manualVoices, castingConfig);
}
function missingGuesses() {
  return parsed.characters.filter(name => profiles[name]?.source === 'none' && !Object.hasOwn(prefs.guesses, name) && !Object.hasOwn(stagedGuesses, name) && (!prefs.genders[name] || prefs.genders[name] === 'auto'));
}
function applyGuesses() {
  if (busy()) return;
  prefs.guesses = { ...prefs.guesses, ...stagedGuesses }; stagedGuesses = {};
  const previous = JSON.stringify(prefs.cast);
  castDefaults();
  if (previous !== JSON.stringify(prefs.cast)) invalidate();
  persist(); render();
}
async function guessNames() {
  if (aiLoading || importing || libraryBusy || !libraryReady) return;
  const names = missingGuesses().slice(0, 40);
  if (!names.length) return;
  if (busy()) { aiMessage = 'Finish rendering, then retry local AI name guesses.'; render(); return; }
  const source = prefs.source, epoch = aiEpoch;
  aiLoading = true; aiMessage = 'Local AI is guessing voice types from names… You can keep reading and choosing voices.'; render();
  let succeeded = false;
  try {
    const response = await api<{ guesses: { name: string; gender: string }[] }>('/api/casting/guess-genders', { method: 'POST', body: JSON.stringify({ names }), signal: AbortSignal.timeout(130000) });
    if (source !== prefs.source || epoch !== aiEpoch) return;
    if (!Array.isArray(response.guesses) || response.guesses.length !== names.length || new Set(response.guesses.map(item => item?.name)).size !== names.length || response.guesses.some(item => !item || !names.includes(item.name) || !['female', 'male', 'unknown'].includes(item.gender))) throw new Error('Local AI returned invalid guesses. Retry or choose voice types manually.');
    stagedGuesses = { ...stagedGuesses, ...validGuesses(Object.fromEntries(response.guesses.map(item => [item.name, item.gender]))) };
    aiMessage = 'AI name guesses are suggestions, not facts. Script cues and your choices take priority.';
    if (!result && !busy()) applyGuesses();
    else aiMessage += ' Apply suggestions to update automatic casting; changed voices require a new render.';
    succeeded = true;
  } catch (error) {
    if (source === prefs.source && epoch === aiEpoch) aiMessage = error instanceof Error && error.name !== 'TimeoutError' ? error.message : 'Local AI timed out. Retry or choose voice types manually.';
  } finally {
    aiLoading = false; render();
    if (source !== prefs.source || epoch !== aiEpoch || succeeded && missingGuesses().length) void guessNames();
  }
}
async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(60000), ...options, headers: { 'Content-Type': 'application/json', ...options?.headers } });
  const body: unknown = await response.json();
  if (!response.ok) throw Object.assign(new Error(typeof body === 'object' && body && 'error' in body ? String(body.error) : `Request failed (${response.status})`), { status: response.status });
  return body as T;
}
function flash(message: string, error = false) { notice = message; noticeError = error; render(); }
function invalidate(restoreCompleted = false) {
  stopVoicePreview();
  generation++;
  audioLoadVersion++;
  if (busy() && job) void api(`/api/jobs/${encodeURIComponent(job.id)}/cancel`, { method: 'POST' }).catch(() => {});
  job = null; result = null; loadedMode = null; audio.pause(); audio.removeAttribute('src'); audio.load(); activeLine = ''; revealed.clear(); waitingFor = ''; resumedLine = '';
  if (cacheSource !== prefs.source) { if (!projectId) completedScenes.clear(); cacheSource = prefs.source; persistRenders(); }
  const current = scene();
  if (restoreCompleted && current) {
    const key = JSON.stringify(renderInputs(current));
    const cached = completedScenes.get(key);
    if (cached) {
      completedScenes.delete(key); completedScenes.set(key, cached);
      persistRenders();
      result = cached;
      const count = current.lines.filter(line => line.kind === 'dialogue' || prefs.directions).length;
      job = { id: '', status: 'complete', completed: count, total: count, result: cached };
      loadAudio(0, false);
    }
  }
  persist();
}
const voiceLabel = (id: string) => voiceCatalog[id]?.label || (id === castingConfig.preferredActorVoice ? `${id.replace(/[_-]/g, ' ')} · your voice` : id.replace(/[_-]/g, ' '));
const previewUrl = (id: string) => {
  if (id === castingConfig.preferredActorVoice && castingConfig.previewUrl === '/private-voice-preview.wav') return castingConfig.previewUrl;
  const url = voiceCatalog[id]?.previewUrl;
  return url && /^\/voice-previews\/[a-zA-Z0-9-]+\.wav$/.test(url) ? url : undefined;
};
function updatePreviewUI() {
  document.querySelectorAll<HTMLButtonElement>('[data-action="voice-preview"]').forEach(button => {
    const active = !!previewVoice && button.dataset.voice === previewVoice;
    button.textContent = active ? previewLoading ? 'Cancel preview' : 'Stop preview' : 'Preview voice';
    button.setAttribute('aria-label', `${active ? 'Stop' : 'Preview'} voice for ${button.dataset.character}`);
    button.setAttribute('aria-pressed', String(active));
  });
  const status = document.querySelector('#voice-preview-status');
  if (status) status.textContent = previewMessage;
}
function stopVoicePreview(message = '') {
  previewVersion++;
  const previous = previewAudio;
  previewAudio = null; previewVoice = ''; previewLoading = false; previewMessage = message;
  if (previous) { previous.pause(); previous.removeAttribute('src'); previous.load(); previous.remove(); }
  updatePreviewUI();
}
async function playVoicePreview(id: string) {
  if (previewVoice === id) { stopVoicePreview(); return; }
  const url = previewUrl(id);
  if (!url || busy()) return;
  stopVoicePreview();
  audio.pause();
  const version = previewVersion;
  const sample = new Audio(); sample.id = 'voice-preview-audio'; sample.hidden = true; sample.preload = 'none';
  previewAudio = sample; previewVoice = id; previewLoading = true;
  previewMessage = `Loading ${voiceLabel(id)} preview…`;
  document.body.append(sample);
  updatePreviewUI();
  const failed = () => { if (version === previewVersion) stopVoicePreview('Preview unavailable. Refresh the app and try again; your rendered script is unchanged.'); };
  sample.addEventListener('error', failed, { once: true });
  sample.addEventListener('ended', () => { if (version === previewVersion) stopVoicePreview('Preview finished. Press Play to resume your rehearsal.'); }, { once: true });
  sample.src = url;
  try {
    await sample.play();
    if (version !== previewVersion) return;
    previewLoading = false;
    previewMessage = `${voiceLabel(id)} preview · rehearsal paused`;
    updatePreviewUI();
  } catch (error) {
    if (version !== previewVersion) return;
    if (error instanceof DOMException && error.name === 'NotAllowedError') stopVoicePreview('Your browser blocked the preview. Tap Preview voice again.');
    else failed();
  }
}
function castMarkup() {
  return castCharacters().map((name, index) => {
    const profile = profiles[name];
    const gender = resolvedGender(profile, prefs.genders[name]);
    const choice = prefs.genders[name] || 'auto';
    const selectedVoice = prefs.cast[name] || '';
    const details = voiceCatalog[selectedVoice];
    const shared = voiceOwners(selectedVoice, name, castCharacters(), prefs.cast, castingConfig.aliases);
    const description = name === prefs.role ? 'Your selected role is silent in practice mode. Choose any available voice for full-cast playback.' : choice === 'auto' ? profile?.evidence || 'Choose a narrator voice.' : 'Voice type selected by you.';
    const sorted = [...voices].sort((a, b) => Number(voiceGenders[b] === gender) - Number(voiceGenders[a] === gender));
    return `<article class="cast-row" aria-label="${esc(pretty(name))} character card"><span class="cast-avatar color-${index % 4}">${esc(name.slice(0, 1))}</span><div><label for="cast-${index}">${esc(pretty(name))}${name === prefs.role ? ' <small>YOU</small>' : ''}</label>
      ${name === 'Narrator' ? '' : `<select data-gender="${esc(name)}" aria-label="Voice type for ${esc(name)}" ${busy() ? 'disabled' : ''}><option value="auto" ${choice === 'auto' ? 'selected' : ''}>${profile?.source === 'ai' ? 'AI name guess' : 'From script'}: ${profile?.gender === 'unknown' ? 'unspecified' : profile?.gender || 'unspecified'}</option>${(['female', 'male', 'unknown'] as const).map(value => `<option value="${value}" ${choice === value ? 'selected' : ''}>${value === 'unknown' ? 'Unspecified' : pretty(value)}</option>`).join('')}</select>`}
      <select id="cast-${index}" data-cast="${esc(name)}" aria-label="Voice for ${esc(name)}" ${busy() || !voices.length ? 'disabled' : ''}>${voices.length ? sorted.map(voice => { const owners = voiceOwners(voice, name, castCharacters(), prefs.cast, castingConfig.aliases); return `<option value="${esc(voice)}" ${voice === selectedVoice ? 'selected' : owners.length ? 'disabled' : ''}>${esc(voiceLabel(voice))}${voiceGenders[voice] ? ` · ${voiceGenders[voice]}` : ''}${voiceCatalog[voice]?.accent ? ` · ${esc(voiceCatalog[voice].accent)}` : ''}${owners.length ? ` — Assigned to ${esc(owners.map(pretty).join(', '))}` : ''}</option>`; }).join('') : '<option>Engine unavailable</option>'}</select>
      <small class="casting-evidence" title="${esc(description)}">${esc(name === prefs.role ? 'Your chosen role' : choice === 'auto' && profile?.source === 'ai' ? gender === 'unknown' ? 'AI name guess inconclusive — choose above' : `AI name guess: ${gender} · override if needed` : choice === 'auto' && gender === 'unknown' ? 'Gender unclear — choose above' : choice === 'auto' ? `Script cue: ${gender}` : `${gender === 'unknown' ? 'Unspecified' : pretty(gender)} voice type override`)}${prefs.manualVoices[name] ? ' · voice picked manually' : ''}</small>
      ${selectedVoice && gender !== 'unknown' && voiceGenders[selectedVoice] !== gender ? `<small class="casting-conflict">This voice is ${esc(voiceGenders[selectedVoice] || 'not labeled')}, but the script suggests ${gender}.${!prefs.manualVoices[name] && name !== prefs.role ? ' No unused ' + gender + ' voice was left, so check this choice.' : ' Your choice is kept.'}</small>` : ''}
      ${shared.length ? `<small class="casting-conflict">Shared with ${esc(shared.map(pretty).join(', '))}. Choose an unused voice to make this character distinct.</small>` : ''}
      ${details ? `<p class="voice-description">${esc(`${details.accent} · ${details.tone}`)}</p>` : ''}
      <div class="voice-actions"><button type="button" data-action="voice-preview" data-voice="${esc(selectedVoice)}" data-character="${esc(name)}" ${busy() || !previewUrl(selectedVoice) ? 'disabled' : ''} aria-label="Preview voice for ${esc(name)}" aria-pressed="false">Preview voice</button>${details?.sourceUrl ? `<a href="${esc(details.sourceUrl)}" target="_blank" rel="noopener noreferrer" title="Where this voice comes from and its license">Voice credits</a>` : ''}</div>${!previewUrl(selectedVoice) ? '<small class="preview-unavailable">No sample available for this voice.</small>' : ''}<div class="character-actions">${name === 'Narrator' ? '' : `<button type="button" data-action="choose-role" data-character="${esc(name)}" ${busy() ? 'disabled' : ''} aria-pressed="${name === prefs.role}">${name === prefs.role ? '✓ I’m playing' : 'I’m playing this role'}</button><button type="button" data-action="highlight-character" data-character="${esc(name)}" aria-pressed="${name === highlightedCharacter(prefs, prefs.role)}">Highlight lines</button>`}</div></div></article>`;
  }).join('');
}
function finishRenderUI() {
  const settings = document.querySelector('.settings-panel')!;
  const castScreen = document.createElement('section');
  castScreen.className = 'cast-screen'; castScreen.setAttribute('aria-label', 'Cast setup');
  castScreen.append(document.querySelector('.cast-card')!);
  document.querySelector('.workspace-grid')!.after(castScreen);
  const libraryScreen = document.createElement('section');
  libraryScreen.className = 'projects-screen'; libraryScreen.setAttribute('aria-label', 'Projects');
  castScreen.after(libraryScreen);
  const tapeScreen = document.createElement('section');
  tapeScreen.className = 'selftape-screen'; tapeScreen.setAttribute('aria-label', 'Self-tape');
  tapeScreen.innerHTML = takeMarkup();
  libraryScreen.after(tapeScreen);
  settings.insertAdjacentHTML('beforeend', `<section class="settings-card highlight-card" aria-label="Script highlighter"><div class="card-heading"><h2>Mark your script</h2></div><label class="field-label" for="highlight-character">HIGHLIGHT CHARACTER</label><select id="highlight-character"><option value="@role" ${prefs.highlightCharacter === '@role' ? 'selected' : ''}>My role · ${esc(pretty(prefs.role))}</option><option value="" ${prefs.highlightCharacter === '' ? 'selected' : ''}>Off</option>${parsed.characters.map(name => `<option value="${esc(name)}" ${prefs.highlightCharacter === name ? 'selected' : ''}>${esc(pretty(name))}</option>`).join('')}</select><div class="highlight-colors"><label for="character-color"><input id="character-color" type="color" value="${safeColor(prefs.characterColor, highlightDefaults.characterColor)}"> Character lines</label><label for="spoken-color"><input id="spoken-color" type="color" value="${safeColor(prefs.spokenColor, highlightDefaults.spokenColor)}"> Playback line</label></div><p>Character marks stay visible. Playback uses its own color and marker. Colors save with this project.</p>${prefs.characterColor === prefs.spokenColor ? '<p class="highlight-warning">Same colors selected; the playback marker still identifies the current line.</p>' : ''}</section>`);
  document.querySelector('#my-role')!.parentElement!.insertAdjacentHTML('beforeend', '<a class="cast-shortcut" href="#cast">Configure cast & voices →</a>');
  const current = scene();
  const whole = current?.id === 'full-script';
  const selection = whole ? 'full script' : 'scene';
  document.querySelector('.section-label')!.insertAdjacentHTML('afterend', `<div class="scene-picker"><label for="scene-select">Choose what to play</label><select id="scene-select" ${!parsed.scenes.length ? 'disabled' : ''}><option value="full-script" ${whole ? 'selected' : ''}>Full script · ${parsed.scenes.length} scenes</option>${parsed.scenes.map((item, index) => `<option value="${esc(item.id)}" ${current?.id === item.id ? 'selected' : ''}>${index + 1}. ${esc(item.title)}</option>`).join('')}</select><small>${parsed.scenes.length} scenes available · choose any scene or all</small></div>`);
  document.querySelector('.cast-list')!.innerHTML = castMarkup();
  document.querySelector('.cast-list')!.insertAdjacentHTML('beforebegin', `<div class="ai-casting"><p id="ai-casting-status" role="status">${esc(aiMessage || 'Used voices are greyed out. Local AI suggests voice types when script cues are missing.')}</p>${Object.keys(stagedGuesses).length ? `<button type="button" data-action="apply-guesses" ${busy() || aiLoading ? 'disabled' : ''}>Apply AI voice suggestions</button>` : ''}${missingGuesses().length ? `<button type="button" data-action="guess-names" ${busy() || aiLoading ? 'disabled' : ''}>${aiLoading ? 'Guessing names…' : 'Retry AI name guesses'}</button>` : ''}</div>`);
  document.querySelector('.cast-card > p')!.textContent = `${voices.length} voices available · press Preview voice to hear one`;
  document.querySelector('.cast-list')!.insertAdjacentHTML('afterend', '<p class="voice-catalog-note">Accent labels describe references; delivery can vary.</p><p id="voice-preview-status" role="status" aria-live="polite"></p>');
  updatePreviewUI();
  document.querySelector('.scenes')!.insertAdjacentHTML('afterbegin', `<button class="scene-tab ${whole ? 'selected' : ''}" data-action="scope-script"><span class="scene-number">ALL</span><span><strong>Full script</strong><small>${parsed.scenes.length} scenes · ${parsed.scenes.reduce((n, item) => n + item.lines.filter(line => line.kind === 'dialogue').length, 0)} lines</small></span></button>`);
  document.querySelector('.projects-screen')!.innerHTML = `<section class="project-library" aria-label="Saved projects"><div class="library-main"><h2>Open a project</h2><label for="project-select">Saved projects</label><select id="project-select" ${libraryBusy || !libraryReady || busy() ? 'disabled' : ''}>${projectList.map(item => `<option value="${esc(item.id)}" ${item.id === projectId ? 'selected' : ''}>${esc(item.name)}</option>`).join('') || '<option>Opening library…</option>'}</select><button class="button primary new-project-button" type="button" data-action="import" title="Import a script as a separate project" ${importing || busy() || libraryBusy || !libraryReady ? 'disabled' : ''}>${icon('upload', 16)} ${importing ? 'Importing…' : 'New project from a script'}</button><p class="library-note">A project keeps its script, cast, settings and saved audio together. New project imports a PDF, Fountain or text file.</p></div>
    <div class="library-side"><h2>Backups</h2><div class="project-actions"><button type="button" class="button secondary" data-action="backup-project" ${!libraryReady || libraryBusy || busy() ? 'disabled' : ''}>Export backup</button><button type="button" class="button secondary" data-action="restore-project" ${!libraryReady || libraryBusy || busy() ? 'disabled' : ''}>Restore backup</button></div><p class="library-note">An export holds this project and its rendered audio, not your self-tapes. Restore opens a .sgbackup file as a separate project.</p><div class="project-actions"><button type="button" class="button secondary" data-action="retry-save" hidden>Retry save / connection</button><button type="button" class="button secondary" data-action="recover-project" hidden>Save draft as new project</button></div></div></section>`;
  for (const item of parsed.scenes) {
    const saved = completedScenes.get(JSON.stringify(renderInputs(item)));
    const label = saved?.fullUrl.startsWith(`/api/projects/${projectId}/audio/`) ? 'Audio ready' : saved ? 'Audio ready (not saved)' : 'Audio not made yet';
    document.querySelector<HTMLElement>(`[data-action="scene"][data-id="${CSS.escape(item.id)}"] small`)?.insertAdjacentHTML('beforeend', `<span class="scene-save-badge ${saved ? 'is-rendered' : ''}">${label}</span>`);
    const option = document.querySelector<HTMLOptionElement>(`#scene-select option[value="${CSS.escape(item.id)}"]`);
    if (option) option.textContent += ` · ${label}`;
  }
  const allScene = { id: 'full-script', title: prefs.name, lines: parsed.scenes.flatMap(item => [{ id: `heading-${item.id}`, character: 'Narrator', text: item.title, kind: 'direction' as const, format: 'heading' as const }, ...item.lines]) };
  const allSaved = completedScenes.get(JSON.stringify(renderInputs(allScene)));
  document.querySelector('[data-action="scope-script"] small')?.insertAdjacentHTML('beforeend', `<span class="scene-save-badge ${allSaved ? 'is-rendered' : ''}">${allSaved?.fullUrl.startsWith(`/api/projects/${projectId}/audio/`) ? 'Audio ready' : allSaved ? 'Audio ready (not saved)' : 'Audio not made yet'}</span>`);
  updateSaveUI();
  const canGenerate = ttsOnline && voices.length > 0 && !!current?.lines.some(line => line.kind === 'dialogue');
  const button = document.querySelector<HTMLButtonElement>('[data-action="play"]')!;
  button.disabled = busy() || (!result && (!canGenerate || aiLoading));
  button.setAttribute('aria-label', result ? `${audio.paused ? 'Play' : 'Pause'} ${selection}` : busy() ? `Rendering ${selection}` : `Make audio and play ${selection}`);
  button.title = result ? `${audio.paused ? 'Play' : 'Pause'} ${selection}` : `Make the audio for this ${selection}, then play`;
  const status = document.querySelector('#player-status')!;
  if (!result) status.textContent = busy() ? `Making audio: ${job?.completed || 0} of ${job?.total || 0} lines` : canGenerate ? 'Press Play to make the audio and listen' : 'Voices are not connected yet';
  document.querySelector('.render-hint')!.textContent = 'Makes two tracks: the whole cast, and one with silence for your lines.';
  document.querySelector('[data-action="render"]')!.innerHTML = `${icon('wave', 17)} ${busy() ? 'Making audio…' : result ? 'Make audio again' : 'Make audio'}`;
  if (aiLoading) {
    document.querySelector<HTMLButtonElement>('[data-action="render"]')!.disabled = true;
    document.querySelector('.render-hint')!.textContent = 'Local AI is checking names. Rendering is available when it finishes; existing audio still plays.';
    if (!result) status.textContent = 'Checking character names with local AI…';
  }
  if (libraryBusy || !libraryReady) document.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>('.settings-panel button, .settings-panel input, .settings-panel select, .cast-screen button, .cast-screen select, [data-action="render"], [data-action="import"], [data-action="edit"], #scene-select').forEach(control => { control.disabled = true; });
  const paper = document.querySelector<HTMLElement>('.script-page')!;
  paper.style.setProperty('--character-color', safeColor(prefs.characterColor, highlightDefaults.characterColor));
  paper.style.setProperty('--spoken-color', safeColor(prefs.spokenColor, highlightDefaults.spokenColor));
  paper.querySelector('.script-meta > span:last-child')?.remove();
  if (whole) document.querySelector('.script-toolbar > div')!.textContent = `FULL SCRIPT · ${parsed.scenes.length} SCENES`;
  const scroll = document.createElement('div'); scroll.className = 'script-paper-scroll'; paper.before(scroll); scroll.append(paper);
  scroll.insertAdjacentHTML('beforebegin', `<div class="reading-controls"><label><input type="checkbox" id="follow-playback" ${prefs.follow ? 'checked' : ''}> Auto-follow spoken line</label><span>Solid outline: line playing now · Dashed outline: your line</span></div>`);
  paper.querySelectorAll('.character-label span').forEach(element => element.remove());
  if (whole) paper.querySelector(':scope > h2')?.remove();
  const renderedLines = new Map([...paper.querySelectorAll<HTMLElement>('[data-line]')].map(node => [node.dataset.line, node]));
  for (const line of current?.lines || []) {
    const element = renderedLines.get(line.id);
    if (line.format === 'parenthetical' && element) {
      element.classList.add('parenthetical'); element.textContent = `(${line.text})`;
      const next = current?.lines[(current?.lines.indexOf(line) || 0) + 1];
      const dialogue = next?.kind === 'dialogue' ? renderedLines.get(next.id) : undefined;
      if (dialogue) dialogue.insertBefore(element, dialogue.querySelector(':scope > p'));
    }
    if (line.format === 'heading' && element) { const heading = document.createElement('h2'); heading.className = 'script-scene-heading'; heading.textContent = line.text; heading.dataset.line = line.id; element.replaceWith(heading); }
  }
  const footer = document.querySelector('.script-footer > span'); if (footer) footer.textContent = '12 pt Courier · Character marks + separate playback highlight';
  applyScreen();
}
const SCREEN_COPY: Record<Screen, [string, string]> = {
  rehearsal: ['Make the scene yours.', 'Find your rhythm. Learn your lines. Be ready when it counts.'],
  cast: ['Meet your cast.', 'Choose your character. Audition voices. Make every part distinct.'],
  selftape: ['Put it on tape.', 'Record yourself against the cast you already made. The take stays on this machine.'],
  projects: ['Your scripts.', 'Open another project, start a new one, or keep a backup of everything this project holds.'],
};
async function loadTakes() {
  if (!projectId) { takes = []; return; }
  try {
    const response = await fetch(`/api/projects/${projectId}/takes`, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'Takes could not be listed.');
    takes = (await response.json()).takes ?? [];
  } catch (error) { takes = []; takeNotice = error instanceof Error ? error.message : 'Takes could not be listed.'; takeError = true; }
}
function tickClock() {
  clearInterval(clockTimer);
  if (!recorder?.recording) return;
  // Update the clock in place: a full render would tear down the live preview element.
  clockTimer = setInterval(() => {
    const clock = document.querySelector('#tape-clock');
    if (!clock || !recorder?.recording) { clearInterval(clockTimer); return; }
    clock.textContent = takeClock(recorder.elapsed);
  }, 500);
}
async function openCamera() {
  if (recorder || takeBusy) return;
  takeBusy = true; takeNotice = ''; takeError = false; render();
  try { recorder = await openRecorder(audio); takeNotice = 'Camera ready. Nothing is recorded until you press Record.'; }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    takeNotice = /denied|NotAllowed/i.test(message) ? 'Camera and microphone permission was refused. Nothing was recorded.'
      : /NotFound|NotReadable/i.test(message) ? 'No camera or microphone was available. Check that nothing else is using it.'
      : message;
    takeError = true;
  } finally { takeBusy = false; render(); }
}
async function closeCamera() {
  clearInterval(clockTimer);
  countdown = 0;
  if (!recorder) return;
  const active = recorder;
  recorder = null;
  // A take stopped this way is abandoned on purpose, so nothing partial is ever listed.
  active.release();
  render();
}
function startTake() {
  if (!recorder || recorder.recording || countdown) return;
  countdown = 3;
  render();
  const step = () => setTimeout(() => {
    if (!recorder) { countdown = 0; render(); return; }
    countdown -= 1;
    if (countdown > 0) { render(); step(); return; }
    render();
    if (result) {
      // A self-tape needs the cast read and the actor's own lines silent, whatever the
      // rehearsal screen was last set to. The chosen mode is put back when the take ends.
      if (prefs.mode !== 'practice') { modeBeforeTake = prefs.mode; prefs.mode = 'practice'; persist(); loadAudio(0, false); }
      audio.currentTime = 0;
      void audio.play().catch(() => { /* a silent partner still records */ });
    }
    recorder.start(TAKE_LIMIT_MS, () => { takeNotice = `Recording reached the ${TAKE_LIMIT_MS / 60000} minute limit and was kept.`; takeError = false; void stopTake(); });
    render(); tickClock();
  }, 1000);
  step();
}
async function stopTake() {
  if (!recorder?.recording) return;
  clearInterval(clockTimer);
  audio.pause();
  if (modeBeforeTake) { prefs.mode = modeBeforeTake; modeBeforeTake = null; persist(); if (result && loadedMode !== prefs.mode) loadAudio(audio.currentTime, false); }
  const active = recorder;
  takeBusy = true; render();
  try {
    const recording = await active.stop();
    if (!recording.blob.size) throw new Error('The take was empty, so nothing was saved.');
    const label = takeLabel(sceneTitle(), takes.filter(take => take.sceneId === prefs.sceneId).length);
    const query = new URLSearchParams({ scene: prefs.sceneId, ms: String(recording.ms), label });
    const response = await fetch(`/api/projects/${projectId}/takes?${query}`, { method: 'POST', headers: { 'Content-Type': takeContainer(recording.type) }, body: recording.blob });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'The take could not be saved.');
    const saved = await response.json();
    takeNotice = `Kept as ${saved.label}.`; takeError = false;
    await loadTakes();
  } catch (error) { takeNotice = error instanceof Error ? error.message : 'The take could not be saved.'; takeError = true; }
  finally { takeBusy = false; render(); }
}
async function takeRequest(file: string, init: RequestInit, failure: string) {
  takeBusy = true; render();
  try {
    const response = await fetch(`/api/projects/${projectId}/takes/${file}`, init);
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || failure);
    await loadTakes(); takeNotice = ''; takeError = false;
  } catch (error) { takeNotice = error instanceof Error ? error.message : failure; takeError = true; }
  finally { takeBusy = false; render(); }
}
function sceneLinesMarkup(): string {
  const current = scene();
  return current?.lines.map(line => line.kind === 'direction' ? `<p class="direction ${line.id === activeLine ? 'active' : ''} ${prefs.listen ? 'listening' : ''}" data-line="${esc(line.id)}">${esc(line.text)}</p>` : `<article class="dialogue ${prefs.listen && !revealed.has(line.id) ? 'listening' : ''} ${line.character === prefs.role ? 'my-line' : ''} ${line.character === highlightedCharacter(prefs, prefs.role) ? 'character-highlight' : ''} ${line.id === activeLine ? 'active' : ''}" data-line="${esc(line.id)}"><div class="character-label">${esc(line.character)} ${line.character === prefs.role ? '<span>YOU</span>' : ''}</div>${lineHidden(prefs, line.character === prefs.role, revealed.has(line.id)) ? `<button class="hidden-line" data-action="reveal" data-id="${esc(line.id)}" aria-label="Reveal ${line.character === prefs.role ? 'your line' : 'this line'}">${prefs.hint ? `<span class="hint-text">${esc(firstLetters(line.text))}</span>` : '<span class="hidden-stroke"></span><span class="hidden-stroke short"></span>'}<small>Click to reveal ${line.character === prefs.role ? 'your line' : 'this line'}</small></button>` : `<p>${esc(line.text)}</p>`}</article>`).join('') || '<p class="empty-copy">Import a script or open the editor to begin.</p>';
}
function takeMarkup(): string {
  const scene = sceneTitle();
  const recording = !!recorder?.recording;
  const rows = takes.map(take => `<li class="take-row ${take.file === reviewing ? 'selected' : ''}">
      <input class="take-name" data-file="${esc(take.file)}" value="${esc(take.label)}" maxlength="100" aria-label="Name of this take" ${takeBusy ? 'disabled' : ''}>
      <span class="take-meta">${takeClock(take.ms)} · ${(take.bytes / 1024 / 1024).toFixed(1)} MB</span>
      <span class="take-actions"><button type="button" data-action="take-play" data-file="${esc(take.file)}">${take.file === reviewing ? 'Playing' : 'Play'}</button><a href="/api/projects/${esc(projectId)}/takes/${esc(take.file)}?download" download>Save</a><button type="button" data-action="take-delete" data-file="${esc(take.file)}" ${takeBusy ? 'disabled' : ''}>Delete</button></span>
    </li>`).join('');
  return `<div class="tape-stage">
      <div class="tape-frame ${recording ? 'is-recording' : ''}">
        <video id="tape-preview" muted playsinline autoplay></video>
        ${recorder ? '' : '<p class="tape-off">Your camera is off. Nothing is recorded until you turn it on.</p>'}
        ${prefs.tapeOverlay && screen === 'selftape' ? `<div class="tape-overlay" style="left:${prefs.tapeX}%;top:${prefs.tapeY}%"><button type="button" class="tape-grip" data-action="tape-drag" aria-label="Move the script. Drag it, or use the arrow keys." title="Drag to set your eyeline. Arrow keys nudge it.">⠿ Drag to your eyeline</button><div class="script-paper-scroll tape-lines ${result ? 'has-audio' : ''}">${sceneLinesMarkup()}</div></div>` : ''}
        ${countdown ? `<span class="tape-countdown" role="status">${countdown}</span>` : ''}
        ${recording ? `<span class="tape-live" role="status"><span class="tape-dot"></span>REC <span id="tape-clock">${takeClock(recorder!.elapsed)}</span></span>` : ''}
      </div>
      <div class="tape-controls">
        ${recorder
          ? recording
            ? '<button type="button" class="button primary" data-action="record-stop">Stop and keep this take</button>'
            : `<button type="button" class="button primary" data-action="record-start" ${countdown || takeBusy ? 'disabled' : ''}>${countdown ? 'Starting…' : 'Record a take'}</button><button type="button" class="button secondary" data-action="camera-off" ${countdown || takeBusy ? 'disabled' : ''}>Turn camera off</button>`
          : `<button type="button" class="button primary" data-action="camera-on" ${takeBusy ? 'disabled' : ''}>Turn on camera and microphone</button>`}
      </div>
      ${takeNotice ? `<p class="notice ${takeError ? 'error' : ''}" role="status">${esc(takeNotice)}</p>` : ''}
      <p class="tape-note">${result ? `Recording plays <strong>${esc(scene)}</strong> from the top and captures you against it.` : `<strong>${esc(scene)}</strong> has no audio yet. You can record, but there is no scene partner until you make the audio on the Rehearsal screen.`} Wear headphones, or the cast comes through your microphone twice. Takes stop on their own after ${TAKE_LIMIT_MS / 60000} minutes.${recorder && takeNeedsConverting(recorder.type) ? ' This browser records WebM; some casting sites want MP4, so convert before you send it.' : ''}</p>
    </div>
    <aside class="tape-script" aria-label="Script while recording"><h2>Your lines</h2>
      <div class="tape-script-controls">
        <label class="checkbox-label"><input type="checkbox" id="tape-overlay" ${prefs.tapeOverlay ? 'checked' : ''}> Put the script over the camera</label>
        <label class="checkbox-label"><input type="checkbox" id="tape-follow" ${prefs.follow ? 'checked' : ''}> Scroll with the scene</label>
        ${prefs.tapeOverlay ? '<button type="button" class="text-link" data-action="tape-centre">Put it back under the lens</button>' : ''}
      </div>
      ${prefs.tapeOverlay ? '' : `<div class="script-paper-scroll tape-lines">${screen === 'selftape' ? sceneLinesMarkup() : ''}</div>`}
      <p class="library-note">${prefs.tapeOverlay ? 'Drag the script until your eyes sit close to the lens. Arrow keys nudge it. Its place is kept with this project.' : 'Practice mode is used for a take, so the cast reads and your lines stay silent. Hide my lines, Listen only and First letters all apply here too.'}</p>
    </aside>
    <aside class="tape-takes"><h2>Takes <span>${takes.length}</span></h2>
      ${rows ? `<ul>${rows}</ul>` : '<p class="tape-empty">No takes yet. They are kept with this project, on this machine only, and are left out of project backups.</p>'}
      ${reviewing ? `<video class="tape-review" controls autoplay src="/api/projects/${esc(projectId)}/takes/${esc(reviewing)}"></video>` : ''}
    </aside>`;
}
const sceneTitle = () => { const current = scene(); return current ? pretty(current.title.replace(/^(INT\.?|EXT\.?)\s*/i, '')) : 'this scene'; };
function startScriptDrag(grip: HTMLElement, event: PointerEvent) {
  const overlay = grip.closest<HTMLElement>('.tape-overlay');
  const frame = grip.closest<HTMLElement>('.tape-frame');
  if (!overlay || !frame) return;
  grip.setPointerCapture(event.pointerId);
  const move = (moved: PointerEvent) => {
    const box = frame.getBoundingClientRect();
    if (!box.width || !box.height) return;
    prefs.tapeX = tapePercent(((moved.clientX - box.left) / box.width) * 100, prefs.tapeX);
    prefs.tapeY = tapePercent(((moved.clientY - box.top) / box.height) * 100, prefs.tapeY);
    // Move the element itself: a re-render in the middle of a drag would replace it.
    overlay.style.left = `${prefs.tapeX}%`;
    overlay.style.top = `${prefs.tapeY}%`;
  };
  const done = () => {
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', done);
    grip.removeEventListener('pointercancel', done);
    persist();
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', done);
  grip.addEventListener('pointercancel', done);
}
function syncTakePreview() {
  const video = document.querySelector<HTMLVideoElement>('#tape-preview');
  if (!video) return;
  if (recorder && video.srcObject !== recorder.preview) video.srcObject = recorder.preview;
  if (!recorder && video.srcObject) video.srcObject = null;
}
function applyScreen(focus = false) {
  document.querySelector<HTMLElement>('.workspace-grid')!.hidden = screen !== 'rehearsal';
  document.querySelector<HTMLElement>('.cast-screen')!.hidden = screen !== 'cast';
  const tape = document.querySelector<HTMLElement>('.selftape-screen');
  if (tape) tape.hidden = screen !== 'selftape';
  const library = document.querySelector<HTMLElement>('.projects-screen');
  if (library) library.hidden = screen !== 'projects';
  document.querySelectorAll<HTMLAnchorElement>('[data-screen]').forEach(link => {
    if (link.dataset.screen === screen) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  const heading = document.querySelector<HTMLElement>('#screen-title')!;
  const [title, blurb] = SCREEN_COPY[screen];
  heading.textContent = title;
  heading.nextElementSibling!.textContent = blurb;
  syncTakePreview();
  if (focus) { heading.focus({ preventScroll: true }); heading.scrollIntoView({ block: 'nearest', behavior: 'instant' }); }
}
window.addEventListener('hashchange', () => {
  const leaving = screen;
  screen = screenFromHash();
  // Navigating away from the self-tape screen gives the camera back.
  if (leaving === 'selftape' && screen !== 'selftape') void (recorder?.recording ? stopTake().then(closeCamera) : closeCamera());
  // Only the screen on show carries a copy of the script, so a second one never doubles the page.
  if (leaving !== screen && (leaving === 'selftape' || screen === 'selftape')) render();
  stopVoicePreview(); applyScreen(true);
  if (screen === 'rehearsal' && !audio.paused) requestAnimationFrame(() => syncActiveLine(true));
});
function chooseRole(name: string) {
  if (!parsed.characters.includes(name) || name === prefs.role || busy()) return;
  const previous = prefs.role; prefs.role = name;
  if (castingConfig.preferredActorVoice && prefs.cast[previous] === castingConfig.preferredActorVoice && !prefs.manualVoices[previous]) delete prefs.cast[previous];
  // A manually picked voice remains an explicit choice when changing roles.
  castDefaults(); invalidate();
}
function render() {
  const focused = document.activeElement instanceof HTMLElement && app.contains(document.activeElement) ? document.activeElement : null;
  const focusSelector = focused?.id ? `#${CSS.escape(focused.id)}` : focused ? ['data-action', 'data-character', 'data-voice', 'data-id', 'data-cast', 'data-gender'].filter(key => focused.hasAttribute(key)).map(key => `[${key}="${CSS.escape(focused.getAttribute(key)!)}"]`).join('') : '';
  const current = scene();
  const oldScroll = document.querySelector('.script-paper-scroll');
  const oldNav = document.querySelector('.scenes');
  const keepPosition = displayedSceneId === current?.id && displayedSource === prefs.source;
  const scrollTop = keepPosition ? oldScroll?.scrollTop || 0 : 0;
  const scrollLeft = keepPosition ? oldScroll?.scrollLeft || 0 : 0;
  const navLeft = oldNav?.scrollLeft || 0;
  const sidebarTop = document.querySelector('.sidebar')?.scrollTop || 0;
  displayedSceneId = current?.id || ''; displayedSource = prefs.source;
  const dialogue = current?.lines.filter(line => line.kind === 'dialogue') || [];
  const mine = dialogue.filter(line => line.character === prefs.role).length;
  app.innerHTML = `<div class="studio">
    <aside class="sidebar" aria-label="Project navigation">
      <a class="brand" href="#" aria-label="Script Glow home"><img class="brand-mark" src="/brand/script-glow-mark-v2.png" alt="" width="40" height="40"> script<span>glow</span><small>REHEARSAL STUDIO</small></a>
      <div class="sidebar-heading">YOUR WORKSPACE <span>01</span></div>
      <div class="project"><span class="project-icon">${icon('book')}</span><div><strong>${esc(prefs.name)}</strong><small>${parsed.scenes.length} scenes · ${parsed.characters.length} characters</small></div></div>
      <div class="section-label">SCENES <span>${String(parsed.scenes.length).padStart(2, '0')}</span></div>
      <nav class="scenes">${parsed.scenes.map((item, index) => { const yours = sceneIncludes(item, prefs.role); return `<button class="scene-tab ${current?.id === item.id ? 'selected' : ''} ${yours ? 'has-role' : ''}" data-action="scene" data-id="${esc(item.id)}" ${yours ? `title="${esc(prefs.role)} is in this scene"` : ''}><span class="scene-number">${String(index + 1).padStart(2, '0')}</span><span><strong>${esc(pretty(item.title.replace(/^(INT\.?|EXT\.?)\s*/i, '')))}</strong><small>${item.lines.filter(line => line.kind === 'dialogue').length} dialogue lines${yours ? ' · YOU' : ''}</small></span>${current?.id === item.id ? '<span class="scene-dot"></span>' : ''}</button>`; }).join('')}</nav>
      <div class="sidebar-bottom"><div class="local-badge"><span class="status-dot ${ttsOnline ? 'online' : ''}"></span> ${connectionChecked ? ttsOnline ? 'Voices connected' : 'Voices not connected' : 'Checking voices…'}</div><p>Your words stay yours.<br>Scripts & audio stay local.</p><button class="text-link" data-action="reconnect">Check connection ${icon('chevron', 12)}</button></div>
    </aside>
    <main class="main">
      <header class="topbar"><nav class="studio-menu" aria-label="Studio screens"><a href="#rehearsal" data-screen="rehearsal">Rehearsal</a><a href="#cast" data-screen="cast">Cast <span>${parsed.characters.length}</span></a><a href="#selftape" data-screen="selftape">Self-tape${takes.length ? ` <span>${takes.length}</span>` : ''}</a><a href="#projects" data-screen="projects">Projects</a></nav><div class="breadcrumb">${esc(prefs.name)}</div><p id="project-save-status" class="save-status" role="status" aria-live="polite"></p><button type="button" class="help-button" data-action="help" aria-haspopup="dialog">? Help</button><div class="private-pill"><span></span> PRIVATE STUDIO</div></header>
      <section class="page-heading"><div><p class="eyebrow">A LITTLE PRACTICE. A BETTER PERFORMANCE.</p><h1 id="screen-title" tabindex="-1">Make the scene yours<span>.</span></h1><p>Find your rhythm. Learn your lines. Be ready when it counts.</p></div><button class="button secondary" data-action="edit">${icon('edit', 17)} Edit script</button></section>
      ${notice ? `<div class="notice ${noticeError ? 'error' : ''}" role="${noticeError ? 'alert' : 'status'}"><span>${esc(notice)}</span><button data-action="dismiss" aria-label="Dismiss notification">${icon('close', 16)}</button></div>` : ''}
      ${connectionChecked && !ttsOnline ? `<div class="notice error voices-offline" role="status"><span><strong>Voices are not connected.</strong> Script Glow cannot make audio until its voice service is running.</span><span class="notice-actions"><button type="button" data-action="reconnect">Check again</button><button type="button" data-action="help">How to fix</button></span></div>` : ''}
      ${parsed.warnings.map(warning => `<div class="notice" role="status">${esc(warning)}</div>`).join('')}
      <div class="workspace-grid">
        <section class="script-panel" aria-label="Script scene"><div class="script-toolbar"><div><span class="live-dot"></span> ${String(parsed.scenes.indexOf(current!) + 1).padStart(2, '0')} <span class="muted">/ ${String(parsed.scenes.length).padStart(2, '0')}</span><span class="toolbar-divider"></span><span>THE SCRIPT</span></div><div class="reveal-controls"><label class="hide-control">${icon('eye', 16)} Hide <span class="wide-only">my lines</span> <input type="checkbox" id="hide-lines" ${prefs.hide ? 'checked' : ''} ${prefs.listen ? 'disabled' : ''}><span class="switch"></span></label><label class="hide-control" title="Hide the whole scene and rehearse by ear">Listen <span class="wide-only">only</span> <input type="checkbox" id="listen-only" ${prefs.listen ? 'checked' : ''}><span class="switch"></span></label></div></div>
          <div class="script-page ${result ? 'has-audio' : ''}" id="script-page"><div class="script-meta"><span>${esc(prefs.name.toUpperCase())}</span><span>${String(parsed.scenes.indexOf(current!) + 1).padStart(2, '0')}</span></div><h2>${esc(current?.title || 'Your next scene starts here')}</h2><div class="scene-rule"></div>
            ${sceneLinesMarkup()}
            <div class="end-scene"><span></span> END OF SCENE <span></span></div>
          </div><div class="script-footer"><span><span class="role-dot"></span> Your lines in sage</span><span>${dialogue.length} lines <span class="muted">·</span> ${mine} yours</span></div>
        </section>
        <aside class="settings-panel" aria-label="Rehearsal settings"><section class="settings-card"><div class="card-heading"><h2>Your part</h2><span class="mini-label">01</span></div><p>Step into your character.</p><label class="field-label" for="my-role">I’M PLAYING</label><select id="my-role" ${!parsed.characters.length || busy() ? 'disabled' : ''}>${parsed.characters.map(name => `<option value="${esc(name)}" ${prefs.role === name ? 'selected' : ''}>${esc(pretty(name))}</option>`).join('')}</select><div class="voice-note"><span class="avatar">${esc(prefs.role.slice(0, 1) || 'M')}</span><div><strong>${esc(prefs.cast[prefs.role] ? voiceLabel(prefs.cast[prefs.role]) : 'No voice connected')}</strong><small>${prefs.cast[prefs.role] === castingConfig.preferredActorVoice ? 'Your local cloned voice' : 'Assigned character voice'}</small></div>${prefs.cast[prefs.role] === castingConfig.preferredActorVoice ? icon('check', 16) : ''}</div></section>
          <section class="settings-card cast-card"><div class="card-heading"><h2>The cast</h2><span class="cast-count">${parsed.characters.length}</span></div><p>A voice for every character.</p><div class="cast-list"></div></section>
          <section class="settings-card render-card"><div class="card-heading"><h2>Set the pace</h2>${icon('wave', 19)}</div><label class="gap-label" for="line-gap">Pause between lines <strong id="gap-value">${prefs.gap.toFixed(1)}s</strong></label><input type="range" id="line-gap" min="0" max="5" step="0.5" value="${prefs.gap}" ${busy() ? 'disabled' : ''}><div class="range-labels"><span>Natural</span><span>Take your time</span></div><label class="checkbox-label"><input type="checkbox" id="directions" ${prefs.directions ? 'checked' : ''} ${busy() ? 'disabled' : ''}> Read stage directions</label>
          <button class="button primary render-button" data-action="render" ${busy() || !ttsOnline || !dialogue.length || !voices.length ? 'disabled' : ''}>${icon('wave', 17)} ${busy() ? 'Creating your scene…' : result ? 'Render scene again' : 'Render scene'} ${!busy() ? '<span>↗</span>' : ''}</button><p class="render-hint">Two tracks. Full cast + space for you.</p>
          <div id="job-progress" role="status" aria-live="polite">${job ? progressMarkup() : ''}</div></section>
          <section class="settings-card practice-card"><div class="card-heading"><h2>Practice</h2>${icon('eye', 19)}</div>
            <label class="checkbox-label"><input type="checkbox" id="first-letters" ${prefs.hint ? 'checked' : ''}> First letters of hidden lines</label>
            <label class="checkbox-label"><input type="checkbox" id="wait-for-me" ${prefs.wait ? 'checked' : ''}> Wait for me on my line</label>
            <label class="checkbox-label"><input type="checkbox" id="build-up" ${prefs.build ? 'checked' : ''}> Build up line by line</label>
            ${prefs.build ? `<div class="build-row"><label for="build-repeats">Times through each block</label><select id="build-repeats">${[1, 2, 3, 4, 5].map(times => `<option value="${times}" ${times === prefs.buildRepeats ? 'selected' : ''}>${times}×</option>`).join('')}</select><button type="button" class="text-link" data-action="build-restart">Start again</button></div>` : ''}
            <div class="loop-marks"><span>Repeat</span><button type="button" data-action="mark-a" class="${prefs.loopA ? 'enabled' : ''}" aria-pressed="${!!prefs.loopA}" ${!result ? 'disabled' : ''}>A</button><button type="button" data-action="mark-b" class="${prefs.loopB ? 'enabled' : ''}" aria-pressed="${!!prefs.loopB}" ${!result ? 'disabled' : ''}>B</button><button type="button" data-action="clear-marks" ${!prefs.loopA && !prefs.loopB ? 'disabled' : ''}>Clear</button></div>
            <p class="practice-hint">${practiceHint()}</p></section>
          <div class="practice-tip"><span>✦</span><p><strong>Leave a little room for yourself.</strong> Practice mode silences your character, keeping every cue right on time.</p></div>
        </aside>
      </div>
      <footer class="page-footer"><span>MADE FOR THE MOMENT BEFORE “ACTION.”</span><span>LOCAL VOICES. YOUR STORY.</span></footer>
    </main>
    <section class="player" aria-label="Scene audio player"><div class="player-scene"><span class="player-art">${icon('wave', 23)}</span><div><strong>${esc(current ? pretty(current.title.replace(/^(INT\.?|EXT\.?)\s*/i, '')) : 'No scene selected')}</strong><small id="player-status">${result ? 'Ready to rehearse' : busy() ? 'Rendering local voices…' : 'Render your scene to start listening'}</small></div></div><div class="playback"><div class="playback-actions"><button class="icon-button" data-action="cue-back" aria-label="Previous cue" title="Previous cue (left arrow)" ${!result ? 'disabled' : ''}>${icon('back', 17)}</button><button class="play-button" data-action="play" aria-label="${waitingFor ? 'Resume after your line' : audio.paused ? 'Play' : 'Pause'} scene" ${!result ? 'disabled' : ''}>${icon(audio.paused ? 'play' : 'pause', 21)}</button><button class="icon-button" data-action="cue-forward" aria-label="Next cue" title="Next cue (right arrow)" ${!result ? 'disabled' : ''}>${icon('forward', 17)}</button><button class="icon-button ${prefs.loop ? 'enabled' : ''}" data-action="loop" aria-label="Loop scene" aria-pressed="${prefs.loop}">${icon('loop', 17)}</button><select id="playback-rate" aria-label="Playback speed">${[0.75, 1, 1.25, 1.5].map(rate => `<option value="${rate}" ${rate === prefs.rate ? 'selected' : ''}>${rate}×</option>`).join('')}</select></div><div class="seek-row"><span id="current-time">${time(audio.currentTime)}</span><input id="seek" type="range" aria-label="Seek audio" min="0" max="${result?.duration || 1}" step="0.05" value="${audio.currentTime || 0}" ${!result ? 'disabled' : ''}><span id="duration">${time(result?.duration || 0)}</span></div></div><div class="player-right"><div class="mode-switch" role="group" aria-label="Rehearsal mode"><button data-action="mode-full" class="${prefs.mode === 'full' ? 'selected' : ''}" aria-pressed="${prefs.mode === 'full'}">Full cast</button><button data-action="mode-practice" class="${prefs.mode === 'practice' ? 'selected' : ''}" aria-pressed="${prefs.mode === 'practice'}">Practice <span>YOU’RE UP</span></button></div><div class="downloads">${result ? `<a href="${esc(result.fullUrl)}" download="${esc(prefs.name)}-full.wav">${icon('download', 13)} Full cast</a><a href="${esc(result.practiceUrl)}" download="${esc(prefs.name)}-practice.wav">${icon('download', 13)} Practice</a>` : '<span>Downloads appear after the audio is made</span>'}</div></div></section>
  </div>`;
  finishRenderUI();
  document.querySelector('.script-paper-scroll')?.scrollTo({ top: scrollTop, left: scrollLeft, behavior: 'instant' });
  document.querySelector('.scenes')?.scrollTo({ left: navLeft, behavior: 'instant' });
  document.querySelector('.sidebar')?.scrollTo({ top: sidebarTop, behavior: 'instant' });
  syncActiveLine(!audio.paused);
  updatePlaybackStatus();
  applyRate();
  const replacement = focusSelector ? app.querySelector<HTMLElement>(focusSelector) : null;
  if (replacement?.getClientRects().length && !replacement.matches(':disabled')) replacement.focus({ preventScroll: true });
}
function progressMarkup() {
  if (!job) return '';
  if (job.status === 'error') return `<div class="job-error">${esc(job.error || 'Render failed. Check the local engine and try again.')}</div>`;
  if (job.status === 'complete') return `<div class="job-complete">${icon('check', 14)} Both tracks ready · ${time(result?.duration || 0)}</div>`;
  return `<div class="job-label"><span>${job.status === 'queued' ? 'Queued for the local GPU' : `${job.completed} of ${job.total} lines generated`}</span><button data-action="cancel">Cancel</button></div><progress max="${job.total || 1}" value="${job.completed}"></progress><small class="cold-start">First render may take a few minutes.</small>`;
}
async function connect(restoreOnStartup = false) {
  const responses = await Promise.allSettled([api<{ tts: { ok: boolean } }>('/api/health'), api<{ voices: string[] }>('/api/voices'), api<{ casting: typeof castingConfig }>('/api/connections')]);
  profileReady = responses[2].status === 'fulfilled';
  if (responses[2].status === 'fulfilled') castingConfig = { ...castingConfig, ...responses[2].value.casting };
  else { notice = 'Connection profile unavailable. Existing voice assignments are preserved. Check connection before automatic casting.'; noticeError = true; }
  connectionChecked = true;
  ttsOnline = responses[0].status === 'fulfilled' && responses[0].value.tts.ok;
  voices = responses[1].status === 'fulfilled' ? responses[1].value.voices : [];
  const previousCast = JSON.stringify(prefs.cast);
  castDefaults();
  if (previousCast !== JSON.stringify(prefs.cast) || restoreOnStartup && generation === 0 && !result && !busy()) invalidate(true);
  persist(); render(); void guessNames();
}
async function renderScene(playWhenReady = false) {
  const startingProject = projectId;
  if (aiLoading) { flash('Local AI is checking names. Render when it finishes.'); return; }
  if (libraryBusy || !await saveProjectNow()) { flash(saveError || libraryError || 'Save the project before rendering.', true); return; }
  if (libraryBusy || startingProject !== projectId) return;
  const current = scene(); if (!current || busy()) return;
  const request = renderInputs(current);
  const cacheKey = JSON.stringify(request);
  invalidate(); notice = ''; noticeError = false;
  const token = generation;
  job = { id: '', status: 'queued', completed: 0, total: current.lines.filter(line => line.kind === 'dialogue' || prefs.directions).length }; render();
  try {
    const started = await api<{ jobId: string }>('/api/render', { method: 'POST', body: JSON.stringify({ ...request, projectId, renderKey: cacheKey }) });
    if (token !== generation) { void api(`/api/jobs/${encodeURIComponent(started.jobId)}/cancel`, { method: 'POST' }).catch(() => {}); return; }
    job.id = started.jobId;
    while (token === generation) {
      const update = await api<Job>(`/api/jobs/${encodeURIComponent(started.jobId)}`);
      if (token !== generation) return;
      job = update;
      if (update.status === 'complete') {
        if (!update.result) throw new Error('The engine finished without returning audio. Try rendering again.');
        result = update.result;
        completedScenes.delete(cacheKey); completedScenes.set(cacheKey, result);
        persistRenders();
        void refreshProjectList().catch(() => {});
        loadAudio(0, playWhenReady); render(); return;
      }
      if (update.status === 'error') { render(); return; }
      const progress = document.querySelector('#job-progress'); if (progress) progress.innerHTML = progressMarkup();
      const status = document.querySelector('#player-status'); if (status) status.textContent = `Rendering ${current.id === 'full-script' ? 'full script' : 'scene'}: ${job.completed}/${job.total} lines`;
      await new Promise(resolve => setTimeout(resolve, 1200));
    }
  } catch (error) { if (token === generation) { job = { ...job!, status: 'error', error: error instanceof Error ? error.message : 'Render failed' }; render(); } }
}
function loadAudio(position: number, resume: boolean) {
  if (!result) return;
  const version = ++audioLoadVersion;
  loadedMode = prefs.mode;
  audio.src = prefs.mode === 'full' ? result.fullUrl : result.practiceUrl;
  audio.playbackRate = prefs.rate;
  const apply = () => { if (version !== audioLoadVersion || !result) return; audio.currentTime = Math.min(position, result.duration); if (resume) void audio.play().catch(error => flash(error.name === 'NotAllowedError' ? 'Audio is ready. Your browser needs one more tap on Play.' : `Playback could not start: ${error.message}`, error.name !== 'NotAllowedError')); };
  audio.addEventListener('loadedmetadata', apply, { once: true }); audio.load();
}
function editScript() {
  const dialog = document.createElement('dialog'); dialog.className = 'editor-dialog';
  dialog.innerHTML = `<form method="dialog"><div class="editor-heading"><div><p class="eyebrow">SCRIPT WORKSHOP</p><h2>Get every line in place.</h2></div><button value="cancel" class="icon-button" aria-label="Close script editor">${icon('close')}</button></div><label class="field-label" for="script-name">PROJECT TITLE</label><input id="script-name" maxlength="100" value="${esc(prefs.name)}"><label class="field-label" for="script-source">SCRIPT SOURCE</label><p class="editor-help">Use INT./EXT. headings, uppercase character names above dialogue, or NAME: dialogue. Blank lines separate dialogue from action. Text PDFs only; scanned pages need OCR first.</p><textarea id="script-source" spellcheck="false">${esc(prefs.source)}</textarea><div id="parse-preview" class="parse-preview"></div><div class="editor-actions"><button type="button" class="text-link" id="export-source">Export source</button><button class="button secondary" value="cancel">Cancel</button><button type="button" id="save-script" class="button primary">Save script</button></div></form>`;
  document.body.append(dialog);
  const source = dialog.querySelector<HTMLTextAreaElement>('#script-source')!;
  dialog.querySelector('.editor-help')!.textContent = 'Scenes need their own heading line: INT./EXT., numbered shooting headings, SCENE 1, or a Fountain heading such as .THE GARDEN. For unrecognized scene breaks, insert # Scene title above each scene. The preview below shows the detected count before saving. Blank lines separate dialogue from action. Scanned PDFs need OCR first.';
  const preview = () => { const draft = parseScript(source.value); dialog.querySelector('#parse-preview')!.textContent = `${draft.scenes.length} scenes · ${draft.characters.length} characters · ${draft.scenes.reduce((sum, item) => sum + item.lines.filter(line => line.kind === 'dialogue').length, 0)} dialogue lines${draft.warnings.length ? ` — ${draft.warnings.join(' ')}` : ` · Cast: ${draft.characters.join(', ')}`}`; };
  source.addEventListener('input', preview); preview();
  dialog.querySelector('#save-script')!.addEventListener('click', () => { if (!mayCancelRender()) return; prefs.source = source.value; prefs.name = dialog.querySelector<HTMLInputElement>('#script-name')!.value.trim() || 'Untitled script'; parsed = parseScript(prefs.source); prefs.sceneId = parsed.scenes[0]?.id || ''; castDefaults(); invalidate(); notice = 'Script saved. Review the cast, then render your scene.'; noticeError = false; dialog.close(); render(); void guessNames(); });
  dialog.querySelector('#export-source')!.addEventListener('click', () => { const url = URL.createObjectURL(new Blob([source.value], { type: 'text/plain' })); const anchor = document.createElement('a'); anchor.href = url; anchor.download = `${prefs.name}.fountain`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); });
  dialog.addEventListener('close', () => dialog.remove()); dialog.showModal();
}
app.addEventListener('pointerdown', event => {
  const grip = (event.target as HTMLElement).closest<HTMLElement>('[data-action="tape-drag"]');
  if (grip) { event.preventDefault(); startScriptDrag(grip, event); }
});
app.addEventListener('click', async event => {
  const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (!target) {
    // Clicking a line moves the playhead to it, so play carries on from there.
    const line = (event.target as HTMLElement).closest<HTMLElement>('[data-line]');
    const cue = line && result?.cues.find(item => item.lineId === line.dataset.line);
    if (cue) { waitingFor = ''; audio.currentTime = cue.start; syncActiveLine(true); render(); }
    return;
  }
  const action = target.dataset.action;
  if (action === 'retry-save') {
    if (!libraryReady) { await openLibrary(); if (libraryReady) await connect(true); }
    else { try { if (libraryError) { await refreshProjectList(); libraryError = ''; } await saveProjectNow(); } catch (error) { libraryError = error instanceof Error ? error.message : 'Local library unavailable.'; } render(); }
    return;
  }
  if (action === 'recover-project') { await saveRecoveryCopy(); return; }
  if (libraryBusy || !libraryReady) return;
  if (action === 'choose-role') { chooseRole(target.dataset.character || ''); render(); return; }
  if (action === 'highlight-character') { prefs.highlightCharacter = target.dataset.character || ''; persist(); render(); return; }
  if (action === 'backup-project') {
    const exportingId = projectId, exportingName = prefs.name;
    try {
      if (!await saveProjectNow()) throw new Error(saveError || 'Save the project before exporting.');
      await api(`/api/projects/${exportingId}/backup-info`);
      const link = document.createElement('a'); link.href = `/api/projects/${exportingId}/backup`; link.download = `${exportingName}.sgbackup`; link.click();
      flash('Backup download started. Check your browser downloads for completion.');
    } catch (error) { flash(error instanceof Error ? error.message : 'Backup export failed.', true); }
    return;
  }
  if (action === 'restore-project') {
    const input = document.createElement('input'); input.type = 'file'; input.accept = '.sgbackup';
    input.addEventListener('change', () => { if (input.files?.[0]) void restoreProject(input.files[0]); }); input.click(); return;
  }
  if (action === 'guess-names') { void guessNames(); return; }
  if (action === 'apply-guesses') { applyGuesses(); return; }
  if (action === 'voice-preview') { void playVoicePreview(target.dataset.voice || ''); return; }
  if (action === 'play' || action === 'mode-full' || action === 'mode-practice') stopVoicePreview();
  if (action === 'import') { fileInput.click(); return; }
  if (action === 'edit') { editScript(); return; }
  if (action === 'help') { openHelp(); return; }
  if (action === 'render') { void renderScene(); return; }
  if (action === 'reconnect') { await connect(); flash(ttsOnline ? 'Voices connected.' : 'Still cannot reach the voice service. Open Help, then Troubleshooting.', !ttsOnline); return; }
  if (action === 'dismiss') notice = '';
  if (action === 'scene' || action === 'scope-script') {
    const id = action === 'scene' ? target.dataset.id! : 'full-script';
    if (id !== prefs.sceneId && mayCancelRender()) { prefs.sceneId = id; invalidate(true); }
    location.hash = '#rehearsal';
  }
  if (action === 'reveal') revealed.add(target.dataset.id!);
  if (action === 'loop') { prefs.loop = !prefs.loop; applyRate(); persist(); }
  if (action === 'cue-back' || action === 'cue-forward') { const to = stepCue(result?.cues, audio.currentTime, action === 'cue-forward' ? 1 : -1); if (to !== null) { waitingFor = ''; audio.currentTime = to; } }
  if (action === 'mark-a' || action === 'mark-b') { const key = action === 'mark-a' ? 'loopA' : 'loopB'; const here = currentCue()?.lineId || ''; prefs[key] = prefs[key] === here ? '' : here; applyRate(); persist(); }
  if (action === 'clear-marks') { prefs.loopA = ''; prefs.loopB = ''; applyRate(); persist(); }
  if (action === 'build-restart') { restartBuild(); if (result) audio.currentTime = (prefs.loopA && result.cues.find(item => item.lineId === prefs.loopA)?.start) || 0; }
  if (action === 'tape-drag') return;
  if (action === 'tape-centre') { prefs.tapeX = 50; prefs.tapeY = 78; persist(); render(); return; }
  if (action === 'camera-on') { await openCamera(); return; }
  if (action === 'camera-off') { await closeCamera(); return; }
  if (action === 'record-start') { startTake(); return; }
  if (action === 'record-stop') { await stopTake(); return; }
  if (action === 'take-play') { reviewing = reviewing === target.dataset.file ? '' : target.dataset.file!; render(); return; }
  if (action === 'take-delete') {
    const take = takes.find(item => item.file === target.dataset.file);
    if (!take || !confirm(`Delete ${take.label}? The recording is removed from this machine and cannot be recovered.`)) return;
    if (reviewing === take.file) reviewing = '';
    await takeRequest(take.file, { method: 'DELETE' }, 'The take could not be deleted.');
    return;
  }
  if (action === 'play') { if (!result) { if (!busy()) void renderScene(true); return; } if (waitingFor) releaseWait(); else if (loadedMode !== prefs.mode) loadAudio(audio.currentTime, true); else if (audio.paused) await audio.play().catch(error => flash(`Playback could not start: ${error.message}`, true)); else audio.pause(); }
  if (action === 'mode-full' || action === 'mode-practice') { const position = audio.currentTime; const resume = !audio.paused; prefs.mode = action === 'mode-full' ? 'full' : 'practice'; persist(); if (result && loadedMode !== prefs.mode) loadAudio(position, resume); }
  if (action === 'cancel') { invalidate(); notice = 'Render canceled. You can make changes and try again.'; }
  render();
});
app.addEventListener('input', event => {
  const target = event.target as HTMLInputElement;
  if (target.id === 'seek' && result) audio.currentTime = Number(target.value);
  if (target.id === 'line-gap') { const label = document.querySelector('#gap-value'); if (label) label.textContent = `${Number(target.value).toFixed(1)}s`; }
});
app.addEventListener('change', async event => {
  const target = event.target as HTMLInputElement;
  if (target.id === 'project-select') { await switchProject(target.value); return; }
  if (libraryBusy || !libraryReady) return;
  if (target.id === 'highlight-character') { prefs.highlightCharacter = target.value; persist(); render(); return; }
  if (target.id === 'character-color' || target.id === 'spoken-color') {
    const key = target.id === 'character-color' ? 'characterColor' : 'spokenColor';
    prefs[key] = safeColor(target.value, highlightDefaults[key]); persist(); render(); return;
  }
  if (target.id === 'scene-select') { if (mayCancelRender()) { prefs.sceneId = target.value; invalidate(true); } else target.value = prefs.sceneId; }
  if (target.id === 'follow-playback') { prefs.follow = target.checked; persist(); if (prefs.follow) syncActiveLine(true); return; }
  if (target.id === 'my-role') chooseRole(target.value);
  if (target.dataset.cast) {
    if (target.value !== prefs.cast[target.dataset.cast] && voiceOwners(target.value, target.dataset.cast, castCharacters(), prefs.cast, castingConfig.aliases).length) { render(); return; }
    prefs.cast[target.dataset.cast] = target.value; prefs.manualVoices[target.dataset.cast] = true; invalidate();
  }
  if (target.dataset.gender) { prefs.genders[target.dataset.gender] = target.value as GenderChoice; prefs.manualVoices[target.dataset.gender] = false; if (target.dataset.gender !== prefs.role) delete prefs.cast[target.dataset.gender]; castDefaults(); invalidate(); }
  if (target.id === 'line-gap') { prefs.gap = Number(target.value); invalidate(); }
  if (target.id === 'directions') { prefs.directions = target.checked; castDefaults(); invalidate(); }
  if (target.id === 'hide-lines') { prefs.hide = target.checked; revealed.clear(); persist(); }
  if (target.id === 'listen-only') { prefs.listen = target.checked; revealed.clear(); persist(); }
  if (target.dataset.file && target.classList.contains('take-name')) {
    const label = target.value.trim().slice(0, 100);
    if (!label) { render(); return; }
    await takeRequest(target.dataset.file, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label }) }, 'The take could not be renamed.');
    return;
  }
  if (target.id === 'tape-overlay') { prefs.tapeOverlay = target.checked; persist(); }
  if (target.id === 'tape-follow') { prefs.follow = target.checked; persist(); if (prefs.follow) syncActiveLine(true); }
  if (target.id === 'first-letters') { prefs.hint = target.checked; persist(); }
  if (target.id === 'wait-for-me') { prefs.wait = target.checked; if (!target.checked && waitingFor) waitingFor = ''; persist(); }
  if (target.id === 'build-up') { prefs.build = target.checked; restartBuild(); applyRate(); persist(); }
  if (target.id === 'build-repeats') { prefs.buildRepeats = Number(target.value); restartBuild(); persist(); }
  if (target.id === 'playback-rate') { prefs.rate = Number(target.value); applyRate(); persist(); }
  if (target.id !== 'seek') render();
});
fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0]; if (!file) return; fileInput.value = '';
  if (libraryBusy || busy()) return;
  if (file.size > 15 * 1024 * 1024) { flash('Choose a script smaller than 15 MB.', true); return; }
  importing = true; libraryBusy = true; notice = ''; render();
  try {
    if (!await saveProjectNow()) throw new Error(saveError || 'Finish saving the current project before importing another script.');
    let source: string;
    if (/\.pdf$/i.test(file.name)) {
      const bytes = new Uint8Array(await file.arrayBuffer()); let binary = ''; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      const imported = await api<{ text: string }>('/api/import', { method: 'POST', body: JSON.stringify({ name: file.name, data: btoa(binary) }) }); source = imported.text;
    } else if (/\.(txt|fountain)$/i.test(file.name)) source = await file.text();
    else throw new Error('Supported formats: .txt, .fountain, and text-based .pdf.');
    if (!source.trim()) throw new Error('No text found. Scanned PDFs need OCR before import.');
    const draft = { ...prefs, source, name: file.name.replace(/\.[^.]+$/, '').replace(/[_-]/g, ' '), cast: {}, genders: {}, manualVoices: {}, guesses: {}, sceneId: parseScript(source).scenes[0]?.id || '' };
    adoptProject(await createProject(draft)); await refreshProjectList(); notice = 'Script added as a new project. Your previous project and its audio remain saved.'; noticeError = false;
  } catch (error) { notice = error instanceof Error ? error.message : 'Import failed'; noticeError = true; }
  importing = false; libraryBusy = false; persist(); render(); void guessNames();
});
audio.addEventListener('timeupdate', () => {
  const position = audio.currentTime;
  const seek = document.querySelector<HTMLInputElement>('#seek'); if (seek && document.activeElement !== seek) seek.value = String(position);
  const currentTime = document.querySelector('#current-time'); if (currentTime) currentTime.textContent = time(position);
  const cue = currentCue(position);
  audio.playbackRate = cueRate(prefs, cue?.character);
  if (cue && cue.lineId !== resumedLine) resumedLine = '';
  if (prefs.build && !audio.paused && !buildDone) {
    const targets = buildList();
    const end = buildEnd(targets, buildStep);
    if (end !== null && position >= end) {
      const start = (prefs.loopA && result?.cues.find(item => item.lineId === prefs.loopA)?.start) || 0;
      const next = buildNext(buildStep, buildPass, prefs.buildRepeats, targets.length);
      buildStep = next.step; buildPass = next.pass; buildDone = next.done;
      audio.currentTime = start;
      if (buildDone) audio.pause();
      resumedLine = ''; render();
      return;
    }
  }
  const range = !prefs.build && markedRange();
  if (range && position >= range.end) { audio.currentTime = range.start; return; }
  if (!audio.paused && !recorder?.recording && shouldWait(prefs, cue, resumedLine)) { waitingFor = cue!.lineId; audio.pause(); render(); return; }
  if ((cue?.lineId || '') !== activeLine) syncActiveLine(true);
  updatePlaybackStatus();
});
function syncActiveLine(follow: boolean) {
  const cue = currentCue();
  activeLine = cue?.lineId || '';
  let activeElement: HTMLElement | undefined;
  document.querySelectorAll<HTMLElement>('[data-line]').forEach(element => {
    const active = element.dataset.line === activeLine;
    element.classList.toggle('active', active);
    element.classList.toggle('practice-turn', active && prefs.mode === 'practice' && cue?.character === prefs.role);
    if (active) { element.setAttribute('aria-current', 'true'); activeElement = element; }
    else element.removeAttribute('aria-current');
  });
  if (!follow || !prefs.follow || !activeElement) return;
  const scroll = document.querySelector<HTMLElement>('.selftape-screen:not([hidden]) .script-paper-scroll') ?? document.querySelector<HTMLElement>('.script-paper-scroll');
  if (!scroll) return;
  const frame = scroll.getBoundingClientRect();
  const block = activeElement.getBoundingClientRect();
  // Center each new cue, not only cues that have already left the viewport.
  // For dialogue taller than the pane, keep its beginning visible instead.
  const inset = Math.max(36, (scroll.clientHeight - block.height) / 2);
  const desired = scroll.scrollTop + block.top - frame.top - scroll.clientTop - inset;
  const top = Math.max(0, Math.min(desired, scroll.scrollHeight - scroll.clientHeight));
  if (Math.abs(top - scroll.scrollTop) > 2) scroll.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
}
document.addEventListener('keydown', event => {
  const grip = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-action="tape-drag"]');
  if (grip && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
    event.preventDefault();
    const step = event.shiftKey ? 5 : 1;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') prefs.tapeX = tapePercent(prefs.tapeX + (event.key === 'ArrowRight' ? step : -step), prefs.tapeX);
    else prefs.tapeY = tapePercent(prefs.tapeY + (event.key === 'ArrowDown' ? step : -step), prefs.tapeY);
    const overlay = grip.closest<HTMLElement>('.tape-overlay');
    if (overlay) { overlay.style.left = `${prefs.tapeX}%`; overlay.style.top = `${prefs.tapeY}%`; }
    persist();
    return;
  }
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || !result) return;
  const target = event.target as HTMLElement | null;
  // Typing, a menu, a link or a button keeps its own keys. A dialog owns the keyboard while it is open.
  if (target?.closest('input, textarea, select, button, a, [contenteditable="true"]') || document.querySelector('dialog[open]')) return;
  if (recorder?.recording) return;
  if (event.key === ' ') {
    event.preventDefault();
    if (waitingFor) releaseWait();
    else if (audio.paused) void audio.play().catch(error => flash(`Playback could not start: ${error.message}`, true));
    else audio.pause();
    render();
    return;
  }
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  const to = stepCue(result.cues, audio.currentTime, event.key === 'ArrowRight' ? 1 : -1);
  if (to === null) return;
  event.preventDefault(); waitingFor = ''; audio.currentTime = to; render();
});
// A take that runs to the end of the scene stops itself, so nothing records an empty room.
audio.addEventListener('ended', () => { if (recorder?.recording) void stopTake(); });
// Closing the tab or reloading gives the camera back without waiting for the page to die.
addEventListener('pagehide', () => { recorder?.release(); recorder = null; });
audio.addEventListener('seeked', () => syncActiveLine(true));
audio.addEventListener('play', () => { stopVoicePreview(); syncActiveLine(true); });
function practiceHint(): string {
  if (waitingFor) return 'Waiting for you. Press Space when you have said your line.';
  if (prefs.build) {
    const targets = buildList();
    if (!result) return 'Build up needs the scene audio. Make it on this screen first.';
    if (!targets.length) return 'Build up starts once the scene has lines to learn.';
    if (buildDone) return `Whole scene learned, ${targets.length} of ${targets.length}. Press Start again to go round once more.`;
    return `Learning up to line ${buildStep + 1} of ${targets.length}, time ${buildPass} of ${prefs.buildRepeats}. It grows by one of your lines each time.`;
  }
  if (prefs.loopA && prefs.loopB) return prefs.loop ? 'Repeating the marked exchange.' : 'Marked. Press the loop button to repeat that exchange.';
  if (prefs.loopA || prefs.loopB) return `Play to the other end of the exchange, then press ${prefs.loopA ? 'B' : 'A'}.`;
  if (!result) return 'Make the audio to use these controls.';
  return 'Space plays and pauses. Left and right arrows step one cue.';
}
function updatePlaybackStatus() {
  const status = document.querySelector('#player-status');
  if (!status || !result) return;
  const cue = currentCue();
  status.textContent = waitingFor ? 'Your turn — press Space when you are done' : audio.paused ? 'Ready to rehearse' : cue ? prefs.mode === 'practice' && cue.character === prefs.role ? 'Your turn — speak your line' : `${pretty(cue.character)} is speaking` : 'Ready for the next cue';
}
function updatePlayButton() { const button = document.querySelector('[data-action="play"]'); if (button) { button.innerHTML = icon(audio.paused ? 'play' : 'pause', 21); button.setAttribute('aria-label', `${audio.paused ? 'Play' : 'Pause'} ${scene()?.id === 'full-script' ? 'full script' : 'scene'}`); } updatePlaybackStatus(); }
audio.addEventListener('play', updatePlayButton); audio.addEventListener('pause', updatePlayButton); audio.addEventListener('ended', updatePlayButton);
audio.addEventListener('error', () => {
  if (!audio.getAttribute('src') || !result) return;
  const failed = result;
  for (const [key, entry] of completedScenes) if (entry.fullUrl === failed.fullUrl || entry.practiceUrl === failed.practiceUrl) completedScenes.delete(key);
  invalidate(); persistRenders();
  flash('Audio could not load. Its ready badge has been cleared. Check the local server and reopen the project, or render this scene again.', true);
});
render(); void openLibrary().then(() => connect(true));
