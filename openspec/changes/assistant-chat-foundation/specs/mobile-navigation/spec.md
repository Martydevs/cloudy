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

### Requirement: Navigation parity in the mobile menu
Outside the assistant screens, the mobile menu SHALL list, as labeled icon links at least 44 px high, exactly the
sections the same person sees in the desktop sidebar for their role, with the same pending counts and with the current
section marked as the current page. It SHALL add no destination and apply no other permission rule. Inside the assistant
screens the sheet shows the assistant menu instead (see «Assistant menu content»).

#### Scenario: Editor
- **WHEN** an editor opens the menu outside the assistant screens
- **THEN** it shows «Archivos» and the other team sections and does not show «Usuarios» or «Actividad»

#### Scenario: Admin
- **WHEN** an admin opens the menu outside the assistant screens
- **THEN** it also shows «Usuarios» and «Actividad»

#### Scenario: Pending counts
- **WHEN** there are 3 pending submissions and, for an admin, 2 accounts waiting for approval
- **THEN** «Solicitudes» shows 3 and «Usuarios» shows 2, and both counts are available to assistive technology

#### Scenario: Active section
- **WHEN** the menu is opened on `/archivos` or one of its subpages
- **THEN** «Archivos» is marked as the current page and no other link is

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
