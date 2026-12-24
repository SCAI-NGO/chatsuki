# Calculator, web and MCP servers

- **Date:** 24 December 2026
- **Asked for by:** Chris, 23 December 2026: "block with web search / web fetch, MCP, JavaScript calculator", taken over from Chatsundere
- **Decided by:** Claude, overnight, where no source is named. Open for Chris to change.

## 1. One loop, several toolboxes

A chat is written with **toolboxes** (`web/src/tools/toolbox.ts`): the open vaults, the calculator, the web, and one for each MCP server. A box brings its tools, what the model is told about them, and the hand that uses them. The loop in `state/chats.ts` knows no tool by name.

Every use is a step of the answer, stored with it and shown at its place in the text. A step without a note to go to unfolds: what was asked, and what came back.

A box that somebody chose for a persona or a chat is **wanted**: a model nobody has looked at is looked at first, and one that uses tools only when it thinks does think. The calculator isn't: it is there when it costs nothing.

## 2. The calculator

As in Chatsundere it has no switch: in every chat whose model uses tools the model may write a script, and gets what it writes with `console` and the value of its last expression. Ten seconds, 4,096 letters of output.

How it is shut in: [ADR 0023](../../adr/0023-scripts-a-model-writes-run-shut-in.md). Chatsundere sets `indexedDB` to `undefined` and carries on if that fails; Chatsuki refuses to run instead.

A script has the language and a few conversions (`atob`, `TextEncoder`, `structuredClone`), no timers, no network, no storage.

## 3. The web

Two tools: `search_web` and `open_page`. They are asked of a service, since a browser may read hardly any page of another address itself.

- **Services:** Ollama Cloud, and nano-gpt with Linkup, Brave or Exa behind it, as in Chatsundere. A key given for a model server or a voice at the same service is used again. According to Chatsundere's tests neither lets web pages in, so each needs a way through somebody ([ADR 0017](../../adr/0017-every-call-names-its-way.md)); if one is offered, the form suggests it. Connecting makes one small search, because that alone shows that key, way and service work together.
- **Who may:** a list of names, `tools`, on the persona and on the chat, beside the vaults. Off by default, unlike in Chatsundere: a search leaves the house. Switches stand in Settings › Tools, on the persona's page and in the chat's details.
- **What may be opened:** [ADR 0024](../../adr/0024-pages-a-model-opens-stand-in-the-chat.md).
- **Long pages** come in parts. Within one answer a page is fetched once.
- **Sources:** the model is told to link the pages it used. Each step shows its result when unfolded.

## 4. MCP servers

Follow likewise.
