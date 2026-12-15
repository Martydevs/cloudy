# youtube-soundboard-import Specification

## Purpose

Lets a team member copy the audio of a YouTube video into the Soundboard catalog from the video's page, with a name
and a category chosen before anything is downloaded, so the sound is ready to play during an activity.

## Requirements

### Requirement: The video page offers «Mover a soundboard»
The system SHALL show a «Mover a soundboard» action among the actions of a video on `/youtube/<id>`, to the same
editor and admin roles that can open the page. When the video cannot be downloaded the action SHALL be disabled and
the existing reason for the block SHALL be shown and associated with it.

#### Scenario: Downloadable video
- **WHEN** an editor or admin opens the page of a downloadable video
- **THEN** «Mover a soundboard» is shown next to the other actions and can be activated with a pointer or the keyboard

#### Scenario: Video that cannot be downloaded
- **WHEN** the video is live, too long, private or otherwise not downloadable
- **THEN** «Mover a soundboard» is disabled and the same block reason the other actions show explains why

#### Scenario: No session or no team role
- **WHEN** a person without a session, or with a pending or disabled account, requests the video page
- **THEN** access is denied as for every other dashboard page, and no import can be started

### Requirement: A dialog confirms name and category before any work starts
The system SHALL open a dialog when «Mover a soundboard» is activated and SHALL NOT start any work until the person
confirms it. The dialog SHALL prefill the name with the video title cut to 60 characters, require a name of 1–60
characters and a category of 1–40 characters, suggest existing categories (an equal one ignoring case and accents
keeps its stored spelling) and say that the video stays on YouTube.

#### Scenario: Name proposed from the title
- **WHEN** the dialog opens for a video whose title is longer than 60 characters
- **THEN** the name field holds the first 60 characters of the title and can be edited

#### Scenario: Existing categories are suggested
- **WHEN** the Soundboard already has sounds in «Juegos» and «Transiciones»
- **THEN** typing in the category field suggests those categories, and choosing «juegos» stores the sound under «Juegos»

#### Scenario: Suggestions cannot be loaded
- **WHEN** the existing categories cannot be fetched
- **THEN** the category can still be typed freely and the import can still be confirmed

#### Scenario: Invalid fields
- **WHEN** the person confirms with an empty name, an empty category, or a category longer than 40 characters
- **THEN** the dialog shows what to change next to the field, moves focus to it and starts nothing

#### Scenario: Closing without confirming
- **WHEN** the person closes the dialog before confirming
- **THEN** nothing is requested from the YouTube service, the drive or the Soundboard

#### Scenario: The Soundboard is already full
- **WHEN** the dialog knows the Soundboard already holds 300 sounds
- **THEN** it says so before anything is downloaded and confirmation stays disabled

### Requirement: Confirming copies the video's audio into the Soundboard as MP3
The system SHALL, after confirmation, obtain the video's audio as MP3 from the YouTube download service, transfer it
through the browser (never through a Cloudy server function), store it in the system «Soundboard» folder and register
it as a sound with the confirmed name, category and browser-measured duration. The new sound SHALL play like any
other sound.

#### Scenario: Successful import of a short audio
- **WHEN** a member confirms the dialog for a downloadable video whose audio lasts up to 30 s
- **THEN** exactly one new sound with the confirmed name and category exists in the Soundboard, its audio is an MP3
  file in the «Soundboard» folder, and the sound plays from its card on `/soundboard`

#### Scenario: Successful import of a long audio
- **WHEN** the audio lasts more than 30 s
- **THEN** the new sound is marked «Largo» on `/soundboard` and plays on `/soundboard/<id>`

#### Scenario: Success links to the new sound without navigating
- **WHEN** the sound is registered
- **THEN** the dialog (if open) and a toast offer a link to `/soundboard/<soundId>`, the video page stays where it was
  and nothing navigates by itself

#### Scenario: The «Soundboard» folder does not exist
- **WHEN** the «Soundboard» folder does not exist or is in the trash
- **THEN** it is created in the drive root as on any Soundboard upload and the audio is stored there

#### Scenario: Activity records the origin
- **WHEN** the audio file is published in the drive
- **THEN** its `file.upload` activity names YouTube and the video as its origin

### Requirement: The import shows its progress and can be cancelled
The system SHALL show each stage of the import with its progress in the dialog, on the video page and in the YouTube
tray, and SHALL keep it running during in-app navigation. The person SHALL be able to cancel it until the audio is
uploaded; cancelling SHALL release the service job and any upload reservation and leave no sound or file behind.

#### Scenario: Progress while working
- **WHEN** an import is preparing, downloading or uploading
- **THEN** the current stage and its percentage are announced in a live region and shown with a progress bar

#### Scenario: Closing the dialog does not stop the import
- **WHEN** the person closes the dialog while the import runs
- **THEN** the import continues and its progress stays visible on the video page and in the tray

#### Scenario: Navigating during the transfer
- **WHEN** the person navigates to another dashboard page while the audio is downloading or uploading
- **THEN** the import continues, the tray shows it, and the success or failure toast appears on the page the person is on

