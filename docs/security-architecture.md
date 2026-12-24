# Security architecture

What Chatsuki protects, how, and what it doesn't. It describes version 0.1.0; every release brings it up to date.

## 1. Principles

- **Whoever runs a server for Chatsuki learns nothing from it.** Encryption happens in the browser, before anything is stored, and later before anything is sent.
- **No other address but the model servers, speech services and search services you connect, and the Hestia this Chatsuki is connected to.** Fonts, code and the model for search by meaning ([ADR 0025](adr/0025-the-search-model-comes-with-the-image.md)) come from the server the app came from. A chat goes from the browser straight to the model server its user connected ([ADR 0013](adr/0013-the-browser-asks-the-model-server-itself.md)), and what is spoken straight to the speech service ([ADR 0016](adr/0016-speech-is-found-on-the-device.md)). For a server or service that somebody sends another way, the Hestia makes the call instead ([ADR 0017](adr/0017-every-call-names-its-way.md)). An end-to-end test fails on any other request.
- **A promise is made when it is kept.** What is missing stands in §5 and in the app itself (Settings, Privacy).

## 2. Threats

| Who | Can they read a person's data? |
|---|---|
| Whoever runs the web server, or takes it over **and only looks** | No. The server hands out files and receives nothing. |
| Whoever runs the Hestia for several devices, or its admin | No. They see what §4 lists. They can delete or hold back data, and shut somebody out. If the same person runs the web server, the line about changing the app holds too: they could change the app. |
| Whoever runs the Hestia, for a model server or speech service **you send through it** | **They can read what passes**: the key, the chat, the speech. Hestia keeps none of it, but whoever controls the machine could look on. It is off until you choose it for one server, and the app says so there and under Settings, Privacy. |
| Whoever runs the Hestia, for what you send through **a computer at home** | No. It is encrypted between the browser and that computer, in a worker of its own ([ADR 0030](adr/0030-the-link-home-is-encrypted-in-a-worker.md)). They see when, and roughly how much. Whoever controls the computer at home could read what passes. The same holds for services on it, such as an Ollama without https: Hestia learns neither their names nor their addresses, and Chatsuki reaches only those somebody has allowed there ([ADR 0035](adr/0035-services-at-home-are-ways-of-their-own.md)). From that computer to the service it goes as its address there says, so over http whoever is in that network can read along. |
| Another person on the same Hestia | No. Each has a space of their own under a key of their own. |
| Whoever runs a model server you connected | **They read what is sent there**: the persona's instructions, what you say about yourself, what the persona remembers of its chats with you (unless switched off), the chat with its pictures, and the notes a persona opens in vaults you gave it or that come along by a trigger phrase. If you chose a model that describes pictures for others, its server gets the pictures. A model can't answer what it can't read. On your own hardware that is you. OpenRouter reads it and passes it on to the provider of the model, by default only to those that say they keep nothing; that is a promise nobody here can check. |
| Whoever runs the model you chose as the expert, if it is another server | **They read the questions personas write for it**, and with the web on, what it finds. The chat, the persona, your notes and what you say about yourself aren't sent along ([ADR 0031](adr/0031-an-expert-gets-only-the-question.md)). A model could still write something private into a question; each one is shown in the answer. |
| A speech service you connected | **It reads what it reads aloud**, piece by piece, and hears what you say while a microphone is on that you turned on. Whether somebody speaks is found out on the device; silence and noise aren't sent. With ElevenLabs' Scribe it hears a sentence while it is still being spoken, over a connection opened with a token for that one time ([ADR 0018](adr/0018-words-while-somebody-speaks.md)). |
| A service that searches the web, if you connected one | **It reads what is searched for and which pages are opened**, for the personas and chats you allowed it to. nano-gpt passes a search on to Linkup, Brave or Exa. The owner of a page sees the service, not you. |
| Whoever runs an MCP server you connected | **They read what is sent to its tools**, and what they send back goes to the model. Every use is asked for with everything that goes along, unless you choose otherwise for that server ([ADR 0028](adr/0028-an-mcp-tool-asks-first.md)). They can't change what their tools claim to do without you, and can't send your key on to another address. Where you sign in on a page of theirs, Chatsuki never sees your password, and keeps the access sealed ([ADR 0029](adr/0029-signing-in-to-an-mcp-server.md)). |
| Whoever writes a web page a persona reads, or anything else that comes from a tool | They can try to give the model orders. It can open only pages whose address stands in the chat already, so it can't pack what it knows into one ([ADR 0027](adr/0027-pages-a-model-opens-stand-in-the-chat.md)). It could still be talked into a wrong change in a vault it may write to; each step is shown and can be taken back. An MCP tool runs unasked only where you said so. |
| Somebody on the way to a model server | Over https, no. Over plain http, which servers at home use, whoever is in the same network can. |
| Whoever takes over the web server **and changes the app** | Yes, at the next visit. The app that encrypts is the app the server sends. That the browser keeps its files ([ADR 0037](adr/0037-the-app-keeps-its-files-and-a-new-version-waits.md)) doesn't change that: it asks the server for a newer version each time. See §5, client integrity. |
| Somebody with a copy of a backup, or of the disk of a device with an app lock | They see what §4 lists, no content, unless they guess the passphrase, or can use one of the passkeys that open that device. A backup opens with no passkey. |
| Somebody at the device, with an app lock set | While it is locked, no. While it is open, yes. |
| Somebody at the device, or with a copy of its disk, without an app lock | **Yes.** The device's key lies in the same browser and opens the vault without a question. |
| Whoever can use a passkey that somebody set up: their fingerprint is on the phone, they know its PIN, or they got into the account that keeps the passkeys | **Yes, on that device.** The passkey is a way in like the passphrase, though it opens only that device and is of no use without its data. |
| Malware on the device | **Yes**, whatever is read or typed while it runs, the passphrase included. |
| Somebody who can change the browser's cache, but not the server | No. A kept file is handed out only if it is the build's, by its SHA-256, and with the server's own headers. |
| Another website | No. The browser separates origins; the headers forbid framing and shared processes. |
| A web page or diagram a model wrote, shown as a preview | It runs in a frame without an origin and under a policy of its own ([ADR 0022](adr/0022-previews-run-in-a-sandboxed-page-of-their-own.md)): it can't read the app, its storage or its addresses, and can't load or send anything or lead the frame elsewhere. A page runs only after a tap. **What is left:** browsers have no policy yet that forbids WebRTC. Chatsuki takes it away from the page, but a page built to get around that could still send out what the model wrote into it. |
| A script brought in through a text (cross-site scripting) | React writes text as text. Notes and answers are read as Markdown without HTML: a tag in one is shown as written, a link leads to web and mail addresses only, and a picture from elsewhere is a link, never fetched. The content security policy forbids foreign and inline scripts, and Trusted Types refuse strings where code is expected; the one exception is the addresses of the app's own workers (`web/src/workers.ts`). A script that got in all the same could send data away, since the policy can't know the model servers' addresses. |
| A script a model writes to calculate, perhaps because a text it read talked it into attacking | No. It runs in a worker of its own, which reaches no address and from which everything but the language itself is taken away first: no storage, no network, no page. Where something can't be taken away it doesn't run ([ADR 0023](adr/0023-scripts-a-model-writes-run-shut-in.md)). |

