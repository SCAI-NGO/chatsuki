// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { type Embedder, hashOf, indexDocument, isCurrent, search } from "../src/bundle.ts";
import { dimensions, type Kind } from "../src/model.ts";

/** Counts letters: texts with the same letters are near each other. */
class Letters implements Embedder {
  asked: [string[], Kind][] = [];
  async embed(texts: string[], kind: Kind) {
    this.asked.push([texts, kind]);
    return texts.map((t) => {
      const v = new Float32Array(dimensions);
      for (const c of t.toLowerCase()) if (c >= "a" && c <= "z") v[c.charCodeAt(0) - 97]! += 1;
      return v;
    });
  }
}

const index = async (embedder: Embedder, text: string, title = "T") => (await indexDocument(embedder, { title, text }))!;

describe("a document's bundle", () => {
  it("names what made it and holds one vector per piece", async () => {
    const embedder = new Letters();
    const bundle = await index(embedder, "# Cats\n\nThey purr.\n\n# Dogs\n\nThey bark.");
    expect(bundle).toMatchObject({ model: "Snowflake/snowflake-arctic-embed-m-v2.0", format: "int8-v1/pieces-v1", dimensions: 768 });
    expect(bundle.vectors.length).toBe(2 * 768);
    expect(embedder.asked).toEqual([[["T\nCats\nThey purr."], "document"], [["T\nDogs\nThey bark."], "document"]]);
  });

  it("isn't made when it is stopped on the way", async () => {
    const embedder = new Letters();
    expect(await indexDocument(embedder, { title: "T", text: "# A\n\na\n\n# B\n\nb" }, () => embedder.asked.length < 1)).toBeUndefined();
    expect(embedder.asked).toHaveLength(1);
  });

  it("is current only for its title and text, its model and its format", async () => {
    const bundle = await index(new Letters(), "Tea");
    expect(isCurrent(bundle, await hashOf({ title: "T", text: "Tea" }))).toBe(true);
    expect(isCurrent(bundle, await hashOf({ title: "T", text: "Coffee" }))).toBe(false);
    expect(isCurrent(bundle, await hashOf({ title: "U", text: "Tea" }))).toBe(false);
    expect(isCurrent({ ...bundle, format: "int4" }, bundle.textHash)).toBe(false);
    expect(isCurrent({ ...bundle, model: "another" }, bundle.textHash)).toBe(false);
  });
});

describe("search", () => {
  it("gives each document's nearest piece, best first and only near ones, and asks as a question", async () => {
    const embedder = new Letters();
    const made = async (title: string, text: string) => [{ title, text }, await index(embedder, text, "")] as const;
    const old = await made("old", "cat");
    const shorter = await made("shorter", "# A\n\nx\n\n# B\n\ncat");
    const documents = [await made("pets", "# Dog\n\ndog dog\n\n# Cat\n\ncat cat"), await made("tack", "tack"), await made("empty", ""), await made("far", "zzz"), [old[0], { ...old[1], format: "int4" }], [{ ...shorter[0], text: "# A\n\nx" }, shorter[1]]] as const;
    embedder.asked = [];
    const hits = await search(embedder, "cat", documents, 5, 0.5);
    expect(hits.map((h) => h.document.title)).toEqual(["pets", "tack"]);
    expect(hits[0]).toMatchObject({ chunk: { headingPath: ["Cat"] } });
    expect(hits[0]!.score).toBeCloseTo(1, 2);
    expect(await search(embedder, "cat", documents, 1, 0.5)).toHaveLength(1);
    embedder.asked = embedder.asked.slice(0, 1);
    expect(embedder.asked).toEqual([[["cat"], "query"]]);
  });
});
