# Third-party notices

Chatsuki is licensed under AGPL-3.0-or-later. It contains or builds on the work of others:

- **Libraries and fonts in the app.** Every build lists them with their licence texts in `third-party-licences.md`, next to the app's files. The fonts (Hanken Grotesk, Source Serif 4, Caveat, Zen Kaku Gothic New) are under the SIL Open Font License 1.1, unchanged.
- **Argon2id** for the passphrase: hash-wasm (MIT) and @noble/hashes (MIT). They run in a worker, which the build's list leaves out, so their licence texts are below.
- **Colour schemes.** Published palettes, with text colours adjusted for contrast: Catppuccin, Dracula, Everforest, Gruvbox, Nord, One, Rosé Pine, Solarized and Tokyo Night. They are used by their colour values; no code was taken.
- **Embedding model.** `packages/embeddings` downloads snowflake-arctic-embed-m-v2.0 (Snowflake Inc., Apache-2.0) in 8-bit ONNX form. It isn't part of this repository or the image.
- **ONNX Runtime Web** (Microsoft, MIT) and **Transformers.js** (Hugging Face, Apache-2.0) run the model. They aren't in the app yet.
- **Chatsundere** and **Kumbu²**, by the same maintainer: the cryptographic building blocks, the persona's texts and the embedding engine come from the first, the theming, the languages' mechanism and the release process from the second.
- **The portraits of the ready-made personas** (`web/src/personas/starters/`) were made for this project with an image generator (GPT Image, through ElevenLabs). They show nobody real.
- **The image** is built on nginx (BSD-2-Clause) in the `nginxinc/nginx-unprivileged` image (Apache-2.0), on Alpine Linux.

## hash-wasm

```text
MIT License

Copyright (c) 2020 Dani Biró

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## @noble/hashes

```text
The MIT License (MIT)

Copyright (c) 2022 Paul Miller (https://paulmillr.com)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the “Software”), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```
