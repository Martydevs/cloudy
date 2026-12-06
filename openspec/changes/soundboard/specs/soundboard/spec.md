# Spec Delta

## Purpose

Lets the multimedia team play sound effects instantly during quizzes, games and activities from one page, keep them
organized by category, mark favorites and prepare packs of effects for a work day.

## ADDED Requirements

### Requirement: Team members see the sounds as a grid of cards
The system SHALL show on `/soundboard`, to every signed-in team member, the sound effects as cards grouped under a
heading per category, each with its name, duration, a favorite star and a play button. Every data view SHALL render
loading, empty, error-with-retry and content states.

#### Scenario: Sounds exist
- **WHEN** a team member opens `/soundboard` and sounds exist
- **THEN** the cards appear grouped by category, ordered by category name and then by sound name

#### Scenario: No sounds yet
- **WHEN** no sound has been uploaded
- **THEN** an empty state invites the person to upload the first sound

#### Scenario: Loading fails
- **WHEN** the list cannot be loaded
- **THEN** an error with a «Reintentar» action is shown instead of the cards

#### Scenario: No session or no team role
- **WHEN** a person without a session, or with a pending or disabled account, requests the page or any soundboard endpoint
- **THEN** access is denied as for every other dashboard page

### Requirement: Any team member uploads a sound at any time
The system SHALL let any team member open «Subir sonido» and send one audio file with a required name (1–60
characters), a required category (1–40 characters) and the audio, and SHALL store the audio in the drive as a normal file
in a «Soundboard» folder in the drive root.

#### Scenario: Successful upload
- **WHEN** a member fills name, category and chooses a valid audio file and confirms
- **THEN** the audio is uploaded, the sound appears in its category, a toast confirms it and the file is visible in the drive's «Soundboard» folder

#### Scenario: First upload creates the folder
- **WHEN** the «Soundboard» folder does not exist, or it is in the trash
- **THEN** a new «Soundboard» folder is created in the drive root and used

#### Scenario: Invalid audio
- **WHEN** the chosen file is not mp3, wav, m4a, aac or ogg, is larger than 5 MB or lasts longer than 30 seconds
- **THEN** the dialog rejects it with a message saying what to change and nothing is uploaded

#### Scenario: Registration fails after the audio arrived
- **WHEN** the audio is uploaded but registering the sound fails
- **THEN** the dialog offers to retry without uploading again, and if the person cancels the uploaded audio is discarded so no stray file remains

#### Scenario: Reusing an existing category
- **WHEN** the typed category matches an existing one ignoring case and accents
- **THEN** the sound is stored under the existing spelling, and the category field suggests the existing categories while typing

#### Scenario: The sound limit is reached
- **WHEN** the team already has 300 sounds
- **THEN** the upload is refused with a message to delete a sound first

### Requirement: Sounds play instantly with progress
The system SHALL play a sound when its card button is activated, SHALL show its progress and elapsed / total time while
playing, and SHALL let the same button pause and resume it. A sound SHALL play at most one instance at a time and sounds
SHALL be able to play together.

#### Scenario: Playing a card
- **WHEN** a member activates a card's play button
- **THEN** the sound plays at the global volume and the card shows its pause button, a progress bar and «0:03 / 0:05»

#### Scenario: Two sounds together
- **WHEN** a sound is playing and another card is activated
- **THEN** both play at the same time

#### Scenario: A sound ends
- **WHEN** a sound reaches its end
- **THEN** its card returns to the idle state ready to play again

#### Scenario: The audio cannot be loaded
- **WHEN** a sound's audio fails to load or play
- **THEN** the card shows an error state with a retry and the other sounds keep working

#### Scenario: Not announced by colour alone
- **WHEN** a sound is playing
- **THEN** the card's playing state is conveyed by text and icon as well as colour, the play button is named «Reproducir <name>» / «Pausar <name>», and animation respects reduced motion

### Requirement: Global controls act on everything that is playing
The system SHALL offer one global Pause / Resume button, a global Stop button and a global volume slider. While any
sound plays the single button SHALL be «Pausar todos los sonidos» and freeze every sound playing; while nothing plays it
SHALL be «Reanudar los sonidos en pausa» and resume only the sounds the global pause froze. Stop SHALL silence and reset
every sound, and the volume SHALL apply to all sounds and be remembered in the browser. The slider SHALL have no visible
label (its accessible name is «Volumen global») and SHALL show its percentage in a bubble that follows the thumb only
while the member drags it or moves it with the keyboard. The controls SHALL form one compact bar with no visible title or
subtitle (the region is named «Reproducción global» for assistive technology) that also holds «Subir sonido» after a
separator. On screens of 1024 px or wider it SHALL sit in the page header's top-right corner and, once the member scrolls
it out of view, SHALL stay pinned at the top centre of the content column, below the top bar. On narrower screens it
SHALL stay docked at the bottom of the screen, directly above the floating navigation bar, with trays and selection bars
stacked above it and the last content never covered.

#### Scenario: Pause and resume all
- **WHEN** three sounds are playing and the member chooses the global button («Pausar todos los sonidos») and then the same button again
- **THEN** all three freeze, the button becomes «Reanudar los sonidos en pausa», and then all three continue from where they stopped

#### Scenario: Stop all
- **WHEN** sounds are playing or paused and the member chooses global Stop
- **THEN** every sound stops and every card returns to idle

#### Scenario: Nothing to play
- **WHEN** nothing is playing and nothing was paused by the global button
- **THEN** the global button is disabled and the reason («No hay sonidos sonando ni en pausa») is exposed to assistive technology

