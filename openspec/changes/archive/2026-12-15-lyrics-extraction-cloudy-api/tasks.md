# Tasks

## 1. Boundary and endpoints

- [x] 1.1 `extractLyrics(url)` in `server/utils/cloudy-api.ts`: `POST /api/lyrics/extract`, `CLOUDY_API_TIMEOUTS.lyrics`
      (30 s), response validation (`stanzas`), title fallback and truncation, `assertLyricsWithinLimits`, error table by
      `detail.code` (design D3).
- [x] 1.2 `server/api/songs/fetch.post.ts` and `server/api/songs/[id]/refresh.post.ts` call `extractLyrics`.
- [x] 1.3 Verification: `bun run typecheck`, `bun run test:unit`.

## 2. Removals

- [x] 2.1 Delete `server/utils/lyrics-crawler.ts`; remove `readCrawledSong` (`songs.ts`) and `parseLetrasHtml` with its
      helpers (`lyrics-parser.ts` keeps `lyricsToHtml` and `countLines`).
- [x] 2.2 Remove the `quota` error code: `shared/constants/songs.ts`, `server/utils/songs.ts`, `app/utils/messages.ts`,
      `app/composables/useSongs.ts`. Reword the Apify comments.
- [x] 2.3 Remove `apify-client` (`bun remove`), `apifyApiKey` / `apifyBaseUrl` from `nuxt.config.ts` and `NUXT_APIFY_*`
      from `.env.example`.
- [ ] 2.4 **For a person**: delete the `NUXT_APIFY_API_KEY` and `NUXT_APIFY_BASE_URL` lines from the local `.env`,
      `.env.development` and `.env.test`, and from the Vercel project settings of every environment. The Apify token can
      then be revoked in Apify.
- [x] 2.5 Verification: `bun run typecheck`, `bun run test:unit`.

## 3. Tests

- [x] 3.1 Unit: `extractLyrics` suite in `cloudy-api.spec.ts` (request, mapping, fallbacks, truncation, every row of the
      error table, network / timeout, not configured, contract drift, limits, no key in errors or logs).
- [x] 3.2 Unit: `api-songs-fetch.spec.ts` and `helpers/nitro.ts` override `extractLyrics`; `lyrics-parser.spec.ts` keeps
      `lyricsToHtml` / `countLines`; `lyrics-crawler.spec.ts` and the Letras.com HTML fixtures deleted;
      `songs-validation.spec.ts` without `quota`.
- [x] 3.3 `architecture.spec.ts`: nothing imports `apify-client` or reads Apify config, the package is not installed,
      only the boundary calls `/api/lyrics/*`.
- [x] 3.4 Component: `pages-canciones.spec.ts` uses `busy` instead of `quota`.
- [x] 3.5 E2E: `POST /api/lyrics/extract` in `cloudy-api-stub.ts` with `lyricsExtracts`; `apify-stub.ts`, its fixtures
      helpers and `NUXT_APIFY_*` removed from `global-setup.ts`; `LYRICS_SCENARIOS` (`ocupado` replaces `sin-credito`);
      the five `songs-*.spec.ts` migrated.
- [x] 3.6 Verification: `bun run typecheck`, `bun run test:unit`, `bun run test:nuxt`, `bun run test:e2e`,
      `bun run test:coverage`. Results (2026-12-02): typecheck clean; unit 82 files / 1536 tests; nuxt 88 files / 1213
      tests; coverage 97.56 % statements, 93.65 % branches, 95.12 % functions, 98.32 % lines; e2e 236 of 239 in the full
      run, the five `songs-*.spec.ts` (32 tests) all green. The 3 failures were LCP timings in `performance.spec.ts`
      (`/archivos/<carpeta>`, `/peticiones`, one more page; TTFB above 1.1 s against the test branch); the file passed
      10 of 10 when run again on its own.

## 4. Docs

- [x] 4.1 `AGENTS.md`: stack and layout, the «only through» list, the variable list, the Canciones gotcha.
- [x] 4.2 `README.md`: variables, deploy notes, no per-song cost.
- [x] 4.3 `openspec validate lyrics-extraction-cloudy-api --strict`.
- [x] 4.4 Follow-up (2026-12-02): retire the crawl wording. `crawl_failed` → `fetch_failed`, `crawled` → `fetched`,
      `saveCrawledSong` → `saveFetchedSong`, `crawlFailed` → `fetchFailed`; comments and test titles no longer say
      «rastreo». Message split: lyrics errors say «servicio de letras» (`waking` and `invalid` named the presentations
      service), presentation errors keep «servicio de presentaciones» through `SONG_SERVICE_MESSAGES` on the server and
      `SONG_PRESENTATION_ERROR_MESSAGES` on the client. `architecture.spec.ts` rejects `crawl` in `app/`, `server/` and
      `shared/`. Verification: typecheck, unit, nuxt, the five `songs-*` e2e specs and coverage (97.56 / 93.65 / 95.12 /
      98.32 %). Browser, dev account, 360 px and 1280 px, both themes: a new song shows «Letra obtenida» and a stored one
      does not; with the service address pointed at a closed port, fetching and refreshing say «El servicio de letras
      está despertando…» (stored lyrics unchanged) and «Generar presentación» says «El servicio de presentaciones está
      despertando…» with «Reintentar»; no horizontal scroll, no console errors.

## 5. Browser verification (always last)

- [x] 5.1 Done 2026-12-02 in a headed Chrome with a dev account, against the service on Railway: a new real link was
      stored and opened (title, artist, 54 lines), the stored link answered `crawled: false`, «Volver a obtener la
      letra» confirmed and showed «Letra actualizada», a wrong slug showed «No encontramos una letra en ese enlace.»
      with the link kept and the button enabled; no horizontal scroll, 45 px buttons, visible focus and no console
      errors at 360 px and 1280 px in both themes. Not exercised in the browser (the tool cannot mock a status code):
      the busy and waking messages, a failed refresh, and the loading / empty states of the lists; busy is covered by
      the e2e and component tests. `bun run dev` with `.env.development`, at 360 px and 1280 px or wider, dark and light themes: paste a new link
      (stored, «Letra obtenida»), paste a stored link (opens without a call), «Volver a obtener la letra» (confirmation;
      a failure keeps the stored lyrics), the no-lyrics / busy / waking messages beside the field with the button
      enabled again, keyboard focus, clean console. No destructive steps.

## 6. Release gate (before merging to `main` / deploying to production)

- [x] 6.1 **For a person**: deploy `cloudy-api` with `POST /api/lyrics/extract` to Railway. Done by the backend side
      (2026-12-02); checked from here with the development credentials: a real song answers 200 with 13 stanzas / 54
      lines (the same the old parser produced), a wrong slug answers 404 `song_not_found`, an artist link 422
      `invalid_url`.
- [x] 6.2 Done with 5.1 (one real song, `musiko/de-buenas-part-josh-gamez`). **For a person**: with `.env.development` pointing at the deployed service, fetch one real Letras.com song
      from `/canciones` and check title, artist and stanzas. The service's selectors were never verified against the
      live site: if real songs answer «No encontramos una letra en ese enlace.», stop and fix the service first.
- [ ] 6.3 **For a person**: confirm the error-code names of the handoff with the `cloudy-api` side (or request a rename
      and update the table in `server/utils/cloudy-api.ts`).
- [ ] 6.4 Merge gates of AGENTS.md: typecheck + build, unit / nuxt / e2e green with coverage, manual check at 360 px and
      1280 px or wider in both themes, no budget regression, code review.
