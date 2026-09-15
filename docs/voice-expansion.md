# Voice library expansion

Goal: add Slate, Quartz, and ten varied Voice-Zero references, with local generated previews and useful casting labels, preserving the preferred actor voice and all existing manual assignments.

Architecture: keep current Chatterbox service/API unchanged. Install only pinned, hash-verified audio references with exclusive writes into its existing voices directory. Do not replace any existing recording or execute downloaded repo code. Convert selected FLACs to mono PCM WAV with local FFmpeg. Keep provenance/license/source URLs in a manifest. Generate a fixed public audition sentence locally, validate WAV and WhisperX transcript, then publish only these generated samples to public/voice-previews (never the actor's original recording). A typed frontend catalog maps service IDs to gender/accent/tone/preview URLs. Uncatalogued voices remain usable with unknown metadata and no misleading preview button. No new HTTP endpoint or TTS stack.

UI: selected voice description and Preview/Stop button in each cast row; accent shown in voice choices. Preview pauses rehearsal audio, never invalidates rendered tracks, stops on voice/scope changes and before rehearsal play. Handle play rejection and missing assets. Keep render card at top and screenplay geometry unchanged. Preview metadata is descriptive, not a guarantee of accent retention. Keep sources accessible.

Tasks/files:
1. Asset worker: scripts/expanded-voices.json, scripts/install-expanded-voices.mjs, verification/expanded-voice-auditions.mjs, public/voice-previews, src/voice-catalog.ts. Pin sources/checksums; exclusive install; generated previews; intelligibility verification.
2. Main: src/main.ts, src/casting.ts, src/casting.css; integrate metadata/previews and gender pools without changing manual cast behavior. tests/casting.test.ts and verification/voice-library.mjs.
3. Verify: `npm test`, `npm run build`, `node verification/voice-library.mjs`, `node verification/sidebar-order.mjs`; local service lists additions; previews decode, have signal, and transcribe intelligibly. Inspect desktop/mobile screenshots. Independent critic after implementation if helpful.

Acceptance: twelve new named selectable voices; the actor's voice unchanged; 12 generated previews verified; metadata available for every addition; preview does not trigger render requests or overlap rehearsal; build/tests/UI screenshots pass. Failures remain explicitly reported, never marked as verified.

Additional user request: auto-follow should soft-scroll each highlighted dialogue block to the center of the paper pane, not wait until it leaves view. Use smooth scrolling, clamp at document edges, align oversized blocks near the top, and respect reduced motion. Extend verification/highlighting-scenes.mjs to check centering and smooth behavior without scrolling the outer app.

## Completed verification

- Twelve additions installed (six female/six male); live Script Glow API lists all twelve. Existing recordings and the actor's assignment preserved. Installer rerun verifies hashes; conflicting destination test refuses overwrite.
- Seventeen fixed-text generated previews published (twelve additions, four existing stocks, the actor voice). All decode with signal and plausible duration; all normalized WhisperX transcriptions have zero word errors. Artifacts: artifacts/expanded-voices/report.json. This verifies intelligibility, not accent/timbre/acting; Voice-Zero tone labels remain explicitly unrated.
- 31 tests pass; production build passes. verification/voice-library.mjs, verification/highlighting-scenes.mjs, and verification/sidebar-order.mjs pass. Preview assets served, mutually exclusive preview/rehearsal playback, stop/end/error handling, offline previews, unchanged cast/render cache, mobile layout and retained actor voice verified. Desktop/mobile screenshots inspected.
- Independent critic found smooth scrolling interrupted by Play's DOM rebuild. Render now restarts centering while audio plays; normal-motion resume regression added and independent retest measured 0px center offset. Reduced motion still uses instant movement. No remaining critic blockers.
