# auth-pages Specification

## Purpose

Defines how Cloudy's access screens (sign-in, registration, password recovery and reset, pending account) are laid out
and how their fields behave, and which existing authentication behaviour those screens must keep.

## Requirements

### Requirement: Access pages share one frame
The system SHALL render `/login`, `/registro`, `/recuperar`, `/restablecer` and `/pendiente` inside the same access frame:
a form column with the Cloudy logo (a link to `/`), the theme toggle and the page content. Each of these pages SHALL
have exactly one main landmark and exactly one level-1 heading.

#### Scenario: Every access page uses the frame
- **WHEN** a person opens any of the five access pages
- **THEN** the page shows the logo linking to `/`, the theme toggle and its content inside the form column, with one `main` landmark and one `h1`

#### Scenario: The form comes first for keyboard and screen readers
- **WHEN** a keyboard user presses Tab from the top of an access page
- **THEN** focus moves through the logo, the theme toggle and the form controls, and never lands on the artwork

### Requirement: Desktop split layout
The system SHALL, at viewport widths of 1280 px and above, show the decorative artwork on 70 % (±1 %) of the width and
the form column on the remaining 30 %. Between 1024 px and 1279 px the form column SHALL be at least 24 rem wide and
the artwork SHALL fill the rest. The artwork SHALL fill the full viewport height while the page scrolls.

#### Scenario: Wide desktop
- **WHEN** an access page is shown at 1440 × 900 px or 1280 × 800 px
- **THEN** the artwork occupies 70 % (±1 %) of the width and the form column 30 % (±1 %)

#### Scenario: Small desktop boundary
- **WHEN** an access page is shown at 1024 px wide
- **THEN** the artwork is visible and the form column is at least 24 rem (384 px) wide

#### Scenario: Short desktop window
- **WHEN** the registration form is taller than the viewport on a desktop width
- **THEN** the page scrolls vertically, the artwork stays covering the viewport height and there is no horizontal scroll

### Requirement: Phones and tablets get a form-only page
The system SHALL, below 1024 px, show only the form column (no artwork) and SHALL NOT request any artwork file. The page
SHALL have no horizontal scroll at 360 px and every interactive control SHALL be at least 44 × 44 px.

#### Scenario: Phone
- **WHEN** `/login` is opened at 360 × 800 px
- **THEN** no artwork is shown, no artwork image is requested over the network, there is no horizontal scroll and every control is at least 44 px tall

#### Scenario: Tablet
- **WHEN** `/registro` is opened at 768 px wide
- **THEN** the page is form-only with the form centred

### Requirement: The artwork is decorative and lightweight
The artwork SHALL be hidden from assistive technology, SHALL carry no text or controls, SHALL be the same in both themes,
and SHALL be served as modern formats (AVIF, with WebP as fallback) whose largest file a desktop browser downloads is at
most 180 KB in AVIF or 300 KB in WebP.

#### Scenario: Screen reader
- **WHEN** a screen reader reads an access page at a desktop width
- **THEN** the artwork is not announced

#### Scenario: Transfer size
- **WHEN** `/login` loads at 1440 × 900 px in a browser that supports AVIF
- **THEN** the single artwork file it downloads is AVIF and at most 180 KB

### Requirement: Both themes
The access frame SHALL render with the dark theme (`cloudy`) and the light theme (`cloudy-light`) using theme colours
only, SHALL meet WCAG 2.2 AA contrast for text and controls in both, and the theme toggle SHALL keep persisting the
choice across pages and reloads.

#### Scenario: Switch theme on the sign-in page
- **WHEN** a person switches the theme on `/login` and then opens `/registro`
- **THEN** both pages render in the chosen theme with the same artwork, and text and controls meet AA contrast

### Requirement: Decorative field icons
A leading icon on an access-page field SHALL be decorative (not announced, not focusable, not clickable) and SHALL NOT
change the field's accessible name, its label or its validation messages.

#### Scenario: Sign-in fields
- **WHEN** `/login` is rendered
- **THEN** the e-mail and password fields show a leading icon, and their accessible names are exactly «Correo electrónico» and «Contraseña»

