# 0008. A backup is the sealed records as they are

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** Claude, for the encrypted export Chris's storage design asks for
- **Spec:** [App lock and backup](../superpowers/specs/2026-12-23-app-lock-and-backup-design.md) §3

## Context

Until there is sync, a backup file is the only second copy. Chatsundere packed readable data into an archive and could then encrypt it.

## Decision

The file holds the vault's slots without the device's, every sealed record unopened, and a sealed manifest with the date and a hash over the records' nonces. There is no unencrypted form.

## Why

- Nothing readable exists while it is made, and nothing can be forgotten: a new kind of record is in it without a line of code.
- Each record already proves that it is unchanged. The manifest proves the rest: none missing, none added, none exchanged for an older one.
- An unencrypted option would sooner or later lie in somebody's cloud folder.

## Consequences

- The file shows what the browser's database shows: names of collections, number of records, padded sizes (security architecture, §4).
- Old files open with the passphrase they were made with. The app says so where it saves them.
- The format is frozen by `packages/crypto/test/backup-v1.json`: every later version has to open it.
- To read the data elsewhere, one needs Chatsuki or the `crypto` package. An export for other programs would be a feature of its own.
