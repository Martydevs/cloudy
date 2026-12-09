# Design

## Context

`app/pages/canciones/[id].vue` gives `SongActions` and `SongLyrics` the same loaded song and replaces it after a successful lyrics refresh. `SongLyrics` renders ordered stanzas as selectable plain text. `SongActions` already owns the responsive action layout and disables presentation generation above `LYRICS_MAX_LINES` or while generation is in progress.

## Goals / Non-Goals

**Goals:** Reuse the existing song prop, action layout, and Spanish toast convention; copy exactly what belongs to the lyrics at click time; distinguish confirmed writes from failures.

**Non-Goals:** No new persisted state, fetch, download, rich-text formatting, presentation logic, or change to song loading, lyric text, or refresh behavior.

## Decisions

- Put a native secondary `type="button"` in `app/components/songs/SongActions.vue` with the other song actions. Keep the full-width mobile buttons and wrapping layout at wider widths. Do not bind this action to `generating`, `refreshing`, or `tooLong`; if a refresh is underway, copy the lyrics currently visible. Keep the route as a composition surface rather than adding a page-level event and duplicate wiring.
- Build the text only when clicked from `props.song.lyrics`: join each stanza's lines with `\n`, then join the stanzas with `\n\n`. Do not scrape the DOM or cache formatted text; those alternatives risk copying headings, layout whitespace, or stale lyrics.
- Follow `app/composables/useGuestLink.ts` for `useToast()` feedback, but do not use VueUse `useClipboard()`: await `navigator.clipboard.writeText` directly inside the click handler. In the installed VueUse version (15), its `copy()` catches native rejection, tries `document.execCommand('copy')`, and ignores a `false` return. Neither the resolved promise nor `copied` is proof of success. Using `useClipboard()` only for `isSupported` would duplicate the `navigator.clipboard?.writeText` guard and start two `usePermission` queries each time a song page mounts. Guard unsupported access, catch rejection, and do not attempt a legacy write or clipboard readback. The browser-only handler preserves the user gesture and does not access the clipboard during SSR.
- Put «Copiar letra», «Letra copiada», and the manual-copy error in `app/utils/messages.ts` under `messages.songs`. Show success only after `writeText` resolves; use the manual-copy error on both failure paths.
- Use the installed VueUse and platform API instead of a new dependency or service. The copy action adds no payload, asset, or new package. Confirm the initial route remains at or below 250 KB gzip with the existing bundle tooling.
- Give `SongLyrics` a compact maximum height of 45% of the dynamic viewport capped at 24 rem, and an expanded maximum of 75% capped at 48 rem. Use native overflow scrolling in both modes. The named section is focusable for keyboard scrolling; its opaque sticky header holds the title, line count, and a native resize button with `aria-expanded`. The choice is local to the mounted song, and short lyrics keep their natural height in either mode. Recent history remains the next section in normal page flow; do not lock or contain outer page scrolling.
- Render the resize control as a standard-size `btn btn-primary btn-soft` (the same style as `SongCollectionCard`) with the Lucide icon (`expand` in compact mode, `shrink` in expanded mode) and the visible action name from `messages.songs.lyricsPanel`. A ghost icon-only control went unnoticed in the header; the visible text also gives the accessible name, so no `aria-label` or tooltip is needed.

## Risks / Trade-offs

- A browser without an available or writable Clipboard API cannot copy automatically → keep the action reachable and give the same manual-copy instruction for missing support and denied writes. The selectable lyrics already provide the fallback.
- Simulated APIs can make tests pass without a real write → pair focused failure regression tests with a Chromium test that uses the real clipboard and a manual paste check.

## Migration Plan

No data, service, or deploy configuration changes. Deploy and roll back with the regular app release.
