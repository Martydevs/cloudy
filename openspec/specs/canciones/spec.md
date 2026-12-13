# canciones Specification

## Purpose

Canciones lets team members reuse the lyrics shown on a song detail page in external applications such as ProPresenter.

## Requirements

### Requirement: Lyrics copy availability

Cloudy SHALL show a secondary, keyboard-operable «Copiar letra» button in the action section of `/canciones/[id]` whenever a loaded song is displayed. Its availability MUST NOT depend on presentation generation, the presentation line limit, or the presentation service.

#### Scenario: Song is not loaded
- **WHEN** the song detail page is loading or cannot display a song
- **THEN** the copy action is not shown

#### Scenario: Presentation generation is disabled
- **WHEN** the loaded song has more than 300 lines or a presentation is already being generated
- **THEN** the user can still copy the complete lyrics

### Requirement: Exact plain-text lyrics

On activation Cloudy SHALL copy the current lyrics as plain text, preserving every line and stanza in order. It MUST join lines within a stanza with one LF (`\n`) and stanzas with two LFs (`\n\n`), excluding title and artist. Copying SHALL NOT issue a server request or generate or convert a presentation.

#### Scenario: Copy two stanzas
- **WHEN** the displayed lyrics are `[['Verso uno', 'Verso dos'], ['Coro']]` and the user activates «Copiar letra» with writable clipboard access
- **THEN** pasting yields exactly `Verso uno\nVerso dos\n\nCoro`, with a blank line before `Coro` and no trailing line break

#### Scenario: Copy the refreshed lyrics
- **WHEN** refreshed lyrics replace the lyrics shown for the same song and the user then activates «Copiar letra» with writable clipboard access
- **THEN** the clipboard receives the refreshed text, not the previous lyrics

### Requirement: Clipboard feedback

Cloudy SHALL show a Spanish success toast only after the clipboard write succeeds. If clipboard access is unavailable or the write is rejected, Cloudy SHALL instead show an error toast in Spanish instructing the user to select and manually copy the displayed lyrics.

#### Scenario: Clipboard write succeeds
- **WHEN** «Copiar letra» successfully writes to the clipboard
- **THEN** Cloudy shows «Letra copiada»

#### Scenario: Clipboard access is unavailable
- **WHEN** the user activates «Copiar letra» in a browser without clipboard write support
- **THEN** Cloudy shows «No pudimos copiar la letra. Selecciona la letra en la página y cópiala manualmente.» and no success toast

#### Scenario: Clipboard write is rejected
- **WHEN** the user activates «Copiar letra» and the browser rejects the write
- **THEN** Cloudy shows «No pudimos copiar la letra. Selecciona la letra en la página y cópiala manualmente.» and no success toast

### Requirement: Bounded lyrics panel

The song detail page SHALL display the lyrics in a height-limited section so recent history stays nearby below it. The «Letra» heading and line count MUST remain visible at the top while the lyrics are scrolled.

#### Scenario: Long lyrics
- **WHEN** the lyrics exceed the available panel height
- **THEN** the user can focus the panel and scroll to the last line without moving the page
- **AND** the header remains visible and the recent history stays immediately below the panel

#### Scenario: Short lyrics
- **WHEN** the lyrics fit within the panel
- **THEN** the panel uses only the height its content needs, without adding a scrolling requirement or extra blank space

#### Scenario: Expand and compact lyrics
- **WHEN** the reader activates «Ampliar letra» at the right of the sticky header
- **THEN** the panel allows more lyrics to be visible, retains scrolling as needed, and the focused control becomes «Compactar letra»
- **AND** activating that control restores the default compact height without changing the lyrics or moving the history out of normal page flow
- **AND** the button stands out in the header: a full-size primary-tinted button showing the icon and the visible text of its available action, which is also its accessible name
