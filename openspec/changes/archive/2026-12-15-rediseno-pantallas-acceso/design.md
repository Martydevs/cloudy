# Design

## Context

See proposal.md (Why). Current state, observed in the code:

- `app/layouts/auth.vue` is a centred `card` (`max-w-md`) on `base-200` with the logo link, `ThemeToggle` and `<AppToast />`.
  It has no `main` landmark. Five pages use it: `login`, `registro`, `recuperar`, `restablecer` (all through `AuthForm`) and
  `pendiente` (own markup with an `aria-live` region present from the SSR).
- `app/components/auth/AuthForm.vue` is generic over the field record, validates with `useFormSchema` (Regle + zod/mini),
  renders `legend > h1|h2`, one `label` + `input.input.w-full` per field, error/hint paragraphs, a hydration gate on the
  submit button and a guard against `blur` after unmount. `app/pages/perfil.vue` reuses it with `headingLevel = 2` for two
  forms (name, change password).
- Tests select fields by their `label` text (`test/nuxt/auth-forms.spec.ts`, `test/nuxt/pages-app.spec.ts`) and, in e2e,
  with `getByLabel` (`test/e2e/setup/fixtures.ts`, `test/e2e/auth-roles.spec.ts`). Playwright's `getByLabel` is a
  case-insensitive substring match that also matches `aria-label`. `test/e2e/responsive-theme.spec.ts` already audits the
  public routes (44 px targets, horizontal overflow, contrast) at several viewports in both themes.
- The artwork master is `Luminous Orange Sunset Over Cloudy Mountains.png`, **1452 × 1083 px** (≈ 4:3), 2.4 MB, untracked.
  The sun sits at roughly 70 % / 50 % of the image. `sharp` 0.35.5 is in `node_modules` (transitive, not in `package.json`).

## Goals / Non-Goals

**Goals:**
- One frame for all access pages, in the layout, so pages keep only their own content.
- Desktop LCP comes from one small, preloaded, cache-immutable image; phones download nothing extra.
- Field polish (icons, password toggle) lives once in `AuthForm` and does not break Mi perfil or any selector strategy
  the tests rely on beyond the password-label fix described below.

**Non-Goals:**
- Pixel parity with the mockups (spacing, typography weights, button gradients).
- Any change to `useAuthClient`, `auth-errors`, `form-schemas`, middleware or server code.
- Responsive art direction (a different crop per breakpoint) or a phone hero.

## Decisions

### D1. The frame lives in `app/layouts/auth.vue`

The root becomes `min-h-dvh lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(24rem,3fr)]`. Children, in DOM order:

1. The form column, `<main id="contenido">` with `bg-base-100`: a header row (`NuxtLink` + `AppLogo`, `ThemeToggle`), then
   the slot centred vertically in a `w-full max-w-md` box (`px-4 sm:px-8 py-8`). It scrolls with the page.
2. `<AuthHero class="hidden lg:block lg:order-first lg:sticky lg:top-0 lg:h-dvh" />`.

`<AppToast />` stays. The old `card`/`base-200` goes. DOM order puts the form first, so keyboard and screen-reader users
reach it immediately; the hero is visually first from `lg` only through `order-first`, and it has nothing focusable.
`7fr / 3fr` gives exactly 70/30 once 30 % ≥ 24 rem (from 1280 px); between 1024 and 1279 px the `minmax(24rem, …)` floor
wins (≈ 62/38 at 1024) so the form never has less than 384 px. `h1` stays inside each page (the form's legend or the
page's own heading), so the layout adds no heading.

*Alternative rejected*: each page wrapping itself in a split component — five copies of the same frame and easy drift.

### D2. Hero image: static AVIF/WebP, media-gated `<picture>`, preloaded on desktop only

`app/components/auth/AuthHero.vue` (decorative, `aria-hidden="true"`):

```html
<picture>
  <source media="(min-width: 64rem)" type="image/avif" :srcset="`${avif960} 960w, ${avif1440} 1440w`" :sizes="SIZES">
  <source media="(min-width: 64rem)" type="image/webp" :srcset="`${webp960} 960w, ${webp1440} 1440w`" :sizes="SIZES">
  <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="" fetchpriority="high" decoding="async"
       class="size-full object-cover object-[70%_55%]">
</picture>
```

- Below `lg` no `source` matches, the browser picks the 1×1 data URI and **fetches nothing**. A plain `hidden lg:block`
  on a normal `<img>` would still download it.
- `SIZES = "max(70vw, 134vh)"`: with `object-cover` in a full-height cell the rendered width is driven by the height on
  most landscape screens (at 1440 × 900 the cell is 1008 × 900 and a 4:3 image covers it at ≈ 1207 px wide). Browsers
  that cannot parse `max()` in `sizes` fall back to `100vw`, which only picks the larger file.
- `useHead` adds `<link rel="preload" as="image" type="image/avif" media="(min-width: 64rem)" imagesrcset=… imagesizes=…
  fetchpriority="high">` because the hero is the desktop LCP element; the `media` attribute keeps phones from preloading.
- Files are imported from `app/assets/img/auth/` so Vite fingerprints them (immutable cache) and the preload and the
  `<picture>` use the same URLs.
- *Found during implementation*: Nuxt records imported files as `assets` of the importing chunk (the `auth` layout) in its
  build manifest and the renderer emits resource hints for them, so every viewport downloaded all four files. A
  `build:manifest` hook in `nuxt.config.ts` removes the `sunset-*` files from every chunk's `assets` (Nuxt's documented hook
  for customising the manifest). Fingerprinting and caching are unchanged; the only hint left is the component's own
  media-gated preload. The e2e (`test/e2e/auth-pages.spec.ts`) asserts no request below `lg` and a single AVIF at 1440 px.
