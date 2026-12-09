# Tasks

Apply the spec and design together. Do not run destructive operations. No migrations are required.

## 1. Copy the displayed song lyrics

- [x] 1.1 Add the native secondary «Copiar letra» action in `SongActions.vue` and its labels and toast messages in `app/utils/messages.ts`. Verify with `test/nuxt/SongActions.spec.ts`: exact output `Verso uno\nVerso dos\n\nCoro` without title, artist, or trailing newline; replacement of the song prop and copying its refreshed lyrics; success only after a resolved write; manual-copy error and no success on both unsupported access and a rejected write; full text still copied for a 301-line song and while presentation generation is busy.
- [x] 1.2 Add a focused Canciones e2e case using the existing editor login fixture and test environment/stub. Give Chromium clipboard permissions for the test origin, activate «Copiar letra» through its accessible button, and assert the real clipboard contains the exact fixture text and the success toast is visible. Assert the action triggers no song API call or presentation download. Keep clipboard permissions scoped to the test context.
- [ ] 1.3 Run `bun run typecheck`, then `bun run test:unit`, `bun run test:nuxt`, `bun run test:e2e`, and `bun run test:coverage` as the group-end gate. Verify the production build and check the `/canciones/[id]` initial JS against the 250 KB gzip budget with `bun run analyze`.
- [x] 1.4 After automated checks pass, run `bun run dev` and verify in a real browser at 360 px and at least 1280 px, in both themes. Check loading, absent-song (404), error/retry, and loaded states; confirm keyboard Tab and activation, visible focus, touch sizing and no horizontal overflow. Copy a loaded song, paste into a plain-text field, and compare all lines and stanza spacing with the display. Exercise a refreshed song, a disabled presentation action, and a denied clipboard write; confirm the manual-copy error, no false success, and no unexpected console errors. Record the outcomes and reasons for any skipped checks before marking the tasks complete.

Apply the project definition of done at each implementation checkpoint: typecheck first, then covering unit, Nuxt and user-story e2e checks, then browser verification. At group end include coverage and the build/budget checks before the final browser pass.

### Verification outcomes

- `bun run typecheck` passed. Unit (1,705 tests) and Nuxt (1,505 tests, including the copy cases) passed with a fresh generated Nuxt build directory after the default Windows font cache failed with `EPERM`. The workaround did not change assertions or thresholds. Typecheck and the final focused Canciones rerun (56 tests) passed after the e2e assertion was adjusted for Windows clipboard CRLF.
- `bun run analyze` completed the production build. The entry, dashboard layout, song detail, and their deduplicated static imports total 188,972 bytes (184.54 KiB) of gzip JavaScript, below the 250 KB budget.
- `bun run test:coverage` passed on retry with four workers and unchanged timeouts and thresholds: 3,210 tests across 193 files; 96.88% statements, 92.68% branches, 94.94% functions, 97.85% lines.
- The new Chromium e2e case is implemented but the formal e2e suite was not run: global setup truncates the test branch and teardown can delete test storage objects. Task 1.3 remains open until a person runs `bun run test:e2e --run` against the disposable test environment and reports the result.
- Real Chromium verified the existing development server with browser-scoped API fixtures; a second `bun run dev` could not start because that server already held the Nuxt lock. This browser pass was run despite the blocked automated gate. At 360 and 1280 px in both themes, Tab showed a focus outline, Enter copied, the target was 45 px tall, and the page did not overflow horizontally. Native Ctrl+V into a separate plain-text field matched the displayed stanzas exactly, including after refresh and for a 301-line song with presentation disabled. Loading, 404 and HTTP 500 hid the action; retry restored it. Denied clipboard permission showed the manual-copy error without success. Copy issued no song API requests or downloads; the only console errors were the intentionally injected HTTP failures.

## 2. Keep recent history close to the lyrics

- [x] 2.1 Make `SongLyrics` a height-limited, keyboard-scrollable section with an opaque sticky «Letra» header. Keep lyric text and short-song sizing unchanged. Extend the existing mobile browser test to cover keyboard scrolling, the sticky heading and the next section.
- [ ] 2.2 Verify with typecheck, covering tests, coverage and the formal user-story e2e gate. In Chromium at 360 px and 1280 px in both themes, verify the long panel scrolls to the last line with the header in place, the short panel does not overflow, and recent history remains below without horizontal overflow.

### Lyrics panel verification

- Typecheck passed, as did 59 focused Canciones tests and the full coverage run (3,210 tests; 96.88% statements, 92.68% branches, 94.94% functions, 97.85% lines).
- Chromium on the development server with browser-scoped fixtures passed at 360 px and 1280 px in both themes. The long panel capped at 333 px and 360 px respectively; Tab showed a visible focus outline, End reached the last line without moving the page, and the header stayed pinned. Short lyrics did not overflow, history started 24 px below the panel, and there was no horizontal overflow. A real paste from the scrolled panel still included all 301 lines.
- Formal e2e remains blocked by the same destructive setup as task 1.3.

## 3. Expand or compact the lyrics from their header

- [x] 3.1 Add the sticky-header resize button and verify that it switches between the compact and expanded caps without changing the lyric text or adding space to short songs. Cover the control state in Nuxt and both rendered sizes in the mobile e2e case.
- [ ] 3.2 Verify typecheck, the covering tests, coverage, and the formal e2e gate. In Chromium, check both modes, visible keyboard focus, the sticky header and short lyrics at 360 px and 1280 px in both themes.
- [x] 3.3 Make the resize control icon-only. Verify that the expand and shrink glyphs swap, accessible action names remain, and the button has a full-size touch target.
- [x] 3.4 Make the resize control easier to notice: a full-size `btn-primary btn-soft` with icon and visible text («Ampliar letra» / «Compactar letra») replaces the icon-only ghost button (supersedes 3.3). Cover the visible text, the absence of a redundant `aria-label`, and `aria-expanded` in `test/nuxt/SongLyrics.spec.ts`; the e2e mobile case keeps locating it by accessible name.

### Resize verification

- Typecheck, 60 focused Canciones tests, and the full coverage run passed (3,211 tests; 96.88% statements, 92.69% branches, 94.95% functions, 97.85% lines).
- `bun run analyze` completed the production build after the resize change: `/canciones/[id]` uses 189,232 bytes (184.80 KiB) of initial gzip JavaScript, below budget.
- Chromium with browser-scoped fixtures passed at 360 px and 1280 px in both themes. The long panel went 333 → 555 → 333 px at 360 px and 360 → 600 → 360 px at 1280 px. Short songs did not grow. The top-right control was 45 px high, kept visible keyboard focus across Enter and Space activation, and stayed with the sticky header at the end of the lyrics. History remained 24 px below the panel, with no horizontal overflow or unexpected console errors. A real paste still included every line.
- Formal e2e remains blocked by the same destructive setup as task 1.3.

- Icon-only follow-up: typecheck and 49 focused Nuxt tests passed. Chromium rendered `expand` → `shrink` → `expand` at 360 px and 1280 px in both themes, with a 45 × 45 px target, unchanged accessible names, and keyboard focus retained.
