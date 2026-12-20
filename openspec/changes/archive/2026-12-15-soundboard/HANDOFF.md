# Soundboard: handoff

Where the `soundboard` change stands and how to pick it up. Branch: `soundboard` (from `development`). The rules for this
change are in `proposal.md`, `design.md`, `specs/` and `tasks.md`, and the project rules are in `AGENTS.md` (it has a
«Soundboard» entry under Known gotchas).

## Progress: 25 of 27 tasks

| Group | State |
|-------|-------|
| 1. Data and shared rules | Done except **1.4**: development is migrated; production (`bun run db:migrate:prod`) is still for a person |
| 2. Server | Done |
| 3. Playback engine | Done |
| 4. Soundboard page | Done, including the browser verification (4.6) |
| 5. Packs and calendar link | Done, including the browser verification (5.3) |
| 6. E2E, budgets, docs | 6.1, 6.2, 6.3 done; **6.4** waits on one e2e test outside this change (see «Open items») |
| 7. Batch uploads | In progress (uncommitted on `soundboard-batch-uploads`) |
| 8. Long-audio player, mini-player, 2 h uploads | 8.1–8.6 done; 8.7 gates pass except a green full e2e run (infra flakiness, see `tasks.md`); 8.8 browser check on dev done (see `tasks.md`) |
| 9. Corrections after the frontend review | 9.1–9.12 and 9.14–9.20 done (2026-12-08; 9.18 = stale 401/403 ignored, 9.19 = `test:db` guard stops on an unreadable env file, 9.20 = a pending favorite belongs to the session, same account signing back in included); **9.13** waits on the e2e suite and the browser check with real data (see `tasks.md`) |

## Last verified results (2026-12-04)

- `bun run typecheck`: passes.
- `bun run build`: passes (also rebuilt by every e2e run).
- `bun run test:unit`: 85 files, 1670 tests, all pass.
- `bun run test:nuxt`: 101 files, 1377 tests, all pass.
- `bun run test:coverage`: 186 files, 3047 tests; statements 96.86 %, branches 92.65 %, functions 94.7 %, lines 97.8 % (gate 92 %).
- `openspec validate soundboard --strict`: valid.
- `bun run analyze`: howler is its own chunk (9.5 KB gzip), reached only by `import()` from the soundboard page chunk.
- `bun run test:e2e` (full): 283 of 287 passed. The 4 failures and what happened to each:
  - `responsive-theme.spec.ts` (2): expectations this change had to update (`/soundboard` in the route tour; «Soundboard»
    is now the last sidebar link). Updated; the tour then caught the 27 px volume slider, fixed. Green on rerun.
  - `mobile-navigation.spec.ts` (1): the sheet measured 345 px wide while still animating. Green on rerun, untouched.
  - `peticiones-historial.spec.ts` (1–2): see «Open items».
- `soundboard.spec.ts`, `routes-guard.spec.ts`: green. `performance.spec.ts`: see 6.2 in `tasks.md` (LCP of `/soundboard`
  passed in 2 of 4 local runs; the misses came with TTFB spikes against the remote test branch).

## Browser verification (dev data, 2026-12-04)

Done with `playwright-core` (agent-browser is not installed) against `bun run dev`, with the person's admin account.
Details are in `tasks.md` (4.6 and 5.3). Bugs found and fixed, each with a regression test:

- The favorite star was only coloured, never filled: `@nuxt/icon` renders in CSS (mask) mode, where `fill-current` does
  nothing, and lucide's `path` carries `fill="none"`. Now `mode="svg"` + `[&_path]:fill-current` (card and «Favoritos» chip).
- The volume slider was 27 px tall. Now `[--range-thumb-size:2.75rem]` (44 px) and, below `lg`, on its own full-width row.
- The four material tabs of the work-day form wrapped 3 + 1 at 360 px. Now a 2 × 2 grid on phones, one row from `sm`.
- The e2e favorite step could reload while the PUT was in flight: it now waits for the 204.
- The «Categoría: existentes» group name moved to `messages.ts` («Categorías existentes»); the e2e uses `exact: true`.

QA data left on dev (remove it when convenient): sounds «Aplausos QA», «Correcto QA», «Incorrecto QA» (folder «Soundboard»
in the drive root), the pack «Pack QA» and the work day «QA Soundboard» on 2026-12-13.

## Open items

1. **`peticiones-historial.spec.ts` (outside this change):** its first test opens an image's ⋯ menu right after jumping to
   `#historial`, while the history is still loading. A `floating` `ActionMenu` closes on any scroll event, and the jump or
   scroll anchoring fires one when the cards arrive, so the menu closes before the test picks «Guardar en colección». It
   failed in all three runs today. Nothing on this branch touches Peticiones or `ActionMenu`. Not fixed here.
2. **Migrations:** `0020_sounds_duration` (widens the CHECK `sounds_duration` to 2 h) is not applied to development yet:
   `bun run db:migrate` before the browser check of group 8. Production needs `0019` and `0020`: `bun run db:migrate:prod`
   before the deploy (both drop and recreate a CHECK, so a person runs them).
3. Tick 6.4 once the e2e suite is green, then archive the change and open the PR into `main`.

## Where the build differs from the design (review these)

- **Search category `pack`:** the design named it `collection`; `pack` (label «Pack») was used so the copy says «Pack».
- **Global search:** sounds show with no tag or with «Audio»; packs only with no tag. The Global hint reads «Archivos y
  carpetas de todo el drive, y los sonidos».
- **Search ignores accents:** page search uses `soundMatches` (the spec requires it); `matchesText` does not.
- **Pack counts:** `itemCount` is the length of `soundIds` (JSON from one statement), not a separate count subquery.
- **Pack limit:** the 100-sound limit counts every row in the pack, including sounds whose audio is in the trash (409 `pack_full`).
- **Adding sounds to a pack:** vanished sounds are skipped; a foreign-key failure at that moment answers 409 `sounds_gone`.
- **«Quitar del pack»:** one `DELETE` per selected sound; no bulk endpoint.
- **Upload file name:** the audio is saved in the drive as `<sound name>.<ext>`.
- **Refresh after load errors:** at most once every 5 s.
- **Global bar:** compact, in the header's top-right corner, with no visible title or subtitle; Pause and Resume are one
  button, and «Subir sonido» lives at its right end after a separator. The disabled button's reason is `sr-only`.
- **`search-panel.spec.ts`:** a `beforeAll` preloads `SearchPanel.vue` (the lazy chunk was too slow under the full suite).
