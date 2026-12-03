# Design

## Context

See `proposal.md` for motivation. What exists today and shapes the approach:

- `AppShell.vue` is the frame of both dashboard layouts (`dashboard`, `calendar`). It is a daisyUI `drawer` driven by a
  hidden checkbox (`input#app-drawer.drawer-toggle`, `lg:drawer-open`), and it hand-rolls the phone behavior: Escape
  (`onKeyStroke`), `useScrollLock(document.body)`, `inert` on the content column, frame-by-frame focus on the first
  link and focus return to the opener. It closes on `router.afterEach` and when `isDesktop` turns true.
- `AppTopbar.vue` is one `<header class="sticky top-0 h-16">` with the `lg:hidden` «Abrir menú» button and the search
  form (`/` shortcut, `navigateTo('/archivos')`).
- `AppSidebar.vue` filters `navItems` by `profile.role` and `router.resolve(item.to).matched.length`, shows badges from
  the shell (`/solicitudes`, `/usuarios`) and has a teleported-to-`body` account menu (theme, «Mi perfil», «Cerrar
  sesión»). Anything teleported to `body` is unreachable under a modal `<dialog>` (top layer).
- Bottom-fixed UI: `YoutubeDownloadTray` (`bottom-0`, `sm:bottom-4 sm:right-4 sm:w-96`, `z-40`, publishes
  `--youtube-tray-h` on `<html>`, +16 px from `sm`), `SongPresentationTray` (sits on `--youtube-tray-h`, publishes
  `--song-tray-h`), and four selection bars with the same class literal
  (`bottom-[calc(var(--youtube-tray-h,0px)+var(--song-tray-h,0px))] … md:bottom-4 md:right-[26rem] …`):
  `ui/SelectionBar`, `YoutubeSelectionBar`, `SongSelectionBar` and `PrayerSelectionBar` (the last uses `md:right-4`).
  `AppShell` pads `<main>` by the tray heights (`trayPadding`); pages add their own padding for their selection bar.
- `AppToastStack` is `sticky top-20` (under the 4 rem header); with a dialog open, `AppToast` teleports it into the
  topmost `dialog[open]` found by `useOpenModal` (a `MutationObserver` on the `open` attribute).
- `layouts/calendar.vue` sets `--calendar-h: max(calc((100dvh - 4rem) * 0.8), 28rem)`; the 4 rem is the top header.
- daisyUI 5.7 `modal`: `.modal[open] > .modal-box { translate: 0 }`, `.modal-bottom > .modal-box { translate: 0 100% }`
  and `:root:has(.modal[open])` locks page scroll. Every dialog in the app (`ConfirmDialog`) relies on this.
- Tests that encode the old mechanism: `test/nuxt/dashboard-layout.spec.ts` (`input.drawer-toggle`, `.drawer-content`
  `inert`, `document.body.style.overflow`), `calendar-layout.spec.ts` (`.drawer`, `.drawer-side nav`, the exact
  `--calendar-h` string), `pages-app.spec.ts` (checkbox state, `kbd`), `test/e2e/responsive-theme.spec.ts`
  (`.drawer-content[inert]`, `.drawer-side` metrics, backdrop click at a fixed position, account row in the drawer).

## Goals / Non-Goals

**Goals:**

- One set of controls: the bar below `lg` and the header from `lg` are the same DOM, restyled by breakpoint (SSR cannot
  know the viewport, so nothing may depend on JS to pick a variant).
- A single, written stacking contract for everything fixed to the bottom below `lg`.
- All modal behavior (focus trap, Escape, scroll lock, top layer) comes from the native `<dialog>`; the shell keeps
  only "is the menu open".
- No route's initial JS grows by more than the small `BottomDrawer` shell.

**Non-Goals:**

- Changing `AppSidebar` beyond where it is shown; changing any `lg`+ class.
- A generic "bottom stack manager" component or registry: CSS variables are enough for three layers.
- Drag-to-dismiss, snap points or swipe gestures.

## Decisions

### D1. The bar is `AppTopbar`'s own `<header>`, repositioned by breakpoint

