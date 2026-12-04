# Soundboard: handoff

Where the `soundboard` change stands and how to pick it up. Branch: `soundboard` (from `development`). Everything built so far
is committed in one `feat(soundboard)` commit, including this file. The next commits add the verification results. The rules for this change are in `proposal.md`, `design.md`, `specs/` and `tasks.md`, and the project rules are in
`AGENTS.md` (it now has a «Soundboard» entry under Known gotchas).

## Progress: 22 of 27 tasks

| Group | State |
|-------|-------|
| 1. Data and shared rules | Done except **1.4**, which a person runs (see «Blocked on a person») |
| 2. Server | Done: utils, 12 endpoints, calendar material, architecture rules |
| 3. Playback engine | Done: `howler` 2.2.4 + `@types/howler`, `sound-engine.ts`, `useSoundPlayer` |
| 4. Soundboard page | 4.1–4.5 done; **4.6** (browser verification) pending |
| 5. Packs and calendar link | 5.1–5.2 done; **5.3** (browser verification) pending |
| 6. E2E, budgets, docs | 6.3 (AGENTS.md) done; **6.1** written but not run; **6.2** written but not run; **6.4** pending |

## Last verified results

- `bun run typecheck`: passes.
- `bun run test:unit`: 85 files, 1670 tests, all pass.
- `bun run test:nuxt`: 101 files, 1376 tests, all pass (run after the `search-panel.spec.ts` prewarm described below).
- `bun run build`: passed after group 3. Not re-run after groups 4–6.
- **Not run yet:** `bun run test:e2e`, `bun run test:coverage`, `bun run analyze`, `openspec validate soundboard --strict`, and
  any browser verification.

## Blocked on a person

1. **Migrate the development database:** `bun run db:migrate`. Migration `drizzle/0019_soundboard.sql` drops and recreates the
   `work_day_materials_one_ref` CHECK. That is a constraint drop, so the project rule says agents never run it. Browser
   verification (4.6 and 5.3) needs this migration first.
2. **Production:** `bun run db:migrate:prod` before the deploy.
3. **E2E:** `bun run test:e2e` migrates the test branch by itself. Leave about 5 minutes between e2e runs that log in a lot
   (Neon Auth lockout).

## What was built (file map)

- **DB:** `server/db/schema.ts`
  - New tables: `sounds`, `sound_favorites`, `sound_collections`, `sound_collection_items`.
  - New columns: `folders.system_key` (with a partial unique index) and `work_day_materials.sound_collection_id`.
  - `work_day_materials` CHECK now covers 4 columns.
  - Migration: `drizzle/0019_soundboard.sql`.
- **Shared code:**
  - `shared/constants/soundboard.ts` holds the limits and the Spanish messages.
  - `shared/validation/soundboard.ts` holds the validators plus these helpers: `normalizeCategory`, `categoryKey`,
    `resolveCategory`, `soundMatches`, `categoryTone`, `waveformBars`, `formatSoundTime`, `soundFileProblem`.
  - Permission: `sounds.moderate` (admin only).
  - Types: `Sound`, `SoundPack`, `SoundTrashResult`, `SoundboardFolder`.
  - Calendar: new material type `sound_collection`, and `soundCollectionIds` in the work-day input.
- **Server:**
  - `server/utils/sounds.ts`: folder, list, register, trash, favorites.
  - `server/utils/sound-collections.ts`: packs.
  - `server/utils/work-day-materials.ts`: now reads 4 material types; the day detail batch has 10 reads.
  - 12 endpoints under `server/api/soundboard/`.
  - `uploads/[fileId]/complete.post.ts` accepts `source: 'soundboard'`.
- **App:**
  - Page: `app/pages/soundboard.vue`.
  - Components in `app/components/soundboard/`: `SoundCard`, `SoundGrid`, `SoundGlobalBar`, `SoundCategoryChips`,
    `SoundPackRow`, `SoundSelectionBar`, and the lazy `SoundUploadDialog` and `SoundPackDialog`.
  - Composables: `useSounds` (with `filterSounds` and `groupSounds`), `useSoundPacks`, `useSoundPlayer`.
  - Utils: `sound-engine.ts` (the only file that imports `howler`) and `audio-duration.ts`.
  - Wiring: nav item «Soundboard», a `soundboard` search area, and Global search now also lists sounds and packs.
  - Calendar UI: the form has a «Sonidos» tab, and the day detail lists packs with «Abrir en el soundboard».
