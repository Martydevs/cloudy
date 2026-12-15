# search-panel Specification

## Purpose

Lets the team find what they need from one search field on every dashboard page: files and folders across the drive,
the records of the area they are in (including records the page has not loaded) or a word on the page they are reading,
with category filters, keyboard and screen-reader access, and a page that always agrees with the panel.

## Requirements

### Requirement: Search panel from the top-bar field
On every dashboard page the top-bar search field SHALL open a panel on focus, typing or `/` outside a text field. It SHALL
be a combobox controlling the results list. The panel SHALL remain usable above a virtual keyboard.

#### Scenario: Panel placement and initial content
- **WHEN** the panel opens before any text is entered
- **THEN** it shows a search prompt for the current mode, not command shortcuts; below `lg` it opens above the floating bar and keyboard, and from `lg` below the header

#### Scenario: Closing the panel
- **WHEN** the person presses Escape, clicks outside the search region, moves focus outside it, or navigates
- **THEN** the panel closes; Escape returns focus to the field

#### Scenario: Opening with the shortcut
- **WHEN** a signed-in editor on any dashboard page presses `/` while no text field is focused
- **THEN** focus moves to the search field, the panel opens and shows a prompt such as «Escribe para buscar en todo el drive»

#### Scenario: Closing with Escape
- **WHEN** the panel is open and the editor presses Escape
- **THEN** the panel closes, the typed text is kept and focus is on the search field

#### Scenario: Phone with a virtual keyboard
- **WHEN** an editor taps the search field at 360 px and the virtual keyboard opens
- **THEN** the bar and the panel above it are fully visible above the keyboard and the page does not scroll horizontally

#### Scenario: Desktop placement
- **WHEN** an editor focuses the search field at 1280 px
- **THEN** the panel opens below the header, no wider than the field's maximum width

### Requirement: Global and current-page modes
The panel SHALL offer labeled radio modes «Global» for drive files and folders and «Esta página» for current-area records
or visible page text. It SHALL default to «Esta página» in areas with a searchable collection and «Global» elsewhere.
Switching modes SHALL keep the typed text and search again.

#### Scenario: Mode selection persists
- **WHEN** a person chooses a mode by hand
- **THEN** that mode remains selected until they navigate to another page

#### Scenario: Default mode in an area
- **WHEN** an editor opens the panel on `/peticiones`
- **THEN** «Esta página» is selected and the prompt names Peticiones

#### Scenario: Default mode on a detail page
- **WHEN** an editor opens the panel on a file's detail page
- **THEN** «Global» is selected

#### Scenario: Switching mode keeps the text
- **WHEN** the editor has typed «domingo» in «Esta página» on `/canciones` and selects «Global»
- **THEN** the field still shows «domingo» and the results are drive files and folders matching «domingo»

### Requirement: Global drive search
In «Global» the panel SHALL list folders and files of the whole drive whose name contains the text (case-insensitive),
with each result's location, more results on demand, and SHALL open the chosen result: a folder at `/archivos/<id>` and a
file at `/archivos/ver/<id>`. Pressing Enter with no result chosen SHALL navigate to `/archivos?q=<text>`. Trashed and
unfinished uploads SHALL never appear.

#### Scenario: Opening a file from the panel
- **WHEN** an editor types «ensayo» in «Global» and chooses the file «Ensayo coro.mp3» with ↓ and Enter
- **THEN** the app opens that file's detail page

#### Scenario: Full results page
- **WHEN** the editor types «ensayo» in «Global» and presses Enter without choosing a result
- **THEN** the app navigates to `/archivos?q=ensayo` and the page lists the same matches

#### Scenario: More results
- **WHEN** more files match than one page holds
- **THEN** «Mostrar más resultados» appends the next page and the announced count grows

### Requirement: Current-page search of collection areas
In «Esta página» the panel SHALL search area records, including unloaded records, while applying the page's other filters.
Results with their own page SHALL open it; others SHALL be scrolled into view, focused and outlined.

#### Scenario: Searchable fields by area
- **WHEN** an editor searches the current area
- **THEN** folder pages match direct children by name; Peticiones matches requests by sender or note within the date range and order, and collections by name; Canciones matches songs by title or artist and collections by name; YouTube matches videos by title or channel and lists by name; Solicitudes matches the current tab's submissions by sender or note; Usuarios matches name or e-mail; Actividad matches actor or target within the active actor and action filters; Papelera matches item names; Calendario matches work-day titles on any date

#### Scenario: Folder page searches direct children only
- **WHEN** an editor on folder «Domingo» types «letra» in «Esta página» and «Domingo/letra.pdf» and «Domingo/2025/letra-vieja.pdf» exist
- **THEN** the panel lists «letra.pdf» and not «letra-vieja.pdf»

#### Scenario: A record that is not loaded yet
- **WHEN** Canciones' history has more songs than its first page and an editor types the title of a song only on a later page
- **THEN** the panel lists that song and choosing it opens `/canciones/<id>`

#### Scenario: Page filters constrain the panel
- **WHEN** Peticiones is filtered to «Hoy» and an editor types a sender's name in «Esta página»
- **THEN** the panel lists only that sender's requests approved today

#### Scenario: Revealing a record without its own page
- **WHEN** an editor on `/solicitudes` types a guest's name and chooses their submission
- **THEN** the panel closes, the page list shows the matching submissions and the chosen one is scrolled into view, focused and outlined

