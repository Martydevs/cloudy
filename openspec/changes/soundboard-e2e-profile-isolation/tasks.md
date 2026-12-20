# Tasks

## 1. Isolate Soundboard fixture setup

- [ ] 1.1 In `test/e2e/soundboard.spec.ts`, sign in the editor and reuse that page before looking up the editor profile in the filters, trash, and packs/calendar tests. Keep the scenarios and assertions intact.
- [ ] 1.2 Verify with `bun run typecheck`, `bun run test:unit -- --run`, `bun run test:nuxt -- --run`, and `bun run test:coverage`. **For a person:** run each affected browser test separately on the test branch (the harness truncates the isolated database even in filtered runs): `bun run test:e2e -- --run test/e2e/soundboard.spec.ts -t "crea un pack desde la selección"`; repeat with `-t "la búsqueda ignora acentos"` and `-t "borra los propios"`. **For a person:** run the full E2E merge gate after the isolated cases pass. No development browser pass: this changes test setup only, not product UI or behavior. Report results before marking tasks complete.
