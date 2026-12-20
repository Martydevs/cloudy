# Spec Delta

## ADDED Requirements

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