The `<header>` becomes, below `lg`, `fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30
rounded-box border border-base-300 bg-base-100/95 shadow-lg backdrop-blur p-2`, and from `lg` exactly today's
`sticky top-0 h-16 border-b …` (written as `lg:` overrides of every mobile-only utility, including `lg:rounded-none
lg:shadow-none lg:border-x-0 lg:border-t-0`). The button keeps `btn btn-ghost btn-square lg:hidden`; the label keeps
`input min-h-11`. DOM order is unchanged (skip link → header → toast → banner → main), so Tab reaches menu and search
before the content, as today.

*Alternative considered*: render two components (top header at `lg`, bottom bar below) with `hidden`/`lg:hidden`.
Rejected: two search inputs means two `v-model`s, an ambiguous `/` shortcut and duplicated labeled controls in every
component test (happy-dom does not apply CSS).

*Alternative considered*: pick the variant with `useBreakpoints`. Rejected: SSR renders one variant and the phone would
flash the top header before hydration (CLS).

### D2. `--mobile-nav-h`: measured, with a CSS fallback, zero from `lg`

`--mobile-nav-h` is the space the bar occupies from the bottom of the viewport: its border-box height plus its bottom
offset.

- `app/assets/css/globals.css` defines the SSR-safe fallback on `:root`:
  `--mobile-nav-h: calc(4rem + max(0.75rem, env(safe-area-inset-bottom)))` (45 px field + 2 × 0.5 rem padding +
  border ≈ 63 px) and, inside `@media (width >= 64rem)`, `--mobile-nav-h: 0px`. The same block defines `--app-header-h: 0px`
  below `lg` and `4rem` from `lg`.
- `AppTopbar` watches its header with `useElementSize` (the trigger) and reads `offsetHeight` (the value) and, **only while
  below `lg`**, sets `--mobile-nav-h` inline on `document.documentElement` to `height + bottom offset` in px (the same
  publish/remove pattern as the trays, removed in `onScopeDispose` and when `isDesktop` turns true, so the media-query
  `0px` wins on desktop). Before hydration and in tests the fallback applies; it differs from the measured value by a
  pixel or two at most, so there is no visible shift.

*Alternative considered*: a constant only. Rejected by the plan, and fragile: font scaling or a future second row
would silently desynchronise every consumer.

### D3. Stacking contract below `lg`

`G` = `0.5rem` gap. Bottom offsets below `lg` (all `fixed`, `z-30` bar and selection bars, `z-40` trays, as today):

| Layer | `bottom` below `lg` | From `lg` (unchanged) |
|-------|---------------------|------------------------|
| Floating bar | `max(0.75rem, env(safe-area-inset-bottom))` | not fixed (sticky top header) |
| YouTube tray | `calc(var(--mobile-nav-h) + G)` | `bottom-4 right-4 w-96` |
| Canciones tray | `calc(var(--mobile-nav-h) + G + var(--youtube-tray-h,0px))` | `bottom-[calc(var(--youtube-tray-h,0px)+1rem)] right-4 w-96` |
| Selection bars (4) | `calc(var(--mobile-nav-h) + G + var(--youtube-tray-h,0px) + var(--song-tray-h,0px))` | `bottom-4`, card between sidebar and tray corner |

Rules that make it hold:

- **Tray variables stay "own height only"**: `--youtube-tray-h` / `--song-tray-h` never include the bar, so each
  consumer adds `--mobile-nav-h` exactly once. Below `lg` each tray publishes `height + G` (its gap to the layer
  above); from `lg` it keeps `height + 16px`. The breakpoint used inside both trays for that margin moves from `sm` to
  `lg`.
- **`sm:`/`md:` position utilities become `lg:`** in both trays and all four selection bars (`sm:bottom-4` →
  `lg:bottom-4`, `md:bottom-4 md:left-4 md:right-[26rem] …` → `lg:…`). Horizontally, below `lg` the trays and the
  selection bars are inset like the bar (`inset-x-3`, `rounded-box border`) so the stack reads as one column; trays
  keep a readable width from `sm` with `sm:left-auto sm:w-96`. The selection bars' own bottom padding for the safe area
  (`max(0.75rem, env(safe-area-inset-bottom))`) becomes plain `0.75rem` below `lg`: the bar now owns the safe area.
  Tailwind only sees whole class names: every literal is written in full in each file.
