# Several devices through Hestia: design

- **Date:** 23 December 2026
- **Version:** to be set
- **Status:** §3 decided by Chris (23 December 2026): option A. Built. The calls in §9 can still be corrected
- **Asked for by:** Chris: members of a closed group join by invitation, sign in, and have their encrypted data on all their devices
- **Builds on:** Lyra's storage and sync design (22 December 2026), whose principles, conflict rules and sync code hold here except where §9 says otherwise; [closed groups](2026-12-23-closed-groups-design.md); [app lock and backup](2026-12-23-app-lock-and-backup-design.md)
- **Read for it:** `hestia-client` and `hestia-vault` in Hestia at `9f4954b`

## 1. Goals

- Everything a person makes in Chatsuki is on each of their devices, notes and vaults included.
- The server holds only what it can't read, and learns no names.
- Chatsuki works fully without a server, and offline with one. A connection is something attached to it, not a mode.
- No text a person wrote disappears without a word, whatever happens on two devices at once.
- Another backend can be added without touching the features, the merge rules or the format of what is stored.

**Not in this step:** other backends, files above 1 MiB, the home link and the relay (they come with inference), moving from one server to another, sharing anything between people.

## 2. The parts

```
Features ── Storage (records.ts), as today
                │  sealed records on this device, @chatsuki/crypto
                │
            Sync core ── what changed here, what changed there, merging
                │  Remote: a small interface
                │
            hestia-client ── signs in, seals for the way, moves records
```

- **Features** don't know whether there is a server. They hear of changes from other devices as they hear of another tab's, through `watch`.
- **The sync core** knows records, revisions and the rules of §6. It knows nothing of Hestia.
- **`Remote`** is what a backend offers: send changes on a base revision, give what changed since a cursor, call when something new is there, and the few steps for keys (§4). Hestia is the first, Cloudflare could be the second. The tests run on one in memory.
- One tab syncs for all, chosen by a Web Lock.

## 3. What seals the data on the server

This is the choice that can't be changed later without sealing everybody's data anew on all their devices.

| | A. Hestia's format for what leaves the device | B. Hestia's format on the device as well | C. Chatsuki's own format everywhere |
|---|---|---|---|
| How | The device keeps today's sealed store. What is synced is opened and sealed with `hestia-vault`, under a key of its own | `@chatsuki/crypto` is given up | Sealed records are uploaded as they are, through a client of our own |
| For | Numbered keys, device codes, recovery and the check for a changed key exist and are tested. `hestia-vault` works with any backend, so Cloudflare gets the same bytes | One format in all | Independent of Hestia's packages; nothing is sealed twice |
| Against | Two formats to audit | Store, lock and backup are rebuilt. `hestia-vault` can't open without a passphrase, so nobody could try Chatsuki without choosing one | All of "For" under A is built and audited a second time. `hestia-client` can't send foreign formats, so the home link would need it beside ours |

**Decided by Chris: A,** as recommended. It also ends a conflict: the app lock makes a new key with every change ([ADR 0006](../../adr/0006-a-new-vault-key-with-every-change-of-the-lock.md)), which is right for one device and impossible for several. With two keys, the device's can go on changing and the synced one stays.

Nothing is encrypted inside something encrypted. Each place has one seal.

**Fixed with it, and just as permanent:**

- The data's domain on the server is `chatsuki.data`.
- A record's name there is its collection and id as here. Its value is the record as JSON, bytes written as `{"$bytes": "…"}`, as `packages/crypto/src/rows.ts` does it.
- Unknown fields and unknown collections are left alone, so that an older version doesn't damage what a newer one wrote.

## 4. Keys and secrets

| Secret | Who knows it | What it does |
|---|---|---|
| Password for the server | The person | Says whose data is handed out. Typed on the server's page. Opens nothing |
| Passphrase of the app | The person, one for each device | Opens the store on this device |
| Recovery key | The person, on paper | Opens the store on this device, and brings the synced key to a new one |
| Synced key | Nobody; the devices hold it | Seals what goes to the server |

