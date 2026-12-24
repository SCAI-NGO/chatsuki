# 0038. Memory made by itself is notes in the persona's hidden vault

- **Date:** 2026-12-24
- **Status:** Accepted
- **Decided by:** Chris (take over Chatsundere's automatic memory for now); Claude (how it is kept)
- **Changes:** one point of [0026](0026-an-import-only-adds.md): an import now does write into the reserved memory vault
- **Spec:** [Automatic memory](../superpowers/specs/2026-12-24-automatic-memory-design.md)

## Context

Chatsundere finds lasting facts in what the user writes and works them into one text per persona. Chatsuki takes this over for now. A memory system of the maintainer's own design is to come; the automatic one may then stay as an option. Chatsuki already reserves a hidden vault per persona for its memory (ADR 0010).

## Decision

- The text, the facts not worked in yet and earlier versions of the text are notes in the folder `Automatic` of the persona's hidden vault. No record type of its own.
- The ids of the vault and the text are computed from the persona's id.
- An import puts what a persona remembered into this memory, unless it already remembers something here.
- The persona's switch turns it off wholly. A persona learns only from chats with itself.
- The model of the chat does the work.

## Why

- Notes are sealed, synced, merged, backed up and trashed already.
- One folder leaves the rest of the vault free for another way of remembering, and is easy to leave behind.
- Two devices that begin at the same time must not make two memories.
- Whoever moves over expects their persona to know them. ADR 0026 kept the memory vault empty only because there was no memory yet.

## Consequences

- Personas remember by default, which costs requests on the chat's model, also on a paid service.
- What is remembered is sent to whichever model a chat with the persona uses.
- The way these ids are computed is frozen, as in ADR 0026.