#### Scenario: Cancelling before the upload ends
- **WHEN** the person activates «Cancelar» while the import is preparing, downloading or uploading
- **THEN** the import stops, the service job is released, a partial upload reservation is released, no sound is
  created and an informative toast confirms the cancellation

#### Scenario: Cancelling is not offered while saving
- **WHEN** the audio has been uploaded and the sound is being saved
- **THEN** «Cancelar» is not available and the sound finishes saving

#### Scenario: Reloading or closing the tab during an import
- **WHEN** the person tries to reload or close the tab while an import is active
- **THEN** the browser asks for confirmation before leaving

### Requirement: Only one import per video runs at a time
The system SHALL allow a single active import per video. Activating «Mover a soundboard» again while an import of
that video is active SHALL show its progress instead of starting another, and the dialog SHALL not submit twice.
Imports of different videos SHALL run one at a time, the later ones waiting in queue, because each audio is held whole
in the browser.

#### Scenario: Double confirmation
- **WHEN** the person activates the dialog's confirm button twice quickly
- **THEN** only one service job, one upload and one sound are created

#### Scenario: Reopening during an import
- **WHEN** the person activates «Mover a soundboard» on a video whose import is active
- **THEN** the dialog shows that import's progress and «Cancelar», without name or category fields to resubmit

#### Scenario: Another video while one is running
- **WHEN** the person confirms an import of a second video while the first is still running
- **THEN** the second shows «En cola» and starts when the first ends, fails or is cancelled

### Requirement: Limits are enforced before any upload
The system SHALL keep every existing limit: the YouTube browser-transfer cap of 100 MB, the Soundboard's maximum
duration of 2 hours, its 10 MB cap for sounds of up to 30 s and its 300-sound cap. The browser SHALL measure the
obtained audio and refuse it before uploading when it is larger than 100 MB, unreadable, longer than 2 hours, or up to
30 s and larger than 10 MB. The server SHALL remain the authority on registration.

#### Scenario: Audio larger than 100 MB
- **WHEN** the service reports, or the download reaches, more than 100 MB
- **THEN** the transfer stops, the job is released, nothing is uploaded and the error states the size and the limit

#### Scenario: Unreadable audio
- **WHEN** the downloaded file's duration cannot be read
- **THEN** nothing is uploaded and the error says the audio could not be read and suggests trying again

#### Scenario: Audio longer than 2 hours
- **WHEN** the measured duration exceeds 2 hours
- **THEN** nothing is uploaded and the existing Soundboard duration message is shown

#### Scenario: Short audio too heavy
- **WHEN** the measured duration is up to 30 s and the file is larger than 10 MB
- **THEN** nothing is uploaded and the existing short-effect size message is shown

#### Scenario: The Soundboard fills up during the import
- **WHEN** registration is refused because the Soundboard reached 300 sounds
- **THEN** the uploaded audio is discarded through the Soundboard's discard rule, no sound is created and the error
  says to delete a sound before importing another

### Requirement: Failures are actionable and recoverable without losing a saved sound
The system SHALL tell the person what failed and what to do next, and offer «Reintentar» and «Descartar». When the
audio was uploaded but registration failed or its response was lost, «Reintentar» SHALL retry only the registration,
and «Descartar» SHALL discard the audio only if no sound uses it. The system SHALL never delete an audio file that may
belong to a registered sound.

#### Scenario: Service blocked the video
- **WHEN** the service refuses the video (bot check, private video or another coded cause)
- **THEN** the error shows the service's cause, nothing is uploaded, and «Reintentar» starts the import again

#### Scenario: Service waking up
- **WHEN** the service answers that it is starting
- **THEN** the error says the service is waking up and to try again in a moment

#### Scenario: Transfer stalls
- **WHEN** the download or upload makes no progress for the existing stall time
- **THEN** it is aborted, the job and any reservation are released and the error says the connection stopped responding

#### Scenario: Registration fails after upload
- **WHEN** the audio was uploaded and registration fails with a network error, a timeout or a server error
- **THEN** the error says the audio was uploaded but not saved in the panel, and «Reintentar» only retries the
  registration with the same name and category

#### Scenario: Lost registration response followed by retry
- **WHEN** the registration was saved by the server but its response was lost, and the person activates «Reintentar»
- **THEN** the existing sound is returned, exactly one sound exists for that audio and success is shown with its link

#### Scenario: Lost registration response followed by abandonment
- **WHEN** the registration was saved by the server but its response was lost, and the person activates «Descartar»
- **THEN** the audio is kept, the sound stays in the Soundboard and a message says it had been saved after all

#### Scenario: Abandoning an unregistered audio
- **WHEN** the audio was uploaded, no sound uses it and the person activates «Descartar»
- **THEN** the audio file goes to the drive's trash and no sound is created

#### Scenario: Registration refused as invalid
- **WHEN** the server refuses the registration because the audio no longer qualifies (moved, deleted, wrong folder)
- **THEN** the audio is discarded, and «Reintentar» starts the whole import again

#### Scenario: Session lost during an import
- **WHEN** the session ends or changes while an import runs
- **THEN** the import stops with the existing session-changed message and offers no retry until the person signs in again
