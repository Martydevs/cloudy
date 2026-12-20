# Design

## Context

`email(label)` derives the identity from the current run ID. `pageAs` calls `signedInAs`, which provisions the profile through the first authenticated request and reuses the session in later cases. `profileUserId` only reads the profile.

## Goals / Non-Goals

- Make the pack and calendar, filters, and trash cases runnable independently.
- Do not provision accounts for tests that do not need them, or change the app or the database setup.

## Decisions

Move the existing editor `pageAs` call ahead of the first profile lookup in each affected case and reuse its page for the scenario. Prefer that over a suite-wide hook or a separate `ensureAccount` call: those can create unnecessary sessions or run for unrelated tests, while the existing helper already handles auth pacing. In the trash case, use the existing other-editor sign-in before looking up that editor. Keep the pack scenario's author, admin and viewer distinct.

## Risks / Trade-offs

The complete scenarios still require the real test auth and database. Filtering the E2E command does not bypass its database reset; only a person runs it. No product route or JS bundle changes.