- **Content padding (`AppShell.trayPadding`)** below `lg` is always at least `calc(var(--mobile-nav-h) + 1rem)`; with
  trays it is `calc(var(--mobile-nav-h) + var(--youtube-tray-h,0px) + var(--song-tray-h,0px) + 1.5rem)`. From `lg` the
  current expressions are kept verbatim. Pages keep adding their selection-bar padding (`pb-40 sm:pb-24`, `pb-56 …`)
  on their own wrapper, which is additive and therefore not double counted; those values are re-checked in the browser
  between `md` and `lg`, where the bar used to be a floating card and is now full width (adjust `sm:pb-24` to the
  measured bar height where it falls short).
- **Short viewports**: tray lists cap at `max-h-[20dvh] lg:max-h-[60dvh]` (YouTube) and `max-h-[20dvh] lg:max-h-[50dvh]`
  (Canciones), already `overflow-y-auto` and collapsible. The selection bars are **not** capped or made scrollable:
  their format and role pickers are dropdowns that open upward, outside the bar, and `overflow-y: auto` would clip
  them. On a viewport too short for everything (360 × 560 with both trays expanded), the trays' «Ocultar…» buttons
  stay on screen and collapsing them brings the whole selection bar back into view (asserted in the e2e).

*Alternative considered*: one wrapper component that lays out bar, trays and selection bar in a flex column. Rejected:
the trays are lazy, mounted by the shell, and the selection bars are mounted by pages; moving them into one parent
needs teleports and couples five features for what three `calc()`s solve.

### D4. Virtual keyboard

On iOS and current Android Chrome the keyboard overlays the layout viewport, so a `fixed bottom` bar can end up behind
it. `AppTopbar` listens to `window.visualViewport` `resize`/`scroll` (through `useEventListener`, client only, below
`lg` only) and publishes `--keyboard-inset` = `max(0, innerHeight − visualViewport.height − visualViewport.offsetTop)`;
the bar's bottom is `calc(max(0.75rem, env(safe-area-inset-bottom)) + var(--keyboard-inset, 0px))`. The inset is only
published while the search field is focused (a pinch-zoom also shrinks the visual viewport and must not move the bar),
and as an inline variable on the header itself. `--mobile-nav-h`
does **not** include the keyboard inset (D2 measures height + the resting offset), so trays and selection bars do not
jump while typing; they may sit behind the keyboard, which is acceptable while the person types a search.

*Alternative considered*: `interactive-widget=resizes-content` in the viewport meta. Rejected: Safari ignores it, and
it changes layout for every page of the app, including `/upload`.

### D5. Top of the page below `lg`

- `AppToastStack` (not in a modal): `sticky top-4 lg:top-20` instead of `top-20`. The in-modal variant is untouched.
- `ActiveWorkDayBanner` and the skip link need no change: they are in normal flow at the top of the column.
- `layouts/calendar.vue`: `--calendar-h: max(calc((100dvh - var(--app-header-h, 4rem) - var(--mobile-nav-h, 0px)) * 0.8), 28rem)`.
  Still computed from the viewport only, so skeleton and calendar keep matching.

### D6. `ui/BottomDrawer.vue`: native dialog with an explicit phase

