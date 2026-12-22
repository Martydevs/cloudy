# Handoff: assistant-chat-foundation (local verification & follow-up)

Branch `assistant-chat-foundation`, change `openspec/changes/assistant-chat-foundation/`. Read `AGENTS.md` first
(rules, definition of done, no destructive commands).

## State of the working tree

- HEAD is `c1ea606` (`fix(asistente): documentar búsqueda web, usar constante y corregir regresiones e2e`), **1 commit
  ahead of `origin/assistant-chat-foundation`** (not pushed yet).
- Group 8 of `tasks.md` (general chat + optional Exa web search, tasks 8.1–8.7 all ticked) and the follow-up fixes below
  are committed. Uncommitted changes in the working tree: `test/db/soundboard-upload-race.spec.ts`, `test/db/target.ts`,
  `test/unit/db-test-target.spec.ts`, `vitest.config.ts`, `AGENTS.md`, `openspec/changes/assistant-chat-foundation/tasks.md`,
  and this handoff file.

## What was done since the last handoff

- **Replaced `'buscarEnWeb'` literals with `ASSISTANT_WEB_SEARCH_TOOL`** (`shared/constants/assistant.ts`) in
  `server/ai/assistant/chat.ts`, `server/ai/assistant/tools.ts`, `app/utils/messages.ts`, and
  `test/e2e/setup/openrouter-stub.ts`.
- **Updated `AGENTS.md`**: added `NUXT_EXA_APIKEY` / `NUXT_EXA_BASE_URL` to the environment variable list and
  documented optional web search (`buscarEnWeb`, `server/ai/assistant/web-search.ts`, migration `0023`, stub scenarios
  `web` / `web-falla`, `searchCalls()`) in the Asistente gotcha.
- **Fixed two E2E regressions** surfaced by the full `bun run test:e2e` run (after the Nuxt 4.7.1 / Vue 3.5.48 bump):
  - `test/e2e/auth-roles.spec.ts`: asserted `searchParams.get('redirect') === '/archivos'` (matching the rest of the
    E2E specs) because Nuxt 4.7.1 + Vue Router 5.7.6 normalize SSR `navigateTo()` query strings leaving `/` unencoded.
  - `app/components/ui/ActionMenu.vue` and `app/components/app/AppSidebar.vue`: moved `v-if` onto `<Teleport to="body">`
    so closed menus/tooltips emit no SSR teleport anchors, fixing the `/youtube` hydration mismatch when async
    `YoutubeHistoryList` rendered after `AppSidebar`.
- **Switched `test:db` to `.env.test`'s `NUXT_DATABASE_URL`** (uncommitted): updated
  `test/db/soundboard-upload-race.spec.ts`, `test/db/target.ts`, `test/unit/db-test-target.spec.ts`, `vitest.config.ts`,
  and `AGENTS.md` to read `NUXT_DATABASE_URL` from `.env.test` (refusing `.env.development` and `.env`, pooled or
  direct) and strip `-pooler` for WebSocket sessions so `pg_backend_pid()` stays stable across transactions.

## Verified

- `nuxt typecheck`: passed (58.0s).
- `vitest run --project nuxt`: 118 files, 1,741 tests passed (46.34s).
- `vitest run --project unit --project nuxt --coverage`: 212 files, 3,602 tests passed; gates hold
  (96.84% statements / 92.05% branches / 95.05% functions / 97.92% lines; threshold 92%).
- `nuxt build`: passed (25.9s; client 6.39 MB / 1.88 MB gzip, server 1.77 MB, nitro 16.02 MB).
- `bun run test:db`: 1 file, 3/3 tests passed (10.24s) against `.env.test`'s Neon branch; `test/unit/db-test-target.spec.ts`
  10/10 passed.
- Full `bun run test:e2e`: 30/32 files passed (354/356 tests) on the initial run; the 2 failures were fixed and
  re-verified individually:
  - `test/e2e/youtube-history.spec.ts`: 6/6 passed (0 hydration errors).
  - `test/e2e/auth-roles.spec.ts`: 5/5 passed.
- `vitest run --project e2e test/e2e/assistant.spec.ts test/e2e/assistant-api.spec.ts` (after the constant + `AGENTS.md`
  changes): 2 files, 27/27 tests passed (93.31s).

## Not done

- Browser pass at 360 px and ≥ 1280 px, both themes (mock `POST /api/asistente/chat` with `page.route`: a real send in
  dev is a paid OpenRouter call).
- Review of the server side of group 8 (`server/ai/assistant/*`, `server/utils/assistant-*`, `server/api/asistente/*`)
  and of the branch's committed work against `main`.
- Open tasks in `openspec/changes/assistant-chat-foundation/tasks.md`: 6.5, 7.10, 7.13 (7.11, 7.12, and all of group 8
  are marked done).
- Push `assistant-chat-foundation` (and commit or remove this handoff file when done).

## Suggested next steps

1. Do the browser pass at 360 px and ≥ 1280 px in both themes (stubbing `POST /api/asistente/chat`), then report before
   ticking 6.5.
2. Review the server side of group 8 (`server/ai/assistant/*`, `server/utils/assistant-*`, `server/api/asistente/*`) and
   the overall branch diff against `main`.
3. Run `openspec validate assistant-chat-foundation --strict` and complete the remaining manual tasks (7.10, 7.13,
   dev/prod migrations).
4. Push `assistant-chat-foundation` when ready.
