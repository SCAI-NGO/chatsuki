# 0032: A picture fits into one sealed record

- **Date:** 2026-12-24
- **Status:** Accepted
- **Decided by:** Claude (Chris asked for pictures in chats)
- **Spec:** [Pictures in chats](../superpowers/specs/2026-12-24-pictures-in-chats-design.md) §2

## Context

Photos have several megabytes. A record that syncs may have about one. Hestia can also keep files beside records, other places to sync to may not.

## Decision

A picture is drawn anew in the browser until it fits into one sealed record: at most 1568 pixels on its longest side, JPEG, at most 700,000 bytes. The original isn't kept. It syncs, is backed up and is deleted like every other record.

## Why

- One way for everything: no second kind of storage, no second kind of encryption, and it works with any place to sync to.
- Drawn anew, it carries neither the camera's data nor the place.
- Models shrink larger pictures themselves, so little is lost for them.

## Consequences

- Chatsuki is no place to keep photos in full size. The app says so where a picture is chosen.
- Records can be large now. So a device tells from a picture's id which chat it belongs to, and doesn't open all of them to find out.
- Full-size files, should they ever be needed, are a decision of their own.
