# mobile-navigation Specification

## Purpose

Lets the team reach the dashboard menu, the file search and their account actions with one thumb on screens below
`lg`, and defines how that navigation shares the bottom of the screen with the trays and the selection bars.

## Requirements

### Requirement: Floating bottom bar below lg
On every dashboard page, including the calendar, at viewport widths below `lg` the system SHALL show the «Abrir menú»
button and the «Buscar archivos» field together in one rounded bar that floats above the bottom safe area, inset from
the screen edges, and stays visible while the page scrolls. Both controls SHALL be at least 44 px high. No header
SHALL be shown at the top of the screen at those widths, and the page SHALL NOT scroll horizontally.

#### Scenario: The bar stays at the bottom while scrolling
- **WHEN** a signed-in editor opens a dashboard page at 360 px and scrolls to the end of the content
- **THEN** the rounded bar with «Abrir menú» and «Buscar archivos» is still visible at the bottom of the screen, above the safe area, and the last content of the page is not covered by it

#### Scenario: The calendar page has the same bar
- **WHEN** the editor opens `/calendario` at 360 px
- **THEN** the same bar is at the bottom, no header is at the top, and the calendar box fits the height left above the bar without being covered by it

#### Scenario: No horizontal overflow
- **WHEN** any dashboard page is shown at 360 px with the bar visible
- **THEN** the document is not wider than the viewport

#### Scenario: Controls are not duplicated
- **WHEN** a dashboard page is shown at any width
- **THEN** exactly one «Abrir menú» button (below `lg` only) and exactly one «Buscar archivos» field are exposed to pointer, keyboard and assistive technology

### Requirement: Search keeps working from the bar
The search field in the bottom bar SHALL behave as the header search does: it opens the search panel (see «Search panel
from the top-bar field»), pressing `/` outside a text field focuses it, and in «Global» pressing Enter without a chosen
result navigates to `/archivos` filtered by the trimmed text. While the field or the panel has focus with a virtual
keyboard open, the field SHALL remain visible.

#### Scenario: Searching from the bar
- **WHEN** the editor types «domingo» in the search field at 360 px, in «Global», and presses Enter without choosing a result
- **THEN** the app navigates to `/archivos?q=domingo` and the field still shows «domingo»

#### Scenario: Keyboard shortcut
- **WHEN** the editor presses `/` while no text field is focused
- **THEN** focus moves to the search field in the bar and the panel opens

#### Scenario: Virtual keyboard
- **WHEN** the editor taps the search field on a phone and the virtual keyboard opens
- **THEN** the field stays visible above the keyboard while typing

### Requirement: Top-of-page notices below lg
Below `lg`, toasts SHALL appear near the top of the content column and the «Día activo» banner SHALL remain at the top
of the page content, independently of the bottom bar. Neither SHALL be covered by the bar.

#### Scenario: Toast with the bottom bar
- **WHEN** an action shows a toast at 360 px
- **THEN** the toast appears near the top of the screen, fully visible and clickable, and the bottom bar is unchanged

#### Scenario: Active day banner
- **WHEN** a work day is in progress and a dashboard page is shown at 360 px
- **THEN** the «Día activo» banner is the first thing at the top of the page content

### Requirement: Bottom stacking with trays and selection bars
Below `lg`, everything fixed to the bottom SHALL stack without overlap in this order from the bottom: the floating
bar, the YouTube tray, the Canciones tray, then the active selection bar. Page content SHALL keep bottom space for the
bar and the open trays so its last item is reachable. When the viewport is too short for the whole stack, trays SHALL
limit their height, scroll inside and stay collapsible so every control can be brought into reach.

#### Scenario: Both trays and a selection at 360 px
- **WHEN** the YouTube tray and the Canciones tray are open and the editor selects files in Archivos at 360 px
- **THEN** the bar, the YouTube tray, the Canciones tray and the selection bar are all visible in that order from the bottom, none overlaps another, and «Limpiar» and the selection actions can be activated

