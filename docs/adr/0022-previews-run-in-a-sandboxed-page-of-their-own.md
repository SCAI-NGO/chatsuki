# 0022. Previews run in a sandboxed page of their own

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** the maintainer (previews for HTML and Mermaid, the app's policy stays strict); the how by Claude
- **Spec:** [Trash, previews and the emoji shower](../superpowers/specs/2026-12-23-trash-previews-shower-design.md) §3

## Context

A preview runs what a model wrote. The model may have been led by a note or a web page, so the text counts as hostile. The app's policy forbids inline scripts and styles, which a web page consists of and Mermaid needs.

## Decision

Two small files under `/frames/` come from the same server with a policy of their own: `sandbox allow-scripts`, `default-src 'none'`, inline scripts and styles allowed. The app shows them in `<iframe sandbox="allow-scripts">` and hands them the text by `postMessage`. The app's own policy gains `frame-src 'self'` and nothing else. A diagram comes back as SVG text and is shown with `<img>`.

## Why

- **`srcdoc`**, as in Chatsundere, inherits the app's policy, under which no inline script runs. Loosening that policy would loosen it for the whole app.
- **`frame-src 'self'`** also holds a frame that is there already: a page in it can't go to another address and carry data in it.
- **Mermaid inside the app** would need inline styles everywhere, and puts strings into the page where Trusted Types refuse them.
- **A second domain** separates still more, but whoever runs Chatsuki at home would have to set one up.

## Consequences

- An end-to-end test tries the ways out against the image: storage, the app, requests, pictures, sockets, other addresses. A new directive in a policy belongs in it.
- WebRTC has no policy in browsers yet. The frames delete it for the page; a nested frame would have it again. It could send out no more than the model wrote into the page itself.
- Whoever serves the files with another web server has to send the headers in `deploy/nginx.conf`; without them the policy in the files themselves still forbids requests, but not leaving for another address.