- **The synced key is guarded by the device's store.** `hestia-vault` wants a passphrase on every device. It gets 32 random bytes that Chatsuki makes and keeps as a sealed record. So a person types one passphrase, and the synced key is as safe as everything else on the device.
- **What `hestia-client` keeps** (its access to the server, the wrapped key) goes through its `store` option into sealed records as well. With the app locked, no script finds a token.
- **An app lock is required for connecting.** The connection hands the data of all devices to whoever opens this one. "Remove the lock" is unavailable while connected and says why. The passphrase has at least 12 characters then, as Hestia asks of clients; without a connection 8 stay enough.
- **One recovery key for both.** Hestia makes it; Chatsuki uses the same 32 bytes for the device's own recovery slot, derived for another purpose. It is kept as a synced, sealed record. So it can be shown again after unlocking, as Lyra's design wanted, changing a passphrase needs neither a new one nor the server, and each device takes over a new one the next time its passphrase is typed.
- **A device lost:** "Sign out all others" ends their access, changes the synced key and makes a new recovery key. Hestia does this in seconds, without sealing old records anew.

## 5. What a person does

**The address** of the server is set by whoever runs the instance (`CHATSUKI_HESTIA`), so nobody types it. The app learns it from `/server.json`. Without it, Settings › Devices says that this Chatsuki has no server, and what to ask for.

**First device.** Settings › Devices › "Connect". Chatsuki asks for a lock if there is none, then opens the server's page. There the person signs in, or has just joined by the invitation, and lets Chatsuki in. Back in Chatsuki they unlock, are shown the recovery key until "I have saved it", and everything is uploaded in the background. "Synced" is said only when all of it has arrived.

**Another device.** The first shows a QR code, valid once and for ten minutes. It is a link to this Chatsuki with the secret behind the `#`, so the phone's camera opens the right page and no server sees the secret. The new device signs in to the server, chooses its own passphrase, and fetches everything. Without a second device at hand, the recovery key does the same.

**A device with data of its own** asks: *add it to what is there* (suggested, loses nothing) or *use only what is there* (after a backup has been offered).

**Somebody else's account.** If the browser holds one person's data and another account signs in, nothing is sent or fetched. The app says so and offers to go back.

**Signs of it in the app:** one line in Settings › Devices (synced, waiting for the network, signed out, no room left), and a mark in the navigation only when a person has to do something. Suspended or removed by the admin reads as "signed out, everything stays on this device".

**Disconnecting** keeps all data here and leaves the server's copy. Deleting that copy is a step of its own.

## 6. Merging

For each record the device keeps, sealed: the revision it last saw, the fields changed here since, and what these fields held before. That is enough to know who changed what, without a second copy of everything.