## 3. Encryption

`packages/crypto` holds all of it and uses only the browser's Web Crypto.

- **The vault key** is 32 random bytes, made at the first start. It is never derived from a password or a login. In use, it is an object whose bytes no script can read.
- **Slots** wrap the vault key, each another way. A new way in is a new slot.
  - `device`, without an app lock: an AES-256-GCM key that the browser keeps, likewise as an object without readable bytes.
  - `passphrase`, with a lock: a key derived with Argon2id (64 MiB, 3 passes, a random salt), in a worker that ends with it.
  - `recovery`, with a lock: 32 random bytes, written as groups with a check. Without a connection to other devices it is shown once and never stored; with one, see below.
  - `passkey`, beside a lock and only if somebody wants it: a key derived (HKDF-SHA-256) from the 32 bytes the passkey gives for a random salt, by WebAuthn's PRF extension. It gives them only after it has checked its owner. Neither the bytes nor anything that leads to them is kept ([ADR 0036](adr/0036-a-passkey-is-one-more-slot.md)).
- **Setting, changing or removing the lock makes a new vault key** and seals everything anew, in one step. No device slot remains beside a lock, and a passkey opens nothing until it is confirmed ([ADR 0006](adr/0006-a-new-vault-key-with-every-change-of-the-lock.md)).
- **Locking** loads the page anew, so that keys and readable content leave memory. It happens by hand, after a time without use, and whenever the app is closed.
- **An import** reads a file from another app on the device. Nothing in it is trusted: each value is checked for its kind, and unknown ones are dropped ([ADR 0026](adr/0026-an-import-only-adds.md)). A file encrypted by Chatsundere is opened with its own format and never written that way.
- **A backup** is the sealed records with the passphrase's and recovery key's slots (never a passkey's) and a sealed manifest, which shows a record that is missing, added or exchanged ([ADR 0008](adr/0008-a-backup-is-the-sealed-records-as-they-are.md)). Without a lock it gets a passphrase of its own.
- **"Delete everything"** deletes the key and the records. What the disk still holds of them is unreadable without the passphrase or recovery key; without a lock, the deleted device key may itself linger until the browser tidies up.
- **Records** are sealed with AES-256-GCM under a key derived (HKDF-SHA-256) for their collection. Vault, collection, id, revision and format are authenticated with them, so a record can't be moved or relabelled. A random nonce of 96 bits per sealing stays safe far beyond the number of writes one vault sees.
- **Ids** are an HMAC of the record's own id under a key of their own.
- **Padding** hides the exact length.
- The sealed format is frozen by a fixture (`packages/crypto/test/record-v1.json`), a backup's by another (`backup-v1.json`): a change that can't open today's records or files fails the tests.

**What goes to other devices** is sealed a second time over, not twice inside each other: a record is opened on the device and sealed for the way by `hestia-client` ([ADR 0011](adr/0011-hestias-format-for-what-leaves-the-device.md)), under a key that only the devices have.

- **The synced key** is made on the first device. On each one it lies wrapped with 32 random bytes, and both lie among the sealed records. So do the access to the server and everything else about the connection. With the app locked, no script finds any of it.
- **A connected device has an app lock** with a passphrase of at least 12 characters, and keeps it as long as it is connected.
- **The account's password** is typed on Hestia's page and checked there with OPAQUE. It opens nothing: whoever knows it gets sealed data.
- **A new device** needs the account and a code from a device that is in, or the recovery key. The code works once and for ten minutes. It stands behind the `#` of a link, so it reaches no server, and leaves the address when the page opens.
- **One recovery key** opens the lock of all devices and brings the synced key back. It is kept as a sealed, synced record, so it can be shown again after the passphrase was typed. Whoever has a device open and its passphrase has everything anyway.
- **"Sign out all others"** ends their access, changes the synced key and makes a new recovery key. What a lost device already holds stays on it, behind its lock.
- **Another account in the same browser** gets nothing and gives nothing: each account's data has a name of its own at Hestia, and Chatsuki stops where it isn't the one it knows.
- **What the server can try:** an older record than one already seen, or one that doesn't open, is never taken over. The device keeps its own.
- On the way to Hestia's page and back, for a few minutes at most, the tab's session storage holds the proof that this page asked, and the device code. Both are removed on return.

The keys of model servers, speech services and web searches are fields of such records: sealed on the disk, part of a backup, and on all of a person's connected devices.

**What notes mean**, for the search by meaning, is kept as vectors, and a vector tells a good deal about its text. So they are sealed like the notes, one record per note, sync like them and are deleted with them. The model runs in a worker that reaches only the server the app came from.

Portraits and the pictures in chats are drawn anew in the browser before they are kept, which drops the camera's data and the place. The original isn't kept ([ADR 0032](adr/0032-a-picture-fits-into-one-sealed-record.md)).

## 4. What stays readable

| Where | What |
|---|---|
| The browser's database, and a backup file | The vault's random id, which kinds of slots there are, in the database only: for each passkey its random id, how it is reached and when it was added; the names of the collections (`personas`, `portraits`, `vaults`, `notes`, `meanings`, `connections`, `models`, `speechServices`, `webServices`, `mcpServers`, `chats`, `messages`, `pictures`, `sights`, `bookmarks`, `settings`, for a moment `drafts`, `unsent` and `unsentPictures`, and with a connection `sync`, `device`, `recovery`), how many records each has, their revisions and their padded sizes |
| The browser's local storage | Colours, language, text size, reading font, whether private things are hidden, and whether notes are found by meaning. Its cache holds the model for that and the app's own files, the same for everybody. Which parts of the fonts are among them says a little about the scripts somebody reads |
| The browser's history and session files | The app's addresses, with the random ids of personas, chats, vaults and notes, and the pages' titles, which name none of them. Text fields are kept out of the session files by `autocomplete="off"` |
| A file you save from a chat: the chat as Markdown, or code | Everything in it. The app says so beside the button that saves a chat |
| A model server you connected | What is sent to it, pictures, files and notes given along included, your network address, and the address Chatsuki runs at. What it keeps is up to it |
| A speech service you connected | The pieces of text or speech, your network address, and the address Chatsuki runs at. What it keeps is up to it |
| A service that searches the web | The searches and the addresses of the pages, your network address unless you chose another way, and the address Chatsuki runs at. What it keeps is up to it |
| The Hestia for several devices | The account's name; how many records there are, which of them are of the same kind, and their padded sizes; to whoever watches it run also when something is written and by which device, and network addresses. For calls you send through it, the addresses you allowed and, while they pass, everything in them. For calls through a computer at home, its name, when, and roughly how much. Of what it keeps for your devices no names of kinds, no ids of Chatsuki's, no content: [what Hestia sees](https://github.com/SCAI-NGO/hestia/blob/master/docs/plaintext-declaration.md) |
| Whoever keeps a passkey: the device, a password manager, a security key | That it is for Chatsuki at this address, and when it was made. Its name says no more |
| The web server | The addresses the app's files are fetched by, while it answers. The image keeps no access log; a reverse proxy in front may. |

An app address holds the random id of a persona, a chat, a vault or a note. The app is one page, so it reaches the server only when somebody loads that address, and says nothing by itself.

## 5. On the way to C2Zero

C2Zero means that the operator can't read anything and can't change that unnoticed. **No label is claimed before an audit.** Where 0.1.0 stands:

| Requirement | State |
|---|---|
| Encryption at the client, no plaintext at the operator | Done: the web server has nothing, the Hestia only sealed records. Chats go past both, to the model server |
| Encryption at rest, keys wrapped, keys per purpose | Done |
| Free software under a strong copyleft licence | Done: AGPL-3.0-or-later |
| No logging, no telemetry | Done |
| Pinned dependencies, actions and base images | Done |
| Reproducible build | Done for the app's files; CI builds twice and compares |
| Bill of materials and provenance per release | Done in the image build |
| Signed releases | Ready: the repository is public, so the next published image is signed |
| Disclosure policy, `security.txt` | Done |
| Deletion by destroying keys | Done: "Delete everything". A persona, vault, note or chat deleted singly lies sealed in the trash for 30 days, or until somebody deletes it for good; then its records are deleted |
| App lock and recovery key | Done, with passkeys as one more way in |
| Key rotation | Done: the device's key with every change of the lock, the synced key with "Sign out all others" |
| A second copy | Done: the encrypted backup |
| Several devices | Done, through Hestia, which awaits its own audit |
| Sign-in without showing the server a password (OPAQUE) | Done, on Hestia's page |
| A client the operator can't swap unnoticed | Missing. Reproducible builds make a swap provable, not visible. `/sw.js` names every file of a version by its SHA-256, so one file is enough to compare |
| Audit per release | [Self-audit of 23 December 2026](audits/2026-12-23-self-audit.md) done. One by somebody who didn't write the code is due before the first release that anybody relies on |

## 6. Rules for changes

- Plaintext reaches the disk only through `openStorage`. A new kind of record is a new collection, never a field beside the sealed ones.
- A page's title names nothing private, and a text field says `autocomplete="off"`: the browser writes both to the disk unencrypted. An end-to-end test searches its files.
- A new request to another address, a looser policy header or a new thing in §4 is a decision with a record in `docs/adr/`.
- What was said or spoken stays in memory: no recording and no speech on the disk.
- A change of the sealed format gets a new format number, and the old one keeps opening.
