# The chat window's functions from Chatsundere

Chris, 2026-12-23: take over TEAL, "the functions of the chat window", and the basics of voice. This is the second part. The functions come over, not the look: Chatsuki's chat page stays as it was accepted. TEAL and voice are [a design of their own](2026-12-23-teal-and-voice-design.md).

## 1. What came over

| In Chatsundere | In Chatsuki |
|---|---|
| Attachments: text files, notes | The plus sign beside the text field, pasting, dropping. A file or a note goes along with the message |
| Code blocks: colours, copy, download | The same; over 30 lines a block is folded, unless it came while the chat was open |
| Formulas, also in the spellings models use instead of `$$` | The same, with KaTeX |
| Bookmarks, with names | Below each message; listed in the chat, under Chats and in the search |
| Table of contents | "What you wrote", in the chat's panel |
| Branch into a new chat | "New chat from here", below each message under More |
| Export as Markdown | In the chat's panel |
| Save an answer as an artefact | "Save as a note", into a vault |
| New chat with the same persona | In the chat's panel, for personas with a chat per topic |
| Text size | In the chat's panel, the same setting as under Appearance |
| When and with which model | Below each message under More |

Editing, answering again, versions, stopping, thoughts, model and effort per chat, and the way to the newest message were there already.

## 2. What didn't, and why

| What | Why |
|---|---|
| Giving pictures along, making pictures | Pictures come later; files over 1 MB can't be synced yet either |
| Summing up a long chat, memory | Wait for the new memory system |
| The list of artefacts | Notes in vaults take their place |
| Starting a chat from a template | "New chat from here" covers most of it. Easy to add if it is missed |
| Mermaid diagrams | The library writes styles and HTML into the page, which the server's policy forbids. The source is shown as code |
| Web search, asking an expert, connectors (MCP) | Tools of their own, each with a design to come |
| Reading aloud, dictation, live voice | The voice part of this work |
| Pinned toolbar, reading mode | Belong to the look that was left behind |

## 3. How it is built

- **Files are part of the message** (`files`: name and text), sealed and synced with it. All of a message's files together may have 600 KB as JSON, since a synced record must stay under 1 MB. What a file is, its content decides: valid UTF-8 without a zero byte is text.
- **For the model** they stand before the words, each in a fenced block longer than any fence inside it, so that a file can't end its own block. The model reads them again with every further message, as long as they fit.
- **A bookmark is a record of its own** under the message's id, because messages never change. It is part of its chat and goes with it, on every device.
- **A branch copies the messages.** Sharing them would be smaller, but deleting one chat would then have to ask about the other.
- **`plainText(message)`** is what a message says outside the chat: copied, searched, saved, exported. TEAL's tags are resolved there.
- **The server's policy** allows neither inline styles nor HTML from strings. Code is coloured through a syntax tree. KaTeX's tree is built as DOM nodes, and its positions are set through the CSSOM, which the policy allows.

## 4. Claude's calls, for Chris to change

1. A branch is named after its chat with a number, without asking. It can be renamed.
2. The bookmarks of all chats are behind an icon at the top of Chats, not in the navigation.
3. Dropping files onto the chat works, although Chatsundere has no drag and drop. It is an extra; the plus sign does the same.
4. Ctrl+Enter (⌘Enter) sends on every device; Enter does on a computer, as before.
5. A saved chat isn't encrypted, and the app says so beside the button. Thoughts and the contents of files aren't in it, the files' names are.

## 5. To try by hand

1. Plus sign: a Markdown file from the phone, then a note. Send, and ask about it.
2. Ask a model for a Python function and for the quadratic formula. Save the code as a file.
3. Bookmark an answer, name it, find it from Chats and with the search.
4. "New chat from here" in the middle of a chat, then delete the first one: the new one stays whole.
5. Save a chat as Markdown on a phone, and open it.
6. With two devices on one Hestia: a bookmark and a message with a file appear on the other.

Firefox, Safari and a real phone are untested.
