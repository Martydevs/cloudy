# Proposal

## Why

Playback currently depends on the page for YouTube and short Soundboard effects, interrupting media when teammates navigate. Long Soundboard audio already survives navigation, but exposes a redundant background-play action.

## What Changes

- Keep a playing YouTube embed alive across dashboard navigation and present it in a compact tray integrated with the existing YouTube tray, returning it to the full player on its video page.
- Preserve all concurrently playing short Soundboard effects across navigation and expose controls in a bottom-right audio tray alongside the existing long-audio player.
- Remove the long-player “Reproducir en segundo plano” action; navigation itself reveals the tray while playback continues.
- Coordinate playback trays with the existing responsive tray stack, selection bars, accessible controls, session cleanup and playback errors.

## Capabilities

### New Capabilities
- `continuous-media-playback`: Continuity and compact controls for YouTube video and Soundboard audio across team dashboard navigation.

### Modified Capabilities
- None: the OpenSpec root currently has no durable capability specs.

## Impact

Affected areas include YouTube's iframe and download tray, Soundboard playback ownership and mini-player, dashboard/calendar layouts, navigation and session cleanup, component and browser tests. No new dependency or external service is planned; the existing official YouTube embed and howler/audio engines remain in use.

Out of scope: playback across browser reloads, tabs, sign-out or external pages; changing download jobs, Soundboard content or storage; adding system picture-in-picture or a new media service.
