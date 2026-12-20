# Tasks

## 1. Watch and page

- [x] 1.1 `app/composables/useAccountWatch.ts`: poll `/api/me` (5 s visible, 30 s hidden, paused offline, immediate on
      return), write `me` only on success, stop when active, never poll a removed account.
- [x] 1.2 `app/pages/pendiente.vue`: live region, new waiting copy, approved / reactivated state with «Entrar a Cloudy»,
      focus, toast and tab title.
- [x] 1.3 `app/utils/messages.ts`: `messages.account.approved` / `reactivated`.
- [x] 1.4 Verification: `bun run typecheck`.

## 2. Tests

- [x] 2.1 Component (`test/nuxt/pages-app.spec.ts`): pending → approved (title, role, focus, toast, no redirect, click
      navigates, polling stops), disabled → active, removed never polls, failed poll keeps e-mail and retries, no focus
      steal while signing out.
- [x] 2.2 Component (`test/nuxt/composables.spec.ts`): 5 s / 30 s / offline / immediate on return / stops on unmount;
      late response after sign-out is dropped.
- [x] 2.3 E2E (`test/e2e/users.spec.ts`): the member waits on `/pendiente`, the admin activates, the page announces it
      and «Entrar a Cloudy» reaches `/`; a disabled page announces the reactivation. No extra sign-ins.
- [x] 2.4 Verification: `bun run test:unit`, `bun run test:nuxt`, `bun run test:e2e` (239 of 239), `bun run test:coverage`
      (statements 97.57 %, branches 93.66 %).

## 3. Browser verification

- [x] 3.1 With `.env.development`: a pending test account on `/pendiente` (the approval was simulated by intercepting
      `/api/me`: no admin credentials in the agent session; the real approval is covered by the e2e); checked at 360 px and
      1280 px or wider, dark and light themes: state change without reload, focus on the button, live region, contrast,
      console clean. No destructive step (the test account is left for a person to remove from Usuarios).

## 4. Docs

- [x] 4.1 `AGENTS.md` (Known gotchas): the `/pendiente` watch.
- [x] 4.2 `openspec validate cuenta-aprobada-en-vivo --strict`.

No migration and nothing «for a person» in this change, other than removing the browser-check test account.
