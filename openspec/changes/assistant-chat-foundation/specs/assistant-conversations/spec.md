# Spec Delta

## Purpose

Defines how assistant chats behave as stored conversations: they belong to one person, keep their messages, stream
replies, show the lookups the assistant made, and let the person rate answers and delete chats.

## ADDED Requirements

### Requirement: Chats are private to their author
A chat and everything in it (messages, tool results, ratings) SHALL be readable and changeable only by the person who
created it. Any other person, including an administrator, SHALL get the same answer as for a chat that does not exist.

#### Scenario: Another editor opens the link
- **WHEN** an editor opens `/asistente/<id>` of a chat created by someone else
- **THEN** the page shows the same «este chat ya no está» state as for a missing chat and no content

#### Scenario: Administrator
- **WHEN** an administrator requests another person's chat
- **THEN** the answer is the same as for a missing chat

#### Scenario: Another account on the same tab
- **WHEN** a person signs out and someone else signs in on the same browser tab, without reloading
- **THEN** «Recientes» shows only the second person's chats and none of the first person's titles, ratings or open conversations
- **AND** a reply of the first person that was still arriving is stopped

### Requirement: Messages are stored
Each message the person sends and each reply the assistant produces SHALL be stored in its chat in order. A reply that
the person stopped SHALL be stored with the text received up to that point. Reloading the page SHALL show the same
conversation.

#### Scenario: Reload
- **WHEN** the person reloads `/asistente/<id>` after a finished reply
- **THEN** the same messages appear in the same order

#### Scenario: Stopped reply
- **WHEN** the person stops a reply after some text arrived and reloads
- **THEN** the thread shows that partial text as the assistant's message

### Requirement: Search choice belongs to the stored user message
Each accepted user message SHALL retain its own search choice. An omitted `webSearch` on a new message and legacy
messages SHALL mean false. Non-boolean values SHALL be rejected before storage or provider calls. Retrying SHALL
use the original stored text and choice, never overwrite them or change the next draft.

#### Scenario: Retry after leaving
- **WHEN** an enabled message is saved, the reply fails and the person navigates away, reloads the chat and retries
- **THEN** the same message remains enabled even if the retry omits the flag, without duplicating it or enabling the next message

#### Scenario: Retry cannot grant permission
- **WHEN** a retry supplies true for a stored search-off message
- **THEN** the message stays off and Exa is not called

#### Scenario: Invalid choice
- **WHEN** a person submits `webSearch` as `"true"`, null or a number
- **THEN** the request is rejected without starting a turn

### Requirement: Message and chat limits
A message SHALL hold at most 4 000 characters and a chat at most 200 messages. A message over the limit SHALL be
refused with a Spanish message naming the limit, and a full chat SHALL tell the person to start a new one. Neither
case SHALL send anything to the model.

#### Scenario: Message too long
- **WHEN** the person sends 4 001 characters
- **THEN** a message names the 4 000 limit and nothing is sent or stored

#### Scenario: Full chat
- **WHEN** the person sends a message in a chat that already has 200 messages
- **THEN** a message suggests «Nuevo chat» and nothing is sent or stored

### Requirement: Streaming replies
The assistant's reply SHALL appear progressively as it is produced, with a visible waiting indicator before the first
text. Only one reply SHALL be in progress per chat: sending again while one runs SHALL NOT start a second reply.

#### Scenario: Waiting then text
- **WHEN** the person sends a message
- **THEN** a typing indicator is shown until the first text arrives, and the text then grows in place

#### Scenario: Second send while replying
- **WHEN** a reply is in progress and the person tries to send again
- **THEN** the send is not accepted until the reply ends or is stopped

### Requirement: Lookups are visible
Each lookup the assistant makes in Cloudy's data SHALL appear in the thread as a row that shows what was asked, its state
(in progress, done or failed) and, once done, a readable summary of the result. A failed lookup SHALL show a Spanish
explanation and SHALL NOT end the reply.

#### Scenario: Lookup row
- **WHEN** the assistant looks up a work day while answering
- **THEN** a row for that lookup shows its state moving from in progress to done, above or within the answer

#### Scenario: Failed lookup
- **WHEN** a lookup fails
- **THEN** its row shows the failure and the assistant still gives an answer that says the data could not be read

### Requirement: Web search progress and sources
Each web search SHALL appear alongside Cloudy lookups as a Spanish row showing progress, completion or failure.
Completed and failed rows and their safe sources SHALL survive reload without another search. External sources SHALL
use plain-text labels and validated absolute HTTPS links opening in a new tab without opener or referrer, separate
from internal Cloudy `pagina` links. Unfinished calls SHALL NOT appear as running after reload.