#### Scenario: Same order between md and lg
- **WHEN** the same state is shown at a width of at least `md` and below `lg` (for example 800 px)
- **THEN** the same bottom-to-top order holds and nothing overlaps

#### Scenario: Every selection bar
- **WHEN** a selection is active in Archivos, Usuarios, YouTube, Canciones or Peticiones below `lg`
- **THEN** that page's selection bar sits above the floating bar and above any open tray

#### Scenario: Short viewport
- **WHEN** both trays are open and a selection is active on a 360 px wide viewport about 560 px tall
- **THEN** the floating bar stays fully visible, each tray scrolls inside, and after collapsing the trays the whole selection bar and its controls are on screen

#### Scenario: Content is not hidden
- **WHEN** a tray is open below `lg` and the editor scrolls to the end of a page
- **THEN** the last item of the page can be scrolled clear of the tray and the bar

### Requirement: Bottom-sheet menu below lg
Below `lg`, the menu SHALL be closed when a page loads and SHALL open only when the person activates «Abrir menú»,
as a sheet that rises from the bottom of the screen titled «Menú». The sheet SHALL fit the viewport, scroll its own
content on short screens and respect the bottom safe area. The trigger SHALL expose whether the sheet is open.

#### Scenario: Initially closed
- **WHEN** a dashboard page loads at 360 px
- **THEN** no menu is shown and «Abrir menú» reports it is collapsed

#### Scenario: Opening
- **WHEN** the editor taps «Abrir menú»
- **THEN** a sheet titled «Menú» slides up from the bottom over a dimmed page, «Abrir menú» reports it is expanded, and the page behind does not scroll

#### Scenario: Short viewport
- **WHEN** the sheet is open on a viewport about 480 px tall
- **THEN** the sheet does not exceed the viewport, its content scrolls, and «Cerrar menú» stays reachable

### Requirement: Navigation parity in the mobile menu
The mobile menu SHALL list, as labeled icon links at least 44 px high, exactly the sections the same person sees in
the desktop sidebar for their role, with the same pending counts and with the current section marked as the current
page. It SHALL add no destination and apply no other permission rule.

#### Scenario: Editor
- **WHEN** an editor opens the menu
- **THEN** it shows «Archivos» and the other team sections and does not show «Usuarios» or «Actividad»

#### Scenario: Admin
- **WHEN** an admin opens the menu
- **THEN** it also shows «Usuarios» and «Actividad»

#### Scenario: Pending counts
- **WHEN** there are 3 pending submissions and, for an admin, 2 accounts waiting for approval
- **THEN** «Solicitudes» shows 3 and «Usuarios» shows 2, and both counts are available to assistive technology

#### Scenario: Active section
- **WHEN** the menu is opened on `/archivos` or one of its subpages
- **THEN** «Archivos» is marked as the current page and no other link is

### Requirement: Account actions in the mobile menu
The mobile menu SHALL show, always visible below the sections and without a nested menu, the person's name and
e-mail, a link «Mi perfil», the theme switch and «Cerrar sesión», each at least 44 px high and with the same effect
as in the desktop account menu.

#### Scenario: Profile
- **WHEN** the person chooses «Mi perfil»
- **THEN** the app navigates to `/perfil` and the sheet closes

#### Scenario: Theme
- **WHEN** the person activates the theme switch
- **THEN** the theme changes at once, the sheet stays open and its colors follow the new theme

#### Scenario: Sign out
- **WHEN** the person chooses «Cerrar sesión»
- **THEN** the session ends and the person lands on the sign-in page

### Requirement: Closing the mobile menu
The sheet SHALL close, sliding down, when the person activates «Cerrar menú», taps the dimmed backdrop, presses
Escape or follows a link in it. After closing, focus SHALL return to «Abrir menú» when the sheet was closed without
navigating, and the page SHALL scroll again. Opening and closing repeatedly, including while the sheet is still
moving, SHALL always end in the last requested state.

