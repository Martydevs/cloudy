# soundboard Specification

## Purpose

Lets the multimedia team play sound effects instantly during quizzes, games and activities from one page, keep them
organized by category, mark favorites and prepare packs of effects for a work day.

## Requirements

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
The system SHALL let any team member open «Subir sonido» and select one or more audio files. The dialog SHALL show the
files as cards in a grid (one column on phones, up to three on wide screens) and let the member add and remove files
before sending. Each row SHALL propose a name from its
filename and allow editing its required name (1–60 characters) and required category (1–40 characters). The system
SHALL store each uploaded audio as a normal file in a «Soundboard» folder in the drive root.

#### Scenario: Successful upload
- **WHEN** a member confirms a selection of valid files with names and categories
- **THEN** the dialog uploads up to three files at a time, registers the sounds one at a time and shows each row's
  progress, with a circular indicator at the bottom right of the row while it is read, uploaded or saved
- **AND** a toast confirms each new sound and the files are visible in the drive's «Soundboard» folder
- **AND** when every row is saved, the new sounds appear in their categories together and the dialog closes

#### Scenario: Some rows are left after sending
- **WHEN** a send finishes with a row that failed or could not be sent
- **THEN** the sounds saved in that send appear on the page together and the dialog stays open with each row's result

#### Scenario: First upload creates the folder
- **WHEN** the «Soundboard» folder does not exist, or it is in the trash
- **THEN** a new «Soundboard» folder is created in the drive root and used

#### Scenario: A batch includes a row that cannot be sent
- **WHEN** a row has an invalid name or category, an unsupported audio format, a file larger than 250 MB, an unreadable
  audio file or an audio duration exceeding 2 hours
- **THEN** that row shows what to change and is skipped, and the other valid rows still upload

#### Scenario: An upload fails partway through the batch
- **WHEN** a row fails during upload or registration
- **THEN** the dialog shows the error on that row and continues processing subsequent valid rows
- **AND** retrying a failed row does not resubmit any successful row, and an incomplete upload releases its reservation

#### Scenario: Registration fails after the audio arrived
- **WHEN** the audio is uploaded but registering the sound fails
- **THEN** the dialog offers to retry registration without uploading again, and removing the row or closing the dialog
  sends its unregistered audio to the trash

#### Scenario: The registration was saved but its response was lost, then retried
- **WHEN** the server saved the sound but the browser never received the answer, and the member retries the row
- **THEN** the server answers with the sound it already saved for that file, the row is marked as saved, the sound shows
  on the soundboard exactly once and no audio is sent to the trash

#### Scenario: The registration was saved but its response was lost, then the row is abandoned
- **WHEN** the server saved the sound but the browser never received the answer, and the member removes the row, closes
  the dialog or leaves the page
- **THEN** the audio is not sent to the trash, the member is told the sound had been saved and it shows on the soundboard
  exactly once

#### Scenario: An upload that never became a sound is abandoned
- **WHEN** the audio arrived, no sound was registered for it and the member removes the row, closes the dialog or leaves
  the page
- **THEN** that audio is sent to the trash

#### Scenario: A file that cannot be read is found while sending
- **WHEN** a row's audio turns out to be unreadable (or over a limit) only after the member pressed «Subir sonidos»
- **THEN** the row shows the file's error, nothing is requested for it and the focus moves to that error, not to a valid
  field

#### Scenario: Removing a row that is waiting to be read
- **WHEN** a member removes a row whose audio is still waiting its turn to be read
- **THEN** that audio is never opened and the next waiting row takes the turn

#### Scenario: Cancelling a send
- **WHEN** the member activates «Cancelar subida» while a batch is being sent
- **THEN** no further row starts, the uploads in progress are aborted and release their reservations, and an audio that
  had already arrived finishes being saved
- **AND** the dialog stays open, says the send was cancelled and leaves the unsent rows ready to send again

#### Scenario: Cancelling while an audio is still being read
- **WHEN** the member activates «Cancelar subida» while a row is still waiting for its audio to be read
- **THEN** the dialog unlocks without waiting for that reading and without requesting the folder or an upload ticket

#### Scenario: Leaving during a send
- **WHEN** the member leaves the page while a row is uploading
- **THEN** that upload is aborted and its reservation released

#### Scenario: Reusing an existing category
- **WHEN** the typed category matches an existing one ignoring case and accents
- **THEN** the sound is stored under the existing spelling, and the category field suggests the existing categories while typing

#### Scenario: Reusing the first card's category in a batch
- **WHEN** the member types a category in the first card of the batch
- **THEN** every other card whose category the member has not typed shows that same category, including cards added
  later, and a card keeps its own category once the member types in it

