# 0011. Hestia's format for what leaves the device, our own for what stays

- **Date:** 2026-12-23
- **Status:** Proposed
- **Decided by:** open; recommended by Claude
- **Spec:** [Several devices through Hestia](../superpowers/specs/2026-12-23-hestia-sync-design.md) §3, §4

## Context

Chatsuki seals every record on the device ([0003](0003-seal-every-record-from-the-first.md)) and makes a new key with every change of the lock ([0006](0006-a-new-vault-key-with-every-change-of-the-lock.md)). Several devices need one key that all of them have. `hestia-vault` has such a key, with a format of its own, and `hestia-client` sends nothing else.

## Decision

- What is synced is sealed with `hestia-vault`, whatever the backend. The device's store keeps Chatsuki's format.
- The synced key is wrapped on each device by a random secret that lies sealed in the device's store.

## Why

- Numbered keys, device codes and recovery exist there. Building them twice means auditing them twice.
- The two keys can live by their own rules: the device's changes with the lock, the synced one when a device is lost.
- **Weighed: `hestia-vault` on the device as well.** One format, but it can't open without a passphrase, and store, lock and backup would be rebuilt.
- **Weighed: our own format everywhere.** Independent, at the price of the first point.

## Consequences

- Two formats to audit and to keep readable.
- A record is opened and sealed again on its way out and in.
- 0006 stays valid for the device's key.
- Once real data is on a server, changing this means sealing everything anew on every device.
