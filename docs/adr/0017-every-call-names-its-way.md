# 0017. Every call names its way

- **Date:** 2026-12-24
- **Status:** Accepted
- **Decided by:** Chris (the way is chosen for each call; Hestia first, but not Hestia only); Claude (the shape in the code)

## Context

Many services refuse calls from web pages (CORS), so somebody has to make the call in the page's place. There are several who can: Hestia's own proxy, a computer at home through Hestia, later a Cloudflare worker of one's own. They differ in who can read along: Hestia's proxy sees everything, keys included; a computer at home keeps it from the server in between.

[ADR 0013](0013-the-browser-asks-the-model-server-itself.md) has the browser ask each server itself. That stays the usual way.

## Decision

- A `Way` is a plain value: `direct`, `hestia`, or `home` with the computer's id. `via(way)` in `web/src/net/ways.ts` makes a normal `fetch` of it, which any library takes.
- Whoever makes calls implements `Proxy` and is registered for its ways. Nothing else in the app knows Hestia's proxy, so another one is an addition in one place.
- `packages/models` is handed its `fetch` and doesn't start without one. No caller can take the browser's by forgetting to say.
- The way is a field of each model server's record, `direct` unless somebody chose another. It is synced with the record.
- **No call takes another way than the one it names.** If that one is closed, the call fails and the app says so. A way that only a newer version knows is kept, and closed.
- Other ways take only https addresses.

## Why

- One choice for the whole app would send every key past the server that a single service needs. With a choice per call, one service can go through Hestia, a second through home, and the rest directly.
- Falling back would be convenient, and would send a key and a chat to somebody the person decided against.

## Consequences

- Where a server is connected, the app shows each way with what it can read.
- A computer at home needs its encryption in a worker: [ADR 0025](0025-the-link-home-is-encrypted-in-a-worker.md).
- What is sent through Hestia's proxy is readable there. The security architecture lists it.
- Chatsuki asks Hestia for the right `proxy` when a device connects. Devices connected before have to be disconnected and connected again.
- An address has to be allowed once for each way, by the person, outside Chatsuki. A script in the page can't allow itself new addresses.
