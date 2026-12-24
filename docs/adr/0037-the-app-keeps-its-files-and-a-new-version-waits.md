# 0037. The app keeps its files, and a new version waits to be loaded

- **Date:** 2026-12-24
- **Status:** Accepted
- **Decided by:** Chris (installable, opens without a connection), Claude (the rest)

## Context

Everything a person has is on the device, but until now the app itself came from the server at each visit. Without a connection there was no Chatsuki, and browsers offered no way to install it. A service worker changes both. It also stands between the app and its server, so it has to fit the policies ([security architecture](../security-architecture.md)) and must not get in the way of client integrity, which is still missing.

## Decision

- **A service worker (`web/sw`) keeps one build's files whole and answers from them, without asking the server.** It answers only for files the build lists and for the app's addresses. It stays out of every other request: model servers, Hestia, `/server.json`, the model for search by meaning. It holds no data and no key.
- **The build writes the list into `/sw.js`**, each file with its SHA-256. A file from the server or from the cache counts only if its bytes match, and is handed out with the server's own headers, which the build reads from `deploy/nginx.conf`.
- **Fonts and the runtime for speech and search are kept at their first use**: 280 parts of fonts and 16 MB that many never need. A new version takes along what an older one has.
- **A new version is loaded in the background and waits.** It takes over when no window runs the old one any more, or when somebody presses "Load it"; then every window loads anew, after keeping what was being typed.
- **Installing** is the browser's own: its offer as a button under Settings, About, or the steps where it makes none. On an iPhone the first page says to do it before anything else.

## Why

- Answering from the cache first makes the app open at once, also where a server doesn't answer instead of being plainly away. Asking the server first, as Kumbu² does, would bring a release sooner. But a page and the files it loads later could then be of two versions, and the open windows would lose theirs.
- Any script of the origin can write the browser's cache, but none can change the worker's script. So the list stands there, and so do the headers. A second copy of the policies would drift.
- Taking over unasked could interrupt a chat or a talk in another window.
- On Apple's devices an app from the Home Screen has storage of its own. Whoever installs it later finds it empty.

## Consequences

- **This is not client integrity.** The browser asks the server for `/sw.js` at each visit, and whoever controls the server can send one that takes over by itself. What is gained for later: a version is one script that names every file by its hash, so comparing that one file with a build from the source tells whether a server hands out the real app.
- A release, also a security fix, runs one visit later than before, or after a tap. A fault in a release stays until the next one is loaded; "Try again" on the page that says something broke loads a waiting version.
- Something between the server and the browser that rewrites files, such as a proxy that shortens HTML, keeps the worker from being installed. The app then works as before, and Settings, About says that it doesn't open without a connection.
- A new header or policy belongs into `deploy/nginx.conf` in the form it has there; the build stops if it can't read them.
- No service worker answers for a frame without an origin. Previews of pages and diagrams work without a connection only if the browser's own cache has their frame, that is after the first one in a version.
- The policy allows a manifest from the app's own address (`manifest-src 'self'`), and `/sw.js` has a policy of its own that reaches only its server.
