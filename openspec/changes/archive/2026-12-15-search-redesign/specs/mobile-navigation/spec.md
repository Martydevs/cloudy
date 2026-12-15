# Spec Delta

## Purpose

The bar's search field now opens the search panel (change `search-redesign`) instead of always navigating to `/archivos`.

## MODIFIED Requirements

### Requirement: Search keeps working from the bar
The search field in the bottom bar SHALL behave as the header search does: it opens the search panel (see «Search panel
from the top-bar field»), pressing `/` outside a text field focuses it, and in «Global» pressing Enter without a chosen
result navigates to `/archivos` filtered by the trimmed text. While the field or the panel has focus with a virtual
keyboard open, the field SHALL remain visible.

#### Scenario: Searching from the bar
- **WHEN** the editor types «domingo» in the search field at 360 px, in «Global», and presses Enter without choosing a result
- **THEN** the app navigates to `/archivos?q=domingo` and the field still shows «domingo»

#### Scenario: Keyboard shortcut
- **WHEN** the editor presses `/` while no text field is focused
- **THEN** focus moves to the search field in the bar and the panel opens

#### Scenario: Virtual keyboard
- **WHEN** the editor taps the search field on a phone and the virtual keyboard opens
- **THEN** the field stays visible above the keyboard while typing
