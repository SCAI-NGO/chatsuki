# Models and chats: design

The first real chat: connect a model server, choose a model, write, and read the answer as it comes. What the model can do is found out along the way ([ADR 0012](../../adr/0012-measure-what-a-model-can-do.md)).

Chris decided: language models first, voice and pictures later; no AI in the check; local servers are checked by themselves, paid ones after a tap that names the tokens; nothing that leads into a dead end.

## 1. The way to the first answer

1. "Chat" on a persona, or "New chat". Without a model the chat itself shows the form: an address, and a key if the server wants one. There is no detour through the settings.
2. The app finds out what runs there and lists its models. One model is chosen at once, several wait for a tap.
3. The message goes out, the answer appears word by word, its thoughts folded above it.
4. After the first answer a model on one's own hardware is checked in the background. Then its thinking efforts can be chosen. **After**, because a check before would keep somebody waiting for up to a minute to say hello.

When something fails, the chat says what and what to do: a server that lets no web page in gets the line to start it with, a refusal its own words. The message stays, and "try again" asks once more.

## 2. Records

One collection each, all sealed, all in backups.

| Collection | One record is | Notes |
|---|---|---|
| `connections` | a model server: address, key, kind, whether it is one's own | The key is a field like any other: sealed at rest |
| `models` | what was found out about a model on a connection | Id `connection/model`, so two devices make the same record |
| `settings`, id `model` | the model for everybody without one of their own | |
| `chats` | a chat: persona, title, own model and effort, the last message shown (`tip`) | |
| `messages` | one message: text, thoughts, time and offset, model, tokens, how it ended, the message **before** it | Written once, never changed |
| `unsent` | what was typed and not sent | Only while the app is locked or closed |

**Messages are a tree.** Another answer, or a question written anew, is another message after the same one; `chat.tip` says which way is shown. So nothing is ever lost by trying again, a chat can branch later, and two devices never write the same message. A list in one record would be rewritten with every answer, and sync would have to merge it.

**Which model answers:** the chat's, else the persona's, else the usual one. The same for the effort.

## 3. What goes to the model

- One system message: the text "What the model is told" shows. Then the messages, each of the user's with a `<sent>` stamp if the persona knows date and time.
- Thoughts of earlier answers are not sent again.
- A chat that no longer fits leaves out its oldest messages, many at once and seldom, so that the server can reuse what it has already read. **Summing up what is left out comes later**, with the memory system.
- A chat that isn't one with a companion gets a title from the model, once, after the first answer. A name the user gave stands.

## 4. Claude's calls, not confirmed by Chris

- Checking after the first answer, not before.
- Ollama, llama.cpp and vLLM count as one's own hardware, everything else as paid. A switch at the connection changes it.
- Several chats may answer at once; locking stops them and keeps what had come.
- "Hide private things" hides an adult persona's chats with it.
- Deleting a persona deletes its chats; deleting a connection keeps the chats and their models' names.

## 5. What waits

| What | For |
|---|---|
| Vaults in a chat: reading and writing notes, a persona's and those added to the chat | The next step. A chat gets a list of grants, its messages the steps taken |
| Memory, summing up long chats | Chris's design of timestamped paragraphs |
| Pictures and voice | Decided: later |
| Servers that let no web page in | A relay: Hestia, Cloudflare |
| **A check that a character is an adult, beyond the age field and the rule in every prompt** | [Foundation design §9](2026-12-23-foundation-design.md) wanted it before the first inference. It isn't built. **It has to be settled before a release** |

## 6. To try by hand

1. Ollama on the same computer: start it with `OLLAMA_ORIGINS` set to Chatsuki's address, connect `localhost:11434`, chat.
2. Chatsuki over https, the model at home over http: Chrome asks whether it may reach the network. Firefox and Safari: see what they do.
3. A paid service with a key: it isn't checked until you tap, and the number of tokens is named.
4. On a phone: the keyboard, a long answer, scrolling up while it comes.
5. Switch the model server off in the middle of an answer.
6. Lock in the middle of an answer, open again.

Tried by Claude: Chromium on Linux, desktop and phone sizes, with Ollama behind a local relay that allows web pages (two models), and with a made-up server in the tests. **Not tried:** Firefox, Safari, a real phone, llama.cpp, vLLM and paid services in the app.