API: props `open: boolean`, `title: string`, optional `closeLabel` (default «Cerrar») and optional `fallbackFocus`
(a selector); emits `close`; default slot; `defineExpose({ focusContent })`. Markup
follows `ConfirmDialog`: `<dialog class="modal modal-bottom" :aria-labelledby>` → `.modal-box` (flex column,
`max-h-[90dvh]`, `p-0`, bottom padding `max(1rem, env(safe-area-inset-bottom))`) with a header row (`<h2>` title +
`btn btn-ghost btn-square` close button labeled by `closeLabel`) and a **scrolling body `<div>`** around the slot (the body scrolls, not
the `modal-box`: a scrollable box is focusable and would take the dialog's initial focus, see the Peticiones gotcha),
then `.modal-backdrop` with a `tabindex="-1" aria-hidden="true"` button.

Lifecycle, driven by one `phase` ref (`closed` | `open` | `closing`) mirrored to `data-phase` on the dialog:

- **Open** (`open` → true): if `closed`, `showModal()` then `phase = 'open'`; if `closing`, cancel the pending close
  and set `phase = 'open'` (the dialog was never closed, so no second `showModal()`). daisyUI's `[open] > .modal-box
  { translate: 0 }` plus `@starting-style` gives the upward slide.
- **Close** (`open` → false): `phase = 'closing'`; CSS in the component
  (`dialog[data-phase='closing'] > .modal-box { translate: 0 100% }` and a transparent backdrop, `transition: translate
  .25s ease-out`) slides it down while the dialog stays `open`; on the box's `transitionend` (property `translate`), or
  a `useTimeoutFn` fallback of 350 ms, call `dialog.close()` and set `phase = 'closed'`. The phase itself guards against
  a stale `transitionend` or timeout after a rapid reopen (closing only completes from `closing`), and reopening stops
  the timeout. A native `close` event the component did not start (a second Escape in a row) resyncs the phase and
  emits `close`.
- **Reduced motion** (`usePreferredReducedMotion() === 'reduce'`, plus `motion-reduce:transition-none` on the box):
  close calls `dialog.close()` synchronously; no waiting on an event that will not fire.
- **Close requests** never close the dialog directly: the close button, the backdrop button and
  `@cancel.prevent` (Escape) all `emit('close')`; the parent flips `open`. This is the only Escape handling.
- **Focus**: `showModal()` gives the native trap and makes the rest of the page inert; nothing sets `inert` by hand.
  `focusContent()` focuses the first `[data-autofocus]` in the slot, else the first focusable in the body, else the
  close button; the drawer calls it after opening (`nextTick`) and retries frame by frame for up to 600 ms, because
  daisyUI transitions `visibility` and a still-hidden link refuses focus (longer under reduced motion). `dialog.close()` restores focus to the opener natively;
  if that element is no longer rendered (`offsetParent === null`, e.g. the `lg:hidden` trigger after a resize), the
  drawer focuses the element matching `fallbackFocus` instead (the shell passes `#contenido`, which has
  `tabindex="-1"`); without the prop, focus is left on `<body>`.
- **Scroll lock**: daisyUI's `:root:has(.modal[open])`, like every other dialog; it is released by `close()`.
  `onBeforeUnmount` calls `close()` if the dialog is still open, so an unmount mid-transition never leaves the page
  locked (and `useOpenModal` already ignores dialogs removed from the document).
- **Toasts**: nothing to do. The dialog carries the `open` attribute from `showModal()` until `close()`, including the
  closing phase, so `useOpenModal` teleports the toast stack into it and back out; the `Teleport v-if` shape of
  `AppToast` is untouched.

*Alternative considered*: rely only on daisyUI's `transition: overlay allow-discrete` exit. Rejected: it is silent on
browsers without discrete transitions, cannot be asserted in happy-dom, and the plan asks for the dialog to stay open
until the closing transition ends.

*Alternative considered*: the daisyUI `drawer` with `drawer-end`/bottom tricks. Rejected: it is a sidebar pattern with
no bottom variant, and it is not in the top layer (the reason the shell had to manage `inert`, Escape and scroll).

### D7. `app/AppMobileMenu.vue`: a phone layout, not the sidebar

Props `badges?: Partial<Record<string, number>>`; emits `navigate` and, once mounted, `ready` (it arrives lazily, so the
shell uses it to move focus to the first link). Content:

- `<nav aria-label="Secciones">` with a `<ul class="grid grid-cols-3 gap-2 sm:grid-cols-4">`; each item is a
  `NuxtLink` (`min-h-18`, column: icon `size-6`, label `text-sm`), `aria-current="page"` and `bg-primary/10
  text-primary` style when `isNavActive(item, route.path)`; the first link carries `data-autofocus`. A badge
  (`badge badge-primary badge-sm`) sits on the icon corner when `badges[item.to] > 0`, with the count also in the
  link's accessible name through `aria-label` («Solicitudes, 3 pendientes»; the badge itself is `aria-hidden`).
- The same filter as the sidebar. It is extracted once into `app/composables/useNavItems.ts`
  (`navItems.filter(role && router.resolve(item.to).matched.length > 0)`) and used by both `AppSidebar` and
  `AppMobileMenu`, so the two cannot drift (rule IV: shared rules live once). `AppSidebar`'s markup is not touched.
- Account block under a `divider`: `UserAvatar` + name + e-mail (plain text), then three full-width rows, each
  `min-h-11`: `NuxtLink to="/perfil"` «Mi perfil», `ThemeToggle with-label`, `button` «Cerrar sesión»
  (`useAuthClient().logout`). Plain links and buttons: no `role="menu"`, no teleport, no nested popover.
- Every link's click emits `navigate` (the shell also closes on `router.afterEach`; the emit covers a tap on the
  current page, which triggers no navigation).

