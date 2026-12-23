# 0017. The words decide when a turn ends, and a turn can be taken back

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** Claude, on Chris's word to propose something more comfortable than a fixed pause
- **Spec:** [Hands-free](../superpowers/specs/2026-12-23-hands-free-design.md)

## Context

Without hands somebody has to find out when a person has finished. A fixed pause is always wrong: short, it cuts off whoever is thinking; long, every answer comes late.

## Decision

The pause depends on the last words: shorter after a finished sentence, longer after a conjunction, a filler or a comma. Lists of words decide, one set for all languages. The microphone stays open until the reply is heard, and whoever goes on talking before that takes the turn back.

## Why

- **A model for the end of turns** would be better at it, but is another download, another thing to run on a phone, and good in few languages.
- **Asking the language model** costs money and time with every breath.
- **Lists** are wrong at times. That is bearable only because a turn can be taken back; the two belong together.

## Consequences

- Speech is transcribed breath by breath, so the service hears pieces and not the whole.
- A turn taken back leaves another version of the message in the chat, and may cost a reply nobody hears.
- A new language of the interface needs its words in `web/src/car/endings.ts`.
