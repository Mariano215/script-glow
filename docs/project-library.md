# Durable project library — design and implementation plan

Goal: retain multiple scripts, their casting/settings, and every completed scene render on disk; switching scenes/projects and reopening in a clean browser must restore compatible audio without regeneration. Export/restore must transfer a whole project with its audio.

Scope is the next roadmap item (project library/backup), not microphone rehearsal, OCR, or other later features.

## Architecture and contracts

Use a local filesystem library under `data/projects/`, separate from `.cache`. Each UUID project has a versioned JSON manifest and owned WAVs. Atomic manifest replacement, serialized per-project writes, and optimistic preference revisions prevent partial writes and stale-tab overwrite. No automatic eviction of project files; no delete UI in this increment. Keep previous manifest for recovery. UUID names only; input strings never become paths.

- `GET /api/projects` -> `{projects:[{id,name,updatedAt,renderCount}],warnings?:string[]}`. Bounded list (up to 1000) with explicit capacity/error, no silent truncation.
- `POST /api/projects` `{id?:uuid,preferences}` -> project document, 201. Optional client UUID gives idempotent creation/recovery. Repeated matching ID must never overwrite another saved project.
- `GET /api/projects/:id` -> `{id,revision,createdAt,updatedAt,preferences,renders:[{key,result}],warnings?:string[]}`.
- `PUT /api/projects/:id` `{revision,preferences}` -> updated project document; stale revision ->409, no overwrite. Preferences match current frontend shape; validate source/name/maps/settings with bounds. Render attachment does not increment preference revision.
- `POST /api/projects/:id/renders` `{key,result}` imports an existing completed local cache render for migration; server copies verified local WAVs, replaces URLs with `/api/projects/:id/audio/:filename`, returns `{key,result}`. Missing legacy files ->404, never invent success. No arbitrary file reads/URLs.
- `POST /api/render` adds optional `{projectId,renderKey}` to existing request. If present, renderer attaches durable files/metadata BEFORE reporting complete. Existing legacy render contract stays supported. Validate render key against request so compatibility metadata cannot misrepresent audio.
- `GET /api/projects/:id/audio/:filename` supports ordinary browser audio/range/downloads.
- `GET /api/projects/:id/backup` streams a `.sgbackup` file including versioned manifest + all referenced audio. `POST /api/projects/restore` accepts application/octet-stream and streams into a fresh staging directory, validates bounded manifest, file lengths/hashes/WAV headers and no traversal; publishes a new UUID project only after all content verifies. Never overwrites existing projects. Format is a documented length-framed binary bundle, not ZIP; no new archive dependencies. Maximum 4 GiB; bounded metadata; safe concurrent export/restore. Reject corrupt/truncated/trailing payloads.

Frontend keeps a browser recovery draft (not the sole source of truth), server project ID and last-synced preferences. Debounced serialized autosave shows Saving / Saved locally / Save failed; retry preserves dirty work. Flush before changing projects, imports, exports and render. On conflict stop autosave and offer recovery as a new project; never last-write-wins. Startup loads last project or most recent from disk. Migrate legacy browser script and up to 20 valid cached render references once, without deleting originals. A new imported script creates a new project instead of replacing the previous one.

Scene badges distinguish compatible durable Rendered / Needs render. Missing files produce a warning, not a false saved badge. Existing script edits still require Save script in editor; render history survives edits but only exact-compatible inputs are restored. Changes to selected scene or playback options autosave. Unsaved changes get a beforeunload warning; no claims of durability until server acknowledges.

## Threat model / failure behavior

Local-only loopback Host/Origin checks remain, including all new mutation verbs and binary restore. No cloud access, arbitrary paths, executable archives, or user-controlled server fetches. File sizes, record counts and JSON shapes bounded; restore files staged/hashed/validated before publication. Disk-full/corruption/offline/409 errors visible. Preserve working local draft and old server manifest. Do not purge existing cache or project data. Tests use temporary directories or isolated verification server, never mutate the user's projects.

## Ownership and tasks

1. Backend agent: `server/projects.js`, backup helper if needed, `server/app.js`, `tests/projects.test.js`. Implement storage/contracts/migration attachment/streamed backup/restore; test restart, >20 renders, conflict, corrupt metadata, missing audio, invalid paths, truncated backup, origin checks and durable render integration. No production restart.
2. Main: `src/main.ts`, optional project client module, `src/projects.css`, `.gitignore`, `verification/project-library.mjs`, docs. Implement migration/selection/autosave/recovery/new import/export/restore/badges. Preserve casting/AI and audio flows.
3. Critic: independent read-only failure-path review after integration.

## Verification / acceptance

- `npm test` -> all existing and new tests pass.
- `npm run build` -> strict TypeScript and Vite pass.
- `node verification/project-library.mjs` -> isolated local app with deterministic TTS/AI; two projects; render A/B/A without new TTS; reload and clean-browser reopen; >20 render references; backup restore into new ID with identical WAV bytes; failure indicators; no stale overwrite; desktop/mobile screenshots.
- Targeted existing casting/playback and highlights checks with isolated project API fixtures.
- Verify owned production server is idle before restarting. Existing browser preferences are only migrated by that browser on refresh. Do not claim personal migration completed from a separate test browser.

## Implemented storage format and safeguards

`data/projects/<uuid>/project.json` stores version, preference revision, timestamps, preferences, and compatible render entries. WAVs live alongside the manifest; `.previous` retains the prior manifest. Neither project WAVs nor prior manifest data are subject to cache eviction. Explicit re-render replaces the active entry for that compatibility key with a new WAV pair; previous files remain on disk. Missing/corrupt audio is omitted from available render entries with a warning, without deleting original metadata.

`.sgbackup` format: 8 ASCII bytes `SGLOWB01`, then 4-byte big-endian metadata length, then UTF-8 JSON `{version:1,project,files:[{name,size,sha256}]}`, then WAV bytes in file-table order. Export is streamed; restore validates sizes, checksums, WAV headers/timelines and exact end-of-file into a fresh staging directory before atomic publication. `GET /api/projects/:id/backup-info` checks readiness and download size before the browser starts a streamed download. It does not assert download completion.

Explicit bounds: 1,000 projects, 32 MiB metadata per project, 4 GiB backup. Each project keeps its 200 newest render versions within a 16 MiB metadata budget; older entries are evicted, and WAVs referenced by neither the current nor the recovery manifest are deleted after the next render is saved (skipped while a backup export runs). Projects are never deleted automatically. Backup does not package Chatterbox/Ollama models or private voice references; restored WAV playback works independently, but generating new lines still needs locally installed voices.

Verification: 53 unit/API tests pass. Isolated browser verification uses deterministic TTS and a temporary disk library: legacy migration including interrupted retry, A/B/A and refresh reuse, clean-browser recovery, import preservation, byte-identical full/practice backup roundtrip, offline save/retry, stale-tab conflict recovery, slow-autosave transition locking, backup preflight errors, recovery warnings, missing-audio badge demotion, desktop/mobile screenshots. No production project or GPU data is used by that check.
