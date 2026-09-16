# Desktop and rehearsal rollout

Status: design and safety checkpoint, 2026-09-14. Feature implementation has not started. The user requested the complete proposed rollout; the security-first lifecycle requires acknowledgment of the boundaries below before implementation and review approval before committing.

## Goal

Make Script Glow straightforward to install and use with separately configured Chatterbox, optional Ollama, and optional WhisperX. Preserve the existing working installation, all projects, voice assignments, and rendered audio. Ship useful increments rather than replacing the application in one rewrite.

The first batch covers in-app Connections, project management, and Windows desktop packaging. Later batches add manual rehearsal tools, personal-voice guidance, optional microphone cueing, and self-tape recording. All seven phases below are in the roadmap; completing the first batch does not complete the request.

## Priority order

Phase numbers below are names, not the build order. Build in this order instead:

| Order | Phase | Why now |
|-------|-------|---------|
| 1 | Phase 4, practice controls | The one confirmed user is the owner. This is what he uses every day. No new trust boundary, no install, no external service. |
| 2 | Phase 7, self-tape recording | The only phase that produces a thing the actor sends to somebody. The app is already the off-camera reader, which is the hard part of a self-tape. Needs the Phase 4 wait and resume states. |
| 3 | Phase 2, project essentials | Small and safe. Build the resume-last-project-and-position part first; rename, duplicate, and archive can wait. |
| 4 | Phase 1, Settings and Connections | The gate for a second user. Build it when a second person actually tries to install, not before. |
| 5 | Phase 5, personal voice | Small once Phase 1 exists. Selecting a registered voice is a short job. |
| 6 | Phase 3, desktop installer | The largest cost in the roadmap: Rust toolchain, packaging, migration, signing. It only pays off if strangers arrive. Wait for a request for an installer. |
| 7 | Phase 6, WhisperX cueing | Highest cost and lowest certainty. Speech-to-text cannot reliably prove the right line was spoken. Phase 4 manual cueing covers almost all of the benefit. Defer with no date. |

Reason for the order: the public release on 2026-09-15 has produced no traffic yet. Work aimed at unknown future users is speculative. Work the owner uses tomorrow is not.

## Verified starting point

- TypeScript/Vite UI, Express backend, durable versioned JSON project manifests and WAV files. No Rust shell exists yet.
- Project import/library, autosave, scene selection, full/practice renders, backups, character highlights, spoken-line highlights, soft follow, and dedicated Cast screen already exist.
- Connections load from an operator-authored file at startup. There is no writable Connections API or settings screen.
- Local Chatterbox supports named voices and WAV generation, but has no voice-registration/upload endpoint. WhisperX is health-checked; the app does not yet record/transcribe rehearsal audio.
- Baseline: `npm test` passed 62 tests. Both `npm audit` and `npm audit --omit=dev` reported zero vulnerabilities. These checks are not a complete security review.
- Git has 4 commits on `main`, pushed to the public repository `Mariano215/script-glow`. Version 0.1.0 was released with a README and a demo video on 2026-09-15. Phase 0 is complete.
- Rust tooling is not installed at the standard user location or available on PATH. Windows C++ Build Tools, a Windows SDK, and WebView2 are present; actual compilation must establish compatibility.

## Safety boundaries requiring acknowledgment

