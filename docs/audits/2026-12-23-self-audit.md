# Self-audit, 23 December 2026

**Scope:** the whole repository at the state of the pull request that brings this report: cryptography, storage, app lock, backup, the web app, the server's configuration, the build and its dependencies.

**What this is, and isn't.** C2Zero includes C1's requirement of a *defensive security audit (self-audit) per release*. This is that audit for the work so far. It was done by Claude, in the same session that wrote the app lock and the backup, so it isn't independent. **It grants no C2Zero label.** An audit by somebody who didn't write the code is due before the first release that anybody relies on.

## Method

- Reading all code that touches keys, records, files, addresses or policies, with the threats of the [security architecture](../security-architecture.md) §2 in mind.
- Trying it: the built image with its real headers in Chromium; a search through everything the browser writes to its profile; altered, truncated and prepared backup files; several tabs writing during a change of key.
- `pnpm audit` (nothing known) and a search of the whole Git history for credentials (none).

## Findings, fixed

| No. | Severity | What | Now |
|---|---|---|---|
| 1 | **High** | **The browser stored texts unencrypted.** To restore tabs, Chromium writes the content of text fields to its session files. Instructions and "About me" lay there readable, beside the encrypted database. | Every text field says `autocomplete="off"`, which keeps the browser from doing so. An end-to-end test searches the browser's whole profile. |
| 2 | **High** | **Personas' names were in the browser's history**, unencrypted and past the persona's deletion, because the page's title carried them. | Titles name the page, never a persona. The same test covers it. |
| 3 | Medium | Setting a lock by replacing the slots would have left the old key usable for whoever has an older copy of the disk. | Every change of the lock makes a new vault key ([ADR 0006](../adr/0006-a-new-vault-key-with-every-change-of-the-lock.md)). |
| 4 | Medium | A tab with the old key could have written records nobody can open after another tab changed it. | The database checks the vault in the same transaction and refuses. |
| 5 | Low | A backup made by somebody else could switch off this device's automatic lock. | The device's setting stays. |
| 6 | Low | A prepared backup could demand any amount of memory for the passphrase, or break the page with a nonsensical date. | Bounded and checked before use. |
| 7 | Low | The licence texts of the two Argon2id libraries were missing from the build's list, which doesn't look into workers. | In `THIRD-PARTY-NOTICES.md`, which the image carries. |

Findings 1 and 2 were in the foundation since its first commit. Findings 3 to 7 came up in the new code before it was merged. Who tried an earlier build with real content should clear the browser's history and session for that address.

## Accepted, with reasons

- **The operator can still swap the app.** The largest gap towards C2Zero. Reproducible builds make a swap provable, but nobody is warned. Needs a design of its own.
- **Malware, or somebody who prepared the device**, can read along, or put an unlocked, empty vault in place of the real one. No web app can prevent that.
- **Traces from before the lock.** The browser's database tidies up in its own time; until then, a deleted key and the records it opened can both still be on the disk. New data is safe from it (finding 3).
- **Memory.** JavaScript can't erase strings. A passphrase stays in memory until the page is gone; locking loads the page anew for that reason. The operating system may write memory to its swap file.
- **The clipboard** keeps a copied recovery key until something else is copied.
- **The browser's own services.** An "enhanced" spelling check, a translation or a phone's keyboard may send text to their makers if the person turned them on. The passphrase field asks for no spelling check; the text fields keep it, as many need it.
- **An old state in its place.** Somebody who can write to the disk can put back an older copy of the whole database. Only a second place that knows the newest state can notice; that comes with sync.

## Not covered

- Firefox and Safari: the search for traces ran in Chromium only. The HTML standard asks every browser to respect `autocomplete="off"` there; whether these two do was not tried.
- The embedding engine beyond its dependencies, as the app doesn't use it yet.
- Penetration of a deployed server.
