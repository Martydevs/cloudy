# Handoff: green check for `mobile-bottom-navigation`

## Goal

Close task **5.2** of `openspec/changes/mobile-bottom-navigation/tasks.md`: get the full gate green, run on
`development`. It is the only open task (21 of 22 done).

## State

- Branch `mobile-bottom-navigation`, 5 commits on top of `development` (`779747e`), not pushed, not merged.
- Typecheck, build, unit, component tests and coverage are green. Real-phone check done by the user.
- E2E: 253 of 255. The only failures are LCP budgets in `test/e2e/performance.spec.ts`:
  - «/peticiones con 12 peticiones aprobadas»: LCP 2684 ms (budget 2500). Fails the same way on `development`
    without this change (2836 ms). Cause seen: server response time of about 1.6 s from the Neon test branch.
  - «/solicitudes» failed once (2680 ms) and passed on the rerun (1220 ms).
- JS on `/peticiones`: 181 KB gzip (179 KB before), budget 250 KB.

## What to do

1. Confirm with the user whether the branch is already merged into `development`; if not, ask before merging.
2. On `development`, run `bun run typecheck`, `bun run build`, `bun run test:unit`, `bun run test:nuxt`,
   `bun run test:coverage`, then `bun run test:e2e`.
3. If only the LCP tests fail, rerun just them: `bunx vitest run --project e2e test/e2e/performance.spec.ts`.
   Compare the `[perf]` lines (TTFB vs LCP): a TTFB above ~1 s means the test branch is slow, not the front end.
4. When green, tick 5.2 in `tasks.md`, replace its Status note with the result, run
   `openspec validate mobile-bottom-navigation --strict`, and report.

## Watch out

- `bun run test:e2e` resets the isolated test branch (`.env.test`); that is sanctioned. Never run other destructive
  commands (see `AGENTS.md`).
- Leave about 5 minutes between e2e runs: Neon Auth locks out repeated sign-ins.
- The full e2e run takes about 48 minutes; the build inside it about 2.
- A scratch worktree `../skykids-baseline-perf` has `development` checked out and blocks checking it out here. The
  user removes it: `git worktree remove --force ../skykids-baseline-perf`.
- Do not fix the LCP by weakening the test. If it still fails on a fast test branch, report it to the user.

## Decision still pending from the user

Selection bars are not height-capped (their pickers open upward and would be clipped); the spec was narrowed to
match. Not confirmed yet.