### D8. Shell integration

- `AppShell` drops the checkbox, `drawer`/`drawer-content`/`drawer-side`/`drawer-overlay`, `onKeyStroke('Escape')`,
  `useScrollLock`, the `inert` toggling, `focusFirstLinkWhenVisible` and the `opener` bookkeeping. The frame becomes
  `lg:grid lg:grid-cols-[auto_minmax(0,1fr)]` with the sidebar wrapper `hidden lg:block lg:sticky lg:top-0 lg:h-dvh
  lg:overflow-hidden` (`display: none` below `lg` removes it from tab order and the accessibility tree) and the
  content column as today. `--app-sidebar-w` stays on the root.
- State stays `mobileOpen`; kept: `router.afterEach → false` and `watch(isDesktop) → false` (never set to true by a
  resize, so returning to mobile does not reopen).
- `<BottomDrawer id="app-mobile-menu" :open="mobileOpen" title="Menú" close-label="Cerrar menú"
  fallback-focus="#contenido" @close="mobileOpen = false">` wraps `<LazyAppMobileMenu v-if="menuOpened" :badges
  @navigate @ready="drawer.focusContent()">`, where `menuOpened` turns true on the first open and never goes
  back: the content must stay mounted through the closing animation and reopen instantly.
- `AppTopbar` gets `menuOpen: boolean` and sets `aria-expanded`, `aria-controls="app-mobile-menu"` and
  `aria-haspopup="dialog"` on the trigger; it still emits `toggleMenu`.

### D9. JS budget

Routes change only through the shared shell. `BottomDrawer` (a dialog wrapper, no dependency) is the only code added
to the shared chunk; `AppMobileMenu` is a `Lazy*` chunk behind `menuOpened`. To avoid a blank sheet on the first tap,
the shell imports the component's module once from `onNuxtReady` (after hydration, when idle), only when below `lg`
(`prefetchComponents` only covers globally registered components). Measured on `/peticiones`: 179 KB gzip before,
181 KB after. The removed shell logic
(scroll lock, inert, focus loop) offsets part of the addition. `test/e2e/performance.spec.ts` (250 KB) is the gate;
`bun run analyze` is used if it moves by more than a few KB.

### D10. Tests are rewritten around behavior

Old assertions on `input.drawer-toggle.checked`, `.drawer-content[inert]`, `document.body.style.overflow` and
`.drawer-side` are replaced, not adapted: component tests assert `dialog#app-mobile-menu` `open` / `data-phase`, the
trigger's `aria-expanded`, `document.activeElement` and emitted events; e2e asserts visibility by role, focus, that
the page behind does not scroll, and geometry of the bottom stack (`getBoundingClientRect` of bar, trays and selection
bar: ordered and non-overlapping). happy-dom has partial `<dialog>` support and fires no `transitionend`:
`BottomDrawer.spec.ts` stubs `showModal`/`close` when missing (as `ConfirmDialog.spec.ts` does), dispatches
`transitionend` by hand and uses fake timers for the fallback.

## Risks / Trade-offs

- [Fixed bar behind the virtual keyboard on some browsers] → D4 `visualViewport` inset; checked on a real phone or
  device emulation in the group's browser verification; the e2e only asserts the field is in the viewport when focused.
- [`transitionend` never fires (hidden tab, interrupted transition)] → timeout fallback and a generation token; the
  reduced-motion path does not wait at all.
- [The trigger is hidden when the dialog closes after a resize, so native focus restore lands on a `display: none`
  element] → `fallbackFocus` moves focus to `main#contenido`.
- [Between `sm` and `lg` trays and selection bars change look (stacked instead of side by side)] → intended by the
  contract; called out in the proposal; verified at 800 px.
- [First tap before the lazy chunk arrives shows an empty sheet for a moment] → idle prefetch (D9); the sheet's header
  and «Cerrar menú» are in `BottomDrawer`, so it is always dismissible, and focus moves to the first link when the
  content mounts.
- [Many class literals edited in six files can drift] → the stack table in D3 is copied into `AGENTS.md`, and the e2e
  geometry test covers each bar.
- [Old e2e selectors (`.drawer-side`) silently pass on desktop-only assertions] → `grep` for `drawer-` across `test/`
  is a task; none may remain.

## Migration Plan

Pure front-end change, no data or configuration: deploy with the normal PR flow; roll back by reverting the PR.

