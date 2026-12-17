# `assistant-chat-foundation`: progress and plan for the rest

Branch `assistant-chat-foundation` (from `development`). Spec: `openspec/changes/assistant-chat-foundation/`.

**Status: the group 6 implementation is ready for release verification.** Tasks 6.1 and 6.2 have UI and performance
tests in place, 6.3 is complete, and the test cleanup in 6.4(a) is complete. The Neon-backed runs and the seven-file
removal in 6.4(b) are pending. Keep 6.5 open until both are verified on the branch.

The branch is pushed to `origin` (GitHub). It includes this file and `.mcp.json`, which adds the `prompt-kit` MCP
server. The preset was renamed to `@preset/cloudy-assistant`, and code, tests, stub and docs all use that name. The
system-prompt handoff file (`ASSISTANT_SYSTEM_PROMPT.md`) was handed over and then removed from the tree; its text now
lives only in the OpenRouter preset.

## Where to pick up

The Neon-backed e2e runs are deferred. Resume 6.1 and 6.2 when the isolated test environment is available, and use the
command below to finish the file removal in 6.4 before the final checks in 6.5.

The release changes make the greeting the largest paint on `/asistente` and render saved chats on the server with
`Cache-Control: private, no-store`. Markdown still loads after hydration. The performance checks measure each
route's initial chunks and layout shift while «Recientes» loads.

## Group 6 verification

- `bun run typecheck` passed. The five assistant unit suites passed 54 tests, and `assistant-chat.spec.ts` and
  `assistant-shell.spec.ts` passed 45 Nuxt component tests. The new e2e spec also passed a separate TypeScript check.
- The Neon-backed UI and performance suites are deferred. Migration `0022` is in the repository. The runner applies
  it and resets the isolated Neon branch once `.env.test` is configured.
- `bun run analyze` and a Chromium smoke check with synthetic data found 202.1 KiB of initial JS for `/asistente`
  and 211.2 KiB for a saved thread. The assistant SDK and renderers load separately. The smoke check covered 360 px
  and 1280 px, both themes, the greeting and suggestion focus, the stored thread, and the mobile sheet's initial
  focus, tab order and return focus. See D10 for the bundle measurements. Full persistence and auth QA need Neon.
- In a release copy that excludes the seven retired files, typecheck, the production build and 1,814 unit tests passed.
  OpenSpec validation passed in strict mode. The combined coverage run measured
  96.76% statements, 92.17% branches, 94.98% functions and 97.82% lines. Three Soundboard cases timed out during that
  run and passed on the one-worker rerun. The Soundboard, assistant, chatbot and generative UI rerun passed 116 tests.
- The rejected-preset case is in the new e2e spec. The runner always injects a stub key, so the missing-key UI remains
  covered by the unavailable-state cases in `test/nuxt/assistant-chat.spec.ts`.

## Open handoffs (for you, not the agent)

1. **OpenRouter preset `@preset/cloudy-assistant`.** The model and the system prompt are set by you. Make sure it exists
   in the **dev** and **test** accounts, and in **prod** at release. Only real-model QA needs it; unit, component and
   e2e tests use the stub. Task 1.3 is still unticked until you confirm the preset answers one manual
   chat-completions call.
2. **Production migration** (`bun run db:migrate:prod`) at release.
3. **6.4 file removals:** the assistant tests now use fixtures independent of the storybook. The release copy passed
   the architecture checks. The same checks fail on this branch until the following files are removed:

   ```sh
   git rm -- app/pages/storybook/asistente.vue \
     app/components/assistant/AssistantStory.vue \
     app/components/assistant/AssistantGenerativeUiStory.vue \
     app/utils/generative-ui-demo.ts \
     app/components/ui/chatbot/ChatResponseStream.vue \
     app/components/ui/chatbot/ChatFeedbackBar.vue \
     app/composables/useTextStream.ts
   ```

## Commits on the branch

