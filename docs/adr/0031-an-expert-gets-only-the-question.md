# 0031. An expert gets the question and nothing else

- **Date:** 2026-12-24
- **Status:** Accepted
- **Decided by:** Chris for Chatsundere (June 2026), taken over by Claude on his request; the rule for pages by Claude
- **Spec:** [Ask an expert](../superpowers/specs/2026-12-24-ask-an-expert-design.md)

## Context

A persona on a small model may ask a stronger one, often at a paid service, while the chat itself stays at home. What would help the expert most is the chat. That is also what must not leave: people choose a model at home so that nobody else reads along. And a persona may quote only from chats held with that same persona.

## Decision

- **The request to the expert holds fixed instructions, a limit for the length, and the question the persona's model wrote.** No chat, no persona, nothing the user wrote about themselves, no notes, no files. The code that asks doesn't get them.
- The persona is told to leave out names and anything personal.
- The expert is a model the user chose, never another persona.
- If it may search the web, it opens only pages that stand in the persona's chat already or that its own search found. An address in the question doesn't count by itself.
- The adults-only rule ends its instructions, as in every request that writes something ([ADR 0005](0005-the-adults-only-rule-has-no-switch.md)).

## Why

- Having the small model clean up a chat would give the riskiest work to the weakest one. It only has to write a question; what it doesn't write can't leave.
- If an address in the question counted, a page the persona read could have it pack a secret into one and send the expert there. That is the way ADR 0027 closes.

## Consequences

- The model can still write something private into the question. Each question can be read in the answer, but afterwards.
- The expert can't ask back. It states what it assumes.
- An address in the expert's answer doesn't become one the persona may open.
