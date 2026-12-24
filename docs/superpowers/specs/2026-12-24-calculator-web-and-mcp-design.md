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
- **What may be opened:** [ADR 0027](../../adr/0027-pages-a-model-opens-stand-in-the-chat.md).
- **Long pages** come in parts. Within one answer a page is fetched once.
- **Sources:** the model is told to link the pages it used. Each step shows its result when unfolded.

## 4. MCP servers

Tools of any server that speaks the Model Context Protocol over Streamable HTTP. Only tools: no prompts, resources, sampling or questions back to the user, as in Chatsundere. A server without an address on the network ("stdio") can't be reached by a page.

- **Protocol:** the version of July 2026, which knows no sessions, is tried first; a server that doesn't know it is greeted the older way (`initialize`, `Mcp-Session-Id`). The client is `packages/tools/src/mcp.ts` and has no dependencies: the official SDK brings far more than a page needs.
- **Where:** Settings › Tools, below the web. An address is enough; name and key can be given. Connecting asks for the list of tools. Each tool can be switched off.
- **Who may:** the server's id in the same list, `tools`, as "web": per persona and per chat, off by default.
- **Asking first:** [ADR 0028](../../adr/0028-an-mcp-tool-asks-first.md). The question stands in the chat where the answer will be, not in a dialog.
- **Names:** a model sees `harbour_tide` for the tool "tide" of the server "Harbour": letters models may use, 64 at most, never one of ours or another server's.
- **Kept:** the collection `mcpServers`, synced. Deleted stays deleted, so that a change on another device doesn't bring a key back.
- **Steps** keep what a tool is called for people (`by`) and, where the input isn't all text, the input as JSON (`args`), so that the model gets its own call back unchanged.
- **Results:** text and links. Pictures and recordings are named but not shown yet; that comes with pictures in chats.

## 5. Signing in to MCP servers

OAuth 2.1 as the protocol asks for it, in `packages/tools/src/oauth.ts`: finding the place (RFC 9728, RFC 8414, OpenID Connect's address as well), entering the app (RFC 7591, or a metadata document), PKCE, `resource`, `iss`, renewing. How it looks and why: [ADR 0029](../../adr/0029-signing-in-to-an-mcp-server.md).

- **Where it begins:** connecting without a key. If the server answers that it wants to know who is there, the link to its page appears in the same form.
- **Kept:** `signIn` in the server's record. An access that has ended for good stays as an empty one, so that the settings can say so.
- **Through somebody:** every address the server names is asked on the way chosen for the server. A Hestia wants each of them allowed once.
- **Not in it:** asking for more rights in the middle of a chat (the person signs in again instead), taking an access back at the server, apps with a secret of their own.
