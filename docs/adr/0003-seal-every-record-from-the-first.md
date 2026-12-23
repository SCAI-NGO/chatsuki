# 0003. Seal every record from the first one on

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** Claude, for the C2Zero goal Chris set
- **Spec:** [Security architecture](../security-architecture.md) §3

## Context

A local app could keep plain records and encrypt them when sync arrives. The goal is C2Zero at least.

## Decision

Every record is sealed before it is stored, under a random vault key. The vault key is wrapped in slots, one per way to open it. The first is the device's own key.

## Why

- Encrypting later means migrating everybody's data at the moment when the most can go wrong.
- Sync can upload what is stored, as it is.
- Slots separate "who may open this" from "how is this encrypted": a passphrase, a passkey, a recovery key or another device each add one, and no record is touched.
- Chatsundere wrapped its keys in a similar way; its primitives were taken over where they fit.

## Consequences

- A list has to open every record it shows. For personas that is nothing; for long chats it needs thought.
- The device slot alone doesn't protect against somebody at the open browser. The app says so.
- The sealed format is a promise now, held by a frozen fixture.