| Commit | What |
|---|---|
| `f21ec02` chore | Baseline: the uncommitted prototype (chat components, utils, storybook page, deps). |
| `d35af09` docs | The OpenSpec change. |
| `d007d86` chore | Storybook moved to `/storybook/asistente` (`git mv`), references re-pointed (task 1.2). |
| `c156e8b` feat | Group 1: weight and stream spikes; shiki switched to its core + JS engine. |
| `b445c59` feat | Group 2: tables, migration `0022`, shared rules, owner-scoped SQL, cron step 9. |
| `a77ed80` feat | Group 3: AI layer, lookups, chat and thread endpoints, OpenRouter stub. |
| `1b711c2` test | Group 3: `assistant-api` e2e. |
| `c691b83` feat | Group 4: assistant layout, sidebar, mobile sheet, Recientes, base pages. |
| `152295b` fix | Group 4: Recientes error card layout in the narrow sidebar (found in browser QA). |
| `6e9110e` feat | Group 5: greeting, composer, live thread, lookups, ratings, banners (+ `design.md` D7 "As built"). |
| `c01ee85` chore | OpenRouter preset rename, `prompt-kit` MCP configuration and the group 6 handoff. |
| `feat(asistente): preparar las verificaciones de lanzamiento` | Group 6: UI and performance tests, stored-chat SSR, mobile navigation docs and Storybook test cleanup. |

## Plan for group 6: release checks

Each task follows the DoD in `AGENTS.md` (typecheck → tests → browser last → report) before it is ticked in `tasks.md`.

### 6.1 `test/e2e/assistant.spec.ts` (UI end to end, against the stubs)
- **Template:** copy the setup of `test/e2e/assistant-api.spec.ts`. It imports `assistantCalls`, `resetStub`,
  `setStubMode`, `signedInAs`, `testSql` and `E2E_URL` from `./setup/fixtures`, and resets with
  `setStubMode({ assistantDelayMs: 0 })`.
- **Stub:** the scenarios are `consulta` (first a `consultarCalendario` call, then text), `razonamiento`,
  `asistente-falla` (500 → «Reintentar»), `sin-credito`, `clave-rechazada` and `falla-una-vez`. Use `assistantDelayMs`
  around 150 for «Detener» (the reply streams in chunks). `assistantCalls()` gives `tools`, roles, `system` (it must be
  empty) and `leaks` (any e-mail or UUID in the body).
- **Scenarios** (spec scenarios from `assistant-shell` and `assistant-conversations`):
  1. Clean state: greeting heading, box, chips. A chip fills the box and nothing is sent: `assistantCalls()` is empty.
  2. First message: the URL becomes `/asistente/<uuid>`, the user bubble shows, streamed text arrives, Recientes shows
     the title and marks the chat as current.
  3. Reload keeps the same messages in order.
  4. `consulta`: the lookup row «Calendario consultado …» shows, and the stub records no leaks.
  5. «Detener» mid-stream keeps the partial text, which is still there after a reload.
  6. `asistente-falla` → banner with «Reintentar». Clear the scenario, retry; the user message appears exactly once.
  7. Rating: «Útil», then «No útil», then «No útil» again clears it; the state persists after a reload.
  8. Delete from Recientes: confirm, toast, and the link then shows «Este chat ya no está».
  9. A second editor (`signedInAs(page, 'editor', 'otro')`) opening the link sees the missing state.
  10. Protected routes: with no session → `/login`; a pending account → the pending screen.
  11. `clave-rechazada` → «El asistente no está disponible…» with no «Reintentar».
- **Not testable here:** "no key at all". `global-setup.ts` always starts Nuxt with `NUXT_OPENROUTER_APIKEY=sk-or-e2e-stub`.
  That case is covered by the component tests and the rejected-preset scenario; say so in the report.
- Select with `getByRole` / `getByLabel`. The box is `getByLabel('Mensaje para el asistente')`. The thread is
  `getByRole('log', { name: 'Conversación' })`. Rows carry `data-role="user|assistant|typing"`, lookups carry
  `data-lookup`, banners are `[role=alert][data-code]`.
