# work-calendar Specification

## Purpose

The team sees its work days on `/calendario` and admins schedule them, with members and attached material.

## Requirements

### Requirement: Team members see the work days
The system SHALL show active editors and admins a page with an event calendar with day, week and month views, where
each time range of a day is one event, and with the work days of the next 30 days as a list, one of the two at a time,
chosen with a switch.

#### Scenario: Editor opens the calendar
- **WHEN** an editor opens `/calendario`
- **THEN** the calendar and the Calendario / Lista switch are shown, without any control to schedule, edit or delete

#### Scenario: Switching to the list
- **WHEN** the person chooses «Lista»
- **THEN** the list of upcoming days replaces the calendar, the address carries `?vista=lista` and reloading it shows the list again

#### Scenario: No session
- **WHEN** a visitor without a session opens `/calendario`
- **THEN** they are redirected to the login page with the return path

#### Scenario: Phone
- **WHEN** the page is opened at 360 px
- **THEN** there is no horizontal scroll, the calendar opens in the day view and the controls are at least 44 px tall

### Requirement: The calendar page uses the whole content area
The system SHALL render `/calendario` across the full width of the content column, keeping the side menu and the top
bar, with the calendar (or the list) taking 80 % of the height below the top bar and the title, the switch and the
scheduling control above it.

#### Scenario: Desktop
- **WHEN** the page is opened at 1280 px or wider
- **THEN** the calendar spans the content column without a maximum width and is about 80 % of the height below the top bar

#### Scenario: Short screen
- **WHEN** the viewport is too short for that proportion
- **THEN** the calendar keeps a minimum height of 28 rem and the page scrolls vertically

### Requirement: Scheduling and editing are pages for admins
The system SHALL offer scheduling at `/calendario/nuevo` and editing at `/calendario/<id>/editar` as pages with the same
form, SHALL allow only admins to open them and SHALL return to the calendar on the saved day's month after saving.

#### Scenario: Admin schedules a day
- **WHEN** an admin follows «Agendar día», fills the form and saves
- **THEN** the day is created, a toast confirms it and the calendar is shown on the month of that day

#### Scenario: Editor opens a form page
- **WHEN** an editor opens `/calendario/nuevo` or `/calendario/<id>/editar`
- **THEN** they are redirected to `/acceso-denegado`

#### Scenario: Editing a day that no longer exists
- **WHEN** an admin opens the edit page of a deleted day
- **THEN** the page says the day no longer exists and links back to the calendar

### Requirement: Unsaved changes are not lost silently
The system SHALL ask for confirmation before leaving a form page with unsaved changes and SHALL NOT ask after a
successful save or when nothing changed.

#### Scenario: Leaving with changes
- **WHEN** the admin changed a field and follows a link out of the form
- **THEN** a confirmation asks whether to leave without saving, and declining keeps the form and its values

#### Scenario: Leaving without changes
- **WHEN** the admin changed nothing and chooses «Cancelar»
- **THEN** the calendar is shown without any confirmation

### Requirement: Only admins manage work days
The system SHALL allow only admins to create, edit and delete work days, to assign members and to attach material, and
SHALL enforce it on the server. Who changes the status is defined by the change `calendario-evidencia-de-turnos`
(status is per shift and only the members assigned to the day change it, admins included).

#### Scenario: Editor calls a write endpoint
- **WHEN** an editor sends a create, edit or delete request
- **THEN** the server answers 403 and nothing changes

#### Scenario: Admin deletes a day
- **WHEN** an admin confirms deleting a day
- **THEN** the day, its time ranges, its members and its attachments are removed, and the attached collections, playlists and folders are untouched

### Requirement: The kind of day is always chosen
The system SHALL require the kind of day (normal or special) with no initial value and SHALL NOT infer it from the date.

#### Scenario: Wednesday or Sunday
- **WHEN** the chosen date is a Wednesday or a Sunday
- **THEN** the form shows the hint that those days are usually normal and leaves the kind unselected

#### Scenario: Saving without a kind
- **WHEN** the admin submits the form without a kind
- **THEN** the form explains that a kind is required and nothing is saved

### Requirement: Time ranges are valid
The system SHALL accept 1 to 6 time ranges per day, each with a start before its end and none overlapping another, and
SHALL validate them on the server.

#### Scenario: Overlapping ranges
- **WHEN** two ranges of the same day overlap
- **THEN** both rows show the error and the day is not saved

#### Scenario: Adjacent ranges
- **WHEN** a range starts exactly when another ends
- **THEN** the day is saved

### Requirement: Material is attached by reference
The system SHALL let admins attach song collections, YouTube playlists and drive folders to a day as references and SHALL
show their current names and contents in the day's detail.

#### Scenario: Attached collection is deleted
- **WHEN** a song collection attached to a day is deleted
- **THEN** the day remains and that attachment no longer appears

