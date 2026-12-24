// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { tarGz, zip } from "../test/archives";
import { parseJson, readTarGz, listZip, UnreadableFile } from "./archive";

const all = () => true;
const unzip = async (file: Blob, wanted: (name: string) => boolean = all) => {
  const found: Record<string, unknown> = {};
  for (const { name, read } of await listZip(file)) if (wanted(name)) found[name] = parseJson(await read());
  return found;
};

describe("a gzipped tar", () => {
  it("gives the wanted files and passes the others", async () => {
    const { files } = await readTarGz(tarGz({ "a.json": [1], "film.mp4": new Uint8Array(5000), "b.json": { b: "ü" } }), (n) => n.endsWith(".json"));
    expect([...files].map(([name, bytes]) => [name, parseJson(bytes)])).toEqual([["a.json", [1]], ["b.json", { b: "ü" }]]);
  });

  it("isn't read by halves", async () => {
    const whole = tarGz({ "a.json": "x".repeat(3000), "b.json": Array.from({ length: 900 }, (_, i) => i * 7919) });
    for (const share of [0.3, 0.7, 0.95]) await expect(readTarGz(whole.slice(0, whole.size * share), all)).rejects.toThrow(UnreadableFile);
  });

  it("isn't something else", async () => {
    await expect(readTarGz(new Blob(["Dear diary"]), all)).rejects.toThrow(UnreadableFile);
  });
});

describe("a zip", () => {
  it.each([{ large: false }, { large: true }, { store: true }])("gives the wanted files %j", async (how) => {
    const file = zip({ "chat.html": "<p>", "conversations.json": [{ a: "ü" }], "more/conversations.json": [2] }, how);
    expect(await unzip(file, (n) => n.endsWith("conversations.json"))).toEqual({ "conversations.json": [{ a: "ü" }], "more/conversations.json": [2] });
  });

  it("isn't read by halves", async () => {
    const file = zip({ "conversations.json": [1, 2, 3] });
    await expect(unzip(file.slice(0, file.size - 10))).rejects.toThrow(UnreadableFile);
  });
});