### Requirement: Password visibility toggle
Every password field SHALL offer a button that shows or hides what was typed. Its accessible name SHALL be «Mostrar»
or «Ocultar» followed by the field's label in lower case, it SHALL expose its state as pressed / not pressed, be
keyboard operable and at least 44 × 44 px, never submit the form, and keep the value and the caret.

#### Scenario: Show and hide
- **WHEN** a person types a password and activates «Mostrar contraseña» with the keyboard
- **THEN** the password becomes readable, the button is announced as pressed and named «Ocultar contraseña», the value is unchanged and the form is not submitted

#### Scenario: Hide again
- **WHEN** the person activates «Ocultar contraseña»
- **THEN** the password is masked again and the button is not pressed

#### Scenario: Several password fields
- **WHEN** `/registro` is rendered
- **THEN** «Contraseña» and «Confirmar contraseña» each have their own toggle, named «Mostrar contraseña» and «Mostrar confirmar contraseña», and each one affects only its own field

#### Scenario: Leaving the page
- **WHEN** a person shows a password and navigates away and back
- **THEN** the password field is masked again

### Requirement: Sign-in page content
The sign-in page SHALL show the title «Iniciar sesión», a short subtitle, the e-mail and password fields, the link
«¿Olvidaste tu contraseña?» to `/recuperar` right after the password field, the submit button, the link «Regístrate» to
`/registro`, and a guest section labelled «¿Eres invitado?» with the link «Enviar archivos» to `/upload`.

#### Scenario: Guest entry
- **WHEN** a guest without an account opens `/login` and activates «Enviar archivos»
- **THEN** they reach `/upload`

#### Scenario: No features that do not exist
- **WHEN** `/login` or `/registro` is rendered
- **THEN** there is no «Recordarme» option, no third-party sign-in button and no terms-of-service checkbox

### Requirement: Registration page content
The registration page SHALL show the title «Crear cuenta», the notice that an administrator reviews the account before
granting access, the name, e-mail, password and confirmation fields with the 8-character hint on the password, the submit
button and the link «Inicia sesión» to `/login`.

#### Scenario: Registration page
- **WHEN** `/registro` is rendered
- **THEN** it shows «Crear cuenta», «Un administrador revisará tu cuenta antes de darte acceso.», the four fields with icons and «Mínimo 8 caracteres.» under the password

### Requirement: Authentication behaviour is preserved
The redesign SHALL NOT change how the access pages authenticate, validate or route. Field errors SHALL appear after
leaving a field, a submit with errors SHALL focus the first invalid field, server errors SHALL appear in an alert, and
credentials SHALL never appear in the URL.

#### Scenario: Empty submit
- **WHEN** a person submits `/login` with both fields empty
- **THEN** nothing is sent to the server, field errors are shown and focus moves to «Correo electrónico»

#### Scenario: Wrong password
- **WHEN** a person signs in with a wrong password
- **THEN** an alert says «Correo o contraseña incorrectos» and the page stays on `/login`

#### Scenario: Safe redirect after sign-in
- **WHEN** an active member signs in from `/login?redirect=/papelera`
- **THEN** they land on `/papelera`

#### Scenario: Unsafe redirect ignored
- **WHEN** an active member signs in from `/login?redirect=//evil.com`
- **THEN** they land on `/`

#### Scenario: Pending account
- **WHEN** a person whose account is pending signs in
- **THEN** they land on `/pendiente`, shown inside the access frame

#### Scenario: Neutral recovery message
- **WHEN** a person asks for a reset link on `/recuperar`
- **THEN** the page says «Si el correo existe, te enviamos un enlace para restablecer tu contraseña.» whether or not the account exists

#### Scenario: Submitting shows progress
- **WHEN** a person submits a valid form and the server has not answered yet
- **THEN** the submit button shows a spinner and cannot be activated again

### Requirement: No added weight for the access routes
The redesign SHALL NOT add a runtime dependency, and every access route SHALL stay within the 250 KB gzip initial-JS
budget per route.

#### Scenario: JS budget
- **WHEN** the production build is measured for `/login` and `/registro`
- **THEN** each route's initial JS is at most 250 KB gzip
