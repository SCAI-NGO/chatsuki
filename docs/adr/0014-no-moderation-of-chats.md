# 0014. The adults-only rule is enough in chats: no moderation layer

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** Chris
- **Spec:** [Models and chats](../superpowers/specs/2026-12-23-models-and-chats-design.md) §6

## Context

[ADR 0005](0005-the-adults-only-rule-has-no-switch.md) puts the adults-only rule at the end of every request and said that a check of its own was due before the first inference. A design for one was drafted: a small model on the device judging the character's description, and later the replies.

## Decision

Chats have no such check. What stands is what is there: the age field from 18 on, the adult persona's text, which says that everyone taking part is an adult, and the rule in every request, which forbids sexual content with anyone under 18. This replaces the last consequence of ADR 0005; the rest of it stands.

## Why

- The rule already says it, in every request, last and without a switch.
- A check would be a moderation layer, which Chatsuki doesn't want in chats.

## Consequences

- The rule asks the model. Whether a model keeps to it depends on the model; Chatsuki doesn't notice when one doesn't.
- A release doesn't wait for a check of characters or replies.
- Pictures are another matter: the protection planned for drawn portraits stays as it is.
