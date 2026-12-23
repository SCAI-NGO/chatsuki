# 0013. The browser asks the model server itself

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** Chris (everybody connects models of their own; no server of Chatsuki's in between); Claude (how far the content security policy opens for it)

## Context

Until now the app reached no address but its own, and the content security policy held it to that (`connect-src 'self'`). A chat has to reach the model. Where that is, each person decides: their own computer, a machine at home, a service. Whoever runs the web server doesn't know these addresses, and the header is the same for everybody.

## Decision

- The browser sends a chat straight to the server its user connected. Nothing of it passes the server Chatsuki came from.
- `connect-src` becomes `'self' https: http:`. Everything else in the policy stays, for the passphrase's worker as well, which still reaches nothing.
- In the code, only `web/src/state/models.ts` and `web/src/state/chats.ts` ask other addresses, through `packages/models`, and only addresses somebody has connected. The end-to-end tests fail on any other.

## Why

- A relay on our side would read every chat, which is what Chatsuki exists to avoid.
- A list of allowed addresses in the server's configuration would make each user ask the operator for every model, and tell the operator which ones they use.
- `http:` is needed for Ollama and the others at home, which have no certificate. Browsers themselves let an https page reach only this device and, some of them, the home network that way.

## Consequences

- **A script that got into the app could now send data away.** Before, the policy stopped that as a last line. What keeps such a script out is unchanged: only the app's own files run, no inline script, Trusted Types, no HTML in notes or answers. Pictures from elsewhere are still never fetched, so an answer can't carry data off in a picture's address.
- An operator whose users all use one model server can narrow it again: the reverse proxy adds a second `Content-Security-Policy` header with its own `connect-src`, and browsers apply both.
- The model server must allow web pages from Chatsuki's address (CORS). For one that doesn't, the app says how. Services that never allow it need a relay later (Hestia, or one's own Cloudflare).
- The server somebody connects reads what is sent to it, as any model must. The app says so where a server is connected.
