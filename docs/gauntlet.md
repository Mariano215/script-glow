# Gauntlet progress

Bar: Script Rehearser rehearsal controls and AIScriptReader scene/cast audio workflow. Scope: basic local rehearsal MVP from docs/design.md.

## Voice catalog — round 1

Fresh critic checked pinned publisher license/README, actual installed WAV headers/hashes and live service catalog. Reference did not demonstrably win availability/provenance. Remaining evidence gap: generated speech was not yet checked. Builder follow-up generated the same audition through all four voices (`artifacts/voices/`); all returned valid non-silent WAVs. Mica also passed scene transcription. Subjective casting and similarity are not claimed from automated checks.

## Scene rendering — round 1

Fresh critic checked actual backend, nine backend tests, live full/practice artifacts and HTTP download. Reference did not demonstrably win scoped behavior; no blocking gap found. Both tracks 7.78 seconds, the actor's cue 2.02–4.50 seconds is exact silence in practice, other samples identical. WhisperX transcript matches all three original lines. Cancellation verified with mocked serialized requests. Real short scene verified; long monologues and subjective voice similarity remain outside demonstrated evidence.

Integration before critic caught and fixed wrapped voice-list parsing and Express hidden-cache download handling. Hidden-cache downloads now have a regression test.

## Import, cast and rehearsal UI — complete after 3 rounds

Round 1 critic selected reference: returning to a rendered scene discarded its audio. Builder added a bounded cache keyed by exact render inputs. Browser regression verifies A → B → A restores downloads and playback without a new render; changing voices invalidates incompatible audio.

Round 2 critic independently confirmed same-session controls, voice assignment, real playback, downloads and mobile fit. Remaining gap: refresh discarded ready audio. Builder persisted validated compatible render references separately from script storage; reload now restores playback and downloads without rendering.

Round 3 fresh critic: reference no longer wins within the scoped workflow. Independently verified text and real PDF import, source editing, preferred actor voice casting, partner voice, rendering, real WAV downloads, hide/reveal, practice playback at 1.25× with loop, scene return and refresh persistence. Mobile fits 390px. Only remaining gap was cosmetic: paused audio could say a character was speaking. Final smoothing fix now shows “Ready to rehearse” while paused, with browser regression checks for pause and reload.

Real browser integration passes import/edit/restore, selected actor role, stock casting, live render, play/pause/seek, track switching at the current time, rate/loop, hide/reveal, download, scene/refresh reuse, changed-cast invalidation and offline cast retention. Desktop/mobile screenshots inspected. Fonts are local and the browser check asserts zero external requests.

## PDF integration follow-up

Realistic screenplay fixture exposed lost vertical paragraph gaps: character blocks merged. Direct PDF.js geometry extraction now preserves paragraphs, wrapped dialogue and reading order. A native cleanup crash during worker-thread teardown was reproduced and fixed by moving PDF work into an isolated subprocess. Tests now perform three sequential imports, reject malformed input and confirm the API remains healthy. Production PDF fixture and full browser flow both pass after the fix.

## Final result

| Piece | Critic rounds | Last gap | Scoped bar |
| --- | --- | --- | --- |
| Voice catalog | 1 | Generation evidence missing initially; all four subsequently synthesized and transcribed locally | Met for availability/provenance and usable speech; subjective casting remains a listening choice |
| Scene audio | 1 | No blocking gap at critic pass; prior download integration bug fixed | Met |
| Import/cast/rehearsal UI | 3 | Paused status wording, fixed and browser-checked | Met |

Final verification: `npm test` 15/15; `npm run build` passes; production dependency audit reports zero vulnerabilities. `verification/live-render.mjs`, `transcribe-render.mjs`, `voice-auditions.mjs`, `transcribe-voices.mjs`, `media.mjs`, `pdf-import.mjs`, and `browser.mjs` passed against actual local services/browser where applicable. Final browser run includes cached-scene/refresh restoration, offline cast retention, local font requests and paused-status regression. Artifacts in ignored `artifacts/`.

Stopping condition: fresh critic no longer selects the references for the agreed basic workflow. No claim of full paid-product parity. Microphone cues, OCR, FDX, multiple projects and self-tapes remain the explicit expansion backlog in research.md.
