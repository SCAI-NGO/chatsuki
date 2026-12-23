# 0010. Notes are Chatsuki's own sealed records, read with Eidolon

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** Chris (vaults on Eidolon, memory vaults, access per persona); Claude (where the notes are stored)
- **Spec:** [Vaults and notes](../superpowers/specs/2026-12-23-vaults-and-notes-design.md)

## Context

Vaults are to work as in Kumbu², on Eidolon, its client-side core. Eidolon 0.1.1 holds a vault as a copy of one on a Kumbu² server: it can't create a vault by itself, and it seals its copy with a key that the server wraps.

## Decision

- A vault and a note are records of Chatsuki's storage, sealed like every other.
- A note is Markdown with a path in its vault (`Places/Harbour.md`), the shape of Kumbu² and Obsidian.
- Eidolon reads them: folders, order and the search by words are its code, through one small adapter (`web/src/notes/eidolon.ts`). What Eidolon has isn't built a second time here.
- A persona's memory is a vault named `__<persona id>-memory`. No list shows it, no vault of a person's own may begin with `__`, and it goes with its persona.
- A persona may use the vaults it names, each to read or to write as well. What isn't named is closed to it.

## Why

- One store means one key, one app lock, one backup and one "Delete everything". A second store beside it would need all four again, and forgetting one would leave notes readable.
- It works without a server ([0001](0001-the-first-version-has-no-backend.md)).
- The same format keeps the way open to links, a map, and Kumbu² itself.

## Consequences

- All notes are decrypted into memory when the app opens: with 2,000 of them about a second. Many thousands will need an index.
- Eidolon's sync doesn't come with this. When Chatsuki syncs, sealed records are synced, notes among them. Until then the last of two tabs writing the same note at the same moment wins.
- The adapter casts its shape onto Eidolon's classes, until Eidolon takes the shape as its parameter.
