# Proposal

## Why

The access screens (`/login`, `/registro`, `/recuperar`, `/restablecer`, `/pendiente`) are a small centred card on a
flat `base-200` background. They are the first thing every team member sees and they look like a placeholder next to
the rest of Cloudy. The team has a landscape artwork (sunset over cloudy mountains) and two mockups (login and
registration, dark and light) that show the intended direction: the artwork filling most of the screen on desktop and a
clean form column beside it. This change brings that direction into the product **without touching how authentication
works**; the mockups are inspiration, not a pixel target.

## What Changes

- **New access frame (the shared `auth` layout)**: on desktop the artwork takes ~70 % of the width and the form column
  ~30 % (exactly 70/30 from 1280 px; between 1024 and 1279 px the form column keeps at least 24 rem). Below 1024 px the
  page is form-only: **no image, and the image is not downloaded**. The form column keeps the logo (link to `/`) and the
  theme toggle, and gains a `main` landmark. All five pages that use the layout get the frame.
- **Optimised artwork**: the 2.4 MB PNG master becomes static AVIF and WebP files at two widths, inside a size budget,
  decorative (hidden from assistive technology) and identical in both themes. The form column uses only theme tokens, so
  dark (`cloudy`) and light (`cloudy-light`) keep working as today.
- **Form polish in the shared `AuthForm`**: optional decorative leading icons per field, and every password field gets a
  keyboard-operable «Mostrar / Ocultar» toggle. Access pages get a larger title. Mi perfil's forms (which reuse
  `AuthForm`) get the toggle too and otherwise stay as they are.
- **Login and registration**: friendly subtitle under the title, icons on every field, «¿Olvidaste tu contraseña?» placed
  under the password field, the guest entry («¿Eres invitado?» → «Enviar archivos») kept under a labelled divider.
- **Recovery, reset and pending pages**: inside the new frame; their stand-alone headings align with the new title style.
  Their logic and copy do not change.
- **Unchanged on purpose**: sign-in, sign-up, recovery and reset flows, validation rules and messages, the safe-redirect
  rule, pending-account routing, error mapping, page titles, and the single `h1` per page.

### Out of scope

- Every mockup element without a feature behind it: «Remember me», Google / GitHub sign-in, the terms-of-service
  checkbox, the «or sign in with» divider, gradient or glowing buttons. Adding any of them would be new auth behaviour.
- Server, Neon Auth, API or database changes of any kind (no endpoint, no migration).
- The logo, the dashboard layouts, `/upload` (public layout) and `/acceso-denegado`.
- The untracked source files (`Luminous Orange Sunset Over Cloudy Mountains.png`, `login-register-mockups/`): they are
  never committed; where they end up is for a person to decide.

### New dependency (AGENTS.md principle II)

None. The artwork variants are generated once with the `sharp` already present in `node_modules` through the Nuxt
toolchain (not added to `package.json`) and committed as static files; no image module (`@nuxt/image`) and no external
service.

## Capabilities

### New Capabilities

- `auth-pages`: how the access screens are laid out (desktop split, phone form-only, themes), how their fields behave
  (decorative icons, password visibility toggle) and which existing authentication behaviour they must preserve.

### Modified Capabilities

- None (`openspec/specs` is empty).

## Impact

- **UI**: `app/layouts/auth.vue` (rewritten), new `app/components/auth/AuthHero.vue`, `app/components/auth/AuthForm.vue`
  (icon, password toggle, per-field slot, title size), `app/pages/login.vue`, `app/pages/registro.vue`,
  `app/pages/recuperar.vue`, `app/pages/restablecer.vue`, `app/pages/pendiente.vue`; `app/pages/perfil.vue` only inherits the
  toggle.
- **Assets**: new `app/assets/img/auth/` with four image files (AVIF and WebP, two widths each).
- **Tests**: `test/nuxt/auth-forms.spec.ts`, `test/nuxt/pages-app.spec.ts` (or a new layout spec), a new or extended e2e
  spec for the frame, and password-label selectors in `test/e2e/setup/fixtures.ts` and `test/e2e/auth-roles.spec.ts`
  (the toggle's name contains «contraseña»).
- **Docs**: `AGENTS.md` (Known gotchas).
- **Performance**: no JS dependency; phones download nothing extra; desktop gets one optimised image as its LCP.
