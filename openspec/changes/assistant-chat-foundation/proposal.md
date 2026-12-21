# Proposal

## Why

The team keeps its knowledge spread across Cloudy's pages (calendar, songs, soundboard, YouTube) and has no place to ask
about it in plain language. The same private chat should help with general questions without requiring web access.
When current sources matter, the person can authorize Exa search for just one message without sharing Cloudy lookup
results or conversation history with Exa. This change lays the foundation every later assistant
slice builds on (attachments, kids' quizzes and games, image generation, Spaces): the chat itself, its screen frame, its
persistence and its guardrails.

## What Changes

- A new `assistant` layout used only by `/asistente/**`, with a ChatGPT-style sidebar that **replaces the app links inside
  the assistant** (the rest of Cloudy keeps its current sidebar). Sections in this slice: the header block (logo,
  «Nuevo chat», «Volver a Cloudy») and **Recientes**. «Artefactos» and «Espacios» arrive with the slices that create their
  content, so no empty or dead section ships now.
- Clean-state page at `/asistente`: a greeting with the person's name and the prompt box centered on screen, with
  suggestion chips. A chat at `/asistente/<id>` shows the thread with the composer at the bottom.
- Private, persisted chats: each person's threads and messages are stored and are visible only to their author.
- Streaming chat through the AI SDK, with OpenRouter as the only inference provider and a **preset** (model, routing and
  system prompt edited in OpenRouter) for the assistant's chat.
- Read-only Cloudy knowledge through tool calls that reuse the existing server utilities under the caller's role:
  calendar (work days, shifts, members), songs (history, collections), soundboard (sounds, packs) and YouTube (history,
  playlists). Each call shows as a tool row in the thread.
- A rounded tools button opens an upward dropdown with web search off for every new message. Before opting in,
  people see that a search sends their entire current message to Exa. Searches show status and external sources.
- Guardrails: refuse unsafe requests, protect internal instructions, treat results as untrusted data, enforce a
  closed read-only tool list, a shared five-execution budget, a per-person rate limit and clear banner states (refusal, limit,
  not configured, failure with retry).
- Feedback thumbs on assistant answers, stored one rating per person per message.
- The real page is assembled **only from the existing `components/ui/chatbot/*` components**, following the look and
  behavior of the current `/asistente` storybook page, plus new in-style pieces for the sidebar and the greeting.
- **The storybook is a design reference for writing this change, not a product feature.** It decided which UI elements
  the assistant uses and the Cloudy styling; that is captured in `design.md` (D7). It is moved to `/storybook/asistente` before
  implementation so it does not collide with the real `/asistente` page, stays there as a reference while building, and is
  **fully removed before this change is finalized**: the page itself (replaced by the real one), its storybook-only components, its simulated transport and
  the tests and architecture assertions that reference them. Nothing of it ships.
- Below `lg` the assistant keeps the floating bottom bar; its «Abrir menú» sheet shows the assistant sidebar.

### Out of scope

- **Attachments** (paperclip dialog with Drive de Cloudy / Mi equipo, the drive-search shortcut, private local upload):
  next slice, `assistant-attachments`. The prompt box ships without those two buttons.
- Artifacts: GenUI quizzes and games, the «Artefactos» section and the Presentar mode (slice 2); image generation
  (slice 3); Spaces (slice 4).
- Prayer requests (Peticiones): the assistant has no tool for them and says the data is in `/peticiones`.
- Guest data, autonomous Drive search and any file content: web search provides no access to these.
- Actions that change data: every tool is read-only.
- Sharing chats, voice input, a model picker, and a screen to review feedback.

## Capabilities

### New Capabilities

- `assistant-shell`: the assistant layout and sidebar, the clean-state greeting and centered prompt box, the thread view
  and the responsive behavior (desktop sidebar, mobile sheet).
- `assistant-conversations`: private persisted chats, streaming replies, titles, deletion, tool rows and answer feedback.
- `assistant-cloudy-knowledge`: general answers, authorized Cloudy lookups, optional public web search, privacy, the rate limit and the
  OpenRouter preset behavior (including the not-configured state).

### Modified Capabilities

- `mobile-navigation`: «Navigation parity in the mobile menu» gains an exception: inside the assistant layout the sheet
  shows the assistant sidebar (new chat, recent chats, back to Cloudy, account actions) instead of the dashboard sections.

## Impact

- **New code**: `app/layouts/assistant.vue`, `app/pages/asistente/index.vue` (replaces the storybook) and
  `app/pages/asistente/[id].vue`, sidebar and greeting components, composables for threads and the chat, and
  `server/api/asistente/**` with the chat endpoint, thread and feedback endpoints.
- **AI layer**: a new use case folder under `server/ai/` and a new resolver in `server/ai/providers/openrouter.ts`
  (`@preset/cloudy-assistant`), imported only through `#server/ai`; new `server/utils/assistant-*.ts` for the SQL.
- **Database**: `assistant_threads`, `assistant_messages` and `assistant_feedback`, then a separate Drizzle migration
  for `assistant_messages.web_search` so retries preserve consent. A person applies migrations in each environment.
- **Dependencies**: no new package. `@ai-sdk/vue`, `marked`, `dompurify` and `shiki` are already added (uncommitted) for
  the chat components and are justified in the design. `@json-render/*` stays installed but unused by this slice's UI;
  it belongs to the artifacts slice.
- **External services**: OpenRouter remains the only inference provider; a person updates `@preset/cloudy-assistant`.
  Exa adds search only, using the existing `exa-js` dependency and private `runtimeConfig.exaApikey`
  (`NUXT_EXA_APIKEY`). Without it, ordinary chat and Cloudy lookups still work.
- **Existing behavior touched**: the nav item «Asistente» (now opens the real assistant), `mobile-navigation` (delta
  above), the architecture test that pins the storybook page, and the daily cron (thread retention, if the design
  adopts one).
- **Performance**: the 250 KB per-route budget must hold for `/asistente` and `/asistente/<id>`; the design says how.