1. Scripts, voice references, and microphone audio are private user content. Send only the requested content to explicitly configured services. No automatic cloud fallback, model download, public sharing, or bundled personal voice.
2. Writable settings introduce a new trust boundary. Before exposing them, restrict requests to the owned app origin and use per-launch session protection. Merely accepting any localhost port is insufficient. Reject credentials in URLs, redirects, unsupported schemes, oversized responses, and arbitrary endpoint paths. Connection tests call only adapter-defined routes. Explicitly show the destination server to the user.
3. Microphone capture is optional and starts only after explicit user action/permission. Explain that captured speech goes to the selected WhisperX server. The app does not retain raw rehearsal recordings by default; remote server logging/retention is outside the app's control. Release the microphone on stop, navigation, errors, and shutdown. Bound capture duration and upload size.
4. Desktop migration copies and verifies projects, renders, and the private connection profile. Never delete originals or overwrite an existing target silently. Packaging must exclude personal config, scripts, caches, renders, and the owner's voice sample.
5. Rust owns the backend helper lifecycle. No arbitrary shell command capability is exposed to web content. Never attach to an unrelated process occupying a port. Limit navigation and content sources; protect private audio/download routes as well as JSON APIs. Loopback access is not a substitute for authentication.
6. Changes to service configuration must not switch engines halfway through a render or inference task. Preserve completed audio; separate newly generated cache entries when engine identity changes. Keep current legacy cache compatibility only for the unchanged existing engine.
7. Name-based character gender suggestions remain editable guesses, not factual assertions. Script/model text cannot modify settings, execute tools, or determine filesystem paths.

Implementation will put a concise threat-model comment at the primary service/settings entry point before adding behavior. These boundaries apply across all phases, with tests for each new trust boundary.

## Architecture decisions

- Keep the existing TypeScript UI and Node backend. Add a small Tauri v2 Rust shell, not a full Rust rewrite.
- Bundle the Node runtime, backend files, production dependencies, and built UI. Friends should not need Node or Rust installed. Keep the PDF subprocess and platform-native PDF dependencies intact; avoid a single-file JS packager in the first iteration.
- Use explicit writable application-data paths separate from installed resources. Keep current repository paths working for browser/development use.
- The desktop shell starts an owned loopback backend on an available port, verifies readiness using a launch-specific secret, and opens only that app. Authentication must support audio range requests and downloads without exposing secrets in URLs or logs. Privileged IPC stays narrow and unavailable to unrelated navigation.
- Persist the last project and desktop preferences on the server/app-data side. Random ports change browser origins, so localStorage alone cannot restore desktop state reliably.
- Keep Chatterbox, Ollama, and WhisperX external. Users can configure their existing servers; the actor's current endpoints and preferred voice remain private installation settings.
- Continue versioned atomic JSON storage. No SQL migration is needed for this scope. Separate project display name from script title so renaming does not invalidate a full-script render.

