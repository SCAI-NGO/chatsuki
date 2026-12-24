# 0026. An import only adds, and gives the same thing the same id each time

- **Date:** 2026-12-24
- **Status:** Accepted
- **Decided by:** Claude, on the maintainer's request for the imports; open to change
- **Spec:** [Import from other apps](../superpowers/specs/2026-12-24-import-design.md)

## Context

People move over from Chatsundere, Chatsune, ChatGPT and Grok, often while they still use the old app. They import a file, look around, change things here, and import a newer file weeks later. An import can also stop halfway. What it brings syncs to other devices like everything else.

## Decision

- Records from Chatsundere keep their ids. All others get an id computed from what the file says they are.
- An import adds what isn't here and never overwrites what is. A chat that has grown gets its new messages; its shown end moves only if nobody has gone on writing here.
- What the file holds and lies in the trash here comes back. A chat deleted for good on synced devices comes back under other ids, again computed.
- What a persona remembers becomes notes in an ordinary vault that the persona may read. It doesn't go into the reserved memory vault.
- What has no place in Chatsuki yet stays in the file and is counted, by kind, before and after.

## Why

- The same file twice, or a newer one, must do no harm, and starting again must be the whole answer to an import that stopped.
- Merging two versions of a persona or a note would need a question for each. Whoever changed something here meant it.
- "A chat's deletion wins over every change" (ADR 0021) would otherwise drop an imported chat again on the next sync.
- How memory will work is being designed. Notes are readable today and can be moved into it later.

## Consequences

- A change made in the old app after the first import doesn't arrive, except new messages and new records.
- The way ids are computed is frozen: changing it would bring everything twice.
- A new kind of record that an old export already holds (pictures, for example) can be filled in later by importing the same file again; the ids it hangs on are there.
