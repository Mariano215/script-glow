# Desktop and rehearsal rollout

Status: design and safety checkpoint, 2026-09-14. Feature implementation has not started. The user requested the complete proposed rollout; the security-first lifecycle requires acknowledgment of the boundaries below before implementation and review approval before committing.

## Goal

Make Script Glow straightforward to install and use with separately configured Chatterbox, optional Ollama, and optional WhisperX. Preserve the existing working installation, all projects, voice assignments, and rendered audio. Ship useful increments rather than replacing the application in one rewrite.

The first batch covers in-app Connections, project management, and Windows desktop packaging. Later batches add manual rehearsal tools, personal-voice guidance, and optional microphone cueing. All six phases below are in the roadmap; completing the first batch does not complete the request.

## Verified starting point

- TypeScript/Vite UI, Express backend, durable versioned JSON project manifests and WAV files. No Rust shell exists yet.
- Project import/library, autosave, scene selection, full/practice renders, backups, character highlights, spoken-line highlights, soft follow, and dedicated Cast screen already exist.
- Connections load from an operator-authored file at startup. There is no writable Connections API or settings screen.
- Local Chatterbox supports named voices and WAV generation, but has no voice-registration/upload endpoint. WhisperX is health-checked; the app does not yet record/transcribe rehearsal audio.
- Baseline: `npm test` passed 62 tests. Both `npm audit` and `npm audit --omit=dev` reported zero vulnerabilities. These checks are not a complete security review.
- Git has no commits. Current source is untracked; no baseline commit or push has been made.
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

## Phase 0 — protect the baseline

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

Tasks:

1. Extract deterministic playback control with explicit paused, playing, and waiting states.
2. Add previous/next cue, optional wait-for-me at the user's turn, and Space/manual resume. Do not capture shortcuts while typing or using a dialog.
3. Add first-letter hints and selected-exchange A/B looping. Keep full screenplay geometry and separate personal/spoken highlights.
4. Store practice preferences per project without modifying audio render identity. Reset transient state on project/scene changes and recover from audio errors.

Files: new `src/playback.ts`, `tests/playback.test.ts`, `verification/practice-controls.mjs`; `src/main.ts`, `src/screenplay.css`, `src/style.css`; project preference validation and tests.

Acceptance: cue navigation and waits work at all offered playback rates, including delayed time updates; resume skips the user's silent span correctly; looping respects selected boundaries; hidden lines stay hidden until requested; keyboard/mouse controls agree; no new TTS request is needed for these controls; mobile and desktop screenshots preserve screenplay layout.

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
```

`desktop:build` will be added with desktop scaffolding. Expected result: tests exit 0, strict TypeScript/build succeeds, isolated browser suites produce screenshots, and the desktop build produces a platform installer. Creating an installer is not equivalent to validating it on a clean machine.

Every feature starts with a failing targeted test, then the smallest implementation. Use temporary project/config storage and mocked services in automated suites. Never use production project mutations or real GPU inference as incidental test fixtures. Before any production restart, confirm process ownership and no active render, then compare project/render inventory afterward.

## Deferred / not authorized by this rollout

Docker orchestration; hosted accounts/sync; cloud-provider billing and API-key storage; full Rust backend rewrite; automatic model/voice downloads; public release or push; changes to the external inference servers; automatic self-tape capture; unsupported generic voice upload. Signing/notarization credentials and native test devices may be external release prerequisites.

## Handoff checkpoint

Requested acknowledgment: proceed with the listed scope and safety boundaries, particularly explicit microphone consent, configured-server-only transfers, and non-destructive desktop migration. No feature code, toolchain install, baseline commit, or production changes have occurred during preparation of this plan.
