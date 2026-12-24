# 0020. Deleting is a change like any other until 30 days are over

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** the maintainer (a trash as in Chatsundere, that works with sync); the how by Claude
- **Spec:** [Trash, previews and the emoji shower](../superpowers/specs/2026-12-23-trash-previews-shower-design.md) §1

## Context

Whatever was deleted on one device was gone on all of them at once. A chat's deletion wins over every change, so that messages written elsewhere don't bring half a chat back.

## Decision

Deleting a persona, vault, note or chat sets its `deletedAt`. It stays a record, syncs and merges like one, and can be taken back on any device. After 30 days a device deletes the record for good, the way it was done before. A device with a connection does so only right after a successful sync.

## Why

- A trash of its own on each device would show other things on each, and couldn't take back what the server has already deleted.
- Moving records into a collection for the trash makes two records of one, which two devices could change apart.
- Emptying by the clock alone would let a device that was off for weeks delete what is in use again elsewhere, and deletion wins.

## Consequences

- What reads these records from the storage has to leave out those with `deletedAt`; the stores in `state/` do it once for everything.
- A persona in the trash still counts as one in a backup and on the server until the 30 days are over.
- What is brought back offline and synced too late is lost. That is the one case left.
