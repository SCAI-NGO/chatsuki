# 0030. The link home is encrypted in a worker of its own

- **Date:** 2026-12-24
- **Status:** Accepted
- **Decided by:** Chris (a computer at home as a way for calls); Claude (the worker, and what the policy allows)

## Context

[ADR 0017](0017-every-call-names-its-way.md) has a place for calls through a computer at home. Hestia's program there, the sidecar, makes them, and Hestia passes on what it can't read. That encryption is WebAssembly, and the page may not run any: a script that got in could bring its own.

## Decision

- The encryption runs in `web/src/net/noiseWorker.ts`. Its policy in `deploy/nginx.conf` allows WebAssembly and no address at all; the page hands it everything. The page's own policy stays without `'wasm-unsafe-eval'`.
- Chatsuki asks Hestia for the right `link` beside `records` and `proxy`.
- A computer is linked under Settings, Devices, by the code its program shows, once for all of somebody's devices. `hestia-client` keeps the key among the sealed records.
- `connect-src` gets `ws:`. It is for a Hestia at `http://localhost`, the only one without https that Hestia's client accepts. `http:` is open already ([ADR 0013](0013-the-browser-asks-the-model-server-itself.md)), so nobody can be reached who couldn't be before.

## Why

- `'wasm-unsafe-eval'` on the page would weaken it for everybody, also for those who link nothing.
- One worker serves all connections, as each has keys of its own in it. After it has failed the next call starts another.

## Consequences

- Devices connected before have the right only after signing in again. The app says so and offers it. Until then the way through Hestia itself goes on.
- If a server has computers at home turned off, the app says that as well.
- Services at home without https, such as an Ollama that only that computer reaches, are not covered: this way takes only https addresses.
- Hestia sees when calls are made and roughly how much passes.