#### Scenario: Search with mixed links
- **WHEN** a search streams, finishes with a valid HTTPS source and a script URL, and the person reloads
- **THEN** the running row becomes completed and only the safe source remains clickable before and after reload

#### Scenario: Failed search with a finished answer
- **WHEN** Exa fails but the assistant finishes its reply
- **THEN** a Spanish failure row remains after reload without fabricated evidence or raw provider details

### Requirement: Answers render as safe text
The assistant's text SHALL be shown with basic formatting (paragraphs, lists, tables, emphasis, links and code blocks
with a copy button). Raw HTML or scripts in a reply SHALL never run or be shown as markup, and links SHALL open in a new
tab without passing the origin on.

#### Scenario: Script in a reply
- **WHEN** a reply contains an HTML `<script>` or inline event handler
- **THEN** nothing executes and no markup is injected into the page

#### Scenario: Code block
- **WHEN** a reply contains a fenced code block
- **THEN** it is shown as formatted code with a control that copies it

### Requirement: Chat titles
Every chat SHALL have a title taken from its first message, shortened to at most 60 characters, shown in «Recientes»
and as the page title. A chat SHALL move to the top of «Recientes» whenever it gets a new message.

#### Scenario: Title from the first message
- **WHEN** the first message is «¿Quién está asignado el domingo?»
- **THEN** the chat is listed with that text as its title

#### Scenario: Activity order
- **WHEN** the person sends a message in an older chat
- **THEN** that chat moves to the top of «Recientes»

### Requirement: Deleting a chat
The person SHALL be able to delete one of their chats after confirming. Deleting SHALL remove the chat, its messages and
its ratings, take it out of «Recientes» at once and show a confirmation toast. If the open chat is deleted, the person
SHALL land on the clean state.

#### Scenario: Confirm and delete
- **WHEN** the person deletes a chat and confirms
- **THEN** it disappears from «Recientes», its link shows the missing-chat state, and a toast confirms

#### Scenario: Cancel
- **WHEN** the person cancels the confirmation
- **THEN** the chat is unchanged

### Requirement: Rating answers
Each finished assistant answer SHALL offer «Útil» and «No útil» controls. A person SHALL have at most one rating per
answer, be able to change it or clear it by activating the same control again, and see their rating again after a
reload. Ratings SHALL be private to the person who gave them.

#### Scenario: Rate and change
- **WHEN** the person marks an answer «Útil» and later «No útil»
- **THEN** only «No útil» is shown as selected and one rating is stored

#### Scenario: Clear
- **WHEN** the person activates the selected control again
- **THEN** the rating is removed

#### Scenario: Not rateable while streaming
- **WHEN** an answer is still streaming
- **THEN** the rating controls are not offered for it

### Requirement: Failures leave the chat usable
When a reply cannot be produced (provider error, timeout, no network), the person's message SHALL stay in the thread, an
error banner with a retry action SHALL be shown, and no empty or half-written assistant message SHALL be left stored.
Retrying SHALL produce the reply for that same message without duplicating it.

#### Scenario: Provider fails before any text
- **WHEN** the reply fails before any text arrived
- **THEN** the thread shows the person's message and an error banner with «Reintentar», and no assistant message is stored

#### Scenario: Retry
- **WHEN** the person activates «Reintentar»
- **THEN** a reply is produced for the same message and the thread shows that message only once

#### Scenario: Reply timed out
- **WHEN** the provider stops answering and the reply runs out of time, with or without partial text
- **THEN** the thread shows an error banner with «Reintentar» and no assistant message is stored for that turn

#### Scenario: Connection dropped after the reply was stored
- **WHEN** the connection drops while a reply is arriving, the server stores the reply, and the person activates «Reintentar»
- **THEN** the thread shows the stored reply, no error banner remains and no second reply is produced

### Requirement: Old chats are removed
A chat with no new message for 30 days SHALL be deleted automatically together with its messages and ratings. A chat
with recent activity SHALL NOT be affected.

#### Scenario: Inactive chat
- **WHEN** a chat's last message is 31 days old and the daily cleanup runs
- **THEN** the chat and its messages are gone and its link shows the missing-chat state

#### Scenario: Recent chat
- **WHEN** a chat had a message 29 days ago and the cleanup runs
- **THEN** the chat is kept
