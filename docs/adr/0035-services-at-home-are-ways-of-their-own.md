# 0035. A service at home is a way of its own, without an address

- **Date:** 2026-12-24
- **Status:** Accepted
- **Decided by:** Chris (local services without https are to work); Claude (the shape in the code)

## Context

An Ollama at home usually has no https. A page that came over https can hardly reach it, and not at all from elsewhere. The ways of [ADR 0017](0017-every-call-names-its-way.md) take only https addresses, also the one through a computer at home ([ADR 0030](0030-the-link-home-is-encrypted-in-a-worker.md)), which refuses addresses in its own network on purpose.

Hestia's program at home has something else for this already: *services*. Its owner enters their addresses there and says which app may use which. Apps hear a name and what the service speaks, never the address.

## Decision

- There is a fourth `Way`, `service`, which holds the ids of the computer and the service, and what the two are called there. `via` makes a `fetch` of it like of any other.
- The record keeps the made-up address `hestia-client` gives (`https://….home.invalid`). That name exists nowhere, so a call that took another way by mistake would reach nobody.
- Such a server has only this way, and the app offers no other for it.
- Under Models and Tools the services stand beside the known ones, by name: "Ollama · Attic". They are chosen, not typed.
- Models are taken from services that speak `llm::…`, servers with tools from `mcp::…`. What exactly runs there Chatsuki finds out itself, as everywhere.

## Why

- Letting the way `home` take http addresses would mean that an app could try any address in somebody's home. With services the person at home names each one, and Hestia needs no change.
- The names are kept with the way, so that a server can still be called something while its computer is off.
- Two computers may give their services the same id, and so the same made-up address. Only the ids of both tell them apart, which is why servers at home are compared by their way.

## Consequences

- If the computer is off, or its owner has taken the service away, calls fail with "Nobody there to pass it on". Nothing goes another way ([ADR 0017](0017-every-call-names-its-way.md)).
- A service renamed at home keeps its old name in Chatsuki until it is connected again.
- A server with tools at home that wants somebody to sign in on a page of its own can't be used: that page is at an address only the home knows. A key works, entered in Chatsuki or, better, in the program there.
- An older Chatsuki on another device keeps such a server and says that it can't reach it.
- Speech services are the known ones only; one at home isn't offered yet.
