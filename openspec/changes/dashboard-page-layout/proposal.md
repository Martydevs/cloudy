## Why

Every dashboard page builds its own heading, spacing and the bottom padding that keeps content clear of the selection bar.
Only 7 of ~19 pages use `DashboardPage`; the rest repeat the markup (`div.flex.flex-col.gap-N` + `h1.text-2xl` +
`p.text-base-content/70`), and the selection-bar padding lives as magic numbers in 6 places (`pb-56 sm:pb-24`,
`pb-40 sm:pb-24`, `pb-56 sm:pb-32`). Section titles and descriptions are duplicated between `navItems` and each page.

## What Changes

- `DashboardPage` becomes the single page frame: one `<header>`, optional title (screen-reader only while a detail page
  loads its name), `gap`, `width`, typed slots (`back`, `title`, `description`, `actions`, `default`), a `titleId` from
  `useId()`, and its own `<head>` title.
- The default title and description come from the active `NavItem` (`navItems` is the source of truth), resolved by a new
  `useCurrentNavItem()`.
- Selection bars publish their height in `--selection-bar-h` (`useSelectionBarInset`) and `AppShell` adds it to `<main>`'s
  padding: no page writes `pb-56 sm:pb-24` any more.
- Every dashboard page is migrated to `<DashboardPage>`.

## Out of scope

- Any product behavior, API, schema or environment variable change. **No delta specs**: this is an internal UI refactor.
- The `dashboard` and `calendar` layouts stay; only their content frame changes.
- Restyling headings or actions beyond unifying the existing markup.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None (internal UI refactor).

## Impact

`app/components/ui/DashboardPage.vue`, `app/utils/navigation.ts`, `app/composables/useCurrentNavItem.ts`,
`app/composables/useSelectionBarInset.ts`, the four selection bars, `app/components/app/AppShell.vue`, every dashboard page,
`FileExplorer.vue`, `AGENTS.md` (gotcha «Multi-select»), tests in `test/nuxt/`.

No new dependencies or external services (principle II): `useElementSize` comes from the already installed VueUse.