- Variants and budgets (widths never exceed the 1452 px master):

  | File | Width | Budget |
  |---|---|---|
  | `sunset-960.avif` | 960 | ≤ 90 KB |
  | `sunset-1440.avif` | 1440 | ≤ 180 KB |
  | `sunset-960.webp` | 960 | ≤ 150 KB |
  | `sunset-1440.webp` | 1440 | ≤ 300 KB |

- Generation is a one-off command, not committed and not a `package.json` script, using the `sharp` already in
  `node_modules` (repeatable from this record): `resize({ width })`, AVIF `quality: 50, effort: 6`, WebP `quality: 72,
  effort: 6`; lower the quality in steps of 5 if a file misses its budget. The output is reviewed by eye at 1920 px
  (painterly brush texture must not band). `ffmpeg` (`libaom-av1` / `libwebp`) is the fallback if `sharp` is unavailable.

*Alternatives rejected*: `@nuxt/image` / ipx (a new module; AGENTS.md keeps it out because media is private, and this one
static asset does not justify it); shipping the PNG (2.4 MB as LCP); CSS `background-image` (no `type` fallback, cannot be
media-gated as cleanly, harder to preload with a matching candidate); putting the files in `public/` (no fingerprint, so
no immutable cache).

### D3. Themes

The form column and every control use daisyUI semantic classes only (`bg-base-100`, `text-base-content`, `btn-primary`,
`input`, `link-primary`, `divider`), so `cloudy` and `cloudy-light` apply unchanged and the contrast already verified in
`globals.css` holds. The artwork is the same in both themes and carries no text, so it has no contrast requirement. No
gradients or glows (the themes use `--depth: 0`).

### D4. `AuthForm` polish

- `FormField` gains `icon?: string` (a lucide name). Each field's input sits in a `relative` wrapper; the input **keeps**
  its id, `input w-full`, `aria-invalid` / `aria-describedby` and gets `ps-11` when there is an icon. The icon is an
  absolutely positioned, `pointer-events-none`, `aria-hidden` `<Icon>`.
  *Rejected*: daisyUI's `label.input` wrapper — the field would get a second `label` element whose text includes the
  toggle, polluting the accessible name, and the test helpers (and the e2e 44 px sweep) look for the `input` element.
