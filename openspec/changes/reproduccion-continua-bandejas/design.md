# Design

## Context

`YoutubePlayer` owns a page-local official iframe; the existing YouTube tray owns downloads and imports, not playback. `FilePreview` owns native audio/video elements. `useSoundPlayer` permits overlapping effects but its page owner disposes them on unmount. `useLongPlayer` already survives layout changes and `SoundMiniPlayer` reports its height to the shared tray stack. Dashboard and calendar layouts remount `AppShell`.

## Goals / Non-Goals

**Goals:** Preserve the same media instance through client-side navigation, retain separate audio engines and avoid overlapping controls or stale session playback.

**Non-Goals:** Resume after a reload or on another device; alter the standalone YouTube window or couple audio volumes to video.

## Decisions

- Keep the YouTube player instance alive across navigation using a persistent client-side owner, and offer a compact Soundboard-style control tray rather than putting a miniature video in the tray. Use the official player API and verify current YouTube embedded-player visibility and playback policies before selecting a compliant presentation; do not assume a hidden or offscreen iframe is allowed. A compliance constraint that prevents the requested experience must be reported rather than bypassed. Keep the normal full player on its page and avoid duplicate playback or restarting on navigation.
- Move drive preview audio/video playback ownership beyond the preview and page lifecycle so navigation retains the same media and position; provide the same compact controls and a route back to the source where available. Preserve normal preview controls, signed-URL expiry recovery, and session cleanup.
- Move the short-effects owner beyond the board lifecycle, retaining all overlapping effects and their existing global controls. Extend the audio mini-player into a bounded, collapsible tray listing each active/paused short effect plus the long track, with individual pause/resume/stop and existing long-player retry. Playing effects finish naturally; the tray persists for paused entries until stopped. Preserve independent long and short volume semantics. Release engines and clear state on sign-out/session loss; ensure a late callback from an old session cannot revive playback. No persistence of media state in SSR or across reloads.
- Switch presentation automatically when the user completes navigation away from the media page or closes its drive preview; returning to the same full player restores its controls without restarting. Do not switch for keyboard focus changes, browser-tab focus changes, query-only navigation or a canceled route transition. Remove actions dedicated to moving playback into a tray, including the long-player background action; do not replace them with automatic navigation. Keep short-effect controls accessible while their full controls are not visible, including when a different full player is open.
- Measure actual tray heights and integrate with existing `--youtube-tray-h`, `--song-tray-h`, `--audio-tray-h`, mobile navigation, selection bars and main padding. Keep YouTube download/import progress and polling independent of playback. On small screens bound and collapse lists rather than cover page controls.
- No new package or service: use the existing official embed and howler/HTML audio. Lazy-load playback UI and any player API client only on use; avoid importing howler in shared route entry chunks. Measure affected route bundles against 250 KB gzip and keep existing responsive/performance checks.

## Risks / Trade-offs

- YouTube's embedded-player visibility requirements may conflict with continuous playback without a visible miniature video; verify official policy and practical behavior before implementation and surface any incompatibility instead of silently changing scope.
- Several short effects and other media can overlap by design; a bounded tray must still make every active item reachable by keyboard. Preserve independent volume controls.
- Native media URLs may expire during long playback; test recovery without unintended restarts or leaked access.
- A navigation guard can cancel a route change; presentation must follow the completed route, not tear down playback on an attempted navigation. Sign-out, lost sessions and stale asynchronous events must stop media and not affect a new session.

## Decision record: YouTube policy check (task 1.1)

Checked on 2026-12-09 against YouTube's *Developer Policies* and *Required Minimum Functionality*. Three rules conflict
with a controls-only tray: the policies forbid playing content "from a background player, meaning a player that is not
displayed in the page, tab, or screen that the user is viewing"; embedded players must be at least 200 × 200 px; and
nothing may obscure the player. Keeping the iframe playing offscreen while the tray shows only controls does not meet
them. This was reported to the team, which chose to proceed with the controls-only tray. The policies apply to every API
client, commercial or not, and the likely consequence is that YouTube limits or blocks the embed for Cloudy's referrer.
Implementation notes:

- One iframe (official `youtube-nocookie.com` embed, `enablejsapi=1`) is appended to `<body>` once and never moved
  (moving an iframe reloads it). On the video page it is positioned over the player's placeholder; elsewhere it sits
  offscreen at its normal size and keeps playing.
- The tray talks to the embed with the player's `postMessage` protocol (`listening`, `infoDelivery`, `command`); no
  external script is loaded. If the embed never answers, the tray says so and offers to open the video page or close
  the player instead of showing a false playing state.
- Drive videos use the same single body-level element approach (`<video>`); drive audio reuses the long-audio engine.
