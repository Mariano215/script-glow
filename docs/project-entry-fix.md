# Project entry discoverability

Root cause: script import was after all scene tabs in the sidebar; the mobile absolute-positioned import button also sat underneath the newer fixed navigation bar. The creation action was labelled as import, not a new project.

Success: New project is visible inside Project library, above Open saved project, on Rehearsal and Cast, desktop and mobile. It opens the existing script picker. Import creates a separate project and preserves the prior script/audio; backup restore remains separate. The user requested Project library placement after the initial top-menu proposal.

Plan: move the one existing import button into Project library above the saved-project selector, rename its label, remove the obsolete sidebar placement, clarify library labels, and add styles. No API or storage changes. Files: src/main.ts, src/projects.css, README.md, verification/studio-workspace.mjs.

Verify: `npm run build`, `npm test`, `node verification/studio-workspace.mjs`, `node verification/project-library.mjs`. Browser tests check visibility and click targeting on mobile, file picker/import, saved project switching without TTS, and screenshots. Restart the owned app only if backend changes require it; this frontend-only fix uses the existing static build service.

Verified: production build and 62 tests pass; both isolated browser suites pass. The new button is above the fold and unobscured on mobile. Clicking it opens the file picker, imports a separate project, preserves the original script/render URLs, and permits reopening through Open saved project with no synthesis. Desktop/mobile screenshots reviewed. Running app serves the updated compiled bundle; no backend restart or user-project mutation was needed. An existing hash-navigation test race now waits for the screen to become visible before asserting.