#### Scenario: Cards stay aligned and a saved card stands out
- **WHEN** the cards of one grid row have file names of different lengths or a file that cannot be sent
- **THEN** their name and category fields line up across the row (each file name stays on one line), and a card whose
  sound was saved shows a primary-coloured border next to its «Agregado al panel» text

#### Scenario: The sound limit is reached
- **WHEN** the board reaches 300 sounds before or during a batch
- **THEN** the server refuses further registrations, the affected row shows a message to delete a sound first and the
  dialog sends its rejected audio to the trash
- **AND** the dialog stops the batch without uploading the remaining rows and says why
- **AND** a row that was still waiting for its audio to be read, for the folder or for its upload ticket does not start
  its transfer: an unused reservation is released and the row stays ready to send again; an audio that had already
  arrived is not undone by this

#### Scenario: Too many files in one batch
- **WHEN** a member selects more audio files than fit in one batch (20)
- **THEN** the dialog adds only the first ones up to that limit, says the rest must go in another batch, and disables
  adding more until a row is removed

### Requirement: Sounds play instantly with progress
The system SHALL play a sound of up to 30 seconds when its card button is activated, SHALL show its progress and
elapsed / total time while playing, and SHALL let the same button pause and resume it. A sound SHALL play at most one
instance at a time and sounds SHALL be able to play together. A sound longer than 30 seconds («largo») SHALL NOT be
preloaded or played from its card: its card SHALL show a «Largo» badge and its main button SHALL open its player page.

#### Scenario: A long sound's card
- **WHEN** a member sees the card of a sound that lasts 12 minutes
- **THEN** the card shows «Largo» and «12:00», has no instant play button and its main button opens `/soundboard/<id>`
- **AND** opening the soundboard never downloads that sound's audio

#### Scenario: Playing a card
- **WHEN** a member activates a card's play button
- **THEN** the sound plays at the global volume and the card shows its pause button, a progress bar and «0:03 / 0:05»

#### Scenario: First play of a sound that was not preloaded
- **WHEN** a member activates the play button of a sound whose audio was not preloaded
- **THEN** its audio is requested then, the card shows «Cargando» and the sound plays once when the audio is ready

#### Scenario: Cancelling before the audio is ready
- **WHEN** a member activates a card that shows «Cargando» again
- **THEN** the card returns to idle, the sound does not play when its audio finishes loading, and the next activation
  plays it without downloading the audio again

#### Scenario: One sound playing on a full board
- **WHEN** one sound plays on a board with 300 sounds
- **THEN** only that sound's card updates its progress; the other cards and the grid are not redrawn for it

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
every sound, and the volume SHALL apply to all sounds and be remembered in the browser.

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

### Requirement: The global volume slider shows its value only while adjusting
The slider SHALL have no visible label (its accessible name is «Volumen global») and SHALL show its percentage in a
bubble that follows the thumb only while the member drags it or moves it with the keyboard.

#### Scenario: Volume percentage while adjusting
- **WHEN** the member drags the volume slider or moves it with the arrow keys
- **THEN** a bubble above the thumb shows the current percentage and follows it, the bubble hides when the member releases the slider or it loses focus, and the slider announces the value as «N %»

### Requirement: The global controls form one compact bar
The controls SHALL form one compact bar with no visible title or subtitle (the region is named «Reproducción global» for
assistive technology) that also holds «Subir sonido» after a separator.

#### Scenario: Compact bar in the header
- **WHEN** a member opens the soundboard on a screen of 1280 px or wider
- **THEN** the header shows the title on the left and, on the right, one bar with Pause / Resume, Stop, the volume slider, a separator and «Subir sonido», and no other «Subir sonido» button outside it except the empty state's

### Requirement: The global bar stays reachable while scrolling
On screens of 1024 px or wider the global bar SHALL sit in the page header's top-right corner and, once the member
scrolls it out of view, SHALL stay pinned at the top centre of the content column, below the top bar. On narrower
screens it SHALL stay docked at the bottom of the screen, directly above the floating navigation bar, with trays and
selection bars stacked above it and the last content never covered.

#### Scenario: Pinned while scrolling on wide screens
- **WHEN** a member on a screen of 1024 px or wider scrolls the soundboard down past the header
- **THEN** the global bar stays visible at the top centre of the content column, below the top bar, and returns to the header corner when they scroll back up, without the page jumping

#### Scenario: Docked at the bottom on phones
- **WHEN** a member opens the soundboard on a 360 px screen and scrolls
- **THEN** the global bar stays at the bottom, directly above the floating navigation bar (it is never pinned at the top), a selection bar or tray appears above it, and the last sound card can be scrolled clear of it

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

#### Scenario: Two quick taps on a star
- **WHEN** a member activates the same star twice before the first change was saved
- **THEN** the changes are saved one after the other and, after reloading, the stored favorite equals the last state the
  member chose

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

