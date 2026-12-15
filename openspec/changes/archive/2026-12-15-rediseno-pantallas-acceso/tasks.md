# Tasks

Branch: `rediseno-pantallas-acceso`. The untracked master PNG and `login-register-mockups/` are read, never committed,
moved or deleted. Browser checks use `bun run dev` with `.env.development` only, no destructive steps and no sign-in
storms (Neon Auth lockout). E2E runs leave ~5 min between them.

## 1. Hero artwork

- [x] 1.1 Generate `app/assets/img/auth/sunset-960.avif`, `sunset-1440.avif`, `sunset-960.webp`, `sunset-1440.webp` from the
      master with a one-off, uncommitted `sharp` command (settings in design D2); verify with `ls -l` that each file is within
      its budget (≤ 90 / 180 / 150 / 300 KB) and no width exceeds 1452 px, and check the 1440 AVIF by eye for banding.
- [x] 1.2 `app/components/auth/AuthHero.vue`: `aria-hidden` media-gated `<picture>` (AVIF then WebP sources with
      `media="(min-width: 64rem)"`, `sizes="max(70vw, 134vh)"`), data-URI `<img alt="">`, `object-cover` aimed at the sun,
      and the desktop-only `useHead` preload (design D2); verify `bun run typecheck`.
- [x] 1.3 Component test (new `test/nuxt/AuthHero.spec.ts`): root is `aria-hidden`, both sources carry
      `media="(min-width: 64rem)"` with the right `type`, the `img` `src` is a data URI and `alt=""`, and the preload link has
      the same `media`; verify `bun run test:nuxt`.
- [x] 1.4 Definition of done: `bun run typecheck`, `bun run test:unit`, `bun run test:nuxt` green.

## 2. Access frame (layout)

- [x] 2.1 Rewrite `app/layouts/auth.vue` as in design D1 (grid `minmax(0,7fr)_minmax(24rem,3fr)` from `lg`, form column
      `<main id="contenido">` first in DOM with logo link + `ThemeToggle` + centred `max-w-md` slot, `AuthHero` with
      `hidden lg:block lg:order-first lg:sticky lg:top-0 lg:h-dvh`, `<AppToast />` kept); verify `bun run typecheck`.
- [x] 2.2 Component test (layout, in `test/nuxt/pages-app.spec.ts` or a new `test/nuxt/AuthLayout.spec.ts`): one `main`, the
      slot rendered inside it before the hero in DOM order, the hero `aria-hidden`, logo link to `/` and theme toggle present;
      verify `bun run test:nuxt`.
- [x] 2.3 E2E (new `test/e2e/auth-pages.spec.ts`, no sign-in): at 1440 × 900 and 1280 × 800 the hero / form widths are
      70 % / 30 % (±1 %); at 1024 the form column is ≥ 384 px; at 360 no hero is visible, no request to an
      `/sunset-` file is made and there is no horizontal overflow; at 1440 the hero is an AVIF ≤ 180 KB (response size);
      a tall registration form on 1280 × 600 scrolls vertically only. Verify `bun run test:e2e` on that file, then confirm
      the existing `responsive-theme.spec.ts` public-route audit (targets, overflow, contrast) still passes for the five pages.
- [x] 2.4 Definition of done: `bun run typecheck`, `bun run test:unit`, `bun run test:nuxt`, `bun run test:e2e` green;
      then the browser check of the frame on `/login`, `/registro`, `/recuperar`, `/restablecer` (with and without a token)
      at 360 px, 1024 px and 1440 px, dark and light: split ratio, no hero and no hero request at 360 (Network panel),
      keyboard order (logo → theme → form), visible focus, console clean. Report results before ticking.

## 3. Field polish in `AuthForm`

- [x] 3.1 `app/components/auth/AuthForm.vue`: `icon` on `FormField`, relative field wrapper with decorative icon and `ps-11`,
      password toggle (`type="button"`, `btn btn-ghost btn-square`, `aria-pressed`, `aria-controls`, name «Mostrar|Ocultar
      <label in lower case>», `pe-11`, focus kept on the input), `after-<name>` slot, `text-2xl font-bold` legend at
      heading level 1 only (design D4); verify `bun run typecheck`.
- [x] 3.2 Component tests (`test/nuxt/auth-forms.spec.ts`): icons are `aria-hidden` and do not change the label; each
      password field has its own toggle with the right name; toggling flips only that input's `type`, flips `aria-pressed`
      and the name, keeps the value and does not emit `submit`; the state resets after remount; the `after-<name>` slot
      renders after its field; heading level 2 keeps `text-xl`. Existing assertions stay green unchanged. Verify
      `bun run test:nuxt`.
