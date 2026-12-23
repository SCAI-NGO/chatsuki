# 0015. TEAL in every chat, stored as the model wrote it

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** Chris (TEAL comes over from Chatsundere)
- **Spec:** [TEAL and voice](../superpowers/specs/2026-12-23-teal-and-voice-design.md)

## Context

In Chatsundere a persona marks how it says something with a closed vocabulary: sounds and moods in brackets, ways of speaking in tags. The chat shows emojis and styles, a voice speaks them. People like it.

## Decision

TEAL v2 with its vocabulary, prompt and rendering is taken over unchanged. The prompt is part of every chat. A message keeps the tags as they were written; every place that uses its text translates them.

## Why

- **As written**, because each voice understands another part of the vocabulary, and one chosen later may understand more. Text with emojis in it couldn't be spoken.
- **Closed**, because what isn't in the list stays text: `[1]` and `[sic]` are never taken for a tag.
- **In every chat**, because the text alone gains from it, and because a chat that is read aloud later needs the tags from its beginning.

## Consequences

- The prompt is about 1,500 tokens longer, which a small model on slow hardware notices once per chat.
- Whatever shows, copies, searches or exports a message has to go through `web/src/teal/`.
- A new word in the vocabulary is a new version of TEAL, made by hand, and changes the prompt's hash in the tests.
