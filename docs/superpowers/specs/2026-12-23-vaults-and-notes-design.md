# Vaults and notes: design

- **Date:** 23 December 2026
- **Asked for by:** Chris: "Obsidian light", for notes, stories written together and world building. Several vaults; fixed vaults per persona and more for a single chat, each to read or to read and write; the editor from Kumbu², slimmed down; memory vaults named `__<persona id>-memory`, not shown for now.
- **Decision record:** [0010](../../adr/0010-notes-are-chatsukis-own-sealed-records.md)

## 1. What there is

- **Vaults** (`/vaults`): a list, a new one by its name alone. A vault has a name, a line on what it holds, the personas that may use it, and "Private", which hides it with "Hide private things".
- **A vault** (`/vaults/<id>`): its notes in folders on the left, the open note or the settings on the right. On a phone one after the other.
- **A note** (`/vaults/<id>/<note>`): write or read, Ctrl+E switches. An empty note opens for writing, any other for reading. Every change saves itself.
- **Access** is a row with None, Read, Read and write, the same on the persona's page and on the vault's, because people think of it from both sides.
- **Search** finds vaults by name and notes by title and text.

## 2. The format

- A note is a path and Markdown. The path's last part is the title. Folders exist through their notes; an empty one isn't kept.
- Two paths that differ only in case are the same. The signs `\ : * ? " < > | # ^ [ ]` and a dot at the beginning are refused, so that every note can become a file and a link's target.
- `createdAt` and `writtenAt` are on the record, not in the text.
- Properties at the top of a note (front matter) are kept and shown as they are written.

## 3. The editor

Kumbu²'s: CodeMirror, the same bar of formats, lists that go on by themselves, lines moved with Alt and an arrow. Left out, as asked: link detection, graph, running code, spreadsheets, calendar, board. Whoever wants those connects Kumbu².

- CodeMirror sits in a shadow root. There it uses style sheet objects; in the page it would write `<style>` elements, which the content security policy forbids. The policy stays as it is.
- Editor and reader load when the first note is opened. They are larger than the rest of the app.
- Pictures from other addresses are shown as links: fetching one would tell its server who reads what.

## 3a. Trigger phrases

Chatsundere's lorebooks ([its design](https://github.com/symphonic-navigator/chatsundere/blob/master/superpowers/specs/2026-06-08-knowledgebase-chunk-c-lorebooks-design.md)), asked for by Chris on 23 December 2026. Eidolon needs nothing new for them.

- A note has phrases, under "About this note". Where one stands in what the user writes, as whole words, the note comes along with that message. "Also when the persona says it" looks at the persona's last answer as well.
- Only from vaults that are open in the chat. No model decides, so models without tools have them too.
- At most 8 notes and 8,000 letters a message; the last one is cut, and says so.
- What came along stands at the message, with the phrase that brought it ([ADR 0020](../../adr/0020-triggered-notes-stand-in-the-message.md)). It doesn't come again while the model still has it unchanged.
- Other than there: Japanese and Chinese have no spaces and Korean puts endings onto words, so no edge of a word is asked for there.

## 3b. Finding by meaning

Asked for by Chris on 23 December 2026. The engine is `packages/embeddings`; where its model comes from and where the vectors go is [ADR 0025](../../adr/0025-the-search-model-comes-with-the-image.md).

- Settings, Search turns it on for this device. It loads the model once, then reads all notes, and later each one that is new or changed, a few seconds after the last letter.
- A note is cut at its headings and paragraphs. Each piece is embedded with the title and the headings above it, one at a time, so that a question asked meanwhile doesn't wait.
- In the search, what is near in meaning stands in a group of its own below what holds the words, each note once. It comes after a pause in typing.
- A persona's `search_notes` finds both, merged by place, in the vaults that are open to it. If the model isn't ready within 20 seconds, the words have to do.
- After three minutes without a question the model leaves memory.
- Below a cosine of 0.2 nothing is shown. In a small measurement with the real model (`packages/embeddings/smoke`), notes that answer a question began at 0.15, most were above 0.24, and the others ended at 0.18.
- **Only notes.** Chats by meaning wait for the paragraphs with times that Chris is designing, as they decide what is one piece of a chat.

## 4. What waits, and for what

| What | Waits for |
|---|---|
| A persona's memory as notes with this editor | The new memory system; its paragraphs with times are being designed |
| Links between notes, backlinks, map | A later step; Eidolon has the links |
| Pictures and files in notes, import and export of a folder | A later step |
| Conflict copies | Sync |

## 5. My calls

Not asked for, and easy to change:

- A new persona may use no vault until someone gives it one.
- Deleting a vault deletes its notes, after a question that unfolds in place.
- A persona's page lists every vault, also those it may not use, so that giving one takes one tap.

## 6. Checks

Automatic: names, paths and access; a note written, reloaded, found and given to a persona, on desktop and phone, with the server's headers; two tabs; the lock, a backup and "Delete everything" with notes in them; nothing readable in the database or the browser's files.

Measured with 2,008 notes of about 3 KB: opening a vault takes about 1 s, the first search 0.25 s, further ones under 0.1 s, a letter typed 17 ms (a cloud machine, development build).

By hand, as only a real device shows it:

1. On a phone: write a note with the on-screen keyboard, use the bar of formats, end a list with Enter on an empty item. The keyboard stays open.
2. In Firefox and Safari: open, write and read a note. Only Chromium has been tested.
3. Set an app lock, write, lock at once, unlock: the last words are there.
