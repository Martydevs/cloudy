# Proposal

## Why

When an editor opens the review dialog of Peticiones («Generar imágenes») with several selected photos, the vision model
reads the photos that have no stored transcript **one at a time**. Each read takes roughly 5–30 s and a selection can hold up
to 40 photos, so the editor waits for the whole tail before the last cards can be reviewed and the images generated. The
per-photo read endpoint is already stateless and idempotent, so nothing on the server forces this wait.

## What Changes

- The browser reads up to **4** unread photos at the same time (`PRAYER_TRANSCRIPT_CONCURRENCY`), started in image order;
  when one finishes, the next unread photo starts at once. Completion order is arbitrary and each card updates on its own.
- Failure handling stays the same, adapted to overlapping reads: one failure never stops the others; a persistent provider
  error (no credit, rejected key) stops every photo that has not started yet, while the reads already started finish;
  closing the dialog aborts every read in progress and starts no more.
- `AGENTS.md` (Peticiones gotcha) describes the new behavior.

This change **supersedes** the requirement *Sequential transcription of unread photos* and the "sequential" Non-Goal of
the finished change `peticiones-revision-transcripcion`. That change is left untouched as the record of what shipped; the
new requirement *Parallel transcription of unread photos* replaces the sequential one.

## Out of scope

- Any server, schema, migration, OpenRouter preset or environment variable change.
- Batching several photos into one model call.
- Prioritising the card the editor is looking at.
- Adaptive concurrency or automatic back-off on `429`; a Cloudy rate limit on reads.
- Image generation (`usePrayerImages` keeps its own concurrency of 2).

## Impact

- Code: `shared/constants/prayers.ts` (new constant), `app/composables/usePrayerReview.ts` (slot-filling queue).
- Tests: `test/unit/prayers-shared.spec.ts`, `test/nuxt/usePrayerReview.spec.ts`, `test/e2e/peticiones.spec.ts`, and the
  OpenRouter e2e stub (`test/e2e/setup/openrouter-stub.ts`, `fixtures.ts`) records the peak of simultaneous reads.
- Docs: `AGENTS.md`.
- No new dependency or external service. No migration and nothing for a person to run.
- Performance: the composable lives behind the lazy review dialog; the route's initial JS does not change.
