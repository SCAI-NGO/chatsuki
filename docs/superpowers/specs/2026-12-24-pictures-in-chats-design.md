# Pictures in chats

**Date:** 2026-12-24. **Asked for by:** Chris ("image-uploads und sowas"). **Template:** Chatsundere's attachments and its helper that describes pictures. The choices below are Claude's, made overnight, and can be changed.

## 1. What it is for

Somebody shows a persona a picture: takes a photo, chooses a file, pastes a screenshot or drops one. A model that sees gets the picture. For one that doesn't, another model of the user's choice describes it once, and the description stands readable at the picture.

**Not in it:** making pictures, avatars from a generator, PDFs, sound, pictures that come from tools. Pictures from imported chats follow in a second step (§7).

## 2. What is kept

Each picture is a record of its own ([ADR 0032](../../adr/0032-a-picture-fits-into-one-sealed-record.md)), small enough to sync like any other.

- **`pictures`**: the picture. Drawn anew in the browser: at most 1568 pixels on its longest side, JPEG on white, at most 700,000 bytes; quality goes down first, then the size. Camera data and place are gone with that. The original isn't kept.
- **`sights`**: what another model saw in it, with the model's name. A record apart, so that a description doesn't send the picture anew.
- **Ids** are `<chat>/<random>`. So a device knows what a picture belongs to without opening it: a sync rule may say `partOfId`, and storage gives a collection's ids without opening what it knows.
- **A message** names its pictures with their name, width and height. It stays written once and is never changed.
- **What isn't sent yet** lies in `unsentPictures`, on this device only. It is moved when the message is sent; what nobody refers to is cleared a day later.
- Deleting a chat deletes its pictures. A copied chat gets copies. Another version of a message shows the same pictures, so it needs no copy.
- At most ten pictures a message.

**Why 1568 pixels and JPEG:** beyond that size common models shrink a picture themselves (looked up 2026-12-24), and JPEG is read everywhere, which isn't certain of WebP in llama.cpp.

## 3. Which model sees

A model that was checked: what the check says. One that wasn't: what its service says in its list. Nothing known counts as not seeing, as for tools; a server of one's own is checked first, which costs nothing. An unchecked model at a paid service offers the check at the composer.

## 4. What the model gets

- **One that sees** gets the pictures with the message, and a line with their names, so that the words are never empty.
- **One that doesn't** gets the description in a block that says so. Without a description it is told that a picture is there which it can't see, so that it doesn't invent one.
- **Of many pictures** the newest 20 go along, dropped ten at a time so that the beginning of the chat stays the same for the server. An older one is named, or described where a description is there.
- Pictures count when a long chat is cut: a token for each 28 by 28 pixels.

## 5. The model that describes

Chosen under Settings › Models, or right at the composer when it is needed. It is asked once for each picture, with Chatsundere's words, and also to write down visible text; the adults-only rule stands last in what it is told. The answer waits for it, and says so. If it fails, the answer is written without it, and a card says what went wrong and offers another try.

**The first message with a picture to a model that can't see**, without a helper, is still sent: the composer says beforehand what will happen.

## 6. What it looks like

- The button beside the text field takes pictures too: "Picture" stands first, and a phone offers its camera there. Paste and drop work as for files.
- Small pictures above the text field, each with a way to take it out again; the same in the message. One opens large in place, with its description and a button to save it.
- A picture that hasn't come from the other device yet says so.
- A picture's words for those who don't see it are the description, else its name.

## 7. Second step: pictures from imports

Chatsundere's export holds the files, and ChatGPT's zip most of them. They come along with stable ids, so importing twice adds nothing twice, and importing the same file again fills in what an earlier import left out. Those a persona drew stand at its answer. The details are in the [import's spec](2026-12-24-import-design.md); Chatsune's stay in the file.

## 8. Limits

- A backup and a change of the lock hold everything in memory at once. With hundreds of pictures on a phone that isn't tried.
- HEIC opens only where the browser reads it (Safari); elsewhere the app says that it can't.
- A model that says it sees may still see badly. The check tells only whether it takes pictures.
