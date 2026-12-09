# Tasks

## 1. Continuous playback and trays

- [ ] 1.1 Implement a persistent client-side YouTube player host above changing layouts, retaining the same official iframe while positioning it in the video page or tray; track actual playback, replacement, cancellation and errors.
- [ ] 1.2 Integrate playback into the existing YouTube download/import tray without disturbing job polling or controls; maintain measured tray stacking and keyboard accessibility.
- [ ] 1.3 Move short-effect ownership beyond the Soundboard page, preserving overlapping effects and global control semantics across dashboard and calendar navigation; clean up safely on session end.
- [ ] 1.4 Extend the existing audio tray to manage simultaneous short effects and the long track; remove the long-player background action and its obsolete confirmation logic.
- [ ] 1.5 Add component and browser regressions for continuous video and audio, multiple effects, return/close/replacement, paused and failed playback, canceled navigation, concurrent trays, and sign-out or stale callbacks; retain existing download and player coverage.
- [ ] 1.6 Measure affected route gzip bundles against the 250 KB budget and verify lazy loading.
- [ ] 1.7 Verify each task and this group per AGENTS.md: typecheck; unit, Nuxt and e2e tests; group coverage; then real-browser checks last at 360 px and at least 1280 px in both themes, covering states, keyboard, console, layout transitions and actual uninterrupted media. Report results before marking tasks complete.