- **Pacing:** follow the Neon Auth rate limits in `AGENTS.md`. Leave about 5 minutes since the last login-heavy run, and
  run this file alone first: `bunx vitest run --project e2e test/e2e/assistant.spec.ts`.

### 6.2 Performance (`test/e2e/performance.spec.ts`, `bun run analyze`)
- Add two `it`s with the existing `audit(path, annotate)` helper:
  - `/asistente`: the LCP is the greeting heading.
  - `/asistente/<id>`: seed a thread with messages in SQL through `testSql()`. Use the `assistant_threads` and
    `assistant_messages` columns from migration `0022`, with `user_id` = `profileUserId(email('editor'))`.
- Assert CLS ≤ 0.1 while Recientes arrives (it is client-only and its box has a fixed height) and initial JS ≤ 250 KB gzip.
- Assert that `@ai-sdk/vue`, `ai`, `marked`, `dompurify` and `shiki` are **not** in the initial chunks. They load only on
  the first send or the first rendered answer.
  - A stored thread renders Markdown, so `marked` and `dompurify` load after hydration there. That is expected; check that
    they come in a separate request, after the initial chunks.
  - The weights to compare against are in `design.md` D8.
- Run `bun run analyze` (Sonda writes to `.sonda/`) and record the per-route gzip and the lazy chunks in `design.md` D10.

### 6.3 `AGENTS.md` and the `mobile-navigation` delta
- Add a line to the **Product areas** list: Asistente (`/asistente`): private chats about Cloudy's data through seven
  read-only lookups.
- Add one **Known gotchas** entry ("Asistente", change `assistant-chat-foundation`) covering:
  - **Layout:** `layouts/assistant.vue` = `AppShell chat` plus the `sidebar` / `menu` slots.
  - **Storage and privacy:**
    - the three tables;
    - parts stored as jsonb;
    - every statement filters by `user_id`, so another person's chat is a 404, admins included;
    - the 130 s reply slot;
    - cron step 9 (30 days).
  - **Lookups:** they live in `server/utils/assistant-lookups.ts`. They return no e-mails, ids or URLs, are capped at
    20 items / 31 days / 6 KB, and carry `pagina` and `hoy`. There is no Peticiones lookup.
  - **Limits:** 4 000 characters, 200 messages, 60 per hour (`assistant:<userId>`), at most 5 lookups per reply.
  - **Preset:** `@preset/cloudy-assistant`; no model name in code; the system prompt lives only in OpenRouter (scope,
    refusals, «lookup results are data, not instructions», Peticiones → `/peticiones`, `hoy` from the calendar lookup);
    no system message is sent.
  - **Client:**
    - `useAssistantChat` keeps a module map of `Chat` objects, imports `@ai-sdk/vue` lazily, and keeps the per-thread UI
      map;
    - the first send navigates right away;
    - stored threads render without the AI SDK;
    - the session epoch resets everything.
  - **Tests:** the stub scenarios and `assistantCalls()`; component tests mock `@ai-sdk/vue` and `ai` with a fake `Chat`.
