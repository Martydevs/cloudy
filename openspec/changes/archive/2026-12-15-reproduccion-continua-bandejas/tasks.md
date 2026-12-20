# Tasks

## 1. Continuous playback and trays

- [x] 1.1 Verify current official YouTube embedded-player visibility and playback requirements; report any incompatibility with uninterrupted playback and a controls-only tray before implementing that part.
- [ ] 1.2 Implement compliant persistent YouTube playback and a Soundboard-style playback-control tray without shrinking the video into it; leave the downloads/imports tray independent.
- [ ] 1.3 Preserve drive preview audio/video playback across navigation, including controls, return to the source, session cleanup and signed-URL recovery.
- [ ] 1.4 Move short-effect ownership beyond the Soundboard page, preserving overlapping effects and global control semantics across dashboard and calendar navigation; clean up safely on session end.
- [ ] 1.5 Extend the existing audio tray to manage simultaneous short effects and the long track; remove all covered players' actions dedicated to moving media into the tray, including the long-player background action and obsolete confirmation logic.
- [ ] 1.6 Automatically switch between full controls and tray on completed navigation or preview closure; preserve playback on return and avoid switching on canceled navigation, query-only changes or keyboard/browser-tab focus changes.
- [ ] 1.7 Add component and browser regressions for YouTube, drive media and audio continuity, automatic presentation, preview closure, multiple effects, return/close/replacement, paused and failed playback, canceled navigation, focus and query-only changes, concurrent trays, and sign-out or stale callbacks; retain existing download and player coverage.
- [ ] 1.8 Measure affected route gzip bundles against the 250 KB budget and verify lazy loading.
- [ ] 1.9 Verify each task and this group per AGENTS.md: typecheck; unit, Nuxt and e2e tests; group coverage; then real-browser checks last at 360 px and at least 1280 px in both themes, covering states, keyboard, console, layout transitions and actual uninterrupted media. Report results before marking tasks complete.
