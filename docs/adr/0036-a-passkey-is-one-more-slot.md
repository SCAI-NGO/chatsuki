# 0036. A passkey is one more slot, and every change of the lock asks for it again

- **Date:** 2026-12-24
- **Status:** Accepted
- **Decided by:** Claude; Chris asked for unlocking with a passkey as in Chatsundere
- **Spec:** [Unlocking with a passkey](../superpowers/specs/2026-12-24-passkey-unlock-design.md)

## Context

The vault key is wrapped in slots ([0003](0003-seal-every-record-from-the-first.md)), and every change of the lock makes a new vault key ([0006](0006-a-new-vault-key-with-every-change-of-the-lock.md)). WebAuthn's PRF extension lets a passkey give 32 secret bytes for a salt. Only the passkey can give them, and only when its owner allows it. So nobody can wrap a new vault key for a passkey without asking it.

## Decision

- A passkey is a slot of the kind `passkey`, wrapped with a key derived from its PRF bytes. It exists only beside a passphrase and a recovery key, and adding one takes the passphrase.
- **A passkey without PRF is refused**, as in Chatsundere.
- **The owner is always checked** (`userVerification: "required"`). Chatsundere only prefers it.
- **After every change of the lock a passkey opens nothing until it was asked once more.** The app asks right after the change, and says so wherever a passkey still waits.
- All passkeys of a device share one random salt, new with each vault key, and the browser is asked with `eval`, not `evalByCredential`.
- No signature and no challenge is checked.
- Backups open with no passkey. Passkeys don't sync through Hestia.

## Why

- **Asking again, instead of keeping what would wrap the new key.** The passkey's bytes could be kept among the sealed records. But then whoever has an old copy and the old passphrase finds them there, and opens everything written later. That is what 0006 is against. A key pair made from the bytes, with its public half kept, would avoid that, but rests the vault on an elliptic curve, which the vault key's design rules out.
- **Checking the owner.** The lock is against somebody who has the device. A security key left in the laptop would open it if a touch were enough.
- **One salt with `eval`.** 1Password was reported in November 2026 to fail with `evalByCredential`, also when both are given ([report](https://www.1password.community/developers-76/browser-extension-webauthn-get-fails-when-the-prf-input-uses-evalbycredential-26212)). Sharing the salt gives nothing away: each passkey's bytes are its own.
- **Nothing to verify.** A signature proves something to a server. Here a wrong passkey's bytes simply don't open the slot, and a check in the page could be skipped by whoever controls the page.

## Consequences

- Who changes the passphrase or the recovery key confirms each passkey, one more touch.
- With several devices, a recovery key changed on one makes the others change their lock too. Theirs wait for the passphrase and then for the passkey's confirmation.
- Removing a passkey takes its slot away but makes no new key. Who fears that somebody else has it changes the passphrase as well; the app says so.
- A passkey is bound to the host name. If Chatsuki moves to another address, it opens nothing there, and neither is the data there.
- Other services on the same host name could ask the passkey too. They don't get at the salt, which lies in this origin's database, and without it get other bytes.
