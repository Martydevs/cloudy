# Handoff — close `reproduccion-continua-bandejas`

## State (2026-12-09)

- Branch `development`, merge commit `33c47dd` (feat `04fbc06`, e2e `3a27946`, docs `ce3ce84`). **Not pushed** (18 ahead of `origin/development`).
- Green: `bun run typecheck`; `bun run test:coverage` → 3328 tests, 96.86 / 92.54 / 95.05 / 97.89 (gate 92).
- **Never run:** the e2e suite against this change, the bundle measurement (task 1.8), the final browser check (task 1.9).
- Review done; all findings applied except D1 (errored effects follow into the tray: kept on purpose).
- `openspec/changes/reproduccion-continua-bandejas/tasks.md`: 1.1 ticked, 1.2–1.9 open.
- `YOUTUBE_SOUNDBOARD_IMPORT_PLAN.md` (repo root) is untracked and unrelated: do not commit it with this change.

## Pending, in order

### 1. e2e (tasks 1.7, 1.9)

```bash
# affected specs first
bun run test:e2e -- test/e2e/media-continuity.spec.ts test/e2e/soundboard.spec.ts test/e2e/soundboard-player.spec.ts test/e2e/files.spec.ts
# wait ~5 min (Neon Auth sign-in lockout between login-heavy runs), then the whole suite
bun run test:e2e
```

Watch for:
- `media-continuity.spec.ts` «pila» test: the `waitForTimeout(300)` was replaced by a poll on the tray stack (never executed).
- Navigate client-side in new assertions (a `goto` reloads and cuts the audio).
- If `.nuxt/cache` fails with EPERM/EBUSY at startup, stop `bun run dev` and retry.
- A failure caused by the change needs a fix **plus** a regression test; never weaken a test.

### 2. Bundle budget (task 1.8)

```bash
bun run analyze        # reports in .sonda/
```

Check ≤ 250 KB gzip of initial JS on `/youtube/<id>`, `/archivos/ver/<id>`, `/soundboard`, `/soundboard/<id>`, `/calendario`, and that `MediaTray` and `howler` stay in their own lazy chunks.

### 3. Browser check, last (task 1.9)

`bun run dev` + the `agent-browser` skill, `.env.development` data only, at 360 px and ≥ 1280 px, dark and light:

- YouTube: play on `/youtube/<id>`, leave (tray row, video keeps playing), return (no restart), close, start another video.
- Drive: video and audio from `/archivos/ver/<id>`, leave and return; the video letterbox is now `bg-neutral` (was black) — check it in both themes.
- Soundboard: two short effects + one long sound, leave the board (rows per effect, pause / resume / stop), dashboard → `/calendario` and back.
- Trays stacked with a YouTube download and a Canciones presentation at 360 px: no horizontal scroll, nothing over the bottom bar or a selection bar.
- Sign out while something plays: everything stops, no tray on login.
- Keyboard focus order, labels, console errors.

### 4. Close the OpenSpec change

Only after 1–3 pass:

1. Tick 1.2–1.9 in `tasks.md` and add the results (what ran, outcome, browser findings) as the earlier changes did.
2. Validate and archive (skills `openspec-apply-change` / `openspec-archive-change` give the exact flow):

```bash
bunx openspec status --change reproduccion-continua-bandejas
bunx openspec validate reproduccion-continua-bandejas --strict
bunx openspec archive reproduccion-continua-bandejas   # syncs the delta spec into openspec/specs and moves the change to archive/
```

3. Commit and publish (ask before pushing):

```bash
git add openspec AGENTS.md
git commit -m "docs(openspec): archive reproduccion-continua-bandejas"
git push origin development
```

Then the PR `development` → `main` per the merge gates in AGENTS.md.

## Rules to keep in mind

- No destructive commands (AGENTS.md); e2e resets only its own test branch.
- Dev with an OpenRouter key makes Peticiones reads/generations real paid calls: do not open that flow during the browser check.
- Delete this file when the change is archived.