- **Tests:**
  - Unit: `validation-soundboard`, `api-soundboard`, plus updates to `api-calendario`, `api-files`, `architecture`,
    `endpoint-guards`, `permissions`, `search` and `validation-calendar`.
  - Component (`test/nuxt/`): `useSoundPlayer`, `SoundCard`, `SoundGlobalBar`, `SoundCategoryChips`, `SoundUploadDialog`,
    `SoundPackDialog`, `pages-soundboard`, plus updates to `form-schemas`, `WorkDayForm`, `WorkDayDetailDialog`,
    `search-panel` and `AppMobileMenu`. Shared fixtures: `soundboard-fixtures.ts`. `helpers/api.ts` now accepts `PUT`.
  - E2E: `test/e2e/soundboard.spec.ts`, a new `/soundboard` case in `performance.spec.ts`, and `/soundboard` added to
    `routes-guard.spec.ts`.

## Where the build differs from the design (review these)

- **Search category `pack`:** the design named the packs search category `collection`. A new `pack` category (label «Pack»)
  was used instead so the copy says «Pack».
- **Global search:** sounds and packs also show in «Global» (the `drive` area), because the spec requires it.
  - Sounds show when no tag is chosen or when the «Audio» tag is chosen.
  - Packs show only when no tag is chosen.
  - The Global hint now reads «Archivos y carpetas de todo el drive, y los sonidos».
- **Search ignores accents:** page search uses `soundMatches`, which ignores accents (the spec requires it). `matchesText`
  does not, so it was not used here.
- **Pack counts:** `itemCount` is the length of `soundIds`, which come back as JSON from a single statement, instead of a
  separate count subquery.
- **Pack limit:** the 100-sound limit counts every row in the pack, including sounds whose audio is in the trash. Going over
  it returns 409 `pack_full`.
- **Adding sounds to a pack:** sounds that no longer exist are skipped silently. If the database refuses the write because a
  sound was purged at that moment (foreign-key error), the server answers 409 `sounds_gone`.
- **«Quitar del pack»:** this selection action sends one `DELETE` per selected sound. There is no bulk endpoint.
- **Upload file name:** the audio is saved in the drive as `<sound name>.<ext>`, not under the original file name.
- **Refresh after load errors:** when audio fails to load, the page re-fetches the sound list at most once every 5 s.
- **`search-panel.spec.ts` change:** a `beforeAll` now loads `SearchPanel.vue` ahead of time. Without it, the first two
  tests failed only when the whole component suite ran (the lazy chunk did not load within 340 ms); they passed when the
  file ran alone. The assertions did not change.

## Next steps

1. A person runs `bun run db:migrate`. The person said they would run it right after the first commit; check whether it was
   applied before the browser checks (for example, `/soundboard` loads with no 500 from `GET /api/soundboard/sonidos`).
2. **4.6 and 5.3:** start `bun run dev` and check in a browser, using the `agent-browser` skill, at 360 px and ≥ 1280 px, in
   dark and light themes:
   - Upload a real audio file. This proves howler can load the audio across origins after the 302 redirect. If it cannot,
     use the fallback in design.md under Risks.
   - Play, pause and overlap sounds; use the global controls; star favorites; search; delete a sound and restore it from
     Papelera.
   - Create a pack and attach it to a work day; at 360 px check that the four tabs in the work-day form fit.
   - Check keyboard focus and the browser console.
3. **6.1 and 6.2:** run `bun run test:e2e`. Then run `bun run analyze` and confirm howler is in its own lazy chunk.
4. **6.4:** run `bun run build`, `bun run test:coverage` (project gate is 92 %) and `openspec validate soundboard --strict`.
5. Tick 4.6, 5.3, 6.1, 6.2 and 6.4 in `tasks.md` (1.4 too, once both migrations ran), update this file and commit on the
   `soundboard` branch with Conventional Commits. Then archive the change and open the PR into `main`.

## Unrelated folder

`openspec/changes/add-cloudy-ai-workspace/` appeared while this work was in progress. It belongs to another change and was
left out of the soundboard commit; it is still an untracked folder in the working tree.
