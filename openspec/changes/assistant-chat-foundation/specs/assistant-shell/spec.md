# Spec Delta

## Purpose

Gives the team a dedicated assistant screen: its own frame with a chat-style sidebar, a centered greeting and prompt box
when no chat is open, and the thread view once there is one. It defines what the person sees and can do on those screens;
how chats are stored and answered belongs to the other assistant capabilities.

## ADDED Requirements

### Requirement: Assistant screens are for the team
The system SHALL show the assistant screens (`/asistente` and `/asistente/<id>`) only to signed-in editors and admins.
A person without a session SHALL be sent to sign in, and an account that is not an active team member SHALL be shown
the same access-denied or pending screens as on any other dashboard page.

#### Scenario: Signed-out visit
- **WHEN** a person without a session opens `/asistente`
- **THEN** they are redirected to the login page

#### Scenario: Pending account
- **WHEN** a signed-in account that is not yet approved opens `/asistente`
- **THEN** it is shown the pending-approval screen and no assistant content

### Requirement: Own frame with a chat-style sidebar
Inside the assistant, the sidebar SHALL replace the dashboard section links with a header block (the Cloudy logo,
«Nuevo chat» and «Volver a Cloudy») followed by «Recientes», and the person's account row at the bottom. The rest of
Cloudy SHALL keep its current sidebar and menu unchanged. The dashboard sections SHALL NOT be listed inside the assistant.

#### Scenario: Sidebar sections
- **WHEN** an editor opens `/asistente` at 1280 px or wider
- **THEN** the sidebar shows «Nuevo chat», «Volver a Cloudy» and «Recientes», and none of the dashboard section links

#### Scenario: Back to Cloudy
- **WHEN** the person activates «Volver a Cloudy»
- **THEN** they land on the dashboard home and see the regular Cloudy sidebar

#### Scenario: No empty future sections
- **WHEN** the sidebar is shown
- **THEN** it has no «Artefactos» or «Espacios» section until those features exist

### Requirement: Clean-state greeting and centered prompt box
When no chat is open, `/asistente` SHALL show a greeting that names the person and the prompt box centered on the
screen, with a few suggestion chips under it. Choosing a chip SHALL put its text in the prompt box without sending it.
Sending a first message SHALL create the chat, open it at `/asistente/<id>` and show the reply arriving there.

#### Scenario: Greeting
- **WHEN** a person named «Ana» opens `/asistente` with no chat open
- **THEN** the heading greets «Ana» and the prompt box sits centered in the content area

#### Scenario: Suggestion chip
- **WHEN** the person activates a suggestion chip
- **THEN** its text fills the prompt box, focus is in the box and nothing is sent yet

#### Scenario: First message
- **WHEN** the person sends a message from the clean state
- **THEN** the address becomes `/asistente/<id>` of a new chat, their message is shown and the reply streams in

### Requirement: Prompt box behavior
The prompt box SHALL grow with the text up to a maximum height, send on Enter, insert a line break on Shift+Enter and
refuse empty or blank messages. While a reply is in progress the send button SHALL become «Detener» and stopping SHALL
end the reply, keeping the part already received. The box SHALL NOT offer attach or drive-search buttons in this slice.

#### Scenario: Send and line break
- **WHEN** the person types text and presses Enter
- **THEN** the message is sent and the box empties
- **WHEN** they press Shift+Enter instead
- **THEN** a new line is inserted and nothing is sent

#### Scenario: Stop a reply
- **WHEN** a reply is streaming and the person activates «Detener»
- **THEN** the reply stops, the text received so far stays in the thread and the box is ready for a new message

#### Scenario: Blank message
- **WHEN** the box holds only spaces and the person presses Enter
- **THEN** nothing is sent

### Requirement: Tools for one message
Both composers SHALL have a rounded «Herramientas» button exposing its expanded state. Its upward dropdown SHALL
contain a labeled «Buscar en la web» checkbox exposing its checked state, initially off for each new message.
Interacting with the button, label or dropdown SHALL NOT trigger textarea focus or send a message.