#### Scenario: Deleting more than 100 at once
- **WHEN** a member selects 101 or more sounds and confirms «Eliminar» once
- **THEN** the sounds are deleted in requests of at most 100, one message sums the result, and the sounds that were
  skipped or not reached stay selected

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

#### Scenario: Adding more than 100 sounds to a pack
- **WHEN** a member chooses «Agregar a pack» with more than 100 sounds selected
- **THEN** the dialog explains the limit and how many to remove from the selection, and no request is sent

#### Scenario: Opening a pack
- **WHEN** a member opens a pack
- **THEN** `/soundboard?pack=<id>` shows only that pack's sounds and a way back to all sounds

#### Scenario: Someone else's pack
- **WHEN** an editor tries to rename or delete a pack created by another person
- **THEN** the action is not offered and a direct request is answered 403

#### Scenario: Deleting a sound or a pack
- **WHEN** a sound is deleted, or a pack is deleted
- **THEN** the sound leaves its packs, or the pack disappears while its sounds remain

### Requirement: Sounds may last up to two hours and weigh up to 250 MB
The system SHALL accept sounds of up to 2 hours (measured by the browser) and up to 250 MB. Audio files uploaded anywhere
in the drive SHALL be accepted up to 250 MB; every other file type SHALL keep the 100 MB limit.

#### Scenario: A 90-minute recording
- **WHEN** a member uploads a 90-minute, 180 MB MP3 as a sound
- **THEN** it is uploaded, registered and shown as a long sound

#### Scenario: Over the limits
- **WHEN** a member selects an audio longer than 2 hours or heavier than 250 MB
- **THEN** the row says so and is not sent, and a direct request with such a duration or size is answered 422 or 413

#### Scenario: A heavy file registered as an effect
- **WHEN** an audio of up to 30 seconds weighs more than 10 MB
- **THEN** the row says so and is not sent, and a direct request to register such a file with a duration of up to 30
  seconds is answered 409 `sound_invalid`

#### Scenario: Other files in the drive
- **WHEN** a member uploads a 120 MB video, or a 240 MB audio, to any drive folder
- **THEN** the video is refused for exceeding 100 MB and the audio is accepted

### Requirement: Every sound has a player page
The system SHALL give each sound a page at `/soundboard/<sound id>`, reachable from an «Abrir reproductor» button on
every card, that streams the audio and shows its name, category, duration, format, size, uploader and upload date. The
page SHALL render loading, error-with-retry, not-found and content states and SHALL be restricted to team members.

#### Scenario: Opening the player
- **WHEN** a member activates «Abrir reproductor de Prédica» on a card
- **THEN** `/soundboard/<id>` shows the player and the sound's details

#### Scenario: A sound that is gone
- **WHEN** a member opens the page of a sound that was deleted, whose audio is in the trash, or an address whose id is not
  valid
- **THEN** the page says the sound is no longer on the soundboard and offers «Volver al soundboard»

#### Scenario: No session or no team role
- **WHEN** a person without a session, or without a team role, requests a sound page or its endpoint
- **THEN** access is denied as for every other dashboard page

### Requirement: The player streams with seek and skip controls
The player SHALL stream the audio without downloading it whole, and SHALL offer play / pause, back 15 seconds, forward
15 seconds, a position slider, elapsed and total time, and its own volume, independent of the effects' global controls.
Times of one hour or more SHALL read `h:mm:ss`.

#### Scenario: Playing and seeking
- **WHEN** a member plays a long sound and moves the position slider to the middle
- **THEN** playback continues from there, and the slider announces «<elapsed> de <total>»

#### Scenario: Skipping
- **WHEN** the member activates «Adelantar 15 segundos» and then «Retroceder 15 segundos»
- **THEN** the position moves 15 seconds forward and back, never before the start or past the end

#### Scenario: Effects and the long track are independent
- **WHEN** a long sound plays and the member uses the soundboard's global Pause, Stop or volume
- **THEN** only the effects change and the long sound keeps playing at its own volume

#### Scenario: The stream fails
- **WHEN** the stream fails during playback
- **THEN** the player reloads it once by itself and continues from the same position; if it fails again it shows an error
  with «Reintentar»

#### Scenario: Retrying after the reload also failed
- **WHEN** a recording interrupted at 20:00 fails again while reloading, before its metadata arrives, and the member
  activates «Reintentar»
- **THEN** it resumes at 20:00, not at the beginning

#### Scenario: A late result of the failed attempt
- **WHEN** the automatic reload is already playing and the browser then reports that the earlier play request failed
- **THEN** the player still shows the sound as playing and «Pausar» pauses it

#### Scenario: Switching to another long sound
- **WHEN** a 40-second sound is loaded and the member opens a 90-minute one whose metadata has not arrived yet
- **THEN** the position control shows the new sound's duration and lets the member seek beyond 40 seconds

