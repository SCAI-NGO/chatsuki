# Import from other apps

Asked for by the maintainer on 2026-12-23: import from Chatsundere, Chatsune, ChatGPT and Grok, together with a full export in Chatsundere (`symphonic-navigator/chatsundere`, pull request 79, "Export everything"). How it is done is Claude's call, and marked so where another choice was close.

## 1. What a person gets

Settings, Import, also reached from the first page ("I'm bringing chats from another app"). They choose a file; what it is, Chatsuki finds out from what is in it. If it has a password, the page asks for it. Then it says what the file holds and what will stay in it, and one tap imports. For ChatGPT and Grok, whose chats have no persona, they first say with whom the chats were (somebody new, or a persona they have) and may leave chats out.

Afterwards the page says how much was new, how much was here already, and whether all of it arrived, which it looks up and doesn't assume. The import goes on while somebody looks at other pages. The file is read on the device and sent nowhere.

## 2. The files

| From | File | Holds |
|---|---|---|
| Chatsundere | `chatsundere/account` 1, or `chatsundere/persona`, `chatsundere/knowledge`; each also inside `chatsundere/encrypted` | everything, one persona, one library |
| Chatsune | `chatsune/persona`, `chatsune/knowledge` | one persona, one library |
| ChatGPT | the zip by mail, or `conversations.json`, also in several parts | all chats |
| Grok | the zip, or `prod-grok-backend.json` | all chats |

An archive is read as a stream, and films in it pass by unread. Pictures are set aside as Blobs, which a browser needn't hold in memory, and drawn one by one; from a zip each is read only when it is its turn. A file whose own count of its rows doesn't match is refused: half of somebody's chats must not pass for all of them. Every value is taken only for what it is found to be; times, addresses, names and colours are checked, and a record passes through the same checks as every other in the storage.

The formats of ChatGPT and Grok aren't documented and change. The import follows the shapes known from public descriptions and code; none was tried with a real file.

## 3. What becomes of what

| There | Here |
|---|---|
| Persona | Persona, with its picture whole, its texts, tonality, temperature, roleplay, adult mode; the nearest of our colours; the usual model |
| Chat, messages, thoughts, bookmarks | the same |
| Tool calls | steps in the answer |
| Text files at a message | files at the message |
| Pictures at a message (Chatsundere, ChatGPT) | pictures of the chat, drawn anew like every other ([ADR 0032](../../adr/0032-a-picture-fits-into-one-sealed-record.md)), with the description a vision model once wrote. One that isn't in the file or can't be read is an entry with that description, or a note that it stayed in the export |
| Pictures a persona drew | pictures at the answer. No model gets them: servers take none in an answer |
| Library, project | vault; trigger phrases come along |
| Templates | a vault with one note each |
| Text artefacts | notes in the persona's vault |
| **What a persona remembers** | notes in the persona's vault: the newest text as "Memory", older ones under "Earlier", the journal by month. The persona may read the vault if it was to remember things |
| Instructions and text about the person | the same, where these are empty here |
| Voice | only Grok's five; any other is chosen anew |

**Stays in the file, counted and named on the page:** sound and films, pictures of projects, of Chatsune and of no message; model services and tool servers (their keys were never in the export); summaries of long chats; Mindspaces; drafts. From ChatGPT, what it hides or was told about the person beside the chat is left out.

**Claude's calls**

- *Memory as an ordinary vault.* Memory waits for the maintainer's own design, so nothing here anticipates it: `__<persona>-memory` isn't used. Notes are readable today and can be moved later. *Changed the same day by [ADR 0038](../../adr/0038-memory-made-by-itself-is-notes-in-the-hidden-vault.md): the newest text and the open facts also become the persona's memory.*
- *Other voices are chosen anew,* because whether a voice is an adult's is checked where voices are listed.
- *Pictures of ChatGPT are found by the start of their file's name,* in whatever folder and with whatever ending, as tools that read these exports do. Where one was drawn without a word after it, it gets a message of its own.
- *Chatsune's pictures stay in the file:* how it stores them couldn't be looked up.
- *What the person sees last in ChatGPT and Grok is what comes,* not every discarded answer.

## 4. Again, and again

An import only adds ([ADR 0026](../../adr/0026-an-import-only-adds.md)). The same file changes nothing the second time; a newer one brings what is new. A message that came in before pictures were imported gets them, and loses what stood in their place. Things in the trash that the file holds come back. A name or a place that is taken gets a number.

## 5. Privacy

While private things are hidden, the page says that adult personas came in without showing them, and doesn't show the names of missing files. What was read and not imported isn't kept in memory once the page is left.

## 6. To try by hand

1. Chatsundere, My Settings, Export everything, with a password. Here: Settings, Import. The numbers match.
2. The same file again: everything is "Already here".
3. Write a few messages in Chatsundere, export and import again: only they are new.
4. A real file from ChatGPT and one from Grok.
5. The same on a phone, and in Firefox and Safari.
6. A connected device: what was imported appears on the other one.

## 7. Not tried

Real files of ChatGPT and Grok in today's form, Firefox, Safari, a real phone, very large accounts, syncing a large import, and thousands of pictures. An encrypted file has to fit into memory whole.
