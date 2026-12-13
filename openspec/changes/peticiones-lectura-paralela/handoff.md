# Handoff — `peticiones-lectura-paralela`

Start here when you pick this change up in a fresh session. Read `AGENTS.md` (project rules, Definition of done), then
`proposal.md`, `design.md`, `specs/prayer-request-review/spec.md` and `tasks.md` in this folder.

## Where it stands

Branch `peticiones-lectura-paralela` (from `development`). Implementation is done and committed:

- `PRAYER_TRANSCRIPT_CONCURRENCY = 4` in `shared/constants/prayers.ts`.
- `app/composables/usePrayerReview.ts`: `pump()` fills up to 4 reading slots, started in image order. A slot belongs to the
  HTTP call (module `inFlight` set, replaced on `open()` / `close()`), not to the card. Each read's `finally` frees its slot
  and calls `pump()` again.
- Tests: `test/unit/prayers-shared.spec.ts`, `test/unit/openrouter-stub.spec.ts` (`transcriptPeak`),
  `test/nuxt/usePrayerReview.spec.ts`, `test/nuxt/PrayerReviewDialog.spec.ts` (waiting-card cases use 5 photos),
  `test/e2e/peticiones.spec.ts` (US5: peak 2–4 in the main flow with a 1500 ms stub delay; new 6-photo case, peak exactly 4).
- `AGENTS.md` Peticiones gotcha updated.

Last results (2026-12-08): typecheck, `test:unit` (1705), `test:nuxt`, `test:coverage` (3204 tests; 96.88 / 92.69 / 94.94 /
97.85) and `openspec validate peticiones-lectura-paralela --strict` green; production build green inside the e2e setup.
Full `test:e2e`: 294 / 299, all 40 of `peticiones.spec.ts` green.

## Pending tasks (in this order)

### 1. Fix: «Reintentar» after a halt leaves the card stuck «En espera»

Existing bug, present before this change too. Steps to reproduce: photo A fails with a retryable code (e.g. `provider`),
then photo B fails with `quota_exceeded` / `not_configured`, so `halted` is set. Pressing **Reintentar** on A runs
`retry()` (`usePrayerReview.ts`), which sets A to `waiting` and calls `pump()`. `pump()` stops at `!halted.value`, so A
stays «En espera» forever.

Pick one fix (recommended first):
- **a.** In `halt()`, also mark every already-`failed` retryable card as non-retryable with the halting message, so
  **Reintentar** disappears for all of them while the service is down. That matches the banner («avisa a un
  administrador»). Optionally let «Volver a leer» stay the way to try again, since `reread()` already clears `halted`.
- **b.** Make `retry()` clear `halted` like `reread()` does, so a retry tries the provider again (and halts again if
  still out of credit).

Then:
- Add a scenario to `specs/prayer-request-review/spec.md` (e.g. under *Persistent provider error*: "a card that failed
  earlier for another reason offers no **Reintentar** while reading is stopped", or the variant for b) and a task line in
  `tasks.md`.
- Add a regression test in `test/nuxt/usePrayerReview.spec.ts` (AGENTS.md principle V: every bug fix ships one). Use
  `hold()` / `release()` with photo A failing `provider` and B failing `quota_exceeded`, then `retry(A)`, and assert the
  chosen behavior (never a card left in `waiting` with no read in flight). If the dialog changes (no **Reintentar**
  button), also assert it in `test/nuxt/PrayerReviewDialog.spec.ts`.
- Update the Peticiones gotcha in `AGENTS.md` if the behavior description changes.

### 2. Clean e2e run (closes tasks 3.3 and 4.2)

In the last full run, 5 tests failed outside this change:
- `guest-queue.spec.ts` (live notice over 5 s) and `mobile-navigation.spec.ts` (a «1» badge left behind by that failure)
  **passed on re-run**.
- `performance.spec.ts` **still failed** the LCP budget (2500 ms) on `/archivos/<carpeta>`, `/peticiones` and
  `/soundboard`. Server TTFB was 1.5–4 s against the test branch while the client-side part (DCL − TTFB ≈ 1.4–1.7 s)
  matched the passing pages, and `/peticiones` initial JS is 203 KB gzip (budget 250). It looks like host load, but this
  is not proven.

Do:
1. Stop the dev server and other heavy processes, so the machine is quiet. Leave about 5 minutes since the last
   login-heavy e2e run (Neon Auth lockout, see AGENTS.md).
2. `bun run test:e2e` (full). If only the performance checks fail, re-run `bun run test:e2e -- test/e2e/performance.spec.ts`
   and compare against `development` (same command on that branch) before blaming this change.
3. If something fails because of this change, fix it and re-run the affected spec.
4. Also run `bun run build` directly once.

Note: vitest sometimes fails to start with `EPERM ... rmdir node_modules/.cache/nuxt/.nuxt/cache/fonts` while
`bun run dev` is running. Just retry (or stop the dev server).

### 3. Browser verification (task 4.3) — optional

The owner skipped it on 2026-12-08 because there were no development credentials. If the owner provides an editor
account, verify on `.env.development` with OpenRouter reads mocked through `page.route`
(`POST /api/peticiones/transcripciones/*/lectura`, per-photo `fileId` in the body, a delay of a few seconds). Use 6 or more
approved requests and check at 360 px and ≥ 1280 px, dark and light:
- 4 cards read at once, and the 5th starts when one ends.
- Editing and verifying a finished card works while others are still reading.
- A failed read shows **Reintentar**.
- A quota error stops the photos not yet started.
- Closing the dialog stops reading.
- Keyboard focus works and the console has no errors.

Never make real OpenRouter calls (they are paid).

### 4. Close the change

- Run the Definition of done for each group and tick `tasks.md` (3.3, 4.2, plus the new fix task; 4.3 only if done,
  otherwise leave it marked skipped).
- `bunx openspec validate peticiones-lectura-paralela --strict`.
- Commit (Conventional Commits) and push the branch, then open a PR into `main` only with the owner's approval.

## Do not

- Touch `SOUNDBOARD-FRONTEND-REVIEW.md`: its deletion in the working tree is the owner's, not part of this change.
- Run destructive commands (see AGENTS.md); the e2e reset of its own test branch is the only exception.
- Change the server, the schema or the presets. This change is browser-only.