#### Scenario: Volume is remembered
- **WHEN** the member sets the volume to 40 % and reloads the page in the same browser
- **THEN** the slider shows 40 % and sounds play at that volume

#### Scenario: Compact bar in the header
- **WHEN** a member opens the soundboard on a screen of 1280 px or wider
- **THEN** the header shows the title on the left and, on the right, one bar with Pause / Resume, Stop, the volume slider, a separator and «Subir sonido», and no other «Subir sonido» button outside it except the empty state's

#### Scenario: Pinned while scrolling on wide screens
- **WHEN** a member on a screen of 1024 px or wider scrolls the soundboard down past the header
- **THEN** the global bar stays visible at the top centre of the content column, below the top bar, and returns to the header corner when they scroll back up, without the page jumping

#### Scenario: Docked at the bottom on phones
- **WHEN** a member opens the soundboard on a 360 px screen and scrolls
- **THEN** the global bar stays at the bottom, directly above the floating navigation bar (it is never pinned at the top), a selection bar or tray appears above it, and the last sound card can be scrolled clear of it

#### Scenario: Volume percentage while adjusting
- **WHEN** the member drags the volume slider or moves it with the arrow keys
- **THEN** a bubble above the thumb shows the current percentage and follows it, the bubble hides when the member releases the slider or it loses focus, and the slider announces the value as «N %»

### Requirement: Sounds are filtered by category, favorites and search
The system SHALL show filter chips «Todos», «Favoritos» and one per existing category, and SHALL filter the cards by the
chip chosen and by the text of the page search (name and category), instantly and without a reload.

#### Scenario: Filtering by category
- **WHEN** a member chooses the «Juegos» chip
- **THEN** only sounds of that category are shown, in a flat grid

#### Scenario: Searching the page
- **WHEN** the member types «aplau» in the top-bar search in «Esta página» mode
- **THEN** only sounds whose name or category contain it (ignoring case and accents) are shown, and `?buscar=` carries the text

#### Scenario: Nothing matches
- **WHEN** the filters match no sound
- **THEN** a filtered empty state offers to clear the filters

#### Scenario: Global search
- **WHEN** a member searches in the Global panel
- **THEN** matching sounds and packs are listed and choosing one opens `/soundboard` showing it

### Requirement: Each person marks their own favorites
The system SHALL let each signed-in team member star and unstar sounds, SHALL keep favorites per account so they follow
the person across devices, and SHALL show only the caller's favorites under «Favoritos». One person's favorites SHALL NOT
be visible to or change another's.

#### Scenario: Starring a sound
- **WHEN** a member activates a card's star
- **THEN** the star fills, `aria-pressed` is true and the sound appears under «Favoritos»

#### Scenario: Favorites are personal
- **WHEN** two members star different sounds
- **THEN** each sees only their own stars

#### Scenario: A favorite is deleted
- **WHEN** a starred sound is deleted
- **THEN** it disappears from «Favoritos» and from every list

### Requirement: Sounds are deleted one or many at a time
The system SHALL let a member select sounds with always-visible checkboxes and delete one or many after a confirmation,
SHALL move their audio to the drive trash, and SHALL let only the author of a sound or an admin delete it. Sounds the
person may not delete SHALL be skipped and reported without failing the rest.

#### Scenario: Deleting several
- **WHEN** a member selects three of their own sounds and confirms «Eliminar»
- **THEN** the three disappear, a toast confirms it and their audio is in the drive trash

#### Scenario: Someone else's sound
- **WHEN** an editor includes a sound uploaded by another person in a deletion
- **THEN** that sound stays, the others are deleted and the message says how many were skipped

#### Scenario: Restoring from the trash
- **WHEN** a sound's audio is restored from Papelera
- **THEN** the sound reappears on the soundboard in its category and in its packs

#### Scenario: Selection housekeeping
- **WHEN** the filter, search or pack changes
- **THEN** the selection is pruned to what is on screen

### Requirement: Sound packs group sounds for reuse
The system SHALL let any team member create a named sound pack and add or remove sounds, SHALL show every pack to the
whole team, and SHALL let only the pack's author or an admin rename or delete it. Opening a pack SHALL show only its
sounds. Sounds in the trash SHALL NOT be shown or counted in a pack.

#### Scenario: Creating a pack from a selection
- **WHEN** a member selects sounds and chooses «Agregar a pack», then names a new pack
- **THEN** the pack is created with those sounds and appears in the packs row with its sound count

#### Scenario: Opening a pack
- **WHEN** a member opens a pack
- **THEN** `/soundboard?pack=<id>` shows only that pack's sounds and a way back to all sounds

#### Scenario: Someone else's pack
- **WHEN** an editor tries to rename or delete a pack created by another person
- **THEN** the action is not offered and a direct request is answered 403

#### Scenario: Deleting a sound or a pack
- **WHEN** a sound is deleted, or a pack is deleted
- **THEN** the sound leaves its packs, or the pack disappears while its sounds remain

### Requirement: Soundboard endpoints validate and authorize on the server
The system SHALL validate every soundboard request with the shared schemas and apply the session and role guard on the
server. A request to register a sound SHALL be rejected unless the named file is a ready audio file in the Soundboard
folder uploaded by the caller and not already used by another sound.

#### Scenario: A file that does not belong
- **WHEN** a request registers a file that is not ready, not audio, outside the Soundboard folder, uploaded by someone else, or already a sound
- **THEN** the server answers 409 and nothing is stored

#### Scenario: Invalid fields
- **WHEN** a request has an empty or over-long name or category
- **THEN** the server answers 422 and nothing is stored
