# Architecture decision records

Decisions that shape the architecture, the security model, the data format or a lasting behaviour. A changed decision is a new record that supersedes the old one. Start from [template.md](template.md).

| No. | Decision |
|---|---|
| [0001](0001-the-first-version-has-no-backend.md) | The first version has no backend |
| [0002](0002-branches-and-releases-as-in-kumbu.md) | Branches and releases as in Kumbu² |
| [0003](0003-seal-every-record-from-the-first.md) | Seal every record from the first one on |
| [0004](0004-embeddings-in-eight-bits.md) | Embeddings in eight bits, for the model and the vectors |
| [0005](0005-the-adults-only-rule-has-no-switch.md) | The adults-only rule has no switch |
| [0006](0006-a-new-vault-key-with-every-change-of-the-lock.md) | Make a new vault key with every change of the lock |
| [0007](0007-argon2id-in-a-worker-of-its-own.md) | Derive the passphrase's key with Argon2id, in a worker of its own |
| [0008](0008-a-backup-is-the-sealed-records-as-they-are.md) | A backup is the sealed records as they are |
| [0009](0009-accounts-live-in-hestia.md) | Accounts live in Hestia, and never open anything |
| [0010](0010-notes-are-chatsukis-own-sealed-records.md) | Notes are Chatsuki's own sealed records, read with Eidolon |
| [0011](0011-hestias-format-for-what-leaves-the-device.md) | Hestia's format for what leaves the device, our own for what stays |
| [0012](0012-measure-what-a-model-can-do.md) | Measure what a model can do, on the server it runs on |
| [0013](0013-the-browser-asks-the-model-server-itself.md) | The browser asks the model server itself |
| [0014](0014-no-moderation-of-chats.md) | The adults-only rule is enough in chats: no moderation layer |
| [0015](0015-teal-in-every-chat.md) | TEAL in every chat, stored as the model wrote it |
| [0016](0016-speech-is-found-on-the-device.md) | Speech is found on the device, and heard and spoken by services the user connects |
| [0017](0017-every-call-names-its-way.md) | Every call names its way, and never takes another |
| [0018](0018-words-while-somebody-speaks.md) | Words while somebody speaks come over a connection of their own |
| [0019](0019-the-words-decide-when-a-turn-ends.md) | The words decide when a turn ends, and a turn can be taken back |
| [0020](0020-triggered-notes-stand-in-the-message.md) | Notes that a phrase brings in stand in the message |
| [0021](0021-deleting-is-a-change-until-30-days-are-over.md) | Deleting is a change like any other until 30 days are over |
| [0022](0022-previews-run-in-a-sandboxed-page-of-their-own.md) | Previews run in a sandboxed page of their own |
| [0023](0023-scripts-a-model-writes-run-shut-in.md) | Scripts a model writes run shut in, or not at all |
| [0024](0024-services-we-know-by-name.md) | Services we know by name, and what is believed of them |
| [0025](0025-the-search-model-comes-with-the-image.md) | The model for search by meaning comes with the image, and its vectors sync |
| [0026](0026-an-import-only-adds.md) | An import only adds, and gives the same thing the same id each time |
| [0027](0027-pages-a-model-opens-stand-in-the-chat.md) | A model opens only pages whose address stands in the chat |
| [0028](0028-an-mcp-tool-asks-first.md) | An MCP server's tools ask first, and change only when looked for |
| [0029](0029-signing-in-to-an-mcp-server.md) | Signing in to an MCP server happens in another tab, and one device at a time renews it |
| [0030](0030-the-link-home-is-encrypted-in-a-worker.md) | The link home is encrypted in a worker of its own |
| [0031](0031-an-expert-gets-only-the-question.md) | An expert gets the question and nothing else |
| [0032](0032-a-picture-fits-into-one-sealed-record.md) | A picture fits into one sealed record |
| [0035](0035-services-at-home-are-ways-of-their-own.md) | A service at home is a way of its own, without an address |
| [0036](0036-a-passkey-is-one-more-slot.md) | A passkey is one more slot, and every change of the lock asks for it again |
| [0037](0037-the-app-keeps-its-files-and-a-new-version-waits.md) | The app keeps its files, and a new version waits to be loaded |
| [0038](0038-memory-made-by-itself-is-notes-in-the-hidden-vault.md) | Memory made by itself is notes in the persona's hidden vault |
| [0039](0039-nano-gpt-and-what-a-busy-server-says.md) | nano-gpt is a service we know, and a busy server says nothing about a model |
