# Third-party notices

Chatsuki is licensed under AGPL-3.0-or-later. It contains or builds on the work of others:

- **Libraries and fonts in the app.** Every build lists them with their licence texts in `third-party-licences.md`, next to the app's files. The fonts (Hanken Grotesk, Source Serif 4, Caveat, Zen Kaku Gothic New) are under the SIL Open Font License 1.1, unchanged.
- **Colour schemes.** Published palettes, with text colours adjusted for contrast: Catppuccin, Dracula, Everforest, Gruvbox, Nord, One, Rosé Pine, Solarized and Tokyo Night. They are used by their colour values; no code was taken.
- **Embedding model.** `packages/embeddings` downloads snowflake-arctic-embed-m-v2.0 (Snowflake Inc., Apache-2.0) in 8-bit ONNX form. It isn't part of this repository or the image.
- **ONNX Runtime Web** (Microsoft, MIT) and **Transformers.js** (Hugging Face, Apache-2.0) run the model. They aren't in the app yet.
- **Chatsundere** and **Kumbu²**, by the same maintainer: the cryptographic building blocks, the persona's texts and the embedding engine come from the first, the theming, the languages' mechanism and the release process from the second.
- **The image** is built on nginx (BSD-2-Clause) in the `nginxinc/nginx-unprivileged` image (Apache-2.0), on Alpine Linux.