#### Scenario: Folder in the trash
- **WHEN** an attached folder is in the trash
- **THEN** the detail does not show it and it is not counted

#### Scenario: Material gone while scheduling
- **WHEN** an admin saves a day whose chosen material no longer exists
- **THEN** the server answers 409, nothing is saved and the form tells the admin to review the material

### Requirement: Members are active accounts
The system SHALL offer only active accounts as members (0 to 30 per day) and SHALL show a member whose account is no
longer active as "Persona inactiva".

#### Scenario: Member deactivated later
- **WHEN** a member of a day is disabled or removed
- **THEN** the day shows "Persona inactiva" in their place and the account is not offered for new days

### Requirement: Members are chosen from a searchable list
The system SHALL let the admin choose the members of a day from a searchable list of people (avatar with the initial
and name), SHALL keep the list open while several are chosen, SHALL show the chosen people above the field as avatars
with their names in text, all inside one bordered box that reserves that space while nobody is chosen, and SHALL make
every step possible with the keyboard alone.

#### Scenario: Nobody chosen yet
- **WHEN** the form opens with no members
- **THEN** the avatars area and the names area each show a short text saying nobody is chosen, and choosing the first person does not move the field or what is below it

#### Scenario: Choosing several people
- **WHEN** the admin opens the list and picks two people
- **THEN** the list stays open, both rows are marked as chosen, their avatars appear above the field and their names are listed in text

#### Scenario: Removing a person from the avatars
- **WHEN** the admin activates the avatar of a chosen person
- **THEN** that person is no longer chosen and the count of members goes down by one

#### Scenario: Search with no match
- **WHEN** the admin types a text that matches nobody
- **THEN** the list says that nobody matches the search

#### Scenario: Limit reached
- **WHEN** 30 people are chosen
- **THEN** the rest of the list cannot be picked, a text explains the limit and the chosen people can still be removed

#### Scenario: Keyboard only
- **WHEN** the admin focuses the field, moves through the list with the arrow keys and presses Enter
- **THEN** the highlighted person is chosen (or removed, if it was chosen) without using a pointer, and Escape closes the list

#### Scenario: Member who is no longer active
- **WHEN** the admin edits a day with a member whose account is no longer active
- **THEN** "Persona inactiva" appears among the chosen avatars and in the list, and can be removed

### Requirement: Kind and status are never conveyed by colour alone
The system SHALL show the kind and the status of a day with text or an icon in addition to colour, in both themes, and
every calendar event SHALL be operable with the keyboard.

#### Scenario: Special day in the calendar
- **WHEN** a special day is shown in the calendar
- **THEN** its event carries an icon and an accessible name that says it is a special day, and opening it with the keyboard shows the detail

### Requirement: Status changes require an active session
The system SHALL reject status changes from visitors without a session and accounts that are not approved.

#### Scenario: No session or pending account
- **WHEN** a status request arrives without a session, or from an account that is not approved yet
- **THEN** the server answers 401 without a session and 403 for the pending account, and nothing changes

### Requirement: The team sees the active work day on every page
The system SHALL show, on every dashboard page, the work days dated today in the church's time zone whose status is
«En proceso», with title, auditorium and how many shifts are finished, SHALL update it without a reload, and SHALL show
nothing when there is none.

#### Scenario: A day is in progress
- **WHEN** a shift of today's work day is started
- **THEN** every signed-in team member, assigned or not, sees «Día activo» with the day's title on any dashboard page within a few seconds, linking to the calendar on that date

#### Scenario: The day ends
- **WHEN** the last shift of the day is finished
- **THEN** the notice disappears

#### Scenario: No active day
- **WHEN** no work day of today is in progress
- **THEN** no notice is shown

### Requirement: Each shift has its own status
The system SHALL keep a status for each time range (shift) of a work day and SHALL derive the day's status from its
shifts: finished when all are finished, in progress when at least one is started, not started otherwise. A new day and
a new shift SHALL start as «Sin iniciar».

#### Scenario: Starting a shift
- **WHEN** an assigned member chooses «Iniciar» on a shift in the day's detail
- **THEN** the shift is «En proceso», the day is «En proceso» and a toast confirms it

#### Scenario: Some shifts finished
- **WHEN** one of two shifts is finished and the other is not started
- **THEN** the day is «En proceso» and the list shows «1 de 2 turnos finalizados»

#### Scenario: Scheduling
- **WHEN** an admin schedules a day
- **THEN** the form offers no status and the day and its shifts are «Sin iniciar»

#### Scenario: Starting the day from the edit form
- **WHEN** an admin assigned to the day chooses «En proceso» in the edit form and saves
- **THEN** every not-started shift is started; «Finalizado» cannot be chosen there

### Requirement: Finishing a shift requires photo evidence
The system SHALL require a photo to finish a shift, taken with the device camera or chosen from the gallery, and SHALL
leave the shift «En proceso» if the photo or the request fails.

