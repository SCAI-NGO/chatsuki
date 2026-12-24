# Unlocking with a passkey: design

- **Date:** 2026-12-24
- **Version:** 0.1.0
- **Status:** Implemented in the pull request that brings this file
- **Asked for by:** Chris: what Chatsundere's "Biometric" page does, for Chatsuki's app lock
- **Builds on:** [App lock and backup](2026-12-23-app-lock-and-backup-design.md), [Hestia sync](2026-12-23-hestia-sync-design.md). Why it is done this way: [ADR 0036](../../adr/0036-a-passkey-is-one-more-slot.md)

## 1. Goals

- One touch opens a locked Chatsuki, without making the lock weaker.
- Nobody can lock themselves out with it: the passphrase and the recovery key stay.

**Not in this:** passkeys for signing in to Hestia; opening a backup with one; changing the passphrase with a passkey in place of the old passphrase (the recovery key does that); names for passkeys (Chatsundere has them; here the date tells them apart).

## 2. What people see

**Settings, Privacy, App lock** lists the passkeys of this device below the lock. "Add a passkey" asks for the passphrase, then has a button of its own to create it: browsers open their window only right after a press, and checking the passphrase takes a second or more. Without a lock, or in a browser that says it can't, the button is there but disabled, with the reason.

**The lock screen** has "Open with passkey" first and the field for passphrase or recovery key below. Nothing opens the browser's window by itself: the app also locks on its own, and a window that then pops up unasked helps nobody.

**After a change of the lock** the next step is "Confirm passkey", or "Later". Until then the lock screen doesn't offer the passkey and says why.

**A connected device** sometimes needs the passphrase itself: to finish connecting (it has to be long enough), and to let a recovery key that was changed on another device open this lock. If a passkey opened the app then, the lock screen asks for the passphrase this once. "Later" goes on without. An app left at this question closes again after five minutes.

## 3. How it is kept

In the vault's row, beside the slots: one salt, and for each passkey its id, how it is reached, when it was added and, once confirmed, its slot. A backup takes only the slots, so no passkey gets into one.

What a passkey gives at creation is used if it gives its bytes at once. Some give them only when asked; then the browser asks a second time. A passkey that turns out to be of no use is reported to the password manager as unknown, where the browser can do that, and so is one that was removed.

## 4. Tested, and not

Tested: the slots and their storage, connecting with a passkey-opened app, and the whole way in Chromium on both sizes with a pretended passkey.

**Not tested: any real passkey**, on any device, and neither Firefox nor Safari. By [published tables](https://www.corbado.com/blog/passkeys-prf-webauthn), PRF works on Android with Google's password manager, on macOS from 15 and iOS from 18 with Apple's, and with Windows Hello on Windows 11 since the update of February 2026. Dashlane and NordPass give nothing, and are refused.

## 5. Manual verification

1. Settings, Privacy: without a lock, "Add a passkey" is disabled and says why. Set up a lock.
2. "Add a passkey", type the passphrase, "Create passkey", and allow it with your finger or face. The list shows it with the date.
3. Reload. "Open with passkey", allow it: Chatsuki opens. Reload, cancel the browser's window: a message, and the passphrase still works.
4. Change the passphrase and choose "Later". Reload: only the field is there, with a hint. Open with the passphrase, confirm the passkey in the settings, reload: it opens again.
5. On two connected devices, make a new recovery key on one. On the other, wait for the sync, reload and open with the passkey: it asks for the passphrase once. Afterwards the new recovery key opens this device too.
6. Remove the passkey, reload: the lock screen has only the field. Look into your password manager: it may still list the passkey, which you can delete there.
