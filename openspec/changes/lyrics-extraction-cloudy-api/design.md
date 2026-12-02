# Design

## Context

Canciones resolves a Letras.com link in two server endpoints (`POST /api/songs/fetch`, `POST /api/songs/:id/refresh`).
Until now both ran `crawlLetras` (Apify actor, the only importer of `apify-client`) and `readCrawledSong` (redirect
check + `parseLetrasHtml`). `cloudy-api` already serves the presentations through `server/utils/cloudy-api.ts`, the only
module that reads its URL and key. The service's handoff (`LYRICS_EXTRACT_FRONTEND_HANDOFF.md`) describes the new
endpoint, its response and its error envelope (`{ detail: { code, message } }`).

## Goals / Non-Goals

- **Goals**: one call through the existing boundary; same behaviour for the person; no Apify left in code, config,
  tests or docs; every service error mapped to an existing `SongErrorCode`.
- **Non-Goals**: schema changes, UI changes, retries, caching, a fallback path, changes in `cloudy-api`.

## Decisions

### D1. `extractLyrics` lives in the `cloudy-api` boundary

`extractLyrics(url): Promise<SongContent>` is added to `server/utils/cloudy-api.ts` and reuses its `request()` (key in
`X-API-Key`, never logged; logs carry call, status and code only: `[cloudy-api] lyrics → 502 (upstream_unavailable)`).
Timeout `CLOUDY_API_TIMEOUTS.lyrics = 30 000 ms`: the service gives up on Letras.com after 20 s, and the function's
`maxDuration` (120 s) already covers it. The endpoints only swap one expression; the SSRF guard (`parseLetrasUrl`) and
the «stored song opens without a call» path stay where they are.

*Alternative considered*: a separate `lyrics-service.ts`. Rejected: it would be a second reader of the same URL and key,
which `architecture.spec.ts` forbids on purpose.

### D2. The response is validated, not trusted

`stanzas` must be a non-empty `string[][]`; lines are trimmed and empty ones dropped. Anything else (or a 200 that is not
JSON) is contract drift: logged as `[cloudy-api] lyrics → shape` and answered as `misconfigured` (no retry offered,
because retrying a misaligned deployment does not help). `title` falls back to `titleFromUrl(url)`; title and artist are
cut to `SONG_TITLE_MAX` / `SONG_ARTIST_MAX`. `assertLyricsWithinLimits` still runs, because the service enforces the 300
lines but not the 500 000 characters of the HTML we later rebuild for the presentation. `lyrics` (plain text) and
`source_url` are ignored: the service already rejects a redirect to another song (`song_not_found`).

### D3. Error table (by `detail.code`, never by message)

| Service answer | `SongErrorCode` |
|---|---|
| 401 `unauthorized`; 403 without a known code | `misconfigured` |
| 404 without a known code (FastAPI's own 404: the deployed service has no such route yet) | `misconfigured` |
| 404 `song_not_found`, 422 `lyrics_not_found` | `no_lyrics` |
| 422 `lyrics_too_long` | `lyrics_too_long` |
| 422 `invalid_url` / `unsupported_provider`, 403 `disallowed_destination`, 413 `request_too_large`, 422 with `detail` as a list | `invalid` |
| 503 `upstream_rate_limited`; 429 without a code | `busy` |
| 502 `upstream_access_denied` / `upstream_unavailable` / `upstream_invalid_response`, 504 `upstream_timeout`, 500 `extraction_failed`, any other coded 5xx | `fetch_failed` |
| Network failure, client timeout, 5xx without a code (Railway asleep or restarting) | `waking` |
| No URL or key configured | `not_configured` |

The handoff's suggested mapping is taken as is. Two rows are ours: transport failures answer `waking` (the service can
be asleep, exactly like presentations) instead of `fetch_failed`, and a code-less 404 answers `misconfigured` so that
deploying the app before the service does not tell people «no lyrics in that link».

The `quota` code is removed everywhere (type, list, status table, copy, client). `not_configured` is kept: it now means
the `cloudy-api` URL or key is missing.

### D3b. Names and copy follow the new flow

Nothing is crawled any more, so `crawl_failed` → `fetch_failed`, `SongFetchResult.crawled` → `fetched`,
`saveCrawledSong` → `saveFetchedSong` and `messages.songs.fetch.crawlFailed` → `fetchFailed`. Client and server ship in
one deployment and nothing is stored under those names, so there is no shim and no migration.

Lyrics and presentations share the codes `not_configured`, `misconfigured`, `waking` and `invalid` but not the service
they name. `SONG_ERROR_MESSAGES` (lyrics) says «servicio de letras»; `SONG_SERVICE_MESSAGES` (presentations) has its own
literals. The browser shows the text of the *code* on a 5xx (`serverMessage` ignores the server text there), so the
split also needs a client side: `songErrorMessage` takes the table to use, and the two presentation composables pass
`SONG_PRESENTATION_ERROR_MESSAGES`. Without it a sleeping service during a presentation would be reported as the lyrics
service.

### D4. What is deleted

`lyrics-crawler.ts`, `readCrawledSong`, `parseLetrasHtml` with its private helpers and entity decoder, the two
Letras.com HTML fixtures and the Apify e2e stub. `lyrics-parser.ts` keeps `lyricsToHtml` and `countLines`, still used to
build presentations. `architecture.spec.ts` now asserts that nothing imports `apify-client`, nothing reads Apify
config, the package is not installed, and only the boundary calls `/api/lyrics/*`.

### D5. E2E

The `cloudy-api` stub serves `POST /api/lyrics/extract` (key checked, scenario chosen by the last path segment of the
link) and records each requested link in `cloudyStubCalls().lyricsExtracts`. The real song is served from
`test/e2e/setup/letras-song.json`, the stanzas the old parser produced from the real page fixture. Scenarios
(`LYRICS_SCENARIOS`): `real`, `sin-letra` → 422 `lyrics_not_found`, `muy-larga` → 422 `lyrics_too_long`, `redirige` →
404 `song_not_found`, `fallo-del-run` → 502 `upstream_unavailable`, `ocupado` → 503 `upstream_rate_limited` (replaces
`sin-credito`), `con-tildes` (accented title).

### D6. Route JS budget (250 KB)

No route changes: the client loses one error code and one message string. Nothing is added to any chunk.

## Risks / Trade-offs

- **Selectors never verified against the live site.** The service was tested offline with our old fixtures. If
  Letras.com changed its markup, every real song answers `lyrics_not_found`. → Release gate: the service is deployed and
  one real song is fetched through it before this change reaches production.
- **Hard cutover, no fallback.** If the service is down, new songs cannot be fetched (stored ones still open and
  presentations already depended on the same service). Accepted: one dependency instead of two.
- **A cold service adds latency to the first fetch.** A sleeping Railway instance can exceed the 30 s timeout once; the
  person sees `waking` and retries.
- **Error-code names are the service's.** The handoff says they may still be renamed. An unknown coded 5xx falls back to
  `fetch_failed` and an unknown 4xx to `invalid` / `misconfigured`, so a rename degrades the message, not the flow.

## Rollback

Revert the change's commits: Apify code, the `apify-client` dependency and the two variables come back together. No data
migration is involved in either direction.
