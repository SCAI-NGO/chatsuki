# 0006. Make a new vault key with every change of the lock

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** Claude, for the C2Zero goal Chris set
- **Spec:** [App lock and backup](../superpowers/specs/2026-12-23-app-lock-and-backup-design.md) §2

## Context

The vault key is wrapped in slots ([0003](0003-seal-every-record-from-the-first.md)). Setting a lock could just replace the `device` slot by a passphrase's and a recovery key's.

## Decision

Setting, changing and removing the lock each make a new vault with a new key, and seal every record anew for it, in one transaction.

## Why

- Without a lock, the device's key lies beside the data. A copy of the disk from before, or what the browser hasn't tidied away yet, would open everything written after the lock was set.
- Whoever knew the old passphrase and has an old copy knows the old vault key. Only a new key makes "change passphrase" mean what people expect.
- There is one operation instead of three, and key rotation exists from the start.
- Replacing the slots alone would be quicker. For what a browser holds now, sealing anew takes less time than deriving the passphrase's key.

## Consequences

- Each change brings a new recovery key.
- Tabs still open with the old key can't write any more; the database refuses them, and they load anew.
- What was sealed under the old key may stay readable to whoever has an old copy *and* the old way in. No design can call that back.
- With sync this can't stay as it is, as a new key concerns every device: see the spec, §4.
