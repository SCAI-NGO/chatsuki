// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { type Embedder, hashText, indexDocument, isCurrent, search } from "../src/bundle.ts";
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

describe("a document's bundle", () => {
  it("names what made it and holds one vector per piece", async () => {
    const embedder = new Letters();
    const bundle = await indexDocument(embedder, "# Cats\n\nThey purr.\n\n# Dogs\n\nThey bark.");
    expect(bundle).toMatchObject({ model: "Snowflake/snowflake-arctic-embed-m-v2.0", format: "int8-v1", dimensions: 768 });
    expect(bundle.chunks.map((c) => c.headingPath)).toEqual([["Cats"], ["Dogs"]]);
    expect(bundle.vectors.length).toBe(2 * 768);
    expect(embedder.asked).toEqual([[["Cats\nThey purr.", "Dogs\nThey bark."], "document"]]);
  });

  it("embeds a long document in several rounds", async () => {
    const embedder = new Letters();
    const bundle = await indexDocument(embedder, Array.from({ length: 20 }, (_, i) => `# H${i}\n\nText`).join("\n\n"));
    expect(bundle.chunks.length).toBe(20);
    expect(embedder.asked.map(([t]) => t.length)).toEqual([8, 8, 4]);
  });

  it("is current only for its text, its model and its format", async () => {
    const bundle = await indexDocument(new Letters(), "Tea");
    expect(isCurrent(bundle, await hashText("Tea"))).toBe(true);
    expect(isCurrent(bundle, await hashText("Coffee"))).toBe(false);
    expect(isCurrent({ ...bundle, format: "int4" }, bundle.textHash)).toBe(false);
    expect(isCurrent({ ...bundle, model: "another" }, bundle.textHash)).toBe(false);
  });
});

describe("search", () => {
  it("gives the nearest pieces of all documents, best first, and asks as a question", async () => {
    const embedder = new Letters();
    const documents = [
      ["pets", await indexDocument(embedder, "# Cat\n\ncat cat\n\n# Dog\n\ndog dog")],
      ["empty", await indexDocument(embedder, "")],
      ["old", { ...(await indexDocument(embedder, "cat")), format: "int4" }],
    ] as const;
    embedder.asked = [];
    const hits = await search(embedder, "cat", documents, 1);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ document: "pets", chunk: { headingPath: ["Cat"] } });
    expect(hits[0]!.score).toBeCloseTo(1, 2);
    expect(embedder.asked).toEqual([[["cat"], "query"]]);
  });
});
