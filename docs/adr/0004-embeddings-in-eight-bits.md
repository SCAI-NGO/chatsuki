# 0004. Embeddings in eight bits, for the model and the vectors

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** Chris (8 bits), Claude (WebAssembly only)
- **Spec:** [Foundation](../superpowers/specs/2026-12-23-foundation-design.md) §7

## Context

Chatsundere stored vectors in 4-bit blocks and ran the model from 4-bit weights on the GPU. In use this gained nothing but size and cost precision in finding.

## Decision

Vectors are stored with 8 bits per dimension, 768 bytes each. The model (snowflake-arctic-embed-m-v2.0) runs from its 8-bit weights, on WebAssembly.

## Why

- Recall@10 against unquantised vectors on the test corpus is 99.5 %. Chatsundere's record names 97.3 % for 4 bits.
- One set of weights everywhere: a query and a document embedded on different devices stay comparable.
- The GPU path existed only for the 4-bit weights. With 16-bit ones it can return if indexing proves too slow.

## Consequences

- Twice the space per vector: about 77 MB for 100,000 passages.
- The model is a download of about 310 MB, from the app's own server. The image will have to carry it, or fetch it once, when the app starts to use it.
- The ONNX runtime's files are bundled. By default the library fetches them from a public CDN.
