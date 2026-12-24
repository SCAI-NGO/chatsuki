# Chatsuki

A self-hosted client for AI companions and experts. Your personas, chats and notes belong to you, encrypted in your browser.

**Status: 0.1.0, in development.** You can make personas, chat with them on models you connect, and keep notes they can read and write.

## What it does today

- **Personas** with portrait, character, roleplay, memory settings and more, all on one page that saves by itself. "What the model is told" shows the exact text your choices make.
- **Six ready-made personas** to begin with or to take apart.
- **Voice**: personas read their answers aloud, take dictation and talk with you, through a speech service you connect.
- **Chats** on your own models, streamed, with the model's thoughts, and with every earlier version of an answer or a question. With pictures, files and notes given along, code in colours, formulas, bookmarks, and a new chat from any message.
- **TEAL**, the way personas laugh, whisper and tease, shown as emojis and styles.
- **Hands-free**, for the car or the kitchen: a talk without pressing or looking. An orb shows how loud it is, the ribbons around it the spectrum, and a tap anywhere gives the word to the other one.
- **Any model on Ollama, llama.cpp, vLLM or a service with an OpenAI-style address.** Chatsuki finds out what it can do, without a list and without another AI.
- **Memory**: a persona remembers what you told it across its chats, in a text you can read and change. One switch per persona turns it off.
- **Vaults** of Markdown notes in folders, with an editor. Each persona gets none, some or all of them, to read or to write as well.
- **Trigger phrases** on notes: where one comes up in a chat, the note comes along by itself, with any model.
- **A calculator** for models that use tools: a small script, shut in on the device, instead of sums in the head.
- **The web**: personas you choose search it and read pages, through Ollama Cloud or nano-gpt.
- **An expert**: a persona on a small model passes a hard question on to a stronger one you chose. Only the question goes there, not the chat.
- **MCP servers**: connect one, and personas use its tools once you allow it.
- **Search** over personas, notes, settings and commands, with Ctrl+P or ⌘P.
- **Search by meaning**, if you turn it on: a question finds the notes that answer it, in other words or another language, for you and for your personas. The model for it runs in the browser.
- **29 colour schemes**, one for the day and one for the night, and a colour for each persona that stays readable on all of them.
- **Twelve languages**: English, Deutsch, Français, Español, Italiano, Українська, Български, 日本語, Português (Brasil), 한국어, 中文（台灣）, Kiswahili.
- **Several devices**, if the server is connected to a [Hestia](https://github.com/SCAI-NGO/hestia): a QR code lets the next one in, and what is changed on one appears on the others, encrypted all the way. Several people can share one server; each has an account and data of their own.
- **Import** from Chatsundere, Chatsune, ChatGPT and Grok.
- **An app of its own**, if you install it, that opens without a connection.
- **App lock** with a passphrase, a recovery key and passkeys, and **encrypted backups** as one file.
- **Encrypted from the first record.** The server hands out files and gets nothing back. No telemetry, no access log, and no other address than the model servers you connect and the Hestia for your devices.

What it protects against, and what it doesn't yet: [docs/security-architecture.md](docs/security-architecture.md).

## Run it

```sh
docker compose up -d      # compose.yaml; listens on 127.0.0.1:8080
```

Browsers allow encryption only over https or on `localhost`. On a server, put a reverse proxy with a certificate in front. `CHATSUKI_LISTEN` changes the address, `CHATSUKI_TAG` the version.

Until 0.1.0 is released there is no `:latest` image; build it with `docker build -t chatsuki .`.

The image holds the model for search by meaning, about 310 MB, which the browser of whoever turns that on loads from there.

The browser keeps the app's files, so Chatsuki opens without a connection too. It can be installed as an app: Settings, About. On an iPhone or iPad, do that first, as the app there has data of its own. A new version is loaded in the background and starts when you say so, or when all windows were closed. A proxy in front must hand out the files as they are: if it changes one, Chatsuki needs the connection each time.

Your data is in the browser, and clearing the browser's data deletes it. Save a backup from time to time (Settings, Backup).

## Several devices, several people

Chatsuki itself keeps nobody's data. What brings it to other devices is a [Hestia](https://github.com/SCAI-NGO/hestia), a server for sealed data on your own hardware. Start one, and tell Chatsuki its address:

```sh
CHATSUKI_HESTIA=https://hestia.example.org docker compose up -d
```

For a group, Hestia needs `HESTIA_GROUP=on`; its admin invites people by link. Everybody then connects their devices under Settings, Devices. Only made-up data until Hestia has passed its audit.

The address is an origin without a path, over https; over http only on `localhost`. If it changes later, nothing goes to the new address by itself: people disconnect their devices and connect them again.

## Connect a model

Settings, Models, or simply start a chat. The browser asks the model server itself, so the server has to allow web pages from Chatsuki's address:

| Server | How |
|---|---|
| Ollama | `OLLAMA_ORIGINS=https://chatsuki.example.org ollama serve` |
| llama.cpp, vLLM | Allow it by themselves, unless `--cors-origins` or `--allowed-origins` was set to something else |

A service that never allows web pages can be asked through the [Hestia](#several-devices-several-people) instead, chosen for each server where it is connected. The Hestia then reads what passes, keys included; `HESTIA_PROXY=off` there takes the choice away. Or a computer at home asks it, and the Hestia can't read any of it: add a home link in your Hestia account, start [its program](https://github.com/SCAI-NGO/hestia/blob/master/docs/home-link.md) there, and link it under Settings, Devices. Both ways take only https addresses.

**A model server at home without https,** such as an Ollama, works from anywhere through that same program, and needs neither a certificate nor `OLLAMA_ORIGINS`: enter it there as a service (class `llm::ollama`, or `llm::openai` for llama.cpp and vLLM, with the address without `/v1`), let Chatsuki use it, and choose it by its name under Settings, Models. An MCP server (`mcp::http`) appears under Settings, Tools in the same way.

A page that came over https can reach a server without a certificate only on the same device, or, in Chrome and once you allow it, in the home network. A model server with https works everywhere.

### Services

A key is enough for these; what the others in the style of OpenAI need is their address as well.

| Service | What | From the browser |
|---|---|---|
| OpenRouter | Hundreds of models of many providers. By default only providers that keep no prompts | yes |
| nano-gpt | Hundreds of models of many providers | yes |
| TensorX | Open models in the EU | yes |
| Ollama Cloud | Open models | no: through a Hestia, or connect your own Ollama after `ollama signin` |

Whether a browser is let in was measured in December 2026. A model at a service is checked only after a tap, because that costs tokens ([ADR 0024](docs/adr/0024-services-we-know-by-name.md)).

## Connect a voice

Settings, Voice. A key is enough, and a service that is already connected as a model server needs no second one.

| Service | Reads aloud | Listens |
|---|---|---|
| xAI | yes | yes |
| ElevenLabs | yes | yes |
| Mistral | | yes, in the EU |
| nano-gpt | yes | yes |

The browser asks the service itself. It gives a microphone only to a page that came over https, or from `localhost`.

## Develop

Node 26 and pnpm 10.32.1 (`mise install` gets both).

```sh
pnpm install
pnpm dev                                      # http://localhost:5173
pnpm test                                     # unit and component tests of all packages
pnpm build                                    # type check and build
pnpm -C web exec playwright install chromium  # once
pnpm -C web e2e                               # in a real browser, against the last build
BASE_URL=http://localhost:8080 pnpm -C web e2e   # against a running image, with its headers
# with a real Hestia: a checkout of web/vendor/HESTIA_COMMIT after `pnpm install` and `pnpm build`, Bun, and an image started
# with CHATSUKI_HESTIA=http://localhost:8790
HESTIA_DIR=../hestia BASE_URL=http://localhost:8080 pnpm -C web e2e hestia

pnpm -C packages/models live localhost:11434 some-model   # what it finds out about a real model
MODELS_KEY=… pnpm -C packages/models live openrouter.ai some/model   # at a service; costs tokens

pnpm -C packages/embeddings fetch-model       # about 310 MB, once
pnpm -C packages/embeddings smoke             # the embedding engine with the real model
pnpm -C packages/embeddings fetch-model "$PWD/web/public/model"   # for search by meaning in `pnpm dev`; git ignores it
```

| Folder | What |
|---|---|
| `web/` | The app: React, Vite, Tailwind |
| `web/sw` | The service worker that keeps the app's files |
| `packages/crypto` | Vault key and its slots, sealed records, recovery key, the backup's format |
| `packages/embeddings` | Text to vectors in the browser, 8 bits each, and search over them |
| `packages/models` | Speaks with Ollama, llama.cpp, vLLM, OpenRouter, nano-gpt, TensorX, Ollama Cloud and servers like OpenAI's, and finds out what a model can do |
| `packages/tools` | What a model can use outside: services that search the web and read pages, and MCP servers |
| `packages/voice` | TEAL, the language for how a persona speaks, and the services that speak and listen |
| `web/vendor` | Hestia's client library, until it is on npm |
| `deploy/` | The web server's configuration |
| `docs/` | Security architecture, decisions (`adr/`), audits, designs |

## Images and releases

Images are at `ghcr.io/scai-ngo/chatsuki`. `:latest` is the newest release, `:X.Y` the newest of that line, `:prerelease` the newest build to try. Each image names the packages it was built from and how. The app's files are reproducible: a build of the same commit with the same `CHATSUKI_VERSION` and `CHATSUKI_GIT_SHA` gives the same bytes.

Pull requests go to `development/X.Y.Z`, never to `master` ([ADR 0002](docs/adr/0002-branches-and-releases-as-in-kumbu.md)).

## Licence

[AGPL-3.0-or-later](LICENSE). What others contributed: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