- Password fields always get a toggle: `<button type="button" class="btn btn-ghost btn-square absolute inset-y-0 end-0">`
  (45 px, the theme's control height), `aria-pressed`, `aria-controls` = the input id, `aria-label` =
  `Mostrar|Ocultar ${lowerFirst(field.label)}` («Mostrar contraseña», «Mostrar confirmar contraseña», «Mostrar nueva
  contraseña», «Mostrar contraseña actual»). The input gets `pe-11`. Toggling flips only that input's `type`
  (`password` ↔ `text`); `type="button"` prevents submit; `@mousedown.prevent` keeps focus and caret in the input when
  clicked. State is a local `reactive` set of shown field names, so it resets on unmount and is never stored.
  This refines the plan's single «Mostrar contraseña» name: registration has two password fields and identical names
  would be ambiguous for screen-reader users and for `getByRole('button', { name })`.
- New scoped slot per field, `after-<name>`, rendered after the field's error/hint (login uses it for the forgot link).
- The legend gets `text-2xl font-bold` when `headingLevel === 1`, and keeps today's `text-xl` at level 2 (Mi perfil).
- Unchanged: `novalidate`, `method="post"`, the hydration gate, the blur-after-unmount guard, `normalize`, focus on the
  first invalid field, the `intro` and `footer` slots and the submit button (`btn btn-primary w-full`, spinner).

### D5. Pages

- `login.vue`: icons `lucide:mail` / `lucide:lock`; `intro` «Inicia sesión para entrar al drive del equipo.»; the
  `after-password` slot holds a right-aligned «¿Olvidaste tu contraseña?» link (`min-h-11 inline-flex items-center`); footer
  «¿No tienes cuenta? Regístrate», then `<div class="divider">¿Eres invitado?</div>` and the outline `btn-block` «Enviar
  archivos». Script logic untouched.
- `registro.vue`: icons `lucide:user`, `lucide:mail`, `lucide:lock`, `lucide:lock-keyhole`; intro and hint unchanged.
- `recuperar.vue`, `restablecer.vue`, `pendiente.vue`: their stand-alone `h1`s move from `text-xl font-semibold` to
  `text-2xl font-bold`. `restablecer` and `recuperar` may add `lucide:lock` / `lucide:mail` icons (same rule as above).
  Nothing else changes.

### D6. Responsive rules

- `< lg`: single column, content `max-w-md` centred, no hero, no horizontal scroll at 360 px, nothing smaller than the
  default `btn`/`input` (the theme toggle is a `btn-square`, 45 px).
- `lg`–`xl`: hero + form column ≥ 24 rem. `≥ xl`: 70/30.
- Short viewports: the document scrolls; the hero is `sticky top-0 h-dvh`, so it stays covering the viewport.
- No animation is added, so `prefers-reduced-motion` needs nothing new. Focus stays the global `:focus-visible` ring.

### D7. Performance and the 250 KB JS budget

`/login`, `/registro`, `/recuperar`, `/restablecer` and `/pendiente` change. No JS dependency is added; the new code is
one small component, a few icon names (lucide icons are served from the server bundle like elsewhere) and a toggle
state, so each route stays far under 250 KB gzip (today the heaviest route is ≈ 158 KiB and the access routes are
lighter). This is checked with `bun run analyze` during verification. Images are not JS: phones download zero extra
bytes; desktop downloads one ≤ 180 KB AVIF, preloaded as the LCP element. The hero cell has its own fixed height, so it
causes no layout shift and the form column never waits for it.

### D8. Documentation

`AGENTS.md` gets one Known-gotchas entry: the access frame (70/30 with the 24 rem floor from `lg`, form first in DOM,
the data-URI trick so phones do not download the hero, the asset table and how to regenerate it, the password toggle's
naming rule and why e2e must use `getByLabel(..., { exact: true })` for password labels, why `label.input` is not used).
No second governance file.

## Risks / Trade-offs

- [The toggle's name contains «contraseña», so `getByLabel('Contraseña')` in e2e also matches the button and fails
  Playwright's strict mode] → every e2e password-label selector uses `{ exact: true }` (`login()` in
  `test/e2e/setup/fixtures.ts`, `registerViaUi`'s «Confirmar contraseña», `test/e2e/auth-roles.spec.ts`, and any
  «Nueva contraseña» / «Contraseña actual» lookup). Component tests select by the `label` element and are unaffected.
- [AVIF banding on the painterly texture at the chosen quality] → visual check at 1920 px during generation; raise the
  quality within the budget or fall back to a higher WebP share.
- [`max()` in `sizes` unsupported in an old browser] → falls back to `100vw`, which only selects the 1440 file.
- [Between 1024 and 1279 px the split is not 70/30] → intentional and stated in the spec (24 rem floor).
- [A password made visible on a shared screen] → it only shows on an explicit action, resets on navigation and is never
  persisted; this is the common, accepted pattern.
- [Browser autofill styling inside the padded input] → checked in the browser verification in both themes.

## Migration Plan

Pure front-end change: deploy as usual; rollback is reverting the PR. No data, environment variable or migration.
The untracked master PNG and mockups stay out of every commit; moving or deleting them is for a person.
