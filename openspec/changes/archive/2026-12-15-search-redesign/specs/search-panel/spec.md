# Spec Delta

## Purpose

Lets the team find what they need from one search field on every dashboard page: files and folders across the drive,
the records of the area they are in (including records the page has not loaded) or a word on the page they are reading,
with category filters, keyboard and screen-reader access, and a page that always agrees with the panel.

## ADDED Requirements

### Requirement: Search panel from the top-bar field
On every dashboard page the search field of the top bar (the floating bar below `lg`, the header from `lg`) SHALL open a
search panel when it receives focus, when `/` is pressed outside a text field, or when the person types. The field SHALL
be a combobox that controls the panel's results list. Below `lg` the panel SHALL open above the bar and stay above a
virtual keyboard; from `lg` it SHALL open below the header. Before any text is entered the panel SHALL show a search
prompt for the current mode, not a list of command shortcuts. Escape, a click outside the search region, focus leaving
it, or navigating SHALL close the panel; Escape SHALL return focus to the field.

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
The panel SHALL offer two modes as a labeled radio pair: «Global» searches files and folders across the whole drive;
«Esta página» searches the records of the current dashboard area or, on pages without a searchable collection, the
visible text of the page. On pages with a searchable collection the panel SHALL open in «Esta página»; elsewhere it SHALL
open in «Global». A mode chosen by hand SHALL be kept until the person navigates to another page. Switching mode SHALL
keep the typed text and search again.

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
In «Esta página» on a dashboard area with records, the panel SHALL list the area's records whose searchable text contains
the typed text, including records the page has not loaded yet, applying the page's other active filters. The areas and
what they match are: folder pages (direct children of the folder, by name), Peticiones (requests by sender name or note,
within the page's date range and order; collections by name), Canciones (songs by title or artist; collections by name),
YouTube (videos by title or channel; lists by name), Solicitudes (submissions of the current tab by sender name or note),
Usuarios (people by name or e-mail), Actividad (entries by actor or target, within the page's actor and action filters),
Papelera (items by name) and Calendario (work days by title, any date). Results with their own page SHALL open it; the
others SHALL be revealed in the page (scrolled into view, focused and outlined).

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
The panel SHALL show category tags for the current mode and page, and only those categories (for example Carpeta,
Imagen, Video, Audio, Presentación and Documento in the drive and on folder pages; Petición and Colección in Peticiones;
Canción and Colección in Canciones; Video and Lista in YouTube; Carpeta and Archivo in Papelera). Areas with a single
category SHALL show no tags. Tags SHALL be toggle buttons with an icon, a text label and a check mark when pressed, using
theme color tokens, so color is never the only distinction. With no tag pressed every category SHALL match; with several
pressed a record SHALL match if its category is any of them. Results SHALL show their category in areas with tags.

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
In «Esta página» on areas with a list, the typed text SHALL be the page's own search filter: the page list SHALL show the
same matches as the panel, the URL SHALL carry it (`?buscar=`) and reloading SHALL keep it, and on Peticiones the
toolbar's search box SHALL show the same text. On folder pages the pressed tags SHALL be the page's type filter (`?type=`,
which can now list several kinds, including folders), and the page's filter buttons SHALL show them. Opening the panel on
a filtered page SHALL start from the page's filters. A filtered page without its own search box SHALL show «Filtrando por
«texto»» with «Quitar filtro»; its empty list SHALL say that nothing matches the text. «Global» SHALL never change the
page's filters.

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
On dashboard pages without a searchable collection (Inicio, Mi perfil, detail pages and forms), «Esta página» SHALL
highlight every visible text match of the typed text in the page content, show «n de m coincidencias» and offer
«Anterior» and «Siguiente», which move the current match (wrapping around) and scroll it into view. Enter SHALL go to the
next match and Shift+Enter to the previous one. Highlights SHALL use theme tokens in both themes and SHALL be removed when
the panel closes or the text is cleared. Text in hidden elements SHALL not count.

#### Scenario: Counting and moving between matches
- **WHEN** an editor on «Mi perfil» types a word that appears three times in visible text
- **THEN** the panel shows «1 de 3 coincidencias», the first match is highlighted as current, and «Siguiente» moves to the second one and scrolls it into view

#### Scenario: No match
- **WHEN** the typed text does not appear on the page
- **THEN** the panel says that nothing on this page matches and the navigation buttons are disabled

### Requirement: Accessible interaction and states
The search field SHALL expose `role="combobox"` with `aria-expanded`, `aria-controls` and `aria-activedescendant`, and
↓/↑/Home/End SHALL move the active result while focus stays in the field. Mode radios, tags, «Mostrar más resultados»
and find buttons SHALL be reachable with Tab and show visible focus, and every control SHALL be at least 44 px high. A
status region SHALL announce the number of results or matches after each search. The panel SHALL show distinct loading,
empty, error (with «Reintentar») and content states, with Spanish copy. Motion SHALL respect reduced-motion preferences.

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
