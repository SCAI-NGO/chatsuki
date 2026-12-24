// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Kdf } from "@chatsuki/crypto";
import { argon2id } from "../storage/argon2";
import { type Files, listZip, parseJson, readTarGz, UnreadableFile } from "./archive";
import { readChatsundere, wantedOfChatsundere } from "./chatsundere";
import { readChatsune, wantedOfChatsune } from "./chatsune";
import { openEncrypted } from "./encrypted";
import { type Foreign, readForeign } from "./foreign";
import type { Parcel } from "./parcel";
import { type Row, row, text } from "./value";

/** What a chosen file turned out to be. */
export type Opened =
  | { kind: "parcel"; parcel: Parcel }
  /** Chats of another app; with which persona, and which of them, is to be said. */
  | { kind: "foreign"; foreign: Foreign }
  /** It has a password. Null: that isn't it. */
  | { kind: "locked"; unlock: (password: string) => Promise<Parcel | null> };

const payload = "payload.bin";
const wanted = (name: string) => name === payload || wantedOfChatsundere(name) || wantedOfChatsune(name);

interface Contents {
  files: Files;
  blobs: ReadonlyMap<string, Blob>;
  manifest: Row;
}

async function filesOf(file: Blob): Promise<Contents> {
  // Whatever else is wanted is a picture.
  const { files, blobs } = await readTarGz(file, wanted, (name) => name !== payload && !name.endsWith(".json"));
  const manifest = files.get("manifest.json");
  if (!manifest) throw new UnreadableFile("There is no manifest in it.");
  return { files, blobs, manifest: row(parseJson(manifest)) };
}

function parcelOf({ files, blobs, manifest }: Contents): Parcel {
  const format = text(manifest.format);
  if (["chatsundere/account", "chatsundere/persona", "chatsundere/knowledge"].includes(format)) return readChatsundere(files, blobs, manifest);
  if (["chatsune/persona", "chatsune/knowledge"].includes(format)) return readChatsune(files, blobs, manifest);
  throw new UnreadableFile("Nobody we know wrote this.");
}

/** Large exports come in several files with the same kind of list in each. */
function together(found: readonly Foreign[]): Foreign {
  const [first] = found;
  if (!first) throw new UnreadableFile("There are no chats in it.");
  const same = found.filter((f) => f.from === first.from);
  const chats = new Map(same.flatMap((f) => f.chats).map((c) => [c.id, c]));
  return { from: first.from, chats: [...chats.values()].sort((a, b) => b.usedAt - a.usedAt), broken: same.reduce((n, f) => n + f.broken, 0) };
}

/** Files of ChatGPT begin with their id, in whatever folder and with whatever ending: "file-Abc-boat.png", "file_00ab.dat". */
const idOfFile = (name: string) => /(?:^|\/)(file[-_][0-9A-Za-z]+)[^/]*$/.exec(name)?.[1];

async function fromZip(file: Blob): Promise<Foreign> {
  const all = await listZip(file);
  const pictures = new Map(all.flatMap(({ name, read }) => (idOfFile(name) ? [[idOfFile(name)!, async () => new Blob([await read()])] as const] : [])));
  const pictureOf = (pointer: string) => pictures.get(idOfFile(pointer.replace(/#.*$/, "")) ?? "");
  // Where the names they have today don't fit any more, every JSON file is looked into.
  for (const names of [/(^|\/)(conversations(-\d+)?|prod-grok-backend)\.json$/i, /\.json$/i]) {
    const found: Foreign[] = [];
    for (const { name, read } of all) {
      const foreign = names.test(name) ? readForeign(parseJson(await read()), pictureOf) : null;
      if (foreign) found.push(foreign);
    }
    if (found.length > 0) return together(found);
  }
  throw new UnreadableFile("There are no chats in it.");
}

/** Finds out from what is in it, not from its name, what a file is, and reads it. Nothing is kept yet. */
export async function openExport(file: Blob, kdf: Kdf = argon2id): Promise<Opened> {
  const start = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (start[0] === 0x50 && start[1] === 0x4b) return { kind: "foreign", foreign: await fromZip(file) };
  if (start[0] !== 0x1f || start[1] !== 0x8b) {
    const foreign = readForeign(parseJson(new Uint8Array(await file.arrayBuffer())));
    return { kind: "foreign", foreign: together(foreign ? [foreign] : []) };
  }
  const contents = await filesOf(file);
  const { files, manifest } = contents;
  if (manifest.format !== "chatsundere/encrypted") return { kind: "parcel", parcel: parcelOf(contents) };
  return {
    kind: "locked",
    async unlock(password) {
      const inner = await openEncrypted(manifest, files.get(payload), password, kdf);
      return inner && parcelOf(await filesOf(new Blob([inner])));
    },
  };
}
