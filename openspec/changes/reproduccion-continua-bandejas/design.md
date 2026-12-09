# Design

## Context

`YoutubePlayer` owns a page-local official iframe; the existing YouTube tray owns downloads and imports, not playback. `useSoundPlayer` permits overlapping effects but its page owner disposes them on unmount. `useLongPlayer` already survives layout changes and `SoundMiniPlayer` reports its height to the shared tray stack. Dashboard and calendar layouts remount `AppShell`. See proposal for scope.

## Goals / Non-Goals

**Goals:** Preserve the same media instance through client-side navigation, retain separate audio engines and avoid overlapping controls or stale session playback.

**Non-Goals:** Resume after a reload or on another device; alter the standalone YouTube window or couple audio volumes to video.

## Decisions

- Host the official YouTube iframe in a persistent client-side owner above the changing page and layout. Show the same iframe over an inline placeholder on its video page and in a playback section integrated with the existing YouTube tray elsewhere; do not unmount or reparent the iframe during transitions, since that can reload it. Maintain geometry across scrolling, resizing and navigation, and do not obscure other controls. Use YouTube's official player API or documented message protocol to track actual play/pause/end states, with origin validation and cleanup. Keep the thumbnail and embed lazy until explicitly started. A second iframe or rebuilding the embed would interrupt playback and reset position.
- Move the short-effects owner beyond the board lifecycle, retaining all overlapping effects and their existing global controls. Extend the audio mini-player into a bounded, collapsible tray listing each active/paused short effect plus the long track, with individual pause/resume/stop and existing long-player retry. Playing effects finish naturally; the tray persists for paused entries until stopped. Preserve independent long and short volume semantics. Release engines and clear state on sign-out/session loss; ensure a late callback from an old session cannot revive playback. No persistence of media state in SSR or across reloads.
- Keep the audio tray visible when audio is active even on Soundboard, except where the same full long-player controls are visible; retain short-effect controls when long controls are suppressed. The existing long-player background action is removed, not replaced by automatic navigation.
- Measure actual tray heights and integrate with existing `--youtube-tray-h`, `--song-tray-h`, `--audio-tray-h`, mobile navigation, selection bars and main padding. Download/import progress and polling must remain intact even when video playback is the only reason the YouTube tray is present. On small screens bound and collapse lists rather than cover page controls.
- No new package or service: use the existing official embed and howler/HTML audio. Lazy-load playback UI and any player API client only on use; avoid importing howler in shared route entry chunks. Measure affected route bundles against 250 KB gzip and keep existing responsive/performance checks.

## Risks / Trade-offs

- Browsers may reload an iframe if it is moved in the DOM; validate real uninterrupted playback, including dashboard/calendar layout changes, rather than only checking state. The official player may reject autoplay or fail: expose its failure without claiming playback started.
- Several short effects and a long track can overlap by design; a bounded tray must still make every active sound reachable by keyboard. Preserve current independent global controls.
- YouTube's embedded player constraints and minimum display size can limit a compact mobile presentation; verify the actual embed and design the tray around its requirements rather than clipping inaccessible controls.
- A navigation guard can cancel a route change; presentation must follow the completed route, not tear down playback on an attempted navigation. Sign-out, lost sessions and stale asynchronous events must stop media and not affect a new session.
