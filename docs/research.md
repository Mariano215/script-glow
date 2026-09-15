# Rehearsal product research

Checked official product pages and developer App Store listings on 2026-09-14. USD prices shown by those pages; app-store regions, billing periods, and offers vary. This is a public-feature comparison, not a hands-on review or a purchase recommendation. The requested `aiscritreader.com` appears to mean AIScriptReader at `aiscriptreader.com`.

| Product | Published price | Useful reference for Script Glow |
| --- | --- | --- |
| [ScriptReader.ai](https://www.scriptreader.ai/pricing) | Standard $9.99 per analysis; Deep Focus $15.55. Paid assignments cost more. | Screenplay coverage: five reader assessments, combined feedback, scene grades, character/theme analysis. A later writing-analysis reference; its main product does not establish actor rehearsal behavior. |
| [AIScriptReader audio reader](https://aiscriptreader.com/script-reader) | From $29 per audio generation; coverage and development notes separately $39 each, $78 combined. | PDF ingestion, distinct consistent voices per character, narration, individual scenes and complete-script audio downloads. Closest reference for our audio render workflow. Role muting and voice cloning were not established by this page. |
| [Script Rehearser](https://www.scriptrehearser.com/) / [US App Store](https://apps.apple.com/us/app/script-rehearser/id1441908800?platform=mac) | Free base; listed Pro annual subscription $7.99 and unlimited upgrade $29.99. | PDF/text import, character selection, hide lines/first letters, timed gaps or manual waits, scene loops, recordings, voice assignment and export. Pro covers recording, voice selection and export. Closest reference for memorization controls. |
| [coldRead](https://www.coldreadapp.com/) | Under eight lines free. Published subscriptions: $10.99/month; three-month plan $8.99/month equivalent; annual $6.99/month equivalent. | Records/transcribes lines, listens for the last-word cue, speaks the next partner line, teleprompter and self-tape. Strong reference for the later WhisperX cue-response mode. |
| [Scriptation](https://scriptation.com/pricing/) / [official billing help](https://help.scriptation.com/en/article/welcome-to-scriptation-pricing-and-subscriptions-1bbbx1o/) | Free core; Industry Pro $14.99/month or $99.99/year (~$8.33/month). | PDF annotations, revision note transfer, sides, playback with speed/cues and self-tape recording. Reference for script revisions and production workflows after rehearsal works. |

## MVP decision

Build the complete small rehearsal loop first: import and correct a script, choose a scene and role, assign the preferred actor voice to that role, assign stock partner voices, render full-cast and practice WAVs together. Practice replaces the actor's dialogue with equal-length silence. Keep scene navigation, a playback-speed control, scene looping, hiding/revealing lines and both downloads immediately available. See [the implementation spec](design.md).

This combines the audio-reader workflow with the memorization controls documented above. Local Chatterbox gives us the preferred actor voice and cached line audio without per-script cloud-generation charges. Local hardware and generation time still have a cost. Source websites do not establish whether competitors support every equivalent feature; absence from this comparison is not proof of absence from a product.

## Expansion order

1. **More precise practice:** wait-until-ready mode, first-letter hints, previous/next cue, A/B phrase loops, configurable time for the actor's response. Acceptance: practice a difficult exchange repeatedly without replaying the full scene.
2. **WhisperX listening:** optional microphone capture, speech-end detection and cue matching to continue partner audio; optional transcript diff after a take. Keep manual advance and correction for uncertain recognition. Acceptance: script progression works with natural paraphrases, missed words, and silence without skipping ahead unexpectedly.
3. **Import and library:** FDX, OCR for scanned PDFs, saved projects with export/import backups, per-scene cast filtering. Acceptance: realistic stage/screenplay samples retain dialogue, scene boundaries and character assignments.
4. **Performance tools:** recorded line overrides, personal timing profiles, acting notes and self-tapes. Acceptance: an actor can replace synthetic delivery with an intended performance and reuse it.
5. **Revisions and analysis:** preserve notes/casting across draft changes; optional locally run scene/character analysis. Acceptance: revised lines are flagged and only changed audio regenerates. Coverage-style scoring follows user demand rather than blocking rehearsal.

Priorities and acceptance criteria are our design decisions, informed by the cited features. No accounts, subscriptions or paid generations were purchased during this research.