#### Scenario: Calendar day
- **WHEN** an editor on `/calendario` types «Retiro» and chooses the day «Retiro de jóvenes» of a past month
- **THEN** the calendar shows that day's date and the day's event is focused

### Requirement: Category tags
The panel SHALL show only category tags relevant to the mode and page. Tags SHALL be labeled toggle buttons with icons,
pressed check marks and theme colors. Results SHALL identify their category; multiple tags SHALL match any selected category.

#### Scenario: Categories offered by area
- **WHEN** an area has multiple categories
- **THEN** drive and folder pages offer Carpeta, Imagen, Video, Audio, Presentación and Documento; Peticiones offers Petición and Colección; Canciones offers Canción and Colección; YouTube offers Video and Lista; Papelera offers Carpeta and Archivo

#### Scenario: Overlapping categories
- **WHEN** an editor in «Global» types «domingo» and presses «Carpeta» and «Audio»
- **THEN** the panel lists matching folders and audio files only, and both tags show a check mark and are announced as pressed

#### Scenario: No tags pressed
- **WHEN** the editor releases every tag
- **THEN** results of every category in the mode are listed again

#### Scenario: Single-category area
- **WHEN** an admin opens the panel in «Esta página» on `/usuarios`
- **THEN** no category tags are shown

### Requirement: Panel and page stay synchronized
In «Esta página» the panel SHALL share the page's search and type filters, initialize from them and preserve the search
in `?buscar=` across reloads. «Global» SHALL NOT change page filters.

#### Scenario: A filtered page without a search box
- **WHEN** a page without its own search box is filtered
- **THEN** it shows «Filtrando por «texto»» and «Quitar filtro»; an empty list says nothing matches the text

#### Scenario: Folder filters support multiple kinds
- **WHEN** folder tags are selected
- **THEN** the `?type=` filter can list multiple kinds including folders, and the page's filter buttons reflect them

#### Scenario: Peticiones toolbar and panel agree
- **WHEN** an editor types «salud» in the Peticiones toolbar search and then opens the panel
- **THEN** the panel is in «Esta página» with «salud» and lists the same requests as the page

#### Scenario: Panel filters the page
- **WHEN** an editor on `/papelera` types «acta» in «Esta página» and closes the panel
- **THEN** the URL has `?buscar=acta`, the list shows only items whose name contains «acta» and the notice «Filtrando por «acta»» offers «Quitar filtro»

#### Scenario: Folder type filter and tags agree
- **WHEN** an editor on a folder page with `?type=image` opens the panel
- **THEN** the «Imagen» tag is pressed; pressing «Video» too lists images and videos in the panel and the page, and the page shows both filter buttons pressed

#### Scenario: Global leaves the page alone
- **WHEN** an editor on `/papelera?buscar=acta` searches «domingo» in «Global»
- **THEN** the page still lists items matching «acta»

### Requirement: Find in page
On dashboard pages without a searchable collection, «Esta página» SHALL highlight visible text matches, show their count,
and provide previous and next controls that wrap and scroll the current match into view.

#### Scenario: Find controls and highlights
- **WHEN** the person searches Inicio, Mi perfil, a detail page or a form
- **THEN** Enter moves to the next match and Shift+Enter to the previous one; hidden text is excluded, highlights use theme tokens in both themes, and closing the panel or clearing the text removes them

#### Scenario: Counting and moving between matches
- **WHEN** an editor on «Mi perfil» types a word that appears three times in visible text
- **THEN** the panel shows «1 de 3 coincidencias», the first match is highlighted as current, and «Siguiente» moves to the second one and scrolls it into view

#### Scenario: No match
- **WHEN** the typed text does not appear on the page
- **THEN** the panel says that nothing on this page matches and the navigation buttons are disabled

### Requirement: Accessible interaction and states
The search field SHALL be an accessible combobox with keyboard result navigation. Every control SHALL be at least 44 px
high. The panel SHALL announce result counts, show loading, empty, error and content states in Spanish, and respect
reduced-motion preferences.

#### Scenario: Combobox and controls
- **WHEN** a person navigates the panel with a keyboard
- **THEN** the field exposes `role="combobox"`, `aria-expanded`, `aria-controls` and `aria-activedescendant`; ↓/↑/Home/End move the active result while focus stays in the field, and mode radios, tags, «Mostrar más resultados» and find buttons are reachable with Tab, show visible focus and are at least 44 px high

#### Scenario: Keyboard-only use
- **WHEN** a keyboard user types a name, presses ↓ twice and Enter
- **THEN** the second result is announced as active and then opened

#### Scenario: Error state
- **WHEN** the search request fails
- **THEN** the panel says the search could not be completed and «Reintentar» repeats it

### Requirement: Search respects permissions and pagination
Every search SHALL be served by an authenticated endpoint that applies the same role guard and visibility rules as the
list it searches, and SHALL page its results with the list's pagination. Areas reserved to admins (Usuarios, Actividad)
SHALL never be searched for an editor.

#### Scenario: Editor cannot search people
- **WHEN** an editor requests `GET /api/users?q=ana`
- **THEN** the server answers 403

#### Scenario: No session
- **WHEN** a request without a session reaches `GET /api/calendario/buscar?q=retiro`
- **THEN** the server answers 401