### Requirement: The player page offers actions
The page SHALL offer an «Acciones» section with «Volver», «Descargar», «Agregar a un pack» and «Reproducir en segundo
plano».

#### Scenario: Back
- **WHEN** the member activates «Volver»
- **THEN** `/soundboard` opens

#### Scenario: Download
- **WHEN** the member activates «Descargar»
- **THEN** the browser downloads the original audio file

#### Scenario: Add to a pack
- **WHEN** the member activates «Agregar a un pack» and picks or names a pack
- **THEN** the sound is added to that pack

#### Scenario: Background playback
- **WHEN** the member activates «Reproducir en segundo plano»
- **THEN** the sound plays (or keeps playing) and, once it is actually playing, a toast confirms it once and
  `/soundboard` opens with the mini-player showing it

#### Scenario: Background playback does not start
- **WHEN** the member activates «Reproducir en segundo plano» and the audio fails to start
- **THEN** no success is announced, the member stays on the page with the player's error and «Reintentar», and a message
  says the audio did not start

### Requirement: The long track keeps playing across the app
The system SHALL keep the player's track playing while the member moves between dashboard pages, SHALL show it in a
mini-player on every dashboard page except while the track's full player is on screen, and SHALL stop it only when the member closes the
mini-player, signs out, or the session ends (expired session or an account that is no longer active). Opening another
long sound SHALL replace the current one, starting from its beginning.

#### Scenario: Moving around
- **WHEN** a long sound plays and the member opens Archivos and then the calendar
- **THEN** the sound keeps playing and the mini-player shows its name, progress, play / pause, «Abrir» and «Cerrar»

#### Scenario: Back to its page
- **WHEN** the member activates the mini-player's «Abrir»
- **THEN** the sound's page opens, the playback continues and the mini-player hides

#### Scenario: The track's page fails to load
- **WHEN** a long sound plays and its page is opened but answers 404 or an error
- **THEN** the mini-player stays on screen and its play / pause and «Cerrar» keep working

#### Scenario: The mini-player after the retries ran out
- **WHEN** the track failed after its automatic reload and the mini-player is shown on a 360 px screen with a long title
- **THEN** the whole recovery message is readable without truncation or hover, and a button labelled «Reintentar» loads
  the audio again

#### Scenario: Closing
- **WHEN** the member activates «Cerrar» in the mini-player
- **THEN** the sound stops and the mini-player disappears

#### Scenario: Signing out
- **WHEN** the member signs out while a long sound plays
- **THEN** the sound stops

#### Scenario: The session ends
- **WHEN** a request is answered 401, or 403 because the account is pending, disabled or removed, while a long sound plays
- **THEN** the sound stops before the member is taken to the sign-in or pending page, which have no mini-player

#### Scenario: Another sound after a failed one
- **WHEN** a sound failed to load while resuming at a position and the member opens another long sound
- **THEN** the other sound starts from its beginning

#### Scenario: Stacked with other trays
- **WHEN** the mini-player, a download tray and a selection bar are open on a 360 px screen
- **THEN** they stack above the floating navigation bar without covering each other or the last content

#### Scenario: Beside a selection bar on wide screens
- **WHEN** the mini-player is open at 1024 px or wider and a selection bar appears (files, users, YouTube, songs, prayers
  or sounds)
- **THEN** the bar sits beside the mini-player and every button of the bar receives clicks and keyboard focus

#### Scenario: Locked phone
- **WHEN** the phone's screen locks while a long sound plays
- **THEN** the system media controls show the sound's name and can pause, resume and skip 15 seconds

### Requirement: Soundboard endpoints validate and authorize on the server
The system SHALL validate every soundboard request with the shared schemas and apply the session and role guard on the
server. A request to register a sound SHALL be rejected unless the named file is a ready audio file in the Soundboard
folder uploaded by the caller and not already used by another sound. Registering the caller's own sound again SHALL return it
unchanged. Discarding an upload SHALL trash it only if no sound uses it.

#### Scenario: A file that does not belong
- **WHEN** a request registers a file that is not ready, not audio, outside the Soundboard folder, uploaded by someone else, or already a sound of another person
- **THEN** the server answers 409 and nothing is stored

#### Scenario: The same registration twice
- **WHEN** the caller registers a file that is already their own sound
- **THEN** the server answers with that sound as it was saved, without creating another one, even when the board is full

#### Scenario: Discarding an upload
- **WHEN** the caller asks to discard an audio they uploaded that no sound uses
- **THEN** the audio goes to the trash and the answer says so

#### Scenario: Discarding an audio that is a sound
- **WHEN** the caller asks to discard an audio that is already registered as a sound
- **THEN** nothing changes and the answer says it is registered

#### Scenario: Invalid fields
- **WHEN** a request has an empty or over-long name or category
- **THEN** the server answers 422 and nothing is stored
