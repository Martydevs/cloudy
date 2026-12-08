# Design

## Context

`usePrayerReview` (behind `LazyPrayerReviewDialog`) loads the stored transcripts of the whole selection in one `GET` and then
reads every photo without a stored transcript through `POST /api/peticiones/transcripciones/:fileId/lectura`. Today `pump()`
is a single `while` loop that awaits each read in turn. The server (`readPrayerTranscript`) reuses a stored row unless
`force`, inserts with `ON CONFLICT`, has no Cloudy rate limit and aborts the model call when the client disconnects, so calls
for different photos can safely overlap.

## Goals / Non-Goals

**Goals**: shorten the wait before every card is reviewable; keep every current failure, halting, closing and privacy rule.

**Non-Goals**: server changes, batching photos into one call, reprioritising the active card, adaptive concurrency,
automatic back-off, changes to image generation.

## Decisions

### D1. A fixed constant of 4

`PRAYER_TRANSCRIPT_CONCURRENCY = 4` in `shared/constants/prayers.ts`, next to `PRAYER_TRANSCRIPT_TIMEOUT_MS` (precedent:
`PRAYER_IMAGE_CONCURRENCY`). It is tunable: lower it if OpenRouter answers `429`s or credit bursts matter, raise it if not.
The worst case for 40 photos drops from about 40 × t to about 10 × t. No user setting.

*Alternatives*: all at once (40 parallel calls invite `429`s and burn credit when the dialog is closed early); adaptive
concurrency (YAGNI).

### D2. Slot-filling queue keyed by request

Modelled on `usePrayerImages`, but slots belong to **HTTP requests**, not to card statuses:

- Every opening of the dialog owns an `inFlight: Set<string>` of file ids whose read call has not ended. A new opening or
  closing the dialog replaces it, so a late read from a closed opening never takes a slot of the next one.
- `pump()` is synchronous, idempotent and re-entrant: while the opening is live, not aborted and not halted, and
  `inFlight.size < PRAYER_TRANSCRIPT_CONCURRENCY`, it takes the first `waiting` entry **in image order that is not in
  `inFlight`**, adds it and starts `read()` without awaiting. Each read's `finally` removes its id and calls `pump()`
  again. The old single-loop `pumping` guard goes away.
- **Escribir a mano** on a `reading` card changes the card, but its slot stays taken until the request ends, aborts or
  times out, so real concurrency never exceeds 4.
- Start order is image order; completion order is arbitrary; each card updates independently. Photos with a stored
  transcript are never queued, take no slot and cost no call.

### D3. Failures with overlapping reads

- One failure never stops the others. **Reintentar** and **Volver a leer** set the card to `waiting` and call `pump()`.
- `quota_exceeded` / `not_configured`: `halt()` still turns every `waiting` card into a non-retryable failure (or brings a
  «Volver a leer» card back). Reads already in flight (at most 3 others) finish on their own: successes are kept, failures
  with the same code call `halt()` again, which is idempotent.
- The 60 s per-read timeout and the forwarding of the opening's `AbortController` stay per read. Closing the dialog aborts
  every read in flight and starts none; the slot is released in `finally` either way.
- `reload()` while reads run: an id still in `inFlight` is not started twice. When its old call ends the card is `waiting`
  again, `pump()` reads it again and the server returns the stored row without calling the model.
- A `429` from the provider stays a per-card failure with **Reintentar**; no automatic back-off.

### D4. No server change

`GET`, `POST …/lectura` and `PATCH` stay as they are. Two concurrent reads of the *same* photo (two editors) were already
accepted by the previous design. Vercel serves HTTP/2; in local development (HTTP/1.1, 6 connections per origin) 4 reads
still leave 2 connections for saving and verifying.

### D5. No UI redesign

Several cards show «leyendo la foto» at once. Copy, the gating of **Generar imágenes** («Falta verificar N…») and the live
region stay. Overlapping completions overwrite the single `announcement`, so a screen reader may skip some intermediate
«listo para revisar» messages; the cards' accessible names and the gating message remain the source of truth.

## Risks / Trade-offs

- **Provider rate limits and credit bursts**: 4 concurrent reads raise the chance of `429`s, and a dialog closed late spends
  a little more. Mitigated by the constant, per-card **Reintentar** and abort-on-close.
- **Persistent-error overshoot**: up to 4 reads are sent before a quota or key error halts the rest (was 1).
- **Announcement coalescing** in the live region (D5).
- **Reload overlap**: handled by `inFlight` plus the server's reuse of the stored row.

## Performance budget

The composable is only imported by the lazy review dialog; the route's initial JS (250 KB gzip budget) does not change.
`test/e2e/performance.spec.ts` stays as it is.

## Migration

None. No migration, no preset or environment change, nothing for a person to run.