Sources: [Tauri architecture](https://v2.tauri.app/concept/architecture/), [bundling a Node sidecar](https://v2.tauri.app/learn/sidecar-nodejs/), [localhost security considerations](https://v2.tauri.app/plugin/localhost/), [platform prerequisites](https://v2.tauri.app/start/prerequisites/), [distribution](https://v2.tauri.app/distribute/).

## Phase 0 — protect the baseline (done, 2026-09-15)

Tasks:

1. Review tracked candidates for secrets, private samples, personal infrastructure references, and unsupported distribution claims. Leave local data and unrelated work untouched.
2. Run tests, build, and both isolated browser suites. Record screenshots and project/render inventory without mutating production data.
3. Present security/backend review findings. Fix critical/high findings; obtain approval of remaining findings before a conventional baseline commit. No push or public release in this phase.

Acceptance: reproducible green baseline, private assets excluded, existing production projects/renders unchanged. A passing dependency audit alone does not satisfy the review.

## Phase 1 — Settings / Connections

Tasks:

1. Add a top-level Settings screen with Chatterbox URL, optional Ollama URL/model, optional WhisperX URL, and explicit Test/Save actions.
2. Add bounded adapter tests: discover Chatterbox voices, list already installed Ollama models, and check WhisperX health. No test should synthesize speech or download a model implicitly.
3. Add atomic revision-checked config writes, failure recovery, and an active-job guard. Keep unsaved edits separate from the effective profile.
4. Refresh voices and casting state after a successful save. Preserve compatible manual choices; clearly mark unavailable voices instead of silently remapping them.
5. Show connected/disconnected/unconfigured states and actionable errors. Allow manual casting and previously rendered playback with optional services offline.

Files: `server/connections.js`, `server/app.js`, `server/index.js`; new `server/request-security.js`; `src/main.ts`, `src/casting.ts`; new `src/settings.ts`, `src/settings.css`; `tests/connections.test.js`; new `tests/request-security.test.js`, `verification/connections-settings.mjs`; `docs/connections.md`, `README.md`.

Acceptance: a fresh user can configure supported servers without editing JSON; config survives restart; conflicting edits are rejected; failed saves retain the old working profile; an unrelated localhost origin cannot read private data or mutate settings; switching engines cannot reuse mismatched line-cache entries; the actor's existing profile and durable renders remain usable.

## Phase 2 — project essentials

Tasks:

1. Add Rename, Duplicate, Archive, and an archived-project view with Restore. Archive never deletes audio.
2. Introduce backward-compatible display-name/archive metadata. Keep screenplay title and render inputs unchanged by cosmetic project edits.
3. Duplicate into a fresh project ID, copying and validating owned render assets with new local URLs. Failure leaves the source untouched and no partially visible project.
4. Persist last project, scene, playback mode, and position. Throttle bookmarks and flush on pause/switch; resume paused, not unexpectedly playing.

Files: `server/projects.js`, `server/app.js`, `src/main.ts`, `src/projects.css`; existing project tests plus new `tests/project-management.test.js`, `verification/project-management.mjs`; relevant project docs and `README.md`.

Acceptance: rename preserves all renders; duplicate needs no new TTS and does not share mutable metadata; archived projects can be restored; closing/reopening restores the correct scene/position; stale revisions cannot overwrite another tab's edits; old manifests and backups remain readable.

## Phase 3 — installable desktop application

Tasks:

1. Install the required Rust build toolchain; add minimal Tauri shell, restricted capabilities, lifecycle management, and single-instance behavior.
2. Introduce explicit runtime/data/config paths. Stage only allowlisted distributable resources with platform-correct Node/native dependencies and notices.
3. Implement secure helper startup/readiness, port collision handling, shutdown, and stable desktop preferences.
4. Offer explicit copy-and-verify migration from the existing installation. Preserve original files and private configuration; show progress and actionable failures.
5. Build a Windows installer and test the actual WebView application. Add platform-specific packaging for macOS/Linux and validate on those systems when runners/devices are available.

Files: new `src-tauri/Cargo.toml`, `src-tauri/build.rs`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`, `src-tauri/src/main.rs`, `src-tauri/src/lib.rs`; new `scripts/desktop-resources.mjs`, `server/runtime-paths.js`, `tests/runtime-paths.test.js`, desktop lifecycle/migration tests, `docs/desktop.md`; `package.json`, lockfile, `.gitignore`, server entry points. Add icon derivatives from the existing approved mark, not a new logo direction.

Acceptance: a Windows machine without Node/Rust can install, launch offline, import PDFs repeatedly, play/seek/download audio, back up/restore projects, and close without orphan helper processes. Migration preserves render bytes. Occupied ports and third-party localhost requests fail safely. Installer contains no personal data. Existing browser mode remains functional. Do not label macOS/Linux or clean-machine Windows testing as verified until actually exercised. Signing/notarization may require separate credentials; do not claim an unsigned installer is warning-free.

## Phase 4 — manual practice controls

Built on `feature/practice-controls`, verified by `node verification/practice-controls.mjs`: all tasks below. The Reveal control is two independent choices rather than one three-level control, because first letters turned out to be a second question. Which lines are covered is Hide my lines or Listen only; what a covered line shows is blank strokes or first letters. They compose, so listen only with first letters gives prompts for the whole scene.

Tasks:

1. Extract deterministic playback control with explicit paused, playing, and waiting states.
2. Add previous/next cue, optional wait-for-me at the user's turn, and Space/manual resume. Do not capture shortcuts while typing, on a focused control, or while a dialog is open. Previous restarts the cue already under way and only steps back when it has barely begun, so a repeated press works like any player.
3. Add the Reveal controls: Hide my lines, Listen only, and First letters for whatever is covered. Listen only means the user hears the scene and sees no dialogue at all. Hide the text visually, but keep the elements in the page, so scroll position, soft follow, and the current-line highlight keep working and the layout does not jump. A per-line Show button reveals one line without leaving the level.
4. Add selected-exchange A/B looping. A and B name lines, not seconds, so a re-render at a different length keeps the range. The marked span replaces the whole-file loop while it is set. Keep full screenplay geometry and separate personal/spoken highlights.
5. Store practice preferences per project, including the Reveal level, without modifying audio render identity. Reset transient state on project/scene changes and recover from audio errors.
6. Keep the actor's own pause at 1x. In practice mode their line is a baked silence, so playing the file faster would shorten the space they speak into. Every other cue follows the chosen speed. In full cast the app reads their line aloud, so there it follows the speed like any other line.
7. Add additive rehearsal: the actor's first line, repeated, then the first and second, and so on, each block starting from the top because recalling from the beginning is the point. Growing by the actor's own lines carries the cues before them along.
8. Let a click on a line move the playhead to it, so play carries on from there.
9. Mark every scene in the sidebar where the actor appears, including a scene where a stage direction names them but they never speak. Being named inside another character's dialogue is not an appearance. Give the mark text as well as colour.

Files: new `src/playback.ts`, `tests/playback.test.ts`, `verification/practice-controls.mjs`; `src/main.ts`, `src/screenplay.css`, `src/style.css`; project preference validation and tests.

Acceptance: cue navigation and waits work at all offered playback rates, including delayed time updates; resume skips the user's silent span correctly; looping respects selected boundaries; hidden lines stay hidden until requested; at the hidden level no dialogue text is readable on screen or in a screenshot, and the scene still plays, follows, and highlights the current line; keyboard/mouse controls agree; a speed change never shortens the actor's own pause in practice mode and always applies in full cast; scene marks follow a change of role; no new TTS request is needed for these controls; mobile and desktop screenshots preserve screenplay layout.

## Phase 5 — personal voice setup

Tasks:

1. Add a My voice selector from the connected server's actual voice list and a preview/test path with clear generation status.
2. Provide wrapper-specific reference-audio setup instructions, ownership/permission confirmation, and Refresh voices after server setup.
3. Keep the generic install free of personal defaults and samples; preserve the existing local preferred voice.

Files: Settings/Cast UI, `src/casting.ts`, connection validation/tests; new `docs/personal-voice.md`; isolated personal-voice browser checks.

Acceptance: users can select an already registered personal voice and cast themselves without source/config edits. Unsupported registration shows instructions, not a nonfunctional upload button. No private sample enters a public bundle or ordinary project backup.

In-app recording/upload for voice registration remains deferred until a supported registration adapter exists. The current Chatterbox server has no upload route; implementing one would expand the service scope and needs a separate explicit design. This does not block choosing an existing personal voice or microphone rehearsal in Phase 6.

## Phase 6 — optional WhisperX-assisted cueing

Tasks:

1. Add explicit microphone permission/start/stop and bounded turn capture. Reuse reliable manual wait/resume as the fallback.
2. Add a bounded transcription adapter for the existing multipart WhisperX contract; serialize GPU work against TTS/AI tasks.
3. Detect the end of an utterance, transcribe, and conservatively decide whether to advance. A silence detector alone does not establish that the expected line was spoken.
4. Show listening/transcribing/retry states and always expose manual advance. Cancel stale work on navigation; discard temporary audio after processing.

Files: new `src/microphone.ts`, `server/transcription.js`, `tests/transcription.test.js`, microphone/playback tests, `verification/whisperx-practice.mjs`; server routes, playback/Settings UI, desktop microphone configuration and docs.

Acceptance: permission denial, empty speech, partial/wrong lines, slow/offline STT, project switches, and GPU contention cannot trap playback or advance the wrong project. No microphone starts automatically. No raw recording persists by default. Real WebView microphone checks supplement mocked tests; local live audio testing requires the user's explicit recording action.

## Phase 7 — self-tape recording

Built on `feature/practice-controls`, verified by `node verification/self-tape.mjs`: all tasks below.
The take is written in the best container the browser can actually produce, MP4 first. A stalled
camera gives up after 15 seconds rather than leaving a button that never comes back.
Navigation is now four top menu items: Rehearsal, Cast, Self-tape and Projects. Saved projects,
imports and backups moved off the sidebar onto the Projects screen, so the sidebar holds the
workspace and its scenes only.


Record the actor performing a scene against the existing cast playback, then save the take as a local video file the actor can submit.

Tasks:

1. Add an explicit Record button on the rehearsal screen. Camera and microphone start only after the user presses it and grants permission. Reuse the Phase 6 permission, stop, and release rules, with camera added.
2. Record with the browser `MediaRecorder` API to a single local file. Do not stream video to any server. Check the accepted container first: casting sites usually want `.mp4`, and `MediaRecorder` support for `video/mp4` varies by browser. Confirm `MediaRecorder.isTypeSupported('video/mp4')` before choosing WebM, because a take nobody can upload is a take nobody wants. Reuse the Phase 4 paused/playing/waiting playback states so the take starts, waits, and ends with the scene.
3. Mix the cast audio into the take. Route the rendered WAV playback and the microphone into one `AudioContext` destination, and combine that track with the camera track.
4. Store takes per project under a `takes/` folder. The name on disk is generated here, never sent by the browser; the readable name the actor gives a take is kept beside it and is what a saved copy is called. List, play, rename, and delete takes. Deleting a take never touches renders or the project manifest.
5. Add a countdown before recording starts and a hard duration cap.
6. Record in practice mode whatever the rehearsal screen was set to, and put the choice back afterwards. Show the scene beside the camera, and let the actor move it over the camera so their eyeline stays near the lens. The script follows the scene on its own. Show a clear recording indicator whenever the camera is live.

Files: new `src/selftape.ts`, `tests/selftape.test.ts`, `verification/self-tape.mjs`; `server/projects.js` for take storage and listing; `src/main.ts`, `src/style.css`; `docs/self-tape.md`.

Acceptance: a take plays back with the actor and the cast audible together and in sync. Permission denial, device unplug, project switch, and navigation stop the recording and release the camera. No take leaves the machine. A failed or cancelled take leaves no partial file visible. Takes are excluded from installers and from ordinary project backups unless the user exports them.

Depends on Phase 4 playback states. Phase 6 microphone cueing is optional for this phase; a self-tape can use manual cue advance.

## Verification commands

Existing baseline commands, all run against this repo:

```powershell
npm test
npm run build
npm audit
node verification/project-library.mjs
node verification/studio-workspace.mjs
```

New test files are planned, not currently present. After each corresponding phase implements them:

```powershell
node --test tests/request-security.test.js tests/connections.test.js
node verification/connections-settings.mjs
node --test tests/project-management.test.js
node verification/project-management.mjs
node --test tests/runtime-paths.test.js
npm run desktop:build
node --test tests/playback.test.ts
node verification/practice-controls.mjs
node --test tests/transcription.test.js
node verification/whisperx-practice.mjs
node --test tests/selftape.test.ts
node verification/self-tape.mjs
```

`desktop:build` will be added with desktop scaffolding. Expected result: tests exit 0, strict TypeScript/build succeeds, isolated browser suites produce screenshots, and the desktop build produces a platform installer. Creating an installer is not equivalent to validating it on a clean machine.

Every feature starts with a failing targeted test, then the smallest implementation. Use temporary project/config storage and mocked services in automated suites. Never use production project mutations or real GPU inference as incidental test fixtures. Before any production restart, confirm process ownership and no active render, then compare project/render inventory afterward.

## Deferred / not authorized by this rollout

Docker orchestration; hosted accounts/sync; cloud-provider billing and API-key storage; full Rust backend rewrite; automatic model/voice downloads; public release or push; changes to the external inference servers; automatic or unattended self-tape capture (Phase 7 covers user-started recording only); uploading or sharing takes to any casting service; unsupported generic voice upload. Signing/notarization credentials and native test devices may be external release prerequisites.

## Handoff checkpoint

Requested acknowledgment: proceed with the listed scope and safety boundaries, particularly explicit microphone consent, configured-server-only transfers, and non-destructive desktop migration. No feature code, toolchain install, baseline commit, or production changes have occurred during preparation of this plan.
