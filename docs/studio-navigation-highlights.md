# Cast workspace and script highlighter

Goal: keep rehearsal focused on the screenplay; configure the full cast on a dedicated screen. Keep visual annotations independent of the actor role and audio generation.

## Design

- Top navigation: Rehearsal and Cast. Hash routes support browser Back/Forward. Switching screens preserves the player, selected scene, script scroll position, and render results.
- Cast: responsive character-card grid, existing gender evidence/AI guesses, voice selector, duplicate warnings, preview, and explicit role/highlight actions. No cast list below the script.
- Rehearsal: render controls remain first in the right sidebar. A highlighter card selects My role, another character, or Off; custom character and spoken-line colors. My role follows the selected actor role by default.
- Character highlighting covers name and dialogue continuously. Playback uses another color plus a non-color marker; practice turns have a dashed marker. Hidden lines remain hidden. Screenplay margins do not change.
- Colors and highlighted character autosave per project and travel in backups. Old projects get defaults. These preferences never enter audio cache keys or invalidate audio.
- Local connection config and personal samples stay ignored. No personal voice shipped as a generic default.

## Research (official sources, checked September 14, 2026)

- [Scriptation Auto-Highlight](https://help.scriptation.com/en/article/what-is-auto-highlighting-17llf2q/): character-name/dialogue highlights, character color selection, persistent toggles. Adopt the familiar marking pattern, with a separate playback layer.
- [Final Draft character highlighting](https://kb.finaldraft.com/hc/en-us/articles/27675150775700-How-do-I-highlight-a-character-and-their-dialogue): individual/custom colors and printed highlights. Preserve static marks in print; suppress transient playback decoration.
- [Script Rehearser](https://www.scriptrehearser.com/): character settings, recording/edit and rehearsal screens, per-line recordings, hide-lines practice. Separate setup from rehearsal. Future voice onboarding should offer recording/upload and instructions for supported Chatterbox adapters; recording a sample is not model training.

## Implementation plan

1. `src/main.ts`, `src/studio.css`: navigation, cast-card screen, highlight UI; preserve audio DOM.
2. `src/highlights.ts`, `server/projects.js`: bounded character selection and strict hex colors, backwards-compatible saved preferences.
3. `public/brand/`, `index.html`: original generated icon and favicon; retain accessible HTML wordmark.
4. `tests/highlights.test.ts`, `tests/projects.test.js`, `verification/studio-workspace.mjs`: validation, persistence, navigation, static/spoken distinction, hidden lines, responsive layout, screenshots.
5. `npm test`, `npm run build`, `node verification/project-library.mjs`, `node verification/studio-workspace.mjs` must pass using isolated project storage and mock services.
6. Check live project/render inventory, restart only the owned idle app process, then verify configured connections and unchanged saved renders.

Acceptance: no cast cards on Rehearsal; every character has a card on Cast; role and highlighter selections are independent; annotation changes need no TTS; audio and highlights survive scene/project changes and reload. Private voice samples are not in distributable assets. This increment does not implement a voice-cloning recorder or a full provider setup wizard.

## Verified delivery

- `npm test`: 62 passing tests. Production build passes.
- `node verification/studio-workspace.mjs`: passes with 18 deterministic mock TTS calls. Covers character-card navigation, alias disabling, role/highlighter independence, custom colors, uninterrupted screen-switch playback, keyboard focus retention, hidden lines, print, refresh and scene reuse, backup/restore, profile failures and mismatched-audio invalidation, browser history, desktop/mobile screenshots.
- `node verification/project-library.mjs`: passes; migration, autosave, project switching, backup/restore, conflict recovery and byte-identical audio remain intact (3 render requests, 5 mock TTS calls).
- Live app restarted with the existing ignored profile. Chatterbox and WhisperX health checks pass, 21 server voices available, preferred personal voice and configured Ollama model confirmed. No model download or inference-service restart.
- Read-only inventory before/after app restart: 1 project, 8 render configurations, identical manifest hashes/revisions/audio references, no warnings. This verifies preservation across the upgrade, not a substitute for off-drive backups.
- Private preview moved from public assets to ignored local data. Local preview endpoint returns WAV; former public path returns 404. Public audition regeneration excludes the personal voice.
- Screenshots: `artifacts/studio-cast-desktop.png`, `studio-cast-mobile.png`, `studio-rehearsal-desktop.png`, `studio-rehearsal-mobile.png`.
