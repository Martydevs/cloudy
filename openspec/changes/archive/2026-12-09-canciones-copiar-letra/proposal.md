# Proposal

## Why

The production team needs to paste complete song lyrics into ProPresenter without first generating and converting a PowerPoint presentation. Copying lyrics from the song detail page removes those steps.
Long lyrics also push recent history far down the song detail page. A bounded lyrics panel keeps that next section closer.

## What Changes

- Add a secondary «Copiar letra» action to `/canciones/[id]` whenever a loaded song is displayed, independently of presentation generation and its 300-line limit.
- Copy the displayed song's current lyrics as plain text, preserving line and stanza order and excluding title and artist. Confirm a successful copy in Spanish; if the browser cannot write to the clipboard, tell the user how to copy the displayed lyrics manually.
- Let long lyrics scroll vertically in their own keyboard-accessible panel, with the «Letra» heading and line count pinned at the top.
- Let readers expand or compact the lyrics panel from its sticky header.
- Out of scope: direct ProPresenter integration, PowerPoint changes, lyrics extraction changes, and new copy actions on other pages.

## Capabilities

### New Capabilities

- `canciones`: Reading and copying full lyrics from a song detail page.

### Modified Capabilities

## Impact

The Canciones song actions, lyrics panel, Spanish message catalog, and associated tests change. No API, schema, dependency, or external service changes are needed.
