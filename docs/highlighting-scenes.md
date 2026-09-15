# Playback highlighting and scene navigation

Goal: readable cue highlighting and reliable access to every detected scene, preserving standard screenplay geometry and existing render scope.

Root causes observed: screenplay CSS clears the active dialogue background, leaving only a narrow marker; no follow-scroll exists. Scene detection accepts a limited heading regex; unknown headings silently become Scene 1. The mobile horizontal scene strip also conceals later choices.

Design: use existing per-line audio cues (not invented word timings). Amber marks the active spoken block; sage marks the user's silent practice turn. Auto-follow defaults on, can be disabled, scrolls only the paper, and respects reduced motion. Preserve scroll across unrelated UI refreshes. Add a labeled sidebar selector containing Full script and every scene. Keep the original scene buttons. Expand explicit heading recognition and explain fallback when no headings match; never infer scenes from arbitrary dialogue breaks. Original imported script is not available in this test browser; request representative headings before claiming that exact file is verified.

Files/tasks:
1. src/parser.ts + tests/parser.test.*: heading regression fixtures and conservative parser fix (parallel parser agent).
2. src/main.ts + src/screenplay.css: selector, active cue styles, auto-follow, scroll preservation, scene editor guidance.
3. verification/highlighting-scenes.mjs: browser fixtures for scene selection, line timing, seeking, practice hiding, mobile, print.

Verification commands: `npm test`; `npm run build`; `node verification/highlighting-scenes.mjs`; `node verification/casting-playback.mjs`. Expected: all tests pass, all fixture scenes selectable individually or collectively, active block highlighted at cue time, follow checkbox persists and does not invalidate audio, hidden lines remain hidden, page stays 816px/12pt Courier. Inspect desktop/mobile screenshots in artifacts. API unchanged; no engine installation, new dependencies, external writes or voice downloads.

Browser API references checked: https://developer.mozilla.org/en-US/docs/Web/API/Element/scrollTo and https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/timeupdate_event .

## Verification result

30/30 tests pass; production build passes. Browser checks pass for six selectable scenes and full-script scope, cue highlights, seek/follow, hidden practice lines, gap clearing, print decoration removal, saved settings, and mobile width. Existing live casting/playback and complete rehearsal browser checks pass; real PDF import check passes. Desktop/mobile screenshots inspected at artifacts/highlight-scenes-desktop.png and artifacts/highlight-scenes-mobile.png. The new cue test uses a deterministic silent WAV fixture; live TTS playback is verified separately. No word-level alignment is claimed.

Independent critic found two parser regressions (spoken scene/act references treated as headings and standalone acts merged). Both fixed with exact regression tests; critic recheck reports no remaining blockers. Exact user import remains unverified pending representative headings. Saved source reparses on refresh; changed parse structure invalidates incompatible cached audio through existing render signatures.
