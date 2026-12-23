# 0005. The adults-only rule has no switch

- **Date:** 2026-12-23
- **Status:** Accepted; its last consequence is replaced by [0014](0014-no-moderation-of-chats.md)
- **Decided by:** Chris (principle), Claude (form)
- **Spec:** [Foundation](../superpowers/specs/2026-12-23-foundation-design.md) §5.3

## Context

Chatsuki allows explicit content between adults and takes over Chatsundere's texts for it. Sexual content involving minors must be impossible, whatever is chosen.

## Decision

The composed instructions always end with a rule that every character is an adult and that sexual content involving minors is refused. No option, record or parameter leaves it out. The age field accepts 18 or over.

## Why

- A switch would sooner or later be off. What isn't there can't be.
- Last place, because models weigh the end of their instructions heavily, and nothing a user writes comes after it.

## Consequences

- A test puts every combination of options before the rule.
- The rule is shown to the user with the rest of the text; nothing is hidden.
- It asks the model; it doesn't check. A check of its own is due before the first inference.
