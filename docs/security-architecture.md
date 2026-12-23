# Security architecture

What Chatsuki protects, how, and what it doesn't. It describes version 0.1.0; every release brings it up to date.

## 1. Principles

- **Whoever runs a server for Chatsuki learns nothing from it.** Encryption happens in the browser, before anything is stored, and later before anything is sent.
- **No other address.** Fonts, code and, later, the embedding model come from the server the app came from. An end-to-end test fails on any other request.
- **A promise is made when it is kept.** What is missing stands in §5 and in the app itself (Settings, Privacy).

## 2. Threats

| Who | Can they read a person's data? |
|---|---|
| Whoever runs the web server, or takes it over **and only looks** | No. The server hands out files and receives nothing. |
| Whoever takes over the web server **and changes the app** | Yes, at the next visit. The app that encrypts is the app the server sends. See §5, client integrity. |
| Somebody with a copy of the browser's database, without the browser's key store | They see what §4 lists, no content. |
| Somebody who can use the browser profile, or malware on the device | **Yes.** There is no app lock yet, and the device's key opens the vault without a question. |
| Another website | No. The browser separates origins; the headers forbid framing and shared processes. |
| A script brought in through a text (cross-site scripting) | React writes text as text. The content security policy forbids foreign and inline scripts, and Trusted Types refuse strings where code is expected. |

## 3. Encryption

`packages/crypto` holds all of it and uses only the browser's Web Crypto.

- **The vault key** is 32 random bytes, made at the first start. It is never derived from a password or a login.
- **Slots** wrap the vault key, each another way. 0.1.0 has one, `device`: an AES-256-GCM key that the browser keeps as an object no script can read the bytes of. The `recovery` slot (32 random bytes, written as groups with a check) exists in the package and isn't offered yet. A new way in is a new slot; no record changes for it.
- **Records** are sealed with AES-256-GCM under a key derived (HKDF-SHA-256) for their collection. Vault, collection, id, revision and format are authenticated with them, so a record can't be moved or relabelled. A random nonce of 96 bits per sealing stays safe far beyond the number of writes one vault sees.
- **Ids** are an HMAC of the record's own id under a key of their own.
- **Padding** hides the exact length.
- The sealed format is frozen by a fixture (`packages/crypto/test/record-v1.json`): a change that can't open today's records fails the tests.

Portraits are drawn anew in the browser before they are kept, which drops the camera's data and the place.

## 4. What stays readable

| Where | What |
|---|---|
| The browser's database | The names of the collections (`personas`, `portraits`, `settings`), how many records each has, their revisions and their padded sizes |
| The browser's local storage | Colours, language, text size, reading font, and whether private things are hidden |
| The web server | The addresses the app's files are fetched by, while it answers. The image keeps no access log; a reverse proxy in front may. |

An app address holds a persona's random id. The app is one page, so it reaches the server only when somebody loads that address, and says nothing by itself.

## 5. On the way to C2Zero

C2Zero means that the operator can't read anything and can't change that unnoticed. **No label is claimed before an audit.** Where 0.1.0 stands:

| Requirement | State |
|---|---|
| Encryption at the client, no plaintext at the operator | Done: there is nothing at the operator |
| Encryption at rest, keys wrapped, keys per purpose | Done |
| Free software under a strong copyleft licence | Done: AGPL-3.0-or-later |
| No logging, no telemetry | Done |
| Pinned dependencies, actions and base images | Done |
| Reproducible build | Done for the app's files; CI builds twice and compares |
| Bill of materials and provenance per release | Done in the image build |
| Signed releases | Ready; signing starts when the repository is public, as each signature enters a public log |
| Disclosure policy, `security.txt` | Done |
| Deletion by destroying keys | Deleting a persona deletes its records. Destroying the vault key as one step comes with the app lock |
| App lock, recovery key, several devices, key rotation | Missing. The slots are made for the first three; rotation needs a design |
| Sign-in without showing the server a password (OPAQUE) | Missing; there is no sign-in yet |
| A client the operator can't swap unnoticed | Missing. Reproducible builds make a swap provable, not visible |
| Audit per release | Missing; due before the first release that anybody relies on |

## 6. Rules for changes

- Plaintext reaches the disk only through `openStorage`. A new kind of record is a new collection, never a field beside the sealed ones.
- A new request to another address, a looser policy header or a new thing in §4 is a decision with a record in `docs/adr/`.
- A change of the sealed format gets a new format number, and the old one keeps opening.
