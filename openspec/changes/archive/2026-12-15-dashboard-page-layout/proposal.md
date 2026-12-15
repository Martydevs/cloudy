# Proposal

## Why

Seven dashboard pages repeat the same page heading and spacing markup. Extract it once so these pages can share the same structure without changing how they look or work.

## What Changes

- Add a presentational `DashboardPage` and migrate the seven pages named in `DASHBOARDPAGE_PLAN.md`.
- Keep authentication screens, specialized headers, and detail pages out of scope.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. This behavior-preserving UI refactor has no delta specs.

## Impact

Dashboard page templates and their component tests only. No route, API, dependency, external service, or database changes.
