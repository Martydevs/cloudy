# Design

## Context

- `GET /api/me` answers 200 for a pending, disabled or removed account (`requireSession`) and costs one read of
  `profiles`.
- `useMe()` keeps the profile in `useState('me')`; `refreshMe()` sets it to `null` on **any** failure.
- `plugins/api-errors.ts` (`useApi()`) already turns a 401 into a navigation to `/login`.
- `usePulsePolling` is the house pattern for polling: `useIntervalFn` + `useDocumentVisibility` + `useOnline`.
- The `auth` layout already mounts `AppToast`.

## Goals / Non-Goals

- **Goal**: the person waiting on `/pendiente` learns within seconds that the account is active and enters without
  signing in again.
- **Non-goals**: notifying people who closed the page; redirecting automatically; any server change.

## Decisions

### D1. Poll `/api/me` from a composable used only by `/pendiente`

`useAccountWatch()` starts in `onMounted` (client only) and polls only while the profile is `pending` or `disabled`;
`removed` is final and never polls. It returns `approved` and `reactivated` (the account was `disabled` when the poll
that found it active started). When the account turns active it stops for good.

*Alternative considered*: a dedicated light endpoint (`/api/me/status`). Rejected: `/api/me` is already one indexed
read, and a second endpoint would need its own guard and tests for no gain (YAGNI).

*Alternative considered*: reuse the dashboard pulse. Rejected: it requires an active editor (403 otherwise), which is
exactly what sends people to `/pendiente`.

### D2. Write `me` only on success

The poll calls `useApi()('/api/me', { retry: 0 })` and assigns `useMe().me` itself instead of calling `refreshMe()`: a
network blip must not blank the profile (the page shows the e-mail). A failed poll changes nothing and the next one
retries. A response that arrives after the person signed out (`me` cleared) or left the page is dropped, so it cannot
bring a closed session back into state.

### D3. 5 s visible, 30 s hidden, nothing offline

The dashboard pulse stops while the tab is hidden. Here the tab title is the signal for someone who switched apps, so
the watch keeps going at 30 s (`ACCOUNT_WATCH_HIDDEN_MS`) and polls at once when the tab becomes visible or the
connection returns. The interval is a computed passed to `useIntervalFn`, which restarts itself when it changes. There
is no poll on mount: the profile was read a moment ago by the SSR or the sign-in.

### D4. A state change on the page, not a redirect

The person may be reading or about to sign out; moving them without warning is worse than one click. The page swaps
icon, title and text inside one `aria-live="polite"` container that exists from the SSR (so the change is announced;
the container has no `role="status"`, which keeps the `h1` a heading), shows «Entrar a Cloudy» (`navigateTo('/')`) above
«Cerrar sesión», moves focus to it after `nextTick` unless a sign-out is in progress, shows a success toast and changes
the document title. Nothing animates, so reduced motion needs no special case.

After approval `me` holds the active profile, so the navigation to `/` passes `auth.global` with no extra request. If
the account is disabled again before the click, the dashboard's first 403 brings the person back (existing behaviour).

### D5. JS budget

`/pendiente` gains one small composable and VueUse functions that are already in the shared chunk; no new package and
no lazy component is needed. The 250 KB per-route budget is not affected.

## Risks

- A person with many tabs open on `/pendiente` multiplies the reads; each is one primary-key lookup. Accepted.
- The toast region and the page's live region both announce the approval to a screen reader (two short sentences).
  Accepted: the toast is the project's convention for a completed action and the live region carries the lasting state.