- [x] 3.3 E2E selectors: use `getByLabel(..., { exact: true })` for every password label (`login()` and `registerViaUi`
      in `test/e2e/setup/fixtures.ts`, `test/e2e/auth-roles.spec.ts`, and any «Nueva contraseña» / «Contraseña actual»
      lookup found with `grep -rn "ontraseña" test/e2e`); add to `test/e2e/auth-pages.spec.ts` a real-browser toggle check
      on `/registro` (keyboard activation, `type`, `aria-pressed`, value kept, no navigation). Verify `bun run test:e2e`.
- [x] 3.4 Definition of done: `bun run typecheck`, `bun run test:unit`, `bun run test:nuxt`, `bun run test:e2e` green;
      then the browser check of the toggle and icons on `/registro`, `/restablecer` and Mi perfil (change-password form)
      at 360 px and 1440 px, dark and light: 44 px targets, focus ring on the toggle, autofill styling, error state
      with icon, console clean. Report results before ticking.

## 4. Pages

- [x] 4.1 `app/pages/login.vue`: icons, intro «Inicia sesión para entrar al drive del equipo.», forgot link in
      `after-password`, footer «¿No tienes cuenta? Regístrate», `divider` «¿Eres invitado?» + «Enviar archivos» (design D5);
      script untouched. Verify `bun run typecheck`.
- [x] 4.2 `app/pages/registro.vue`: icons on the four fields, intro and hint unchanged. `recuperar.vue`, `restablecer.vue`,
      `pendiente.vue`: stand-alone `h1` to `text-2xl font-bold` (optional field icons on `recuperar` / `restablecer`); no
      logic or copy change. Verify `bun run typecheck`.
- [x] 4.3 Component tests (`test/nuxt/pages-app.spec.ts`, `test/nuxt/auth-forms.spec.ts`): login shows the subtitle, the
      forgot link to `/recuperar` right after the password field, the «¿Eres invitado?» divider and «Enviar archivos» to
      `/upload`; no «Recordarme», third-party or terms control on login or registro; existing redirect, pending, error
      and neutral-recovery tests stay green, adjusted only if wording around them moved. Verify `bun run test:nuxt`.
- [x] 4.4 E2E (`test/e2e/auth-pages.spec.ts`): «Enviar archivos» reaches `/upload`; empty submit focuses «Correo
      electrónico» without a request. Existing `auth-roles.spec.ts` (wrong password, safe redirect, `//evil.com`) and
      `users.spec.ts` (pending flow) stay green. Verify `bun run test:e2e`.
- [x] 4.5 Definition of done: `bun run typecheck`, `bun run test:unit`, `bun run test:nuxt`, `bun run test:e2e` green;
      then the browser check of `/login`, `/registro`, `/recuperar` (form and «Revisa tu correo» states), `/restablecer`
      (form and expired states) and `/pendiente` (one pending test account, no extra sign-ins) at 360 px, 768 px,
      1280 px and 1920 px, dark and light: loading (submit spinner, mocked slow response with `page.route`), error (field
      errors and server alert), content; keyboard order, visible focus, console clean; compared with the mockups for
      spirit, not pixels. Report results before ticking.

## 5. Documentation

- [x] 5.1 `AGENTS.md`: one Known-gotchas entry for the access frame (design D8) and the layout row in "Project layout" if
      it lists layouts; verify the entry names the asset paths and regeneration settings that exist in the repo.
- [x] 5.2 `openspec validate rediseno-pantallas-acceso --strict` passes.

## 6. Integration checks

- [ ] 6.1 Full set: `bun run typecheck`, `bun run build`, `bun run test:unit`, `bun run test:nuxt`, `bun run test:e2e`
      (including `performance.spec.ts` and `responsive-theme.spec.ts`), `bun run test:coverage` (≥ 92 % gate). Report the
      numbers.
- [x] 6.2 `bun run analyze`: initial JS of `/login` and `/registro` ≤ 250 KB gzip and not noticeably above the
      `development` branch; record the figures. Recorded (gzip, entry + layout + page closure from the build manifest):
      `/login` 152.8 KB, `/registro` 152.6, `/recuperar` 152.7, `/restablecer` 161.8, `/pendiente` 148.2; whole `auth` layout
      chunk 1.03 KB. No `development` build was made for a side-by-side figure.
- [x] 6.3 Final browser pass at 360 px and ≥ 1280 px, dark and light, across the five access pages; `git status` shows no
      tracked change to the master PNG or the mockups (they stay untracked). Report results before ticking.

Nothing in this change is «for a person» except deciding where the untracked master PNG and `login-register-mockups/`
live (moving or deleting them is not done by an agent). No migration.

## Workflow follow-up

- Open the PR from `rediseno-pantallas-acceso` to `main` after review (commit and push only with the person's approval).
- Archive the change once merged and verify the archived `auth-pages` spec.
