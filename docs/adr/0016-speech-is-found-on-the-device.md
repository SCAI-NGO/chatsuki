# 0016. Speech is found on the device, and heard and spoken by services the user connects

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** Chris (Chatsundere's reading aloud, dictation and live voice come over); Claude (the worker, WAV, no speech on the disk)
- **Spec:** [TEAL and voice](../superpowers/specs/2026-12-23-teal-and-voice-design.md)

## Context

Talking with a persona needs three things: to know when somebody speaks, to turn that into text, and to turn text into speech. Models for the last two that sound good don't run in a browser on a phone. Chatsundere asks services for them, and finds speech with a small model (Silero) that it loads from a CDN.

## Decision

- **Speech is found in the browser.** Silero and the ONNX runtime come from Chatsuki's own address and run in a worker of their own. Its policy lets it compile WebAssembly and fetch from Chatsuki only; the page itself still may not compile any.
- **Only what was said is sent**, not what the microphone hears otherwise, to the service the user chose. The browser asks it itself, as in [ADR 0013](0013-the-browser-asks-the-model-server-itself.md).
- **The page may ask for the microphone** (`Permissions-Policy: microphone=(self)`), which every browser makes its user allow.
- **Recordings are WAV with 16 kHz**, made from the samples the worker has looked at.
- **Speech is never kept on the disk.** What was spoken stays in memory until the page is left.

## Why

- A CDN would run somebody else's code in the app and learn who talks when.
- A worker instead of the page, because `'wasm-unsafe-eval'` for the page would loosen the policy for everything.
- WAV instead of the browser's recorder: one way for all browsers, and the 0.8 seconds before the first sound are in it. A recorder starts too late and loses the first syllable. It is ten times larger; five seconds are 160 kB.
- Speech on the disk would be a second copy of the chats, which every lock, backup and deletion would have to know.

## Consequences

- The runtime is 14 MB (4 MB on the way), fetched when somebody first uses live voice or dictation without holding the button, and kept by the browser.
- Hearing a message again after the page was left costs a request again.
- Services change. Their list is made by hand (`packages/voice/src/services.ts`), with what each can speak of TEAL.
- On a slow connection long dictation takes longer to send than in Chatsundere.
