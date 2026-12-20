# Tasks

Every group ends with the AGENTS.md "Definition of done": `bun run typecheck`, the tests that cover the group, and for UI
groups the browser verification (360 px and 1280 px or wider, dark and light themes, states, keyboard focus, console
errors) on `.env.development` data, with OpenRouter calls mocked through `page.route`. No migration, no preset or
environment change and no destructive step exists in this change; nothing is for a person to run.

## 1. Constant

- [x] 1.1 Add `PRAYER_TRANSCRIPT_CONCURRENCY = 4` to `shared/constants/prayers.ts` with a doc comment; unit test in `test/unit/prayers-shared.spec.ts` (value, positive integer, ≤ `PRAYER_MAX_SELECTION`).
- [x] 1.2 Definition of done for the group.

## 2. Parallel reads in `usePrayerReview`

- [x] 2.1 Slot-filling `pump()` with a per-opening `inFlight` set; each read's `finally` frees its slot and pumps again; `retry`, `reread`, `writeByHand`, `halt`, `reload` and `close` as in design D2–D3; header comment updated.
- [x] 2.2 Rewrite the nuxt tests that assumed sequential reads (`usePrayerReview.spec.ts` and the waiting-card cases of `PrayerReviewDialog.spec.ts`, which now use 5 photos) and add: the first 4 of 6 start in image order and the 5th starts when one ends (peak ≤ 4); out-of-order completion; stored ids take no slot; a failure or a timeout frees its slot; `quota_exceeded` / `not_configured` with 6 photos (5th and 6th never called, in-flight successes kept); `writeByHand` keeps the slot; `close()` aborts all; `reload()` does not start a second call for an id in flight.
- [x] 2.3 Definition of done for the group.

## 3. E2E

- [x] 3.1 The OpenRouter stub records the peak of simultaneous reads (`transcriptPeak`, reset by `resetStub()`); covered in `test/unit/openrouter-stub.spec.ts`.
- [x] 3.2 `test/e2e/peticiones.spec.ts` (US5): the main flow asserts one read per photo (any order, only photo + instruction) and a peak between 2 and 4 (stub delay 1500 ms: with 400 ms the server's per-read preparation, cold at the start of a run, spaced the calls apart and the peak was 1), and takes each card's expected text from the stub; the no-credit case allows every started read; a new case with 6 requests asserts a peak of 4 and all 6 «sin verificar».
- [ ] 3.3 Definition of done for the group, including `bun run test:e2e` and `bun run test:coverage`; `test/e2e/performance.spec.ts` unchanged.
  Status: typecheck, unit (1705), nuxt and coverage (3204 tests; 96.88 / 92.69 / 94.94 / 97.85) green. Full e2e: 294 of 299, with all
  40 of `peticiones.spec.ts` passing. The 5 failures are outside this change: `guest-queue` (live notice over 5 s) and `mobile-navigation`
  (a «1» badge left by that failure) passed on re-run; `performance.spec.ts` still misses LCP on `/archivos/<carpeta>`, `/peticiones` and
  `/soundboard` with server TTFB of 1.5–4 s against the test branch, while the client-side part matches the passing pages and `/peticiones`
  initial JS is 203 KB gzip (budget 250). This needs a clean e2e run on a quiet machine before merging.

## 4. Docs and closing

- [x] 4.1 Update the Peticiones gotcha in `AGENTS.md`.
- [ ] 4.2 `openspec validate peticiones-lectura-paralela --strict`; full `bun run typecheck`, `bun run build`, `test:unit`, `test:nuxt`, `test:e2e`, `test:coverage`.
  Status: strict validation, typecheck, the production build (`nuxi build` inside the e2e setup), unit, nuxt and coverage green; e2e as in 3.3.
- [ ] 4.3 **Skipped by the owner's decision** (no development credentials; the UI did not change, only how many cards read at once). Browser verification (OpenRouter reads mocked with `page.route`, ≥ 6 photos with delayed answers): 4 cards read at once, the 5th starts when one ends, a finished card is edited and verified while others read, a failed card shows **Reintentar**, a quota error stops the unstarted ones, closing stops reads; 360 px and ≥ 1280 px, dark and light, keyboard focus, console errors.
