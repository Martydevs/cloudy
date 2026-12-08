# Spec Delta

## Purpose

Reads the unread photos of the review dialog several at a time. This requirement replaces *Sequential transcription of
unread photos* from the change `peticiones-revision-transcripcion`.

## ADDED Requirements

### Requirement: Parallel transcription of unread photos
The system SHALL read each selected photo that has no stored transcript with a vision model, up to 4 photos at the same
time, starting them in image order and starting the next unread photo as soon as one read ends, and SHALL store each result
as an unverified draft. This requirement replaces the requirement *Sequential transcription of unread photos*.

#### Scenario: Reading in parallel, in order of start
- **WHEN** the modal opens with six unread photos
- **THEN** the first four start reading immediately in image order, the fifth starts as soon as any of them ends, and never more than four photos are read at the same time

#### Scenario: Reuse of stored transcripts
- **WHEN** a selected photo already has a stored transcript
- **THEN** it is shown immediately, no vision call is made for it and it does not take a reading slot

#### Scenario: Reviewing while reading continues
- **WHEN** a transcript is ready while other photos are still being read
- **THEN** the editor can edit and verify it without waiting for the rest

#### Scenario: Failure isolation
- **WHEN** the read of one photo fails or times out
- **THEN** its card shows the failure with **Reintentar** (when a retry can help) and **Escribir a mano**, and the other photos keep being read

#### Scenario: Persistent provider error
- **WHEN** a read fails because the service has no credit or its key is rejected
- **THEN** the photos whose read has not started are not read and say to contact an administrator, the reads already started finish and keep their result, and writing by hand still works

#### Scenario: Closing the dialog
- **WHEN** the editor closes the review dialog while photos are being read
- **THEN** every read in progress is abandoned, no further read starts, and transcripts already stored remain on the server

#### Scenario: Provider sees only the photo
- **WHEN** photos are sent to the vision model at the same time
- **THEN** each request carries only its photo and no sender name, note, IP or identifier
