# 0007. Derive the passphrase's key with Argon2id, in a worker of its own

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** Claude, following Kumbu²'s ADR 0006, which Chris decided
- **Spec:** [App lock and backup](../superpowers/specs/2026-12-23-app-lock-and-backup-design.md) §2

## Context

Somebody with a copy of the database or a backup can try passphrases as fast as the derivation allows. WebCrypto offers PBKDF2 in every browser, but no memory-hard function. Argon2id needs WebAssembly to be quick, and the content security policy allows none.

## Decision

Argon2id with 64 MiB, 3 passes and one lane (RFC 9106's second recommendation with one lane), from hash-wasm, in a worker. Where WebAssembly is refused, @noble/hashes computes the same bytes in script. The parameters stand in the slot.

The policy changes in two places, and nowhere else:

- `/assets/kdfWorker-*.js` gets a policy of its own with `'wasm-unsafe-eval'`. It reaches no address, not even the app's own by `fetch`.
- The page allows one Trusted Types policy, `chatsuki-worker`, which lets through exactly that worker's address. Before, none was allowed, and no worker could start.

## Why

- Argon2id makes guessing on graphics cards far more expensive than PBKDF2 does.
- Allowing WebAssembly for the whole page would have been simpler, and would have widened the policy for every script.
- Lockdown mode on Apple's devices refuses WebAssembly, and the people who use it are among those Chatsuki is for.
- Parameters in the slot can be raised later without breaking anything.

## Consequences

- The first two libraries that touch a secret come from outside. Both give the bytes Node's own Argon2id gives; `kdf.test.ts` compares them.
- Parameters read from a file are bounded (256 MiB, 10 passes), so that a prepared backup can't freeze a device.
- The embedding engine starts its worker by a plain address, which the policy refuses. It needs an entry in the same Trusted Types policy when it comes into the app.
