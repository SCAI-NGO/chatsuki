# App lock and backup: design

- **Date:** 2026-12-23
- **Version:** 0.1.0
- **Status:** Implemented in the pull request that brings this file
- **Asked for by:** Chris: close the remaining gaps towards C2Zero, namely app lock, backup and audit, because everything later builds on them. The audit has [its own report](../../audits/2026-12-23-self-audit.md).

## 1. Goals

- Whoever has the device but neither passphrase nor recovery key reads nothing.
- Clearing the browser's data, or losing the device, doesn't lose everything.
- Nothing here has to be undone when sync, more devices or a passkey arrive.

**Not in this step:** a passkey as a third way in, sync, merging a backup into existing data, taking over Chatsundere's exports.

## 2. The lock

**Off by default, offered in Settings › Privacy.** A person tries Chatsuki out before there is anything to protect; a forced passphrase would be the first thing they meet. The app says what is missing without one.

**Setting it up** takes a passphrase, twice, of at least 8 characters (Chatsundere's rule), then shows a recovery key until "I have saved it" is pressed. Only then does anything change, so nobody ends up locked without having seen the key.

**One field opens it.** It takes the passphrase or the recovery key: the two can't be confused, so nobody has to choose first. Who comes in by the recovery key has lost the passphrase, and chooses a new one before the app opens.

**Every change makes a new vault key** and seals everything anew, in one database transaction ([ADR 0006](../../adr/0006-a-new-vault-key-with-every-change-of-the-lock.md)). A new recovery key belongs to it. "New recovery key" is therefore the same operation with the old passphrase. The recovery key isn't stored and can't be shown again; a lost one is replaced. (The storage design of 22 December wanted it shown again later. Replacing it gives the same safety net and leaves no copy lying in the app.)

**Locking loads the page anew.** That is the only way to be sure that the key and everything readable leave memory. What was typed is kept first, a persona still being made included; it is stored sealed and is there again after unlocking. Two seconds are the limit: an app that can't save still locks.

**It locks by itself** after 5, 15 (the default) or 60 minutes without a touch, or only when closed. All tabs count as one. The clock is read, not a timer counted, because a sleeping phone runs no timers. The setting is sealed: kept readable, somebody could switch it off without opening the app.

**"Delete everything"** destroys the key and the records, in the settings and on the lock screen, for whoever has lost both ways in.

## 3. The backup

**The file is the sealed records as they are**, with the slots that open them and a sealed list of what belongs to it ([ADR 0008](../../adr/0008-a-backup-is-the-sealed-records-as-they-are.md)). Nothing is decrypted to make it, and it is complete by construction, kinds of records this version doesn't know included.

- With a lock, one press saves it. It opens with the passphrase or recovery key of that moment.
- Without a lock, it asks for a passphrase: this device's own key opens nothing elsewhere. There is no backup without encryption.

**Restoring replaces everything**, after saying when the backup was made. Merging needs rules for conflicts; those come with sync, and inventing others now would be a dead end. The device's own lock and its timing stay as they are, whatever the file says.

**A reminder** appears above the personas when the oldest is a week old and there was no backup for 30 days. "Later" puts it off for 30 days.

## 4. For what comes later

| Coming | How it fits |
|---|---|
| Passkey | One more kind of slot. The passphrase stays, as not every device can do it |
| Another device | One more slot, short-lived, as designed for the sync code |
| Sync | Uploads sealed records. **Changing the vault key then concerns every device**: with sync, a change of the lock may only replace slots, and changing the key becomes an act of its own. `changeKey` in `web/src/storage/sealed.ts` is the one place |
| Large vaults | The backup's format is a row of blocks and can be read and written piece by piece; today it is read whole |

## 5. Known gaps

- A new tab asks for the passphrase again, also while another is open.
- When a lock is first set, other open tabs lose a persona still being made there.

## 6. Manual verification

1. Settings › Privacy › "Set up a lock". Give a passphrase, save the recovery key. The page then says that Chatsuki opens only with either.
2. Close the tab and open Chatsuki again: the lock screen, no name, no picture. A wrong passphrase says so; the right one opens.
3. On the phone, set "Locks by itself after 5 min", switch to another app, come back after six minutes: locked.
4. Reload, type the recovery key: it asks for a new passphrase and shows a new recovery key. The old key no longer opens it.
5. Settings › Backup › "Save backup". On another device or in a private window, restore the file: personas and portraits are there.
