# 0020. Notes that a phrase brings in stand in the message

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** Chris (trigger phrases as in Chatsundere), Claude (where the text goes)
- **Spec:** [Vaults and notes](../superpowers/specs/2026-12-23-vaults-and-notes-design.md) §3a

## Context

A note with trigger phrases is given to the model when one of them comes up. Chatsundere puts it into the system prompt for that one answer, and leaves it out for the next eight rounds. So the model knows a place in one answer and has forgotten it in the next.

## Decision

The note's text, as it is at that moment, is kept with the user's message, like a file given along, together with the phrase and the note's id. It comes again only when the message is likely to have dropped out of what the model reads, or when the note was changed.

## Why

- The model still has it in the answers after, as it has everything else that was said.
- The beginning of what is sent stays the same, so a server needn't read the whole chat anew.
- What the persona knew stays visible at the message, also after the note was changed.

## Consequences

- A vault that is taken from a persona later stays readable in the chat where a note of it came along, as with notes it read by a tool. Whoever wants it gone writes the message anew or deletes the chat.
- Writing a message anew decides anew which notes come along.
- The text is there twice, in the note and in the message: at most 8,000 letters a message.
