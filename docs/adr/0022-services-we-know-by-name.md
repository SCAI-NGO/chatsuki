# 0022. Services we know by name, and what is believed of them

- **Date:** 2026-12-24
- **Status:** Accepted
- **Decided by:** Chris (broad support for services: OpenRouter, TensorX, Ollama Cloud; paid models are checked after a tap that names the tokens); Claude (the rest), not confirmed by Chris

## Context

Any address in the style of OpenAI's could be connected already. For these services that wasn't enough: OpenRouter lists its models without a key, so a wrong one went unnoticed; its fields for thinking are its own; hundreds of models need a search; Ollama Cloud lets no web page in. They also differ from a server at home in that no prompt can be compared ([ADR 0012](0012-measure-what-a-model-can-do.md)) and every question costs.

## Decision

- `openrouter`, `tensorx` and `ollamacloud` are kinds of their own in `packages/models`, recognised by their host. They hold what is particular about the service, never about a model. There is still no list of models.
- Connecting asks something that needs the key: OpenRouter's list for this key, TensorX's list, Ollama Cloud's balance.
- Which efforts a model has comes from the service where it lists them by name (OpenRouter, Ollama Cloud). Whether "off" is one is tried all the same. Where no levels are listed, low and high are tried in turn, and count only if each of three long answers thinks clearly longer than each of three short ones.
- With OpenRouter, **only providers that keep no prompts are asked** (`provider.zdr`), unless somebody turns that off. The list then has only models that can be had that way.
- A model at a service is never checked by itself, whatever the record says. The check names tokens, and money where the service lists prices.
- Thinking that a model's maker sealed (`reasoning_details`) goes back with the tool calls it belongs to, within the same answer. It isn't kept.

## Why

- Chatsundere measured that several services take level names that change nothing. One long answer proves nothing, because lengths vary by chance.
- Private by default fits what Chatsuki is for, and a model that is missing from a list can be explained at the switch.
- Some models refuse to go on after a tool without their sealed thinking. Later turns don't need it, and it would only make records larger.

## Consequences

- Another service with ways of its own is an entry in `services.ts` and a few branches in `server.ts` and `render.ts`.
- Ollama Cloud needs a way other than the direct one ([ADR 0017](0017-every-call-names-its-way.md)), or a local Ollama that is signed in to it.
- What these services do was taken from their documentation and from Chatsundere's measurements. What they say without a key was then checked for real (2026-12-24): their lists, what a wrong key gets, and whether they let a browser in. **No model was asked for an answer.**