#### Scenario: Disclosure before selection
- **WHEN** the person opens the dropdown
- **THEN** visible text explains «Si se realiza la búsqueda, se enviará a Exa todo este mensaje. Incluye el contexto necesario y evita datos privados.»

#### Scenario: Keyboard and dismissal
- **WHEN** the person opens «Herramientas» with Enter or Space, tabs to the checkbox and presses Space
- **THEN** the dropdown opens above the button, the checkbox toggles with visible focus and the button reports expanded
- **AND** Escape closes it, reports collapsed and returns focus to the button; clicking outside also closes it

#### Scenario: Accepted send
- **WHEN** the person sends a message with search checked and it is accepted
- **THEN** that message captures the selection and the next draft starts unchecked, including on the first transition to a thread

#### Scenario: Immediate rejection
- **WHEN** the send is refused before acceptance, for example at the hourly limit
- **THEN** the composer restores both text and search selection for correction

#### Scenario: No Exa key
- **WHEN** OpenRouter is available but Exa is not configured
- **THEN** only search is disabled with «La búsqueda web no está configurada. Pide ayuda a un administrador.» and the person can send ordinary messages

### Requirement: Thread view
An open chat SHALL show its messages in order, the person's on one side and the assistant's on the other, with the
prompt box fixed at the bottom of the content area. The view SHALL follow the newest text while the person has not
scrolled up, and show a «ir al final» control when they have. Opening an existing chat SHALL show its stored messages.

#### Scenario: Following the reply
- **WHEN** a long reply streams while the person is at the bottom
- **THEN** the view keeps the newest text visible

#### Scenario: Reading earlier messages
- **WHEN** the person scrolls up during a reply
- **THEN** the view stops following and a control to jump to the end appears

#### Scenario: Reopening a chat
- **WHEN** the person opens a chat from «Recientes»
- **THEN** its stored messages are shown in the original order

### Requirement: Recientes
«Recientes» SHALL list the person's own chats, most recently active first, each with its title, marking the open one as
the current page. Activating a chat SHALL open it. «Nuevo chat» SHALL open the clean state without creating a chat until
a message is sent. The list SHALL show loading, empty, error-with-retry and content states.

#### Scenario: Order and current chat
- **WHEN** the person has three chats and opens the second most recent
- **THEN** the list shows them newest activity first and the open one is marked as current

#### Scenario: Empty list
- **WHEN** the person has no chats
- **THEN** «Recientes» shows an empty message in Spanish suggesting to start a chat

#### Scenario: List fails to load
- **WHEN** the list request fails
- **THEN** an error message with a retry action is shown in place of the list

#### Scenario: New chat creates nothing yet
- **WHEN** the person activates «Nuevo chat» and leaves without sending
- **THEN** no chat is created or listed

### Requirement: Sidebar collapse on desktop
From `lg`, the person SHALL be able to collapse the sidebar to a narrow rail and expand it again, and the choice SHALL be
remembered between visits on that device. Collapsed controls SHALL keep an accessible name.

#### Scenario: Remembered collapse
- **WHEN** the person collapses the sidebar at 1280 px and reloads
- **THEN** the sidebar is still collapsed

### Requirement: Usable on phones and for everyone
The assistant screens SHALL work at 360 px wide without horizontal scrolling, keep every control at least 44 px high,
be fully operable by keyboard with a visible focus, respect the reduced-motion setting and meet WCAG 2.2 AA contrast in
both themes. New assistant messages SHALL be announced to assistive technology without moving focus.

#### Scenario: Phone width
- **WHEN** the assistant is opened at 360 px in either theme
- **THEN** nothing scrolls horizontally and the prompt box and its buttons are at least 44 px high

#### Scenario: Reply announced
- **WHEN** an assistant reply finishes
- **THEN** a polite live region announces it and keyboard focus stays in the prompt box

### Requirement: Privacy notice
The clean state SHALL show a short notice that messages are processed by an external AI service and that chats are
deleted after 30 days without activity. The notice SHALL be readable text, not hidden behind hover.

#### Scenario: Notice shown
- **WHEN** a person opens `/asistente` with no chat open
- **THEN** the notice about the external service and the 30-day deletion is visible under the prompt box
