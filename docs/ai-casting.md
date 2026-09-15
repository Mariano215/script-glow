# Distinct voices and local AI name guesses

Goal: grey/disable voices assigned elsewhere, and use local AI to suggest a casting gender from fictional character names when script evidence is absent.

Priority: manual gender choice > explicit/unambiguous script evidence > AI name guess > unknown. Conflicting script evidence remains unknown; AI must not settle contradictory evidence. Name associations are guesses, never assertions about identity. Preserve the actor's role and manually selected voices. Existing duplicate manual assignments are flagged, not silently rewritten. Default and the preferred actor voice are aliases of the same voice and count as shared.

Architecture:
- src/casting.ts owns assignment helpers, alias-aware ownership, and merging optional name guesses. Reserve current valid voices before assigning new characters; use a free gender-matched voice first, then another free partner voice. Reuse only when pool exhausted, with visible conflict warning.
- POST /api/casting/guess-genders accepts {names:string[]} (1–40 unique names, bounded lengths), returns {guesses:[{name,gender}], model, flagged?}. Only the locally installed Ollama model named in the connection profile. No model downloads or external AI. Cached, bounded, single concurrent batch; timeout and validated enum results. Existing local-origin controls apply. Avoid GPU overlap with script rendering; return retryable errors if occupied. Client does not block reading; shows local AI progress, manual retry, and applies completed results only to unchanged source/current automatic choices. Never invalidate running/completed audio silently; offer explicit Apply suggestions when needed.
- Preferences persist validated name guesses. Requests are tied to source/epoch so stale replies cannot affect a new import. Existing projects without guesses migrate safely.
- Native voice options are disabled and labeled with other character owners; chosen current value stays enabled even if already duplicated. Manual shared assignments remain visible. No hard-coded name lookup pretending to be AI.

Threat model: Tier 1 local single user. Imported names are untrusted. Sanitize invisibles/whitespace, bound input, flag suspicious instructions, use random data delimiters and canary, and schema/enum/name-allowlist validate all output. LLM gets names only, no script or tools, cannot choose a voice ID or trigger actions. Unknown/offline results have explicit UI fallback and never overwrite choices.

Files/tasks: server/casting-ai.js + server/app.js + tests/casting-ai.test.js (backend agent); src/casting.ts + src/main.ts + src/casting.css + tests/casting.test.ts + verification/ai-casting.mjs (main). Plan contract before edits. Tests: `npm test`, `npm run build`, `node verification/ai-casting.mjs`, targeted existing browser checks. Live local classification of DAVID/ELIZABETH/ALEX to verify real inference. Inspect desktop/mobile screenshots. Restart only the verified owned Script Glow API process after ensuring no active render; do not restart inference engines.

Acceptance: used voice options disabled/grey with owner labels; aliases accounted for; defaults avoid sharing when free voices exist; actual local AI results labeled as guesses and persisted; script/manual precedence and stale-result safety tested; offline and malformed AI output safely handled; no new external dependencies or services.

## Verification — September 14, 2026

- `npm test`: 46 passing tests, including local AI contract, malformed outputs, injection isolation, bounded cache, AI/render concurrency, aliases, reserved selections, and evidence precedence.
- `npm run build`: TypeScript and production build pass.
- `node verification/ai-casting.mjs`: mocked-AI browser checks cover disabled options with owner labels, default/actor-voice aliasing, existing shared manual selections, overrides during pending inference, persistent guesses, stale import replies, offline retry, malformed browser cache, rendered-audio staging, and mobile layout. Screenshots: `artifacts/ai-casting-desktop.png` and `artifacts/ai-casting-mobile.png`.
- Existing `voice-library.mjs`, `highlighting-scenes.mjs`, and `casting-playback.mjs` checks pass. Their AI calls are deterministic fixtures; casting/playback still uses the real local TTS/render API.
- Real production endpoint + installed Ollama model: DAVID → male, ELIZABETH → female, ALEX → unknown, HTTP 200, 14.186 seconds cold. Ollama reports no loaded model afterward (`keep_alive: 0`). No cloud calls or model downloads.
- Read-only critic findings fixed: malformed guess-cache values no longer coerce/throw; voice-type mismatches have visible warnings instead of falsely describing the selected voice as matching script evidence.

Runtime: unknown names are processed in batches of 40. Rendering waits while local inference runs; existing audio can still play. Timeout/offline errors leave manual casting and rendering available. AI guesses cannot settle conflicting script cues. When matching unused voices run out, a distinct fallback is flagged for review; when every partner voice is occupied, sharing is flagged. Existing manual duplicates remain unchanged and visible.
