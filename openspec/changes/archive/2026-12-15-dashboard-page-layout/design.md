# Design

## Context

`DASHBOARDPAGE_PLAN.md` defines the extraction. `AppShell` already renders the sole `<main>` and owns navigation and trays. Nuxt auto-imports components by filename.

## Goals / Non-Goals

- Preserve the existing heading hierarchy, Spanish copy, spacing, controls, and data states.
- Do not make the component responsible for auth, fetching, navigation, or feature state. Do not generalize specialized or detail headers.

## Decisions

- `app/components/ui/DashboardPage.vue` has one `div` root with `flex flex-col`, `gap-4` by default or `gap-6` when `wideSpacing` is true. Vue's ordinary fallthrough attaches classes and attributes to this root.
- Props are `title: string`, `description?: string`, and `wideSpacing?: boolean` (false by default). A single `header` renders an `h1` (`text-2xl font-semibold`) and, only if supplied by prop or slot, a `p` (`text-base-content/70`). The `title` and `description` slots override their prop fallbacks. Without `actions`, the header is `flex flex-col gap-1` and has no inner wrapper. With `actions`, the header is `flex flex-wrap items-center justify-between gap-3`, and a `flex flex-col gap-1` group wraps the heading and description. The default slot renders the body. No scoped slot data or emitted events.
- Activity, Users, Home, Trash, and Requests replace their outer wrapper. Home alone opts into wide spacing, passing a reactive greeting as its title; its quick actions stay in the body. Users passes its selection padding through. Trash and Requests keep their existing header controls in `#actions`, including Trash's conditional button and the pages' handlers.
- Songs and YouTube replace only their inner heading and `gap-4` wrapper. Keep the outer `gap-8`, selection padding, sections, and lazy components unchanged.
- No dependencies, services, route changes, database changes, migrations, or delta specs.

## Risks / Trade-offs

- Losing class fallthrough could hide the last user row behind the selection bar. A component test checks the root class, and browser QA checks padding with an active selection.
- A wrapper could shift header actions or disrupt selectors. Preserve the existing DOM structure for both header layouts, test the slot click, run existing page tests, and verify alignment, focus, and overflow at both viewport sizes and themes.