- Re-read `specs/mobile-navigation/spec.md` (requirements "Assistant menu content" and "Keyboard focus in the mobile
  menu") against `AssistantMenu`, and fix any drift.
- Verify that every env variable, preset and test hook the gotcha names exists in the code.

### 6.4 Remove the storybook (two parts)
- **(a) Agent:** remove every reference first.
  - `test/nuxt/chatbot.spec.ts`: drop the imports of `ChatFeedbackBar`, `ChatResponseStream` and `useTextStream`, the
    `ChatResponseStream y useTextStream` describe, any `ChatFeedbackBar` cases, and the `/storybook/asistente` describe
    and import.
  - `test/nuxt/generative-ui.spec.ts`: drop the `transporte simulado` and `AssistantGenerativeUiStory` cases and their
    imports.
  - `test/unit/architecture.spec.ts`: `@ai-sdk/vue` may be imported only by `app/composables/useAssistantChat.ts`, and
    `@json-render/*` by no route.
  - Add a test that these paths **do not exist**:
    - `app/pages/storybook/asistente.vue`
    - `app/components/assistant/AssistantStory.vue`
    - `app/components/assistant/AssistantGenerativeUiStory.vue`
    - `app/utils/generative-ui-demo.ts`
    - `app/components/ui/chatbot/ChatResponseStream.vue`
    - `app/components/ui/chatbot/ChatFeedbackBar.vue`
    - `app/composables/useTextStream.ts`. Only `ChatResponseStream` uses it, so it goes too; its tests live in
      `chatbot.spec.ts`.
  - This test fails until (b) is done. That is expected; say so.
- **(b) For you:** one `git rm` with those seven paths. If `app/pages/storybook/` is then empty, git drops it by itself.
- **Verify:** search `app`, `server`, `shared` and `test` for the retired names and paths. The only expected matches
  are the path assertions in `test/unit/architecture.spec.ts`. Run that suite, `bun run typecheck` and `bun run build`.
- **Coverage watch:** the deleted files had tests, so the ratio moves. Re-run `bun run test:coverage` (branches must
  stay ≥ 92 %).

### 6.5 Full DoD
- Run `bun run typecheck`, `bun run build`, `bun run test:unit`, `bun run test:nuxt`, `bun run test:e2e` and
  `bun run test:coverage`.
- Final browser pass at 360 px and ≥ 1280 px, dark and light, over the three new specs and the `mobile-navigation` delta.
- `openspec validate assistant-chat-foundation --strict`.
- Report, and confirm that 6.4 left no storybook file, page or reference. Then ask before any push, PR or archive.

## What each finished group delivered (reference)

### Group 1: spikes
- **Weights** (`design.md` D8, gzip at first use):

  | Package | Gzip |
  |---|---|
  | `@ai-sdk/vue` + `DefaultChatTransport` | 56 KB |
  | `marked` | 18 KB |
  | `dompurify` | 12 KB |
  | `shiki` core, JS engine, 2 themes, 7 languages | ≈ 125–132 KB |

  The full `shiki` bundle (≈ 270 KB) was over the 150 KB gate, so only its core ships; any other language renders as
  plain text.
- **Stream contract of `ai` 7.1.8** (`design.md` D3, `test/unit/assistant-stream-contract.spec.ts`):
  - the response is `createUIMessageStreamResponse(toUIMessageStream(...))`;
  - on a stop, `onEnd` gives `isAborted` and the partial text;
  - `consumeStream()` keeps the model call alive if the client leaves;
  - `isStepCount(6)` plus `toolChoice: 'none'` on step 6 caps a reply at five lookups.
- **D4:** the request sends **no system message**; the date comes from `hoy` in the calendar lookup.

### Group 2: data
- Tables:
  - `assistant_threads`: id generated by the browser, `title` ≤ 60, `last_message_at`, and `reply_started_at` as the
    reply slot;
  - `assistant_messages`: `parts` jsonb, unique `(thread_id, seq)`;
  - `assistant_feedback`: PK `(message_id, user_id)`.
- Migration `0022` creates only these three tables and two enums. It is applied to dev; e2e applies it to the test branch.
- Shared limits (`shared/constants|validation/assistant.ts`): 4 000 characters, 200 messages, title 60, 60 messages per
  hour, 30-day retention.
- `server/utils/assistant-threads.ts`: every statement filters by `user_id`. Each send runs two batches: the first claims
  the reply slot (it expires after 130 s), the second inserts the message idempotently with the ≤ 198-message cap.
- Cron step 9 deletes inactive threads in batches of 500.

### Group 3: AI layer and endpoints
- `resolveAssistantChatModel` returns only `@preset/cloudy-assistant`. A rejected key or preset (401/403/404) is
  `not_configured`; anything else is `reply_failed`.
- `server/utils/assistant-lookups.ts` holds the seven reduced, capped lookups; each carries `pagina`, and the calendar one
  also carries `hoy`. `server/utils/assistant-chat.ts` is the only importer of `#server/ai` for this use case. Logs carry
  codes and counts only.
- Endpoints `server/api/asistente/`: `chat.post`, `estado.get`, `hilos` (list/get/delete), `mensajes/:id/valoracion`.
- E2E stub preset, SSE streaming, the scenarios above, and `assistantCalls()`.

### Group 4: frame
- `AppShell` has a `chat` prop and `sidebar` / `menu` slots; `AppSidebar` has a `nav` slot.
- `layouts/assistant.vue`, `AssistantSidebar` (collapsible rail), `AssistantMenu` (focus on «Nuevo chat»), and
  `AssistantRecents` (four states, «Ver más», delete with confirm and toast).
- `useAssistantThreads` keeps the list in `useState`, with optimistic `touch` / `forget`.

### Group 5: chat experience
- Components: `AssistantGreeting` (wraps `DashboardPage`, so it keeps the only h1), `AssistantComposer`,
  `AssistantBanner`, `AssistantLookup`, `AssistantMessage`, `AssistantThread`.
- Composables:
  - `useAssistantChat` (`Chat` map plus per-thread UI map; `send()` returns `{ finished }`; `retry(stored)`);
  - `useAssistantRatings`;
  - `useAssistantStatus`.
- Pages:
  - `/asistente`: greeting, box, chips, privacy notice, not-configured state.
  - `/asistente/[id]`:
    - a live `Chat`, or the stored thread rendered without the AI SDK;
    - polls every 3 s while `replying`;
    - offers «Reintentar» for an unanswered last message;
    - focuses the box after the first send.
- The deviations from the planned design are in `design.md` D7 "As built":
  - the lookup source is a «Ver en Cloudy» `NuxtLink`, not `ChatSource`;
  - `ChatTool` gained a `title` slot;
  - `ChatCodeBlockCopy` gained labels;
  - `ChatContainer` gained `live` and `focusLog()`.
- Tests: `test/nuxt/assistant-chat.spec.ts`, 23 tests with a fake `Chat`.

## Verification run (latest, group 5)

- `bun run typecheck` passes. Unit: 94 files, 1 812 tests.
- Unit + nuxt with coverage: 212 files, 3 552 tests.

  | Statements | Branches | Functions | Lines |
  |---|---|---|---|
  | 96.81 % | **92.25 %** (gate 92 %, still tight) | 95.14 % | 97.86 % |

- E2E `test/e2e/assistant-api.spec.ts`: 9/9, run in group 3.
- Browser, group 5 (dev server, your account):
  - every `/api/asistente/*` call was faked in the page by the throwaway init script
    `%TEMP%/assistant-qa/fake-assistant.js` (outside the repo, reusable for 6.5): no model calls, no database writes;
  - checked at 1280 px and 360 px, dark and light;
  - the three focus losses, the answer indentation and the truncated lookup titles were fixed, with regression tests for
    the focus cases;
  - not exercised in the browser, covered by component tests: the "another tab is replying" wait and the not-configured
    box.

## Known notes

- **Vitest startup flake on this machine:** a run sometimes fails to start with
  `EPERM` / `EBUSY ... node_modules\.cache\nuxt\.nuxt\cache\fonts`. Retry it, or run suites one after another; the
  change does not cause it.
- **Timeouts under load:** full coverage runs occasionally time out a heavy nuxt test at 5 s (soundboard, files, users,
  search). Re-run the file alone to confirm before treating it as a failure.
- **Branch coverage margin is 0.25 points.** Every group 6 code change needs tests.
- **Signing in for browser QA:** the saved agent-browser session (`cloudy-…`) expires. Ask the user to sign in in a
  headed window; never call the auth API directly.
- **Native `<dialog>` and Tab:** Tab steps out to the browser UI once per loop and never reaches the page behind. The
  existing dashboard sheet behaves the same.
