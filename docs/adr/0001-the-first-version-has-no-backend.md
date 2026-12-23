# 0001. The first version has no backend

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** Chris (scope), Claude (form)
- **Spec:** [Foundation](../superpowers/specs/2026-12-23-foundation-design.md)

## Context

Chatsuki will sync through several backends, all end-to-end encrypted, and reach models through relays. Neither is designed yet. The first step still needs somewhere to keep personas.

## Decision

Everything stays in the browser's IndexedDB. The image is a static web server. Features reach data only through the `Storage` interface.

## Why

- A server built now would guess at the sync protocol and be thrown away.
- With `Storage` between, sync is added below the features, not inside them.

## Consequences

- One browser has the only copy until sync or an export exists. The app says so and asks the browser for persistent storage.
- Nothing that needs a server at all times can be built on this step.
