# account-approval Specification

## Purpose
Keep people informed when their pending or disabled account becomes active, without requiring another sign-in.

## Requirements

### Requirement: The waiting page reacts to the approval
The system SHALL, while a signed-in person whose account is pending or disabled has `/pendiente` open, check the state
of the account periodically and, when the account becomes active, SHALL show an approved state on the same page without
a reload, without a new sign-in and without redirecting by itself.

#### Scenario: A pending account is activated
- **WHEN** an admin activates a pending account while its owner has `/pendiente` open and visible
- **THEN** within 10 seconds the page shows «¡Tu cuenta fue aprobada!», the role that was assigned and a button «Entrar a Cloudy», a toast confirms it, the tab title changes and the page stays on `/pendiente`

#### Scenario: Entering after the approval
- **WHEN** the person chooses «Entrar a Cloudy»
- **THEN** they reach `/` with the dashboard of their role and are not asked for credentials

#### Scenario: A disabled account is reactivated
- **WHEN** an admin reactivates a disabled account while its owner has `/pendiente` open
- **THEN** the page shows «Tu cuenta vuelve a estar activa» and the button «Entrar a Cloudy»

#### Scenario: Still waiting
- **WHEN** the account is still pending
- **THEN** the page keeps the pending message, which says the page updates by itself, and keeps checking

#### Scenario: Removed account
- **WHEN** the account was removed
- **THEN** the page shows the removed message and makes no further checks

#### Scenario: A check fails
- **WHEN** a check fails because of the network or the server
- **THEN** the page keeps its state and the person's e-mail, and the next check tries again

#### Scenario: The session expired
- **WHEN** a check answers that there is no session
- **THEN** the person is taken to the sign-in page

### Requirement: Checks respect the tab and the connection
The system SHALL check every 5 seconds while the tab is visible and every 30 seconds while it is hidden, SHALL NOT check
while the browser is offline, SHALL check at once when the tab becomes visible or the connection returns, and SHALL
stop checking once the account is active or the page is left.

#### Scenario: Hidden tab
- **WHEN** the person switches to another tab and the account is activated
- **THEN** within 30 seconds the title of the Cloudy tab changes to announce the approval

#### Scenario: Back to the tab
- **WHEN** the person returns to the tab
- **THEN** a check is made immediately

#### Scenario: Offline
- **WHEN** the browser is offline
- **THEN** no check is made until the connection returns

#### Scenario: Approved
- **WHEN** the approved state is shown
- **THEN** no further checks are made

### Requirement: The approved state is accessible
The system SHALL announce the change of state to assistive technology through a polite live region, SHALL move keyboard
focus to «Entrar a Cloudy» unless the person is signing out, and SHALL keep «Cerrar sesión» available.

#### Scenario: Keyboard
- **WHEN** the approved state appears
- **THEN** focus is on «Entrar a Cloudy» and pressing Enter enters Cloudy

#### Scenario: Signing out at that moment
- **WHEN** the approval arrives while the person is signing out
- **THEN** focus is not moved and the sign-out continues
