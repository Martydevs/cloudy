# Work calendar

## ADDED Requirements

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
