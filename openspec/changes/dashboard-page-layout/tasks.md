# Tasks

No migrations, env vars or destructive steps are planned. If one turns out to be needed, it is handed to a person as
an exact command (AGENTS.md "No destructive actions by agents"). This change has **no delta specs**.

**Verification gates (AGENTS.md "Definition of done")**: after every task, `bun run typecheck` plus the tests that
cover it (`bun run test:unit`, `bun run test:nuxt`, and `bun run test:e2e` when it touches a user story or protected
route). At the end of every group: the full set plus `bun run test:coverage`, then browser verification with
`bun run dev` (agent-browser) at 360 px and ≥ 1280 px, dark and light themes, checking loading/empty/error/content
states, keyboard focus and console errors, with `.env.development` data only. Report what ran before ticking.

## 1. Navigation and component

- [x] 1.1 `NavItem.description?` + descriptions in `navigation.ts`; `useCurrentNavItem()`
- [x] 1.2 Rewrite `DashboardPage.vue` (props, slots, sr-only, useId, useHead)
- [x] 1.3 Update `test/nuxt/DashboardPage.spec.ts` + test for `useCurrentNavItem`
- [ ] 1.4 Group gate — typecheck, unit (1706) and nuxt (1638) green; **browser check pending** (skipped by the person's decision)

## 2. Selection-bar padding

- [x] 2.1 `useSelectionBarInset` and its use in the 4 bars
- [x] 2.2 `AppShell.trayPadding` adds `--selection-bar-h`
- [x] 2.3 Remove `pb-56 sm:pb-24` and similar from pages and `FileExplorer`
- [x] 2.4 Tests (`selection-bar-inset.spec.ts` for the 4 bars; layout and page specs assert the variable)
- [ ] 2.5 Group gate — typecheck, unit (1706) and nuxt (1642) green; **coverage, e2e and browser check pending**

## 3. Page migration

- [x] 3.1 The 7 pages already using DashboardPage (`wideSpacing` → `gap`, no `useHead`)
- [x] 3.2 Lists: peticiones, soundboard, calendario, perfil
- [x] 3.3 Detail and forms: canciones/[id], youtube/[id], soundboard/[id], generaciones/[id], archivos/ver, calendario nuevo/editar
- [x] 3.4 archivos/index, archivos/[folderId], FileExplorer
- [ ] 3.5 Group gate — typecheck and unit green; **final nuxt run, e2e and browser check pending** (the nuxt test project
  cannot start while the person's dev server holds its cache folder)

## 4. Closing

- [x] 4.1 `AGENTS.md`: update the «Multi-select» gotcha and the `SelectionBar` comment; note on `DashboardPage`
- [ ] 4.2 typecheck, unit, nuxt, e2e, coverage, build; browser verification (360/1280, dark/light)
