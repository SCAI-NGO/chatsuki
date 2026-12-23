# 0009. Accounts live in Hestia, and never open anything

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** Chris
- **Spec:** [Closed groups](../superpowers/specs/2026-12-23-closed-groups-design.md)

## Context

Closed groups will share one instance. Chatsuki has no server of its own ([0001](0001-the-first-version-has-no-backend.md)), and Chatsundere's administration and invitations were to be the model.

## Decision

- Accounts, invitations and administration are part of Hestia. Chatsuki gets no server for them.
- An account decides who may fetch and store sealed data. The vault key never comes from it, nor from its password.

## Why

- Hestia has the sign-in, the roles' tables, sessions and sealed storage, and plans groups anyway. A server of Chatsuki's own would mean building and auditing all of it twice.
- Chatsundere wrapped its master key with a key from the sign-in: whoever breaks the password has the data. With the two apart, an admin can even replace a forgotten password and still read nothing.

## Consequences

- Groups come when Chatsuki talks to Hestia. The other backends serve one person each.
- People keep two secrets, the server's password and the app's passphrase.
- Whoever runs a group's server hands out the app and could run a relay: see the spec, §7.
