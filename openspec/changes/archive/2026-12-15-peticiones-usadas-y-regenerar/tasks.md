# Tasks

## 1. Data and server

- [x] 1.1 `server/db/schema.ts`: table `prayer_request_usage`; `bun run db:generate` → `drizzle/0017_prayer_request_usage.sql`
      plus the insert-only backfill.
- [x] 1.2 `savePrayerImage`: image + usage in one `db.batch`; `listPrayerRequests`: `NOT EXISTS` on usage;
      `loadGenerationRequests`.
- [x] 1.3 `getPrayerGeneration`: `requests` per group; `PrayerGenerationGroup.requests`.
- [x] 1.4 `prayerImageInput.replaceImageId` (requires `generationId`); `assertReplaceablePrayerImage` and
      `removeReplacedPrayerImage` in `prayer-gallery.ts`; `POST /api/peticiones/imagenes` uses them.
- [x] 1.5 Unit tests (`api-peticiones.spec.ts`, `prayer-generations.spec.ts`, `api-peticiones-generaciones.spec.ts`,
      `prayer-requests.spec.ts`, `validation-prayers.spec.ts`, `architecture.spec.ts`).
- [x] 1.6 Verification: `bun run typecheck`, `bun run test:unit` (1557 of 1557).
- [ ] 1.7 **For a person**: `bun run db:migrate` (development), `bun run db:migrate:test`, `bun run db:migrate:prod`.

## 2. App

- [x] 2.1 `usePrayerImages`: `replaceImageId` in the item and body; remove the replaced image from `added`; refresh
      collections and history; mark the image's requests as used in `PRAYER_REQUESTS_USED_KEY`.
- [x] 2.2 `usePrayerGeneration`: newest image wins, `replacing`, `requests`, `regenerate(slide)`.
- [x] 2.3 `PrayerReviewDialog`: `submitLabel`, `removable`.
- [x] 2.4 `PrayerGenerationSlide`: overlay for `replacing` (queued/running, failed, canceled).
- [x] 2.5 Generation page: «Generar de nuevo» (visibility, disabled reasons), review dialog, confirm, enqueue, toast.
- [x] 2.6 `/peticiones`: hide requests used by images saved in this session.
- [x] 2.7 Messages in `app/utils/messages.ts`.
- [x] 2.8 Component tests (`usePrayerImages`, `usePrayerGeneration`, `PrayerGenerationSlide`, `PrayerReviewDialog`,
      `pages-peticiones`, `pages-peticiones-generacion`).
- [x] 2.9 Verification: `bun run typecheck`, `bun run test:nuxt` (1238 of 1238), `bun run test:coverage` (statements
      97.5 %, branches 93.65 %).

## 3. End to end

- [x] 3.1 `test/e2e/peticiones.spec.ts` (US7): used requests leave the row (also after a reload); «Generar de nuevo»
      replaces the image (same generation, old row and collection item gone, history, no photos to the stub); a failed
      regeneration keeps the old image; another editor's image has no button and the API answers 403 without a provider
      call. `prayer_request_usage` added to the e2e truncate list.
- [ ] 3.2 Verification: full `bun run test:e2e`. **Not run, at the person's request** (written only). Migration `0017` is
      already applied on the test branch (an interrupted run got as far as the global setup's migrate step).

## 4. Browser verification

- [ ] 4.1 With `.env.development` (generation and reads mocked with `page.route`): `/peticiones` and a generation page at
      360 px and ≥ 1280 px, dark and light: button, disabled reason, review dialog, confirm, overlay, focus, console.
      **Not run yet** (needs migration `0017` on the development branch).

## 5. Docs

- [x] 5.1 `AGENTS.md` (Peticiones): usage table, list filter, replace flow.
- [x] 5.2 `openspec validate peticiones-usadas-y-regenerar --strict`.
