# Proposal

## Why

After signing up, a person waits on `/pendiente` with an open session. When an admin activates the account, that page
does not find out: `/api/me` is only read on navigation (`app/middleware/auth.global.ts`), so the person keeps reading
«pendiente de aprobación» until they reload or sign in again. The dashboard already reacts in the other direction (a
disabled account is sent to `/pendiente` within seconds by the pulse's 403); the way back does not exist.

## What Changes

- **`/pendiente` watches the account**: while the account is pending or disabled, the page asks `GET /api/me` every 5 s
  with the tab visible and every 30 s with the tab hidden, not at all while offline, and at once when the tab or the
  connection comes back.
- **Approved state, no automatic redirect**: when the account becomes active the page changes, without a reload, to
  «¡Tu cuenta fue aprobada!» («Tu cuenta vuelve a estar activa» when it was disabled) with the role it was given and a
  primary button **«Entrar a Cloudy»** that goes to `/`. The person decides when to go in. Focus moves to that button,
  a toast confirms it and the tab title changes, so someone in another tab notices.
- **No second sign-in**: the Neon Auth session is still valid and the role lives in `profiles`; entering is a plain
  navigation.
- The waiting copy now says the page updates by itself. A removed account is a final state: same page as today, no
  polling.

### Out of scope

- Any notification outside the page (e-mail, push): a person who closed the tab simply signs in and lands on `/`, which
  already works.
- The approval endpoint, the dashboard pulse and `resolveAccess`: unchanged.
- Server changes of any kind: no endpoint, no migration.

### New dependency (AGENTS.md principle II)

None. `useIntervalFn`, `useDocumentVisibility` and `useOnline` (VueUse) are already used by the dashboard pulse.

## Capabilities

### New Capabilities

- `account-approval`: what a person whose account is not active sees on `/pendiente`, and how that page reacts when an
  admin activates or reactivates the account.

### Modified Capabilities

- None.

## Impact

- **UI**: new `app/composables/useAccountWatch.ts`; `app/pages/pendiente.vue`; two toast texts in
  `app/utils/messages.ts` (`messages.account`).
- **Tests**: `test/nuxt/pages-app.spec.ts`, `test/nuxt/composables.spec.ts`, `test/e2e/users.spec.ts`.
- **Docs**: `AGENTS.md` (Known gotchas).
- **Server load**: one `profiles` read every 5 s per open `/pendiente` tab; few accounts wait at the same time.