#### Scenario: Finishing with a photo
- **WHEN** an assigned member chooses «Finalizar turno», picks a photo and confirms
- **THEN** the photo is uploaded, the shift is «Finalizado» and the detail links to the photo

#### Scenario: No photo
- **WHEN** no valid photo is chosen
- **THEN** «Finalizar con evidencia» is disabled, and a finish request without a photo is answered 409 `evidence_required`

#### Scenario: A photo that does not belong
- **WHEN** a finish request names a file that is not a ready image in the day's evidence folder uploaded by the requester, or that is already another shift's photo
- **THEN** the server answers 409 `evidence_invalid` and the shift does not change

#### Scenario: The upload fails
- **WHEN** the upload or the status request fails
- **THEN** the panel says what happened and offers «Reintentar», and no half-written upload remains

### Requirement: Evidence lives in a drive folder named after the event
The system SHALL store each evidence photo as a normal drive file inside one folder per work day, created in the drive
root the first time it is needed and named `<title> AAAA-MM-DD HHMM-HHMM`.

#### Scenario: First photo of a day
- **WHEN** the first shift of a day is finished
- **THEN** the folder is created with the day's title, date and first-start to last-end hours, and the photo is in it as `turno-HHMM-HHMM`

#### Scenario: The name is taken or not valid as a folder name
- **WHEN** a folder with that name exists, or the title has characters a folder name cannot have
- **THEN** the folder gets a ` (2)` suffix, and the characters are replaced

#### Scenario: The folder or the photo is trashed
- **WHEN** the evidence folder is in the trash, or a photo is trashed or purged
- **THEN** the next photo goes to a new folder, and the affected shift shows «Evidencia no disponible»

#### Scenario: Shifts finished before this requirement
- **WHEN** a shift was finished before photos were required
- **THEN** it shows «Sin evidencia (anterior al requisito)»

### Requirement: Only assigned members change status
The system SHALL allow only the members assigned to a work day to start or finish its shifts, admins included, and
SHALL enforce it on the server. Everyone else SHALL see the status read-only.

#### Scenario: Admin who is not assigned
- **WHEN** an admin who is not assigned to a day opens its detail or its edit form
- **THEN** no status button is offered, the edit form shows the status disabled with an explanation, and a status request is answered 403 `not_assigned`

#### Scenario: Editor who is not assigned
- **WHEN** an editor who is not assigned sends a status or evidence request
- **THEN** the server answers 403 `not_assigned` and nothing changes

#### Scenario: The day or the shift no longer exists
- **WHEN** a status request names a day or shift that no longer exists
- **THEN** the server answers 404

#### Scenario: The list
- **WHEN** anyone opens «Próximos días»
- **THEN** it shows each day's status and finished shifts, with no button to change them

### Requirement: Editing a day keeps its shifts
The system SHALL keep the status and the photo of the shifts that remain when a day is edited, SHALL start new shifts as
«Sin iniciar», and SHALL NOT delete any drive file.

#### Scenario: Changing the hours of a finished shift
- **WHEN** an admin changes the hours of a finished shift and saves
- **THEN** the shift is still «Finalizado» with its photo

#### Scenario: Adding a shift to a finished day
- **WHEN** an admin adds a shift to a day whose shifts are all finished
- **THEN** the new shift is «Sin iniciar» and the day is «En proceso»

#### Scenario: Removing a shift
- **WHEN** an admin removes a shift that had a photo
- **THEN** the shift is gone and the photo stays in the drive folder

### Requirement: Sound packs are attached to a work day as material
The system SHALL let admins attach sound packs to a work day, ordinary or special, as references next to song
collections, YouTube playlists and drive folders, and SHALL show each attached pack's current name and sounds in the
day's detail with a link that opens the pack in the soundboard. The limit per material type SHALL apply to packs too.

#### Scenario: Attaching a pack
- **WHEN** an admin chooses a pack in the form's material section and saves the day
- **THEN** the pack is attached and the day's detail lists it with its sound names and a link «Abrir en el soundboard» to `/soundboard?pack=<id>`

#### Scenario: Visible to the whole team
- **WHEN** any team member opens the day's detail
- **THEN** they see the attached packs and can open them, whoever created the pack

#### Scenario: Attached pack is deleted
- **WHEN** a pack attached to a day is deleted
- **THEN** the day remains and that attachment no longer appears

#### Scenario: Sounds in the trash
- **WHEN** an attached pack contains sounds whose audio is in the trash
- **THEN** the detail does not list them and they are not counted

#### Scenario: Pack gone while scheduling
- **WHEN** an admin saves a day whose chosen pack no longer exists
- **THEN** the server answers 409, nothing is saved and the form tells the admin to review the material

#### Scenario: Counted with the other material
- **WHEN** the list or the calendar shows a day's material count
- **THEN** attached packs are included in the count
