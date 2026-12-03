# Tasks

Branch `mobile-bottom-navigation`. Specs: `specs/mobile-navigation/spec.md`; decisions `D1`–`D10`: `design.md`.
No migration, no server change and nothing «for a person» in this change. Browser checks use `.env.development` data
only and run no destructive step.

## 1. Floating bottom bar and bottom stacking

- [x] 1.1 `app/assets/css/globals.css`: define `--mobile-nav-h` (fallback below `lg`, `0px` from `lg`) and
      `--app-header-h` (`0px` / `4rem`) per D2. Verify: at 360 px `getComputedStyle(document.documentElement)` gives a
      non-zero `--mobile-nav-h`; at 1280 px it gives `0px`.
- [x] 1.2 `AppTopbar.vue`: restyle the single `<header>` as the rounded floating bar below `lg` and today's sticky top
      header from `lg` (D1); publish the measured `--mobile-nav-h` only below `lg` and remove it on desktop/unmount
      (D2); publish `--keyboard-inset` from `visualViewport` (D4). Verify: one «Abrir menú» and one «Buscar archivos»
      in the DOM; both ≥ 44 px high at 360 px.
- [x] 1.3 `AppToastStack.vue` (`sticky top-4 lg:top-20` outside a modal) and `layouts/calendar.vue` (`--calendar-h`
      from `--app-header-h` and `--mobile-nav-h`) per D5. Verify: `test/nuxt/calendar-layout.spec.ts` updated to the
      new expression; `test/nuxt/AppToast.spec.ts` passes.
- [x] 1.4 Trays (`YoutubeDownloadTray.vue`, `SongPresentationTray.vue`): bottom offsets, inset, published margin and
      list height caps per the D3 table; `sm:` position utilities become `lg:`. Verify: at 1280 px the computed
      position and size of each tray equal `development`'s.
- [x] 1.5 Selection bars (`ui/SelectionBar.vue`, `YoutubeSelectionBar.vue`, `SongSelectionBar.vue`,
      `PrayerSelectionBar.vue`): bottom offset, inset, safe-area padding and `max-h` + scroll below `lg` per D3; `md:`
      position utilities become `lg:`. Verify: `SelectionBar.spec.ts`, `SongSelectionBar.spec.ts`,
      `PrayerSelectionBar.spec.ts` updated where they assert classes, and green.
- [x] 1.6 `AppShell.vue` `trayPadding`: always reserve `--mobile-nav-h` below `lg`, add tray heights once, keep the
      `lg:` expressions verbatim (D3). Re-check the page-level selection paddings (`pb-40 sm:pb-24`, `pb-56 sm:pb-24`,
      `pb-56 sm:pb-32`) between `sm` and `lg` and adjust only where the last item stays covered. Verify:
      `dashboard-layout.spec.ts` tray-padding test updated and green.
- [x] 1.7 Component tests for this group: `pages-app.spec.ts` topbar test (search submit, `/` shortcut, `aria-*` on the
      trigger left for group 4), a test that `--mobile-nav-h` is set below `lg` and removed at 1280 px and on unmount,
      and that `--keyboard-inset` follows a faked `visualViewport`. Verify: `bun run test:nuxt` green.
- [x] 1.8 E2E `test/e2e/mobile-navigation.spec.ts` (new file; one `signedInAs` per role for the whole file): at 360 px
      the bar stays in the viewport after scrolling to the end and the last content is clear of it; search from the bar
      reaches `/archivos?q=…`; no horizontal overflow; `/calendario` box ends above the bar; with both trays open (as
      `responsive-theme.spec.ts` opens them) and a selection in Archivos, the rectangles of bar, YouTube tray,
      Canciones tray and selection bar are ordered bottom-to-top and do not intersect, at 360 px, at 800 px and at
      360 × 560; at 1280 px tray and selection bar are where they were. Verify: the new spec passes with
      `bun run test:e2e`; existing phone tests in `responsive-theme.spec.ts` that only depend on positions still pass.
