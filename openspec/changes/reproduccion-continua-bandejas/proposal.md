# Proposal

## Why

Playback currently depends on the page or preview for YouTube, drive media and short Soundboard effects, interrupting media when teammates navigate. Long Soundboard audio already survives navigation, but exposes a redundant background-play action.

## What Changes

- Keep YouTube and drive audio/video playback running across dashboard navigation and expose a compact playback-control tray modeled on Soundboard's existing mini-player, without transforming the video into a miniature player.
- Preserve all concurrently playing short Soundboard effects across navigation and expose controls alongside the existing long-audio player.
- Remove existing actions whose purpose is moving playback to a tray, including “Reproducir en segundo plano”; leaving the media page or closing its preview automatically reveals the tray while playback continues.
- Coordinate playback trays with the existing responsive tray stack, selection bars, accessible controls, session cleanup and playback errors.

## Capabilities

### New Capabilities
- `continuous-media-playback`: Continuity and compact controls for YouTube, drive audio/video and Soundboard audio across team dashboard navigation.

### Modified Capabilities
- None: the OpenSpec root currently has no durable capability specs.

## Impact

Affected areas include YouTube's iframe, drive file previews, Soundboard playback ownership and mini-player, dashboard/calendar layouts, navigation and session cleanup, component and browser tests. The existing YouTube downloads tray remains separate. No new dependency or external service is planned; the existing official YouTube embed and audio engines remain in use.

Out of scope: playback across browser reloads, tabs, sign-out or external pages; changing download jobs, Soundboard content or storage; adding system picture-in-picture or a new media service.
