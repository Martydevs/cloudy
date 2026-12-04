# Search redesign: handoff plan

This is a planning handoff, not yet an OpenSpec proposal. Create the proposal, design, delta specifications and tasks before implementing the feature. Follow `AGENTS.md` and `openspec/config.yaml`.

## Goal

Redesign the top-bar search as an accessible panel inspired by the reference illustration, using Cloudy's existing theme tokens, typography, icons and Spanish UI copy in both themes. Offer Global and current-page modes. Keep the existing `/` shortcut and mobile keyboard handling.

## Agreed behavior

- **Global:** search files and folders across the drive; show results in the panel and open the selected result.
- **Current page:** show matching records from the current dashboard area, including records not yet loaded. On folder pages search direct children only.
- Show colorized category tags as a secondary filter, with only categories relevant to the mode and page (for example Archivo, Colección, Carpeta, Petición, Video and Audio). Multiple selected tags match any selected category; no selection includes all categories. Use existing theme tokens and labels so color is not the only distinction.
- On forms, profiles and detail pages without a searchable collection, highlight visible text matches and provide a count and next/previous controls.
- Connect existing page filters, including Peticiones, so panel and page remain consistent. Add or extend authenticated search endpoints as needed, preserving permissions and pagination.
- Before text is entered, show a search prompt rather than command shortcuts.

Global search remains drive-wide, rather than searching every product area. Collection and prayer-request categories appear where those categories are searchable. The illustration is inspiration for layout and interaction; Cloudy's visual identity governs the styling.

## OpenSpec and validation

The OpenSpec artifacts must define category mappings, data sources and interfaces for each searchable dashboard area, accessible interaction, permissions, pagination, error and empty states, and how page filters stay synchronized. Assess existing APIs and implementation constraints before making those design decisions. Document any dependencies, performance implications and out-of-scope behavior as required by the repository rules.

Cover mode switching, overlapping category filters, navigation, empty and error states, pagination, authorization and visible-text navigation. Verify keyboard and screen-reader access, focus management and mobile keyboards. Run the repository's required typecheck, relevant tests, coverage and real-browser checks at 360 px and at least 1280 px in both themes, following its task and group gates.