- [ ] 1.9 Group verification (Definition of done): `bun run typecheck`, `bun run test:unit`, `bun run test:nuxt`,
      `bun run test:e2e`, `bun run test:coverage`; then browser check with `bun run dev` at 360 px, 800 px and
      ≥ 1280 px, dark and light themes: bar shape, border, shadow and contrast; safe-area spacing (device emulation
      with a home indicator); search focus with a virtual keyboard (device emulation or a phone through an HTTPS
      tunnel); toast and «Día activo» banner at the top; both trays + each of the four selection bars reachable and
      non-overlapping, including a short viewport; keyboard focus order and visible focus; console clean. Report
      results before ticking.
      Status (2026-12-03): typecheck, unit, nuxt and coverage green (statements 97.52 %, branches 93.65 %); full e2e
      253 of 255 (the two failures are the LCP budgets of `performance.spec.ts`, see 5.2). Browser check done on the dev
      server at 360, 800 and 1280 px, both themes, with the session and API mocked in the browser (no dev credentials in
      the agent session). **Still for a person**: safe-area spacing and the virtual keyboard on a real phone, and the four
      selection bars with real data.

## 2. Reusable bottom sheet

- [x] 2.1 `app/components/ui/BottomDrawer.vue` per D6: props `open`, `title`, `closeLabel`, `fallbackFocus`; emits
      `close`; exposed `focusContent()`; `phase` lifecycle (`closed` / `open` / `closing`) with `transitionend` +
      timeout fallback, rapid-reopen guard, immediate close under reduced motion, `close()` on unmount; scrolling body,
      safe-area padding, semantic colors only. Verify: `bun run typecheck`.
- [x] 2.2 `test/nuxt/BottomDrawer.spec.ts` (new): opens with `showModal()` when `open` turns true and is labeled by its
      title; close button, backdrop and `cancel` (Escape) emit `close` and do not close the dialog by themselves;
      closing keeps the dialog `open` with `data-phase="closing"` until `transitionend`, and until the timeout when the
      event never comes; reopening during `closing` ends `open` without a second `showModal()` and ignores the stale
      `transitionend`; reduced motion closes synchronously; `focusContent()` prefers `[data-autofocus]`, then the first
      focusable, then the close button; focus returns to the opener, or to `fallbackFocus` when the opener is not
      rendered; unmounting while open or closing calls `close()`; a toast shown while open is rendered inside the
      dialog (`AppToast` + `useOpenModal`) and outside again after closing. Always `unmount()`. Verify: the spec passes.
- [x] 2.3 Group verification (Definition of done): `bun run typecheck`, `bun run test:unit`, `bun run test:nuxt`,
      `bun run test:coverage` (e2e not required: nothing mounts the component yet; state this in the report). Browser
      check is done with group 4, where the sheet first becomes reachable; state that explicitly when reporting.

## 3. Mobile menu content

- [x] 3.1 `app/composables/useNavItems.ts`: the role + resolvable-route filter currently inline in `AppSidebar.vue`;
      `AppSidebar` uses it with no markup change (D7). Verify: `test/nuxt/AppSidebar.spec.ts` green unchanged.
- [x] 3.2 `app/components/app/AppMobileMenu.vue` per D7: grid of labeled icon links with `data-autofocus` on the first,
      `aria-current`, badges with accessible count, then name/e-mail, «Mi perfil», `ThemeToggle with-label` and
      «Cerrar sesión»; all controls ≥ 44 px; emits `navigate`. Copy that is new and shared goes in
      `app/utils/messages.ts`. Verify: `bun run typecheck`.
- [x] 3.3 `test/nuxt/AppMobileMenu.spec.ts` (new): editor sees «Archivos» and not «Usuarios»/«Actividad»; admin sees
      both; the link set equals `AppSidebar`'s for each role; badges for `/solicitudes` and `/usuarios` render the
      count and expose it in the accessible name, and a zero count renders nothing; only the active section (including
      a subpath) has `aria-current="page"`; clicking a link and «Mi perfil» emits `navigate`; the theme switch toggles
      the theme without emitting; «Cerrar sesión» calls `logout`; no `role="menu"` and nothing teleported to `body`.
      Verify: the spec passes.
- [x] 3.4 Group verification (Definition of done): `bun run typecheck`, `bun run test:unit`, `bun run test:nuxt`,
      `bun run test:coverage`. Browser check deferred to group 4 for the same reason as 2.3; state it when reporting.

## 4. Shell integration

- [x] 4.1 `AppShell.vue` per D8: remove the checkbox drawer, the Escape handler, `useScrollLock`, the `inert` toggle
      and the focus loop; sidebar wrapper visible only from `lg`; mount `BottomDrawer#app-mobile-menu` with
      `LazyAppMobileMenu` behind `menuOpened`; keep closing on `router.afterEach` and on `isDesktop`; idle
      `prefetchComponents` below `lg` (D9). `AppTopbar.vue`: `menuOpen` prop → `aria-expanded`, `aria-controls`,
      `aria-haspopup="dialog"`. Verify: `bun run typecheck`; `grep -rn "drawer-toggle\|drawer-side\|drawer-content\|app-drawer" app`
      returns nothing.
