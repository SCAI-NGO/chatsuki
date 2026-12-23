# Chatsuki foundation: design

- **Date:** 2026-12-23
- **Version:** 0.1.0
- **Status:** Implemented in the first pull request; open points at the end

## 1. What this step is

The ground Chatsuki's features will stand on: a web app that starts, looks as decided, speaks twelve languages, and manages personas with every option its predecessor Chatsundere had. All data stays in the browser, encrypted. Nothing here talks to a model or to a server.

**Not in this step, on purpose:** inference, model curation, Eidolon (vaults, memory), Hestia, sync and accounts, voice, images. Each depends on something still being designed, and a placeholder for it would be a dead end. Where an option waits for one of them, the interface lists it with what it waits for, and **nothing about it is stored**. A stored field is a promise about its format.

## 2. Layout and tools

`web/` (React, Vite, Tailwind) and `packages/` form one pnpm workspace, as in Kumbu². The versions, the code style and the CI follow Kumbu² too, so that a fix or a habit moves between the two without translation.

- `packages/crypto`: the vault key, sealed records, the recovery key's writing. No dependencies, no DOM.
- `packages/embeddings`: text to vector, vector storage format, search by meaning. No storage of its own.
- `web`: everything a person sees, and the storage.

There is no backend. The image is a static web server.

## 3. Colours

The mechanism is Kumbu²'s: follow the system, or always light or dark; one scheme chosen for the day and one for the night. The schemes are

- **Chatsuki**, the default: the click demo's ink and paper;
- Washi, Sakura, Matcha, Indigo and Kissaten from the demo;
- Kumbu²'s seventeen.

Colours exist once, in `web/src/theme/schemes.ts`, and reach CSS as custom properties before the first render. (Kumbu² repeats them in CSS and tests that the two agree; one place needs no such test.)

A persona has one of seven **spot colours**. A spot has to be readable on 29 schemes, so it isn't looked up but computed: it moves towards black or white in small steps until it reads at 4.5:1 on every ground of the scheme. `theme.test.ts` holds every text colour and every spot to that.

## 4. Languages

Kumbu²'s twelve and its mechanism: English in the bundle, the others loaded when chosen; a type and a test keep every language complete, in each plural form it needs; another test finds words written straight into the interface.

## 5. Personas

### 5.1 The record

Every option of Chatsundere's persona, sorted by whether it can be real yet:

| Option | Here |
|---|---|
| Name, tagline, colour, font | Stored. The mindspace and its texture become the spot colour |
| Portrait | Stored, uploaded. The generator comes with images |
| Instructions | Stored |
| Chatsundere tonality | Stored as **Chatsuki Tonality**, on by default, with the same text |
| Adult persona | Stored, off by default, with the same text; hidden with "Hide private things" |
| Roleplay, narration, greeting and its instructions | Stored |
| Memory on or off, memory instructions, own "About me" | Stored |
| Date and time | Stored; unset means on, except in roleplay |
| Temperature | Stored |
| Model, background helper, greeting by the helper, context window, expert by default, libraries (now vaults), connections, voice, narrator's voice | Listed under “Later”, not stored |

New, from the demo: **age** (18 or over) and **how chats work** (one ongoing chat, or a new chat per topic).

### 5.2 The editor

Chatsundere's editor was a hub of eight tiles that led to sub-pages; an option was two or three taps away and hard to find again. Here:

- **One page, no sub-pages.** Every option is on it, in the order in which one thinks of a character: look, character, chats, memory, model.
- **An option that depends on another appears below it** when that one is on (narration below roleplay), and nowhere before.
- **Creating and editing are the same page.** A new persona needs only a name. One button creates it; after that, every change saves itself.
- **Jump marks** in a row that stays at the top replace the hub.
- **"What the model is told"** shows the composed instructions, so that a switch's effect can be read and not guessed.

### 5.3 The instructions

`web/src/prompt` composes them as Chatsundere did, in the same order and with the same texts; only the name changed. One segment is new and always last: the **adults-only rule** (Chatsuki's founding principle). It has no switch and no parameter; a test puts every combination of options before it.

## 6. Storage

Features never touch the database. They ask `Storage`, which knows record types; each type declares its collection and its fields once. Unknown fields survive a round trip, so an older version of the app doesn't destroy what a newer one wrote.

Every record is sealed before it reaches IndexedDB (`docs/security-architecture.md`): AES-256-GCM, a key per collection derived from the vault key, padded, and bound to its vault, collection, id and revision. This is stronger than a purely local app needs. The reason to do it from the first record on is that sync then uploads what is already there; retrofitting encryption would mean migrating everybody.

The vault key is random, made at the first start, and never derived from a login. It is kept in **slots**, each wrapping the same key another way. Now there is one, `device`; a passphrase, a passkey or the recovery key adds a slot without touching a record.

## 7. Embeddings

Taken over from Chatsundere, with two changes:

- **Vectors are stored in 8 bits** (one scale per vector, 768 bytes) instead of 4 bits in blocks of 16. In use the 4-bit format cost precision; on the test corpus, recall@10 against the unquantised vectors is 99.5 % (`vectors.test.ts` measures it; Chatsundere's decision record names 97.3 % for 4 bits).
- **The model runs in 8 bits everywhere**, on WebAssembly. Chatsundere used 4-bit block-quantised weights on WebGPU: another loss of precision, and query and document could come from different weights. WebGPU can return with 16-bit weights if indexing large vaults proves too slow.

The package stores nothing: a document's vectors form one **bundle** naming the model, the format and the text's hash. The app will seal it as a record like any other. Nothing in the app calls the engine yet, so the image doesn't carry the model (about 310 MB).

## 8. Towards C2Zero

C2Zero asks for more than encryption: the operator must not be able to read anything, and must not be able to swap the client unnoticed. No label is claimed before an audit. What this step contributes is listed in `docs/security-architecture.md`, §5, with what is still missing.

## 9. Open points

- **An app lock.** Without one, whoever can use the browser profile can read the data. The slot is ready; the design is a decision of its own (passphrase, passkey, or both).
- **The check that a character is an adult.** The age field refuses anything under 18, and the rule goes with every request. Decided since: that is enough, there is no check of the free text ([ADR 0014](../../adr/0014-no-moderation-of-chats.md)).
- **Export and backup.** Until sync exists, clearing the browser's data loses everything. The app asks the browser for persistent storage.
