# 0012. Measure what a model can do, on the server it runs on

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** Chris (no AI in it, a short automatic check, one internal format, a small set of thinking efforts); Claude (the questions and their order)

## Context

Everybody connects models of their own, on Ollama, llama.cpp, vLLM or a service. What a model can do depends on the model, its template, the server and its version: whether it thinks and how much, whether it uses tools reliably, whether it sees pictures. Chatsundere kept hand-written entries per model and provider, which only covers what somebody has tried before.

## Decision

- `packages/models` asks each model a fixed set of questions on the server it runs on, and judges the answers by their shape. No model judges another.
- Three sources, the cheapest first: what the server says; the prompts it would make, compared with each other, which costs no tokens; at most 24 real questions.
- The result is one **profile**: which request fields each effort takes, how thinking arrives, tools, pictures, context. A chat reads nothing else. Only fields that say how to think can get from a profile into a request.
- The efforts are off, default, minimal, low, medium, high, xhigh and max. Levels that make the same prompt are one level. One a model doesn't have falls back to the next lower, then to the default.
- What a server claims counts only as a reason to try, except a no, which is believed.

## Why

- Names and lists lie: the same model has other levels on another server, and "off" is sometimes a low effort in disguise. The comparison of prompts shows both.
- Lists kept by hand are out of date with the next model, and local models have no list.
- A model as a judge would add cost, chance and another address.

## Consequences

- A model that isn't checked yet can chat at once, with nothing about thinking sent to it, and no tools.
- The check loads the model. It runs for the model somebody picks, never for a server's whole list. Where tokens cost money it waits for a tap and names the number.
- A profile belongs to a model on a server. When the model, its template or the server's version changes, it is made anew.
- Real models are tried by hand (`pnpm -C packages/models live`), never in CI.
