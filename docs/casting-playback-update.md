# Casting and playback correction

Goal: match partner voice defaults to script evidence, preserve the actor's chosen role, and play/render either the complete script or a selected scene with an explicit first-render flow.

Root causes: castDefaults rotates voices by array position without metadata; Play is disabled until a result exists; scene() only exposes individual scenes and scene heading detection excludes common stage-play headings.

Architecture: pure local character-cue analysis (descriptions/explicit gender/pronouns, no guessing from names), known stock voice metadata, per-character manual gender/voice overrides. Unknown or conflicting evidence is shown as unspecified. An existing actor role keeps the preferred actor voice. Frontend synthesizes a Full script selection with unique existing line IDs. Backend renders large full-script selections sequentially to WAV files rather than keeping all audio in memory. Individual scene limits remain bounded.

Tasks/files:
1. src/casting.ts + tests/casting.test.ts: evidence extraction, matching voice choices, override behavior.
2. src/parser.ts + tests/parser.test.ts: common numbered/roman/word scene headings and act boundaries.
3. src/main.ts + src/style.css: gender controls/explanations, full-script sidebar, Render & play, progress, cancellation, autoplay fallback. Preserve render cache compatibility.
4. server/** + tests/backend.test.js: bounded full-script validation and streaming audio assembly, existing single-scene behavior preserved.
5. verification/casting-playback.mjs + existing browser flow: gender migration/overrides, both scopes, first Play renders and starts audio, cache reuse; desktop/mobile screenshots.

Commands: npm test; npm run build; node verification/casting-playback.mjs; node verification/browser.mjs. Expected: tests/build pass, valid stock gender choices, no whole-script audio mixed into scene selection, Play visibly renders before starting, cancellation does not start stale audio. Unknown gender remains explicit and correctable. Full-script render exports both synchronized tracks with exact role silence.

Browser play() can reject after async rendering; handle rejection with a ready-to-play prompt and retain playable tracks. Official reference: https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/play