- [x] 4.2 Rewrite the old-mechanism assertions (D10) in `test/nuxt/dashboard-layout.spec.ts` (menu closed on mount;
      opens on «Abrir menú» with `aria-expanded="true"`; closes by «Cerrar menú», backdrop, Escape, navigation and
      resize to 1280 px; does not reopen when back at 360 px; first link focused on open, opener focused after Escape,
      `#contenido` focused when closed by resize; lazy content stays mounted while closing; desktop collapse
      persistence test unchanged), `test/nuxt/calendar-layout.spec.ts` (frame root and sidebar selectors) and
      `test/nuxt/pages-app.spec.ts` (dashboard and topbar tests). Verify: `bun run test:nuxt` green;
      `grep -rn "drawer-" test` returns nothing.
- [x] 4.3 E2E: extend `test/e2e/mobile-navigation.spec.ts` with the sheet scenarios of the spec (initially closed;
      opens upward; editor vs admin links; pending counts; active link; focus on «Inicio» and Tab stays inside; Escape,
      «Cerrar menú», backdrop and link navigation close it and focus returns; rapid open/close ×5 ends usable with the
      page scrollable; reduced motion via `emulateMedia`; a toast while open is on top by `elementFromPoint`
      (`toastState` pattern) and survives closing; resize 360 → 1280 → 360; «Mi perfil», theme and «Cerrar sesión»;
      short viewport 360 × 480 scrolls inside the sheet; the sheet over open trays). Update
      `test/e2e/responsive-theme.spec.ts`: replace the 360 px drawer test and the `.drawer-side` / `inert` / fixed
      backdrop-position assertions with role-based ones, keep the desktop metrics through a non-`drawer` selector, and
      keep its menu navigation step working. Reuse signed-in sessions (`signedInAs`); no direct auth API calls. Verify:
      `bun run test:e2e` green, leaving ~5 min after a previous run.
- [ ] 4.4 Group verification (Definition of done): `bun run typecheck`, `bun run build`, `bun run test:unit`,
      `bun run test:nuxt`, `bun run test:e2e` (including `performance.spec.ts`: 250 KB per route, LCP, CLS),
      `bun run test:coverage`; then browser check with `bun run dev` at 360 px, 800 px and ≥ 1280 px, dark and light
      themes, as editor and as admin: open/close by every path, slide up and down, repeated quick taps, reduced motion
      (OS or DevTools emulation), keyboard-only use and visible focus, a toast with the sheet open, short viewport,
      safe area, no horizontal overflow, first open on a throttled connection (lazy chunk), dashboard and
      `/calendario`, desktop header + remembered sidebar + account menu unchanged, console clean. Report results before
      ticking.
      Status (2026-12-03): typecheck, build, unit, nuxt, coverage green; e2e green except the two LCP budgets (5.2);
      JS on `/peticiones` 181 KB gzip (179 KB before). Browser check done as in 1.9 (mocked session, admin): every close
      path, focus, reduced motion, short viewport, resize, both themes, console clean. **Still for a person**: the same
      check signed in as a real editor and admin, and the first open on a throttled connection.

## 5. Docs and final integration

- [x] 5.1 `AGENTS.md` (Known gotchas): the dashboard frame (bar below `lg`, sheet menu, sidebar from `lg`), the D3
      stacking table and the rule that tray variables exclude `--mobile-nav-h`, the selection-bar class literal (update
      the Multi-select paragraph), toast `top-4 lg:top-20`, the new `--calendar-h` expression, and `BottomDrawer`'s
      phase lifecycle next to the «Toasts and modals» note. Verify: every class literal and variable quoted there
      exists in the code (`grep`).
- [ ] 5.2 Final integration check: full `bun run typecheck`, `bun run build`, `bun run test:unit`, `bun run test:nuxt`,
      `bun run test:e2e`, `bun run test:coverage` on the finished branch, and
      `openspec validate mobile-bottom-navigation --strict`. Verify: all green, coverage at or above the project gate,
      no performance budget regression reported by `performance.spec.ts`.
      Status (2026-12-03): everything green except `performance.spec.ts` «/peticiones con 12 peticiones aprobadas»
      (LCP 2684 ms; «/solicitudes» failed once and passed on the rerun). The same test fails on `development` without
      this change (LCP 2836 ms, TTFB ≈ 1.6 s from the test branch), so it is not a regression of this change, but the
      gate is not green: rerun when the test branch answers at its usual speed.
