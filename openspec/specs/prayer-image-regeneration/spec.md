# prayer-image-regeneration Specification

## Purpose

Lets the team redo one image of a generation after reviewing its texts, replacing the previous image.

## Requirements

### Requirement: Generar de nuevo on a generation slide
The system SHALL offer «Generar de nuevo» on a generation slide that has an image, only to the image's author or an admin,
and SHALL disable it with a visible reason while that slide is in the queue or when one of its requests is no longer available.

#### Scenario: Author sees the action
- **WHEN** the author of a slide's image (or an admin) views the generation page
- **THEN** «Generar de nuevo» is shown for that slide

#### Scenario: Another editor
- **WHEN** an editor who did not generate the image views the slide
- **THEN** «Generar de nuevo» is not shown, and the server answers 403 if the replacement is requested anyway

#### Scenario: Request no longer available
- **WHEN** one of the slide's requests was trashed or its submission is no longer approved
- **THEN** the action is disabled and says why

### Requirement: Review before regenerating
The system SHALL open the transcript review for the slide's requests before regenerating, and SHALL queue the new image
only after every text is verified and the person confirms the replacement.

#### Scenario: Confirm replacement
- **WHEN** the person reviews the texts, presses «Generar de nuevo» and confirms
- **THEN** one image is queued for that slide in the same generation and the dialog closes

#### Scenario: Cancel confirmation
- **WHEN** the person dismisses the replacement confirmation
- **THEN** nothing is queued and the review stays open

### Requirement: The new image replaces the old one
The system SHALL delete the previous image (row, stored object and collection entries) only after the new image is saved,
and SHALL keep the previous image when the regeneration fails or is cancelled.

#### Scenario: Regeneration succeeds
- **WHEN** the new image is saved
- **THEN** the slide shows the new image and the old one is gone from the history and from collections

#### Scenario: Regeneration fails or is cancelled
- **WHEN** the new image fails or is cancelled
- **THEN** the old image stays on the slide, with the reason and the options to retry, requeue or discard

#### Scenario: Mismatched target
- **WHEN** the image to replace belongs to another generation or has different requests
- **THEN** the server answers 409 `generation_mismatch` before spending credit

#### Scenario: Target already gone
- **WHEN** the image to replace no longer exists
- **THEN** the new image is saved anyway
