# song-lyrics Specification

## Purpose
Obtain and refresh song lyrics from validated Letras.com links while preserving stored songs when retrieval fails.

## Requirements

### Requirement: Lyrics of a new link are obtained from cloudy-api
The system SHALL obtain the lyrics of a Letras.com song link that is not stored yet by calling the `cloudy-api` service
from the server, only after the link passes the server-side link validation, and SHALL store the returned title, artist
and stanzas as text, never as HTML. No other external service SHALL be called to obtain lyrics.

#### Scenario: New link with lyrics
- **WHEN** an editor pastes a valid song link that is not stored
- **THEN** the server asks the service once for the normalized link, stores the song with its stanzas, and the song page opens with its title, artist and lyrics

#### Scenario: Link already stored
- **WHEN** an editor pastes a link whose normalized form is already stored
- **THEN** the stored song opens and the service is not called

#### Scenario: Invalid link
- **WHEN** a request carries a link that is not a Letras.com song link
- **THEN** the server rejects it before calling the service and nothing is stored

#### Scenario: Page states no title
- **WHEN** the service returns lyrics without a title
- **THEN** the song is stored with a title derived from the link

### Requirement: A failed fetch stores nothing and tells the person what to do
The system SHALL store nothing when lyrics cannot be obtained, and SHALL answer with a code and Spanish copy that says
whether trying again can help.

#### Scenario: The link has no lyrics or no such song exists
- **WHEN** the service reports that the page has no lyrics, that the song does not exist, or that Letras.com redirected the link to another page
- **THEN** the person sees «No encontramos una letra en ese enlace.», the typed link is kept and no song is stored

#### Scenario: Lyrics too long
- **WHEN** the lyrics exceed 300 lines, or 500 000 characters once rebuilt as HTML
- **THEN** the person sees that it does not look like a song and no song is stored

#### Scenario: Letras.com is limiting requests
- **WHEN** the service reports that Letras.com rate-limited it
- **THEN** the person sees that the service is busy and can try again

#### Scenario: The song page could not be read
- **WHEN** the service reports that Letras.com failed, refused, timed out or answered something unreadable
- **THEN** the person sees that the page could not be read and can try again

#### Scenario: The service is asleep or unreachable
- **WHEN** the service does not answer in time, the connection fails, or its platform answers a server error without an error code
- **THEN** the person sees that the lyrics service (not the presentations service) is waking up and can try again

#### Scenario: The service is not configured or rejects the app
- **WHEN** the service address or key is missing, the key is rejected, the service does not have the lyrics route, or its answer does not follow the contract
- **THEN** the person is told to notify an administrator and no retry is suggested as the fix

### Requirement: Refreshing lyrics keeps the stored ones on failure
The system SHALL replace the stored title, artist and lyrics of a song only when a new fetch through the service
succeeds, after the person confirms.

#### Scenario: Refresh succeeds
- **WHEN** an editor confirms «Volver a obtener la letra» and the service returns lyrics
- **THEN** the stored lyrics, title and artist are replaced and a toast confirms it

#### Scenario: Refresh fails
- **WHEN** an editor confirms «Volver a obtener la letra» and the fetch fails for any reason
- **THEN** the stored lyrics stay as they were and a toast says so

### Requirement: Obtaining lyrics has no per-song credit
The system SHALL NOT report an exhausted-credit failure when obtaining lyrics, and SHALL NOT require an Apify
credential.

#### Scenario: No credit error code
- **WHEN** any lyrics request fails
- **THEN** the error code is one of `not_configured`, `misconfigured`, `busy`, `fetch_failed`, `no_lyrics`, `lyrics_too_long`, `waking` or `invalid`

#### Scenario: Service credentials only
- **WHEN** the app is configured with the `cloudy-api` address and key and no Apify variable
- **THEN** lyrics can be obtained

### Requirement: Service details never reach the person or the logs
The system SHALL choose the failure by the service's error code, SHALL show only its own Spanish copy, and SHALL log
only the call name, the HTTP status and the error code.

#### Scenario: Service error with an English message
- **WHEN** the service answers an error whose message is in English or carries internal details
- **THEN** the person sees the app's Spanish copy for that code, and the log line carries no message, link or key