| Case | Rule |
|---|---|
| Different fields changed | Both changes hold |
| The same field changed to the same value | Nothing to do |
| The same short field changed (name, colour, a switch) | The change that reaches the server last wins |
| The same long text changed (a note, a persona's instructions, the texts under "You") | Both stay. The record keeps the text written last; the other becomes a conflict copy: a note or persona named "… (conflict, 23 Dec)". Where one text contains the other, the longer one is enough. The texts under "You" exist only once, so both stand there, one below the other |
| Deleted here, changed there, or the other way round | What a person wrote survives |
| A vault deleted there, a note in it changed here | The vault comes back with that note |
| A portrait deleted there, its persona changed here | The portrait stays |
| A text that arrives while somebody types in the same field, here or in another tab | As if changed on two devices |

A conflict copy's id follows from the record and the text it holds, so a repeated attempt makes no second one. A copy is private if either version was. While private things are hidden, a conflict among them isn't mentioned.

**Each record type declares its rule** next to its fields: which fields are long texts, and whether the type is synced at all. A type that says nothing stays on the device.

| Synced | Only on the device |
|---|---|
| Personas, portraits, vaults, notes, chats, messages, model servers with their keys, what was found out about models, the usual model, the texts under "You", the recovery key | What was typed and not sent, the lock's timing, the backup reminder, a draft, the statement of being 18, colours, language, hiding private things, everything about the connection |

**What a server can try:** an older revision than one already seen, a missing record or one that doesn't open is never taken as a change. The app keeps its own and says that something is wrong with the server. If the server was set back to a backup, its data has a new epoch, and the devices bring it up to date.

**Away for more than 180 days,** a device can't tell what was deleted from what the server lost. It sends again what the server no longer has. Something deleted long ago may come back that way; nothing is deleted on a guess.

**Chats.** A message is written once, so two devices never disagree about one. Written in on both, a chat shows the end that was written last; the other stays as another version. A title the person gave stands against the model's. A chat that is deleted stays deleted, with what was written in it elsewhere: here somebody who deletes means it more often than somebody who writes. A persona stays as long as there is a chat with it that the other device didn't know.

**A persona's memory vault** gets its rule with the memory system.

## 7. What changes in today's code

- `RecordType` gets its rule for syncing; `Storage` notes changed fields where it writes. Both in one transaction, so that no change is ever forgotten.
- `lock` and `unlock` keep their new key per change. They pass the recovery key on instead of making one, if there is a connection.
- The backup leaves out what belongs to the connection. Restoring one while connected is unavailable, as it would replace everything on every device: disconnect first, then add.
- The container writes the server's address into its policy and a small file at its start.
- `hash-wasm` in `hestia-vault` compiles WebAssembly on the page, which Chatsuki's policy forbids. The passphrase's worker does that work for it.

**Needed from Hestia,** all of use to any app:

1. **A name for the account's space,** random and different for each app, that `hestia-client` tells after signing in. Without it an app can't notice that somebody else has signed in: it would find an empty space, take the server for new, and upload one person's data into another's account.
2. **The passphrase's derivation as an option** of `hestia-client`, for apps with a strict policy.
3. **A last call of `onChange` when the access has ended,** so that an open app says at once that it was signed out.

`hestia-client` isn't on npm. Until it is, its packed file lies in the repository with the commit it was built from, and CI builds it again and compares.

## 8. Order

1. Hestia: the two additions, once people sharing a server (PR 21) is merged.
2. Chatsuki: the sync core with its rules, against the remote in memory. It needs nothing from Hestia.
3. Chatsuki: connecting, joining, the page "Devices", the container's setting.
4. End-to-end tests with a real Hestia: two people, two devices each.

Made-up data only until Hestia's audit has passed.

## 9. My calls, to be corrected

- **Different from Lyra's design:** removing a device changes the key at once instead of after version 1, because Hestia can; sealed again for the way, instead of uploading what lies on the device; "deleted here, changed there" keeps the record itself instead of a copy.
- An app lock is required for connecting.
- The recovery key is kept, sealed, and can be shown again.
- The server's address comes from whoever runs the instance, so that nobody has to know it.
- A chat deleted on one device is deleted everywhere, even if somebody wrote in it elsewhere meanwhile.
- Model servers are synced with their keys.
- The statement of being 18 is asked for on each device.
- After a long absence, things deleted may come back rather than things kept be deleted.

## 10. Tests

- Simulated devices, offline phases, reordered and repeated answers, a crash after each step: all agree in the end, and every text written is found somewhere. Seeds are fixed, so a failure can be repeated.
- Each row of the table in §6, from both sides.
- Another account in the same browser: nothing is sent or fetched.
- A server that goes back, leaves out, swaps or damages records.
- The bytes the server got, and the browser's files: no title, name or text in them.
- Locked: no token and no key can be read.
- A code used twice, expired, for another server; the wrong recovery key.
- Everything of today without a server stays as it is.

## 11. Manual verification

1. Invite somebody in Hestia, open the link on a laptop, join, open Chatsuki and connect. The recovery key is shown.
2. On the phone, scan the code from Settings › Devices. Personas, portraits, vaults and notes appear.
3. Write in the same note on both with the phone in flight mode, then switch it off. Both texts are there, one as a conflict copy.
4. "Sign out all others" on the laptop. The phone says that it is signed out and still shows what it had.
5. Suspend the person in Hestia. The app keeps working and says that it doesn't sync.
