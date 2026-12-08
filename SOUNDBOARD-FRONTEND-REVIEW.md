# Soundboard frontend: correction handoff

Scope: current `/soundboard` and `/soundboard/:id` pages, their components, client composables, audio engines and the mini-player’s dashboard integration. Findings cover current behavior, not only defects introduced by the last three commits. No fixes were applied. Preserve direct browser-to-storage transfers, one registration at a time per batch, and the separation between instant effects and the background player. Leave the backend size-limit and signed-URL fixes intact.

## Fix first

| Priority | Location | Problem and correction | Regression to add |
|---|---|---|---|
| High | `app/utils/sound-engine.ts:52–56,74–76`; `test/nuxt/useSoundPlayer.spec.ts:50–59` | Effects outside the preload budget can stay on «Cargando» forever. With `preload: false`, the installed Howler queues `play()` but does not start `load()` (`howler.core.js:791–807`). The test fake incorrectly starts loading on play. Explicitly load an unloaded Howl on first play, without restarting a pending load. | Exhaust the preload budget, tap the next effect, and verify its media request starts and it plays once. Cancel during load and verify it stays stopped. Make the fake require an explicit load. |
| High | `app/composables/useSoundBatchUpload.ts:157–169,228–246` | A lost registration response is not proof the sound was not saved. If the POST committed, unmounting or closing the failed row can trash its drive file. Retrying can also receive `sound_invalid` for the existing registration and trigger the same cleanup. Reconcile by file ID before cleanup; use idempotent registration or conditional server-side cleanup rather than an unconditional file DELETE on an ambiguous outcome. | Commit registration but lose its response. Exercise retry and dismissal separately: the original sound must remain visible exactly once; a genuinely unregistered upload must still be cleaned up. |
| High | `app/composables/useLongPlayer.ts:106–125,167–173` | Automatic recovery reuses the engine. An older `play()` rejection can clear the new attempt’s `wanted` flag; a second load failure before metadata can also discard the original resume position because manual retry ignores `pendingSeek`. Scope play results to the current attempt and preserve the pending position until metadata applies it. | Start at 20:00. (1) Let recovery play, then reject the superseded promise: Pause must still work. (2) Let recovery reset its clock to zero and fail before metadata: manual retry must resume at 20:00. |

## Next corrections

| Location | Problem and correction | Regression to add |
|---|---|---|
| `app/composables/useSoundBatchUpload.ts:188–203,254–263,317–324` | Cancel does not release workers waiting on metadata, and `folder()` runs before the stop check. A board-full result stops new workers but does not stop an already claimed row from starting a new transfer after metadata or a ticket arrives. Signal waiting workers; recheck after each wait and before PUT. Release unused reservations. Do not undo files that already arrived. | Hold metadata, then cancel: the dialog unlocks without a folder or ticket request. Separately return `soundboard_full` on another row while metadata or a ticket is pending: no new PUT starts. |
| `app/composables/useSoundBatchUpload.ts:105–125,259–264` | Removed rows still consume queued metadata slots; an unreadable file discovered during Submit sends focus to a valid category field. Skip discarded probes before allocating audio elements, release them on disposal, and distinguish file errors from field errors. | Remove a waiting row while three probes are active: it must never start a probe. Resolve a submitted file as unreadable: focus its file error, not its category. |
| `app/composables/useLongPlayer.ts:132–136,215–224` | Switching sources resets elapsed time but not the duration used by seek controls. Until new metadata arrives, the previous track can determine the new track’s seek limit. Use the new track’s stored duration until metadata for that source is available. | Switch from 40 seconds to 90 minutes with delayed metadata. The slider must report the new duration and allow seeking beyond 40 seconds. |
| `app/components/app/AppShell.vue:33–35`; `app/pages/soundboard/[id].vue:43–48` | The matching route hides the mini-player even when the detail request fails and the page renders no playback controls. Hide the tray when the full player is available, not merely when the URL matches. | While a track plays, open its detail URL with a 404 or 500 response. Pause and Close must remain reachable. |
| `app/pages/soundboard/[id].vue:26–32` | «Reproducir en segundo plano» announces success before playback is confirmed. Keep `play()` inside the user gesture, but confirm only the matching track’s `playing` event; avoid announcing success on a failed request. | A delayed start confirms once, after playback begins; a rejected start never emits a success toast. |
| `app/pages/soundboard/index.vue:56–64,202–209`; `app/composables/useSounds.ts:56–58` | A board can contain 300 sounds. The UI allows 101+ selected IDs but sends all of them in one trash request; the API rejects more than 100. Pack writes also cap the ID list at 100. Batch trash with one confirmation and aggregate results; for packs, explain the limit before submitting. | Select 101 sounds. Trash must use valid batch sizes and preserve skipped selections; adding to a pack must not send an oversized request. |
| `app/composables/useSounds.ts:30–40` | Two fast favorite toggles can send conflicting writes for the same sound. Out-of-order processing can leave the stored favorite opposite the displayed star. Serialize writes per sound or disable that star while its write is pending. | Delay the first write, toggle twice, then refresh. The stored favorite must match the final accepted intent. |

## Layout and performance follow-up

These are source-level findings; they were **not** measured in a browser during this review.

- `app/components/prayers/PrayerSelectionBar.vue:12–15`: the desktop prayer selection bar shares the mini-player’s bottom-right placement. At 1024 px, open the audio tray and select a prayer; check that «Generar imágenes» and «Limpiar» receive clicks. Reserve space beside or above the tray as the other selection bars do.
- `app/components/soundboard/SoundMiniPlayer.vue:74–78`: the error shares a truncated timestamp line. At 360 px with a long title and exhausted retries, ensure the recovery instruction or a visible «Reintentar» label remains readable without hover.
- `app/composables/useSoundPlayer.ts:73–80` and `app/components/soundboard/SoundGrid.vue:33–39`: each animation frame replaces the position map read by the grid render for every sound. Profile one playing effect on a full board before changing this; if significant, localize progress subscriptions to active cards or publish at the precision actually displayed.

## Checks performed

- `bun run typecheck`: passed.
- Standalone `oxlint@1.50.0` (the repo has no configured lint script): **21 files, 0 errors, 4 warnings**. All are `unicorn/no-useless-spread`: `app/composables/useSoundPlayer.ts:217,222` and `app/composables/useSoundBatchUpload.ts:358,364`. Iterate the Map keys/values directly unless snapshot iteration is intentional.
- Parsed and compiled all **13** soundboard page/component templates with the installed `@vue/compiler-sfc`: no diagnostics. Scoped `git diff --check`: passed.
- No browser, device, or E2E run. The scenarios above are acceptance tests for the implementing agent, not claims of runtime reproduction.
