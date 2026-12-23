# 0018. Words while somebody speaks come over a connection of their own

- **Date:** 2026-12-24
- **Status:** Accepted
- **Decided by:** Chris (ElevenLabs' live transcription for dictating, talking and hands-free); Claude (how)
- **Spec:** [TEAL and voice](../superpowers/specs/2026-12-23-teal-and-voice-design.md)

## Context

A recording is sent when somebody has finished speaking, and then its words are waited for. ElevenLabs can write along, but only over a WebSocket. The content security policy let the page open none, a WebSocket can't carry the key in a header, and no proxy of [ADR 0017](0017-every-call-names-its-way.md) carries one.

## Decision

- `connect-src` in the content security policy gets `wss:`.
- The browser asks ElevenLabs for a token that opens one connection within a quarter of an hour, on the service's way like any other request. The connection itself is always direct.
- Whether somebody speaks and when a turn ends is still found out on the device ([ADR 0016](0016-speech-is-found-on-the-device.md)). Only speech goes over the connection.
- The recording is kept until its words are there. If the connection gives none, the recording is sent.

## Why

- The key in the address instead of a token would be simpler, but addresses end up in logs.
- Letting the service find the pauses would make the pause mean something else with each service, and would send it the silence as well.
- `wss:` in general and not `wss://api.elevenlabs.io`: `https:` is open already, because nobody knows the model servers' addresses ([ADR 0013](0013-the-browser-asks-the-model-server-itself.md)). A script that got in could send data away before this as well as after.

## Consequences

- If speech services get a choice of their way, ElevenLabs is still spoken to directly while words come. Where that choice is offered, it has to say so.
- An operator who narrows the policy has to let `wss://api.elevenlabs.io` through, or words come only after speaking.
