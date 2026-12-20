# Proposal

## Why

A filtered Soundboard run fails before exercising the pack and calendar flow: it looks up a run-scoped editor profile before the test signs that editor in. The filters and trash cases have the same dependency on an earlier test having created the profile.

## What Changes

- Make each Soundboard case that seeds editor-owned data initialize its own editor through the existing sign-in fixture before looking up the profile.
- Keep the current scenarios and assertions, including the separate editor and admin identities in the pack and calendar case.
- Out of scope: changes to product behavior, shared auth fixtures, account cleanup, database reset policy, or other suites.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. This is a test-only change with no delta specs.

## Impact

`test/e2e/soundboard.spec.ts` only. No new dependencies, services, migrations, or production changes.
