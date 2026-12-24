# 0028. An MCP server's tools ask first, and change only when looked for

- **Date:** 2026-12-24
- **Status:** Accepted
- **Decided by:** Claude, on Chris's request for Chatsundere's MCP servers
- **Spec:** [Calculator, web and MCP servers](../superpowers/specs/2026-12-24-calculator-web-and-mcp-design.md) §4

## Context

An MCP server brings tools nobody at Chatsuki has seen: some read a calendar, some send a mail or open a door. The model decides when to use one, and what it read a moment ago, a web page or another tool's answer, may be what decided it. The server describes its tools itself, and those words go to the model as well, so a server can change what a model believes about a tool long after somebody connected it.

## Decision

- **Every use is asked for**, with the server's address and everything that would go along, until the user chooses otherwise for that server: only before changes, or never. "Allow in this whole chat" holds for one tool in one chat until the app is closed, and is kept nowhere.
- What changes nothing is what the server says (`readOnlyHint`). The setting says that nobody checks it.
- **While people talk instead of type, nothing that must be asked for runs**: nobody may be looking at the screen. The persona says so.
- **The list of tools is kept as it was when the user last asked for it.** A server can't add a tool or reword one by itself.
- A server points to no other address: redirects aren't followed, so a key doesn't travel.
- A tool's answer is no source of addresses for `open_page` ([ADR 0027](0027-pages-a-model-opens-stand-in-the-chat.md)).

## Why

- The other way round, asking only for what is dangerous, needs somebody who knows what is. The server isn't that somebody.
- Asking for a yes each time wears off. So it can be loosened where it hurts, one server or one chat at a time, and by the user only.

## Consequences

- A new tool of a server appears only after "Look for new tools". If the server drops one, a call fails and the persona says so.
- With "never", a text can talk a persona into using a tool unseen. The setting says that, too; each use still stands in the answer afterwards.
- In a spoken conversation only servers with a looser setting are of use.