#### Scenario: Close button
- **WHEN** the person activates «Cerrar menú»
- **THEN** the sheet slides down and disappears, and focus is on «Abrir menú»

#### Scenario: Backdrop
- **WHEN** the person taps the dimmed area above the sheet
- **THEN** the sheet closes

#### Scenario: Escape
- **WHEN** the person presses Escape with the sheet open
- **THEN** the sheet closes and focus is on «Abrir menú»

#### Scenario: Following a link
- **WHEN** the person taps «Archivos» in the sheet
- **THEN** the app navigates to `/archivos` and the sheet is closed on the new page

#### Scenario: Rapid open and close
- **WHEN** the person closes the sheet and taps «Abrir menú» again before it has finished sliding down, several times in a row
- **THEN** the sheet ends open after an open request and closed after a close request, the page is never left dimmed or unscrollable with the sheet closed, and the menu is usable

### Requirement: Keyboard focus in the mobile menu
When the sheet opens, focus SHALL move to its first section link, and keyboard focus SHALL stay inside the sheet
until it closes; the page behind SHALL NOT be reachable by keyboard, pointer or assistive technology meanwhile.

#### Scenario: Initial focus
- **WHEN** the person opens the menu with the keyboard
- **THEN** focus is on the first section link («Inicio»)

#### Scenario: Focus stays inside
- **WHEN** the person presses Tab repeatedly with the sheet open
- **THEN** focus moves only among the sheet's links, account actions and «Cerrar menú», never to the page behind

### Requirement: Reduced motion
When the person's system asks for reduced motion, the sheet SHALL open and close without the sliding animation and
with the same focus behavior.

#### Scenario: Reduced motion
- **WHEN** reduced motion is requested and the person opens and then closes the menu with Escape
- **THEN** the sheet appears and disappears immediately, focus goes to the first link on open and back to «Abrir menú» on close

### Requirement: Toasts and other dialogs with the sheet
While the sheet is open, toasts SHALL be shown above it, readable and clickable, and a dialog opened over the sheet
SHALL work normally. A toast that is showing when the sheet closes SHALL remain visible.

#### Scenario: Toast while the menu is open
- **WHEN** a toast appears while the sheet is open
- **THEN** the toast is painted above the sheet and its close button can be activated

#### Scenario: Toast survives closing
- **WHEN** the sheet is closed while a toast is showing
- **THEN** the toast is still visible at the top of the content

### Requirement: Desktop is unchanged
At `lg` and above, the system SHALL keep the sticky top header with the search, the sidebar with its remembered
collapsed state and account menu, and the current positions of trays and selection bars. No floating bottom bar and
no «Abrir menú» button SHALL be shown.

#### Scenario: Desktop layout
- **WHEN** a dashboard page is shown at 1280 px
- **THEN** the header with «Buscar archivos» is at the top, the sidebar is visible, and there is no floating bottom bar and no «Abrir menú» button

#### Scenario: Remembered sidebar
- **WHEN** the person collapses the sidebar at 1280 px and reloads
- **THEN** the sidebar is still collapsed

#### Scenario: Desktop trays and selection
- **WHEN** a tray is open and a selection is active at 1280 px
- **THEN** the tray is in the bottom-right corner and the selection bar is a card between the sidebar and the tray, as before this change

### Requirement: Crossing the lg breakpoint
When the viewport grows to `lg` or wider while the sheet is open, the sheet SHALL close and the desktop layout SHALL
be shown, with keyboard focus left on a visible element. When the viewport later returns below `lg`, the sheet SHALL
NOT reopen by itself.

#### Scenario: Mobile to desktop with the menu open
- **WHEN** the sheet is open at 360 px and the viewport becomes 1280 px wide
- **THEN** the sheet is closed, the page is scrollable, the sidebar and top header are shown, and focus is not on a hidden element

#### Scenario: Back to mobile
- **WHEN** the viewport then returns to 360 px
- **THEN** the floating bar is shown and the menu is closed until «Abrir menú» is activated
