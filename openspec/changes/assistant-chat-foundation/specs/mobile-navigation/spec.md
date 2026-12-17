# Spec Delta

## ADDED Requirements

### Requirement: Assistant menu content
Inside the assistant screens, below `lg`, the menu sheet SHALL show the assistant sidebar (the header block with
«Nuevo chat» and «Volver a Cloudy», then «Recientes») and the account actions, and no dashboard section links. On every
other dashboard page the menu SHALL list «Asistente» among the team sections.

#### Scenario: Assistant menu
- **WHEN** a person opens the menu on `/asistente` or `/asistente/<id>` below `lg`
- **THEN** the sheet shows «Nuevo chat», «Volver a Cloudy», «Recientes» and the account controls («Mi perfil», the theme toggle and «Cerrar sesión»), and none of the dashboard section links
- **AND** on `/asistente/<id>` its «Recientes» link is marked as the current page

#### Scenario: Entry from the dashboard
- **WHEN** an editor opens the menu on any dashboard page outside the assistant
- **THEN** it lists «Asistente», and following it opens `/asistente`

## MODIFIED Requirements

### Requirement: Keyboard focus in the mobile menu
When the sheet opens, focus SHALL move to its first section link (inside the assistant screens, to «Nuevo chat»), and
keyboard focus SHALL stay inside the sheet until it closes; the page behind SHALL NOT be reachable by keyboard, pointer
or assistive technology meanwhile.

#### Scenario: Initial focus
- **WHEN** the person opens the menu with the keyboard outside the assistant screens
- **THEN** focus is on the first section link («Inicio»)

#### Scenario: Initial focus in the assistant
- **WHEN** the person opens the menu with the keyboard on `/asistente` or `/asistente/<id>`
- **THEN** focus is on «Nuevo chat»

#### Scenario: Focus stays inside
- **WHEN** the person presses Tab repeatedly with the sheet open
- **THEN** focus moves only among the sheet's links, account actions and «Cerrar menú», never to the page behind
