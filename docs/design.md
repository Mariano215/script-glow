# Script Glow MVP

Goal: import a script, choose the actor's character, assign local voices, rehearse and download a scene with the full cast or with timed silence for the actor's lines.

## Bar and scope
Compare running app with https://www.scriptrehearser.com/ (cast selection, hide lines, loops, rehearsal pauses) and https://aiscriptreader.com/script-reader (distinct cast voices, scene navigation, downloadable audio). Public documentation is the reference, not a claim of full product parity.

Started from an empty repo. Local single-user web app using Vite + TypeScript frontend and Express ESM backend. Local-only server binds 127.0.0.1. No cloud script uploads or paid services. Server talks to Chatterbox at a fixed local service URL. Persist editable script/cast/settings and the latest 20 compatible scene result references in browser localStorage, with audio in an ignored local disk cache. Audio metadata uses a separate bounded storage entry and validates local URLs before restoration. PDF.js geometry preserves text paragraph spacing in an isolated child process; image-only PDFs report need for OCR. No LLM parsing in MVP. Fonts are self-hosted with OFL license notices.

## Architecture / contract
- frontend owns script parsing/editing and cast config.
- `GET /api/health` -> `{tts:{ok:boolean},stt:{ok:boolean}}` (extra fields allowed).
- `GET /api/voices` -> `{voices:string[]}`; voice IDs exact Chatterbox IDs.
- `POST /api/import` JSON `{name:string,data:string}` where data base64 PDF -> `{text:string}`.
- `POST /api/render` JSON `{scene:{id:string,title:string,lines:Line[]},voices:Record<string,string>,myCharacter:string,gapSeconds:number,includeDirections:boolean}` -> 202 `{jobId:string}`.
- Line = `{id:string,character:string,text:string,kind:'dialogue'|'direction'}`. Directions use character `Narrator`.
- `GET /api/jobs/:id` -> `{id,status:'queued'|'running'|'complete'|'error',completed:number,total:number,error?:string,result?:{fullUrl:string,practiceUrl:string,duration:number,cues:Array<{lineId:string,start:number,end:number,character:string}>}}`.
- `POST /api/jobs/:id/cancel` cancels work. Export URL must be browser playable/downloadable WAV. Full and practice have identical lengths, muted samples at selected character cues. gapSeconds is extra silence after each line (0..5). A single render produces both tracks; local cache by text+voice avoids regenerating unchanged lines. Generation serialized for GPU safety, errors explicit, 180s cold-start timeout.
- Frontend playback switches full/practice at current time, speed, scene loop, cue highlight, hide-my-lines and reveal; render stale after edits. Full/practice download buttons.

## Threat model
Untrusted script/PDF -> enforce body/line/count limits; escape all script content before DOM rendering. PDF subprocess has a 256 MiB JS heap cap, 30-second timeout, 300-page/500k-character limits and at most two concurrent imports; native PDF failures cannot crash the API process. Fixed backend service URLs prevent req-controlled SSRF. Loopback server validates Host/Origin; no wildcard CORS. Cache names hashed/UUID, never user paths. Unknown voices rejected. Validate actual RIFF PCM payload and bounded durations before concatenation. No secrets in client. Voice downloads have source/license records; preserve existing voice samples. Each audio cache is capped at 512 MiB with oldest-file eviction.

## Tasks / ownership
1. Backend builder: server/**, tests/backend*, package.json, tsconfig.json, vite.config.ts. Implement API, WAV assembler/cache, PDF extraction, job queue/cancellation. Commands: npm install; npm test -> parser/audio/API tests pass.
2. Frontend builder: index.html, src/**, tests/parser*. Implement original sample, parser/import/edit/cast, responsive polished UI, audio rehearsal controls. Commands: npm run build -> typecheck and Vite pass.
3. Voice/research builder: scripts/**, docs/research.md, docs/voices.md. Research official products; source and download usable licensed stock voice references, install into existing local Chatterbox voice directory without replacing files; verify voice endpoint.
4. Coordinator: README.md, integration/browser scripts, docs/gauntlet.md. Run a short scene with the real preferred actor voice, validate WAV timings/silence and WhisperX transcription if useful. Browser desktop/mobile screenshots and interaction tests. Fresh independent critic against reference; fix largest gap until bar met or only cosmetic gaps remain.

## Acceptance
Import text/Fountain and text PDF; inspect/edit parsed cast/lines; select role -> preferred actor voice by default; assign other voices. Reload retains work. Render real local audio and download both variants. Practice contains zero samples throughout user's cues and identical timeline. Play/pause, seek, rate, scene loop, hide/reveal work on desktop/mobile. Cancel/error/retry visible. Build and meaningful tests pass. Additional voices installed with provenance. Research separates rehearsal from paid script coverage and records expansion backlog.

## Later
WhisperX microphone cue detection and recall feedback, OCR, FDX, scene range loops, multiple saved projects, recorded takes/self-tapes, acting notes. Basic rehearsal first.
