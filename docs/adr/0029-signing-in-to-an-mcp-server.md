# 0029. Signing in to an MCP server happens in another tab, and one device at a time renews it

- **Date:** 2026-12-24
- **Status:** Accepted
- **Decided by:** Claude, on Chris's request for Chatsundere's MCP servers
- **Spec:** [Calculator, web and MCP servers](../superpowers/specs/2026-12-24-calculator-web-and-mcp-design.md) §5

## Context

Many MCP servers give out no key but want a person to sign in with OAuth 2.1. Chatsuki has no backend that could hold an access, and its page may be locked by a passphrase: leaving it and coming back means typing that again, with whatever was being written gone. The access is synced to all devices of a person, and many servers take what renews it only once. If two devices use it, the server ends both.

## Decision

- **The server's page opens in a new tab**, by a real link that names its address. It comes back to `/signed-in`, which opens nothing of the user's: it hands the answer to the waiting tab over a `BroadcastChannel`, or shows it for pasting where that tab can't hear it (an app on a phone's home screen has its own storage). What proves that it was this tab that asked stays in its memory.
- **Nothing is believed unchecked:** the server's own description must cover the address the user typed, the issuer must be the one named, PKCE with S256 is required, every address must be https, and no redirect is followed.
- **Chatsuki enters itself with the server** (RFC 7591) where that is possible, and otherwise names `/oauth-client.json`, a document about itself. The newest version of the protocol would have it the other way round. But a Chatsuki at home can't be reached by the server, and then the document fails.
- **Before renewing**, a device looks for news from the others and uses a newer access if there is one. In a browser one tab at a time does it. Of two accesses the later one is kept, whoever changed the record last.
- An access is sent only to the server it was given for, and only there, by the way chosen for that server.

## Why

- A new tab costs nothing and loses nothing. Chatsundere used a popup for the same reason; the headers of Chatsuki's page cut the tie to one, so it needs the channel.
- One access for each device would avoid the renewal question, but would mean signing in on each.

## Consequences

- Two devices that both renew while they can't reach Hestia end the access. The app then says that somebody has to sign in again.
- Disconnecting a server deletes the access here and on the other devices. It isn't taken back at the server; the server's own page does that.
- Servers that take only apps entered by their owner can't be used that way. The app says so.
