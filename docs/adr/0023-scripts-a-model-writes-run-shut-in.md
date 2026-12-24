# 0023. Scripts a model writes run shut in, or not at all

- **Date:** 2026-12-24
- **Status:** Accepted
- **Decided by:** Claude, on Chris's request for Chatsundere's calculator
- **Spec:** [Calculator, web and MCP servers](../superpowers/specs/2026-12-24-calculator-web-and-mcp-design.md) §2

## Context

Models calculate and count badly, and well when they may write a script for it. Such a script is untrusted: a note, a file or a web page can talk a model into writing one that attacks. It would run in the origin whose IndexedDB holds the sealed records and, without an app lock, a usable handle of the key that opens them. The page's policy lets no text become a script, and must stay so.

## Decision

A script runs in a worker that is started for it and ended with its answer, after ten seconds, or when the user stops the answer.

- **The worker's file has a policy of its own** (`deploy/nginx.conf`): `script-src 'unsafe-eval'` and nothing else. It may turn text into a script; it can't reach any address, load a module or a worker, not even from Chatsuki's own server.
- **Before the script runs, the worker takes everything off its global object and what that inherits**, except for a list of the language's own built-ins. The policy doesn't cover storage, so this is what keeps IndexedDB, caches and messages to other tabs out of reach.
- **If anything can't be taken away, the script doesn't run**, and the model is told why.
- What comes back is text, cut to length, and shown as text.

## Why

- A list of what stays outlives browsers' new interfaces; a list of what goes doesn't.
- A frame with an origin of its own (`sandbox`) would shut storage out by the browser itself. The policy would then have to allow frames, `srcdoc` or a further page with `'unsafe-eval'`, and a frame shares the page's thread in some browsers, so that an endless loop would freeze the app. A worker can always be ended.
- An interpreter in WebAssembly, such as QuickJS, shuts in best, and costs about half a megabyte and a dependency. It is the next step should this one ever prove too weak.

## Consequences

- `'unsafe-eval'` stands in the image's configuration for the first time, for one file that holds nothing else.
- A server other than the image's has to send that policy too. Without it the worker still has no `fetch` and no storage, but a script could load another one by `import()`.
- The end-to-end test `calculator.test.ts` tries the known ways out in a real browser, against the image.
- A script can use a lot of memory until its ten seconds are over. The browser ends the worker then.
