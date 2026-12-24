# 0039. nano-gpt is a service we know, and a busy server says nothing about a model

- **Date:** 2026-12-24
- **Status:** Accepted
- **Decided by:** Chris (the check has to work at nano-gpt); Claude (how), not confirmed by Chris

## Context

The check of [ADR 0012](0012-measure-what-a-model-can-do.md) met a paid service for the first time: nano-gpt, connected as "something that speaks as OpenAI's servers do", with GLM 5.4, DeepSeek V4.1 Flash, Gemma 4 31B and Amazon's Ergo 1.0. Two things went wrong.

- nano-gpt lets about ten questions through in ten seconds, for the whole account, and answers the rest with 429. The check took that for "unknown" and kept a profile without tools, results and pictures. Under more load a page that checks for robots comes instead, with 403.
- Three of the four don't think, or not visibly, until they are told to. The check took them for models that can't. nano-gpt does say what each can, but only in its detailed list.

## Decision

- **A busy server is asked again,** after the time it names, else after 2, 4, 8 and 16 seconds, five times at most. If it wants more than a minute, or stays busy, the check ends with that message and keeps nothing. A web page with 403 from a service we know counts as busy, not as a wrong key.
- **`nano-gpt` is a kind of its own,** as in [ADR 0024](0024-services-we-know-by-name.md). Names, prices, context, tools, pictures and levels come from its detailed list. Connecting asks for the key's own usage, because the list is open to everybody.
- **Its levels are asked for once each.** nano-gpt says in a header which level it made of the one it was asked for (`X-NanoGPT-Effective-Reasoning-Effort`). One that turns into another level of the same model isn't offered.
- "Default" is the model as it is, if it thinks by itself. Otherwise it is "medium", or "high" where the list has no "medium". Behind one model stand several providers, and a level that isn't listed goes through or not by chance: GLM 5.4 with "medium" and a tool was refused 13 times out of 20.

## Why

- A wrong "no" is worse than no answer: nobody looks at the check again, and the model stays without tools for good.
- The header costs nothing extra and is right where lengths can't decide: a riddle this small is thought about for a short time at every level.
- We don't try to get around the page for robots. Whoever sees it has asked too much, so waiting is the answer.

## Consequences

- A check may take some minutes where a service is strict. It runs in the background.
- The header isn't in nano-gpt's documentation. Where it is missing, its list is believed.
- Whether a wrong key is noticed comes from its documentation (401); it wasn't tried.
- What a level that goes through does is the model's affair. On harder questions, five for each level, GLM 5.4 thought clearly longer with each level and DeepSeek V4.1 Flash with "max"; Ergo thought as long with "low" as with "xhigh". The check doesn't find that out, because it would take many long answers.
