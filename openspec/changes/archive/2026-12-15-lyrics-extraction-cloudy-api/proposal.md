# Proposal

## Why

Canciones gets the lyrics of a pasted Letras.com link by running an Apify actor (`apify/rag-web-browser`): a paid
headless-browser crawl of about 20 s per new song, with its own credential, its own SDK and an HTML parser on our side.
`cloudy-api`, the service that already builds the lyrics presentations, now exposes `POST /api/lyrics/extract`, which
fetches the song page itself and returns the lyrics as stanzas. Using it removes a paid external service, a dependency
and two environment variables, and leaves Canciones depending on a single service.

## What Changes

- **Lyrics come from `cloudy-api`.** `server/utils/cloudy-api.ts` (the existing boundary) gains
  `extractLyrics(url)`, which calls `POST /api/lyrics/extract` and returns title, artist and stanzas. `POST
  /api/songs/fetch` and `POST /api/songs/:id/refresh` use it instead of the Apify crawl plus our HTML parser.
- **Unchanged for the person**: the link is still validated with `parseLetrasUrl` before anything is called, a song
  that is already stored opens without calling the service, a failed fetch or refresh writes nothing and keeps the
  stored lyrics, and the limits (300 lines, 500 000 characters of rebuilt HTML) still apply.
- **BREAKING (internal API):** the error code `quota` of `/api/songs/**` no longer exists (there is no per-song credit
  any more), `crawl_failed` is renamed `fetch_failed` and the `crawled` field of `POST /api/songs/fetch` is renamed
  `fetched`. The other codes stay: `not_configured`, `misconfigured`, `busy`, `no_lyrics`, `lyrics_too_long`, `waking`,
  `invalid`.
- **Copy names the right service.** Lyrics errors say «servicio de letras» (they said «rastreo», and `waking` /
  `invalid` named the presentations service); presentation errors keep «servicio de presentaciones».
- **A sleeping service is retryable.** `cloudy-api` runs on Railway and can be asleep or restarting: a network
  failure, a timeout or a gateway 5xx without an error code answers `waking`, as presentations already do.
- **Removed:** `server/utils/lyrics-crawler.ts`, `parseLetrasHtml` and its helpers, the Letras.com HTML fixtures, the
  e2e Apify stub, the `apify-client` package and the `NUXT_APIFY_API_KEY` / `NUXT_APIFY_BASE_URL` variables.

### Out of scope

- The database: `songs.lyrics` is already `string[][]`; there is no migration.
- The Canciones UI, presentations (`.pptx`, batches), history and collections.
- Retries, caching or forwarding `Retry-After` (the page already offers «try again» on `busy`).
- A feature flag or an Apify fallback: it is a hard cutover, protected by the release gate in the tasks.
- Any change in `cloudy-api` itself.

### Dependencies and services (AGENTS.md principle II)

No new package, service or environment variable. One dependency (`apify-client`) and one external service with its
credential (Apify) are **removed**; the lyrics call reuses `NUXT_CLOUDY_API_URL` / `NUXT_CLOUDY_API_KEY`.

## Capabilities

### New Capabilities

- `song-lyrics`: how Canciones obtains, refreshes and stores the lyrics of a Letras.com link, and how each failure
  reaches the person. Canciones predates the spec framework and has no main spec, so the requirements are carried as
  `ADDED`.

### Modified Capabilities

- None.

## Impact

- **Server**: `server/utils/cloudy-api.ts` (`extractLyrics`, `CLOUDY_API_TIMEOUTS.lyrics`, error table),
  `server/api/songs/fetch.post.ts`, `server/api/songs/[id]/refresh.post.ts`, `server/utils/songs.ts`
  (`readCrawledSong` removed), `server/utils/lyrics-parser.ts` (only `lyricsToHtml` and `countLines` remain),
  `server/utils/lyrics-crawler.ts` (deleted).
- **Shared / app**: `shared/constants/songs.ts`, `app/utils/messages.ts`, `app/composables/useSongs.ts` (the `quota`
  code and its copy).
- **Config**: `nuxt.config.ts`, `.env.example`, `package.json` / `bun.lock`. Each person drops the two `NUXT_APIFY_*`
  lines from their local `.env*` files and from the Vercel project settings.
- **Tests**: `cloudy-api.spec.ts`, `api-songs-fetch.spec.ts`, `lyrics-parser.spec.ts`, `songs-validation.spec.ts`,
  `architecture.spec.ts`, `pages-canciones.spec.ts`, the e2e `cloudy-api` stub and the five `songs-*.spec.ts`.
- **Docs**: `AGENTS.md`, `README.md`.
- **Operations**: `cloudy-api` must be deployed with the endpoint before this reaches production (release gate).
