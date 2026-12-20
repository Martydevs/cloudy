# prayer-request-usage Specification

## Purpose

Keeps the «Peticiones aprobadas» row focused on requests that still need an image.

## Requirements

### Requirement: Used requests leave the approved list
The system SHALL hide from the approved-requests list every request that is part of a generated image that was saved
successfully, and SHALL keep hiding it after that image is deleted or purged.

#### Scenario: Image saved
- **WHEN** an image for a group of requests is generated and saved
- **THEN** those requests no longer appear in the approved-requests list, on the next load and in the current session

#### Scenario: Generation failed or cancelled
- **WHEN** an image fails or is cancelled before it is saved
- **THEN** its requests stay in the approved-requests list

#### Scenario: Image deleted afterwards
- **WHEN** an image is deleted from the history or purged by the daily cleanup
- **THEN** its requests stay hidden from the approved-requests list

#### Scenario: Existing images
- **WHEN** the change is deployed
- **THEN** requests that are already part of a stored image are hidden too

### Requirement: Used requests remain usable
The system SHALL keep used requests as approved, visible photos for transcripts and generation, so that their images can
be regenerated.

#### Scenario: Regenerating with a used request
- **WHEN** an image is regenerated with requests that are marked as used
- **THEN** the server accepts them and loads their verified transcripts as for any other request
