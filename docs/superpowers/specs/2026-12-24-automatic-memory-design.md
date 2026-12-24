# Automatic memory

Asked for by the maintainer on 2026-12-24: take over Chatsundere's automatic memory creation for now; it may stay later as an option beside a memory system of their own design. How it fits into Chatsuki is Claude's call, and marked so where another choice was close.

## 1. What a person gets

A persona remembers what you told it, across its chats, without being asked to. The switch "Remembers things" on its page is on by default, as in Chatsundere, and turns all of it off: nothing is looked for, nothing is told to the model, no tool is offered. What it remembered stays and is there again when it is switched on.

Below the switch stands everything it remembers: one text to edit, and the facts that aren't in the text yet, each to change or forget. Four buttons: work the facts in now, look through all chats (it says first how many messages that is, and can be stopped), bring back an earlier version of the text, forget everything.

## 2. How it works

1. **It looks.** After an answer, when a chat has six or more new messages of the user's, the chat's model gets those messages and names lasting facts, or none. At most 20 messages at a time. What the persona said isn't read, and pasted text is left out.
2. **It writes down itself.** A model that uses tools also has `write_memory_entry`, for what mustn't wait. It shows as a step in the answer.
3. **It works in.** With 17 waiting facts the model writes the text anew from the old text and all but the latest five facts. A correction beats what it corrects.
4. **It is told.** Text and waiting facts go into the instructions, after what the person says about themselves, 6,000 tokens at most, or a quarter of what the model can read if that is less.

The instructions for steps 1 and 3 are Chatsundere's, word for word, with the adults-only rule at their end as everywhere.

A persona learns only from chats with itself, and knows nothing of what another remembers. A chat keeps how far it was looked through (`learnedUntil`), so nothing is read twice.

**If something goes wrong,** the chat goes on, and the next answer brings the next try. If working in fails, it is tried again when another fact has come. At 50 waiting facts it stops looking. If somebody edits the text while the model writes, their words stand and the model's are dropped.

## 3. Where it lies

In the persona's hidden vault, `__<persona>-memory`, as ordinary notes: `Automatic/Memory.md`, one note per fact under `Automatic/New` and `Automatic/Corrections`, and up to five earlier versions under `Automatic/Earlier`. So it is sealed, synced, backed up and trashed with everything else, without a record type of its own. The ids of the vault and of the text are computed from the persona's, so two devices that both begin to remember write the same note.

If two devices change the text at once, sync keeps both versions as it does for every note; the second counts as a waiting fact and is worked in.

## 4. Import

What a persona remembered in Chatsundere or Chatsune, the newest text and the facts not worked in, becomes its memory here, unless it has begun to remember something already. How far Chatsundere had looked through a chat comes along. The readable vault with older versions and the journal comes as before.

## 5. Room for another way

Only `web/src/state/memory.ts` makes a memory by itself, and it uses only the folder `Automatic`. Another way of remembering can write beside it, in the same hidden vault, and the switch can become a choice. Nothing here anticipates how it will work.

**Claude's calls**

- *No step between found and valid.* Chatsundere lets a fact wait for a "commit" by the user or by time. The counts here are chosen so that the same happens without the word: a fact counts at once and is worked in later.
- *The kind of a fact isn't kept.* Chatsundere shows it as a label and does nothing with it.
- *The chat's own model does the work,* since it has just read the chat and there is no other choice to make.
- *Looking through all chats is new.* It is for chats that were there before the memory.
- *Summing up long chats isn't part of it.* Memory doesn't need it: it reads single messages, never the whole chat.

## 6. What it costs

A short request about every sixth message, and a longer one about every twelfth fact, with the model of the chat, also if that is a paid service. A server that answers one at a time makes the next answer wait until the look is over. When a fact is new, the instructions change, so the server reads the chat anew once.

## 7. Tried

Unit tests, the end-to-end test `web/e2e/memory.test.ts` on desktop and phone size, and both instructions with two real models (a Gemma of 26B and a Qwen of 35B) on made-up German messages: both found the lasting facts, took a correction as one, left the small talk out, wrote a right text and found nothing new the second time.

**Not tried:** weeks of real use, small models, paid services, very long memories, two real devices remembering at once.

## 8. Hand tests

1. Tell a persona six or seven things in one chat, open its page: the facts stand there. Start a new chat and ask about one of them.
2. Contradict one of them in a chat. After a few more messages the correction stands there; "Work in now" leaves only the new state in the text.
3. Switch it off and ask again in a new chat: it knows nothing. Switch it on: it knows again.
4. Ask another persona about it: it knows nothing.
