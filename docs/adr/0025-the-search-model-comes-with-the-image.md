# 0025. The model for search by meaning comes with the image, and its vectors sync

- **Date:** 2026-12-24
- **Status:** Accepted
- **Decided by:** Chris (search by meaning on the device, at 8 bits), Claude (the rest)
- **Spec:** [Vaults and notes](../superpowers/specs/2026-12-23-vaults-and-notes-design.md) §3b

## Context

Finding notes by what they mean needs a model that turns text into vectors, about 310 MB. Fetched from where it is published, it would tell a third party who uses Chatsuki. A model server of the user's could do it as well, but then the vectors depend on which one is connected, and all notes would go there. The vectors take a phone a while to make, and say a good deal about the text they come from.

## Decision

- The model is part of the image and is served from the app's own address, under `/model/`. The build fetches it, pinned by commit and SHA-256.
- Each device turns it on by itself, after reading its size. Off is the default.
- A note's vectors are one sealed record under the note's id, in a collection of its own (`meanings`), which syncs after everything else and is deleted with the note.

## Why

- The rule that no other address is asked holds without an exception, and what is served is what was checked.
- A phone on mobile data shouldn't load 310 MB unasked, and one with little memory may not manage. If the page ends three times while the model starts, the search turns itself off and says so.
- One device reads the notes, and the others needn't. One record per note keeps the number of its passages inside the seal.

## Consequences

- The image is about 310 MB larger. It is a layer of its own that changes only with the model, so an update doesn't load it again.
- Vectors name the model and the way the text was cut. Another model means reading all notes again.
- What Hestia and a copy of the disk can see grows by one record per note, whose size says roughly how long the note is.
- Its worker may compile WebAssembly and start threads. It reaches the app's own address only.
- Where the browser can't keep a file of that size, as in a private window or on a full disk, the model is loaded again each time it starts.
