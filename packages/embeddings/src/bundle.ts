// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Chunk, chunkMarkdown } from "./chunker.ts";
import { dimensions, type Kind, modelId } from "./model.ts";
import { packVectors, similarities, vectorFormat } from "./vectors.ts";

/** Turns texts into vectors: the engine, or a test's stand-in. */
export interface Embedder {
  embed(texts: string[], kind: Kind): Promise<Float32Array[]>;
}

/** How a document is cut into pieces and what of each is embedded, and how the vectors are written down. */
export const bundleFormat = `${vectorFormat}/pieces-v1`;

/**
 * A document's index: the vectors of its pieces in one record, not a record per piece, so that how many pieces a
 * document has stays inside when the record is sealed. The pieces themselves aren't in it, as the text gives them again.
 * It names what made it; anything else can't be compared with it.
 */
export interface Bundle {
  model: string;
  format: string;
  dimensions: number;
  /** SHA-256 of title and text, in hex: whether the index is still that of the document. */
  textHash: string;
  /** One after the other, in the order of the pieces. */
  vectors: Uint8Array<ArrayBuffer>;
}

export interface Document {
  title: string;
  text: string;
}

export async function hashOf({ title, text }: Document): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([title, text])));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** `goesOn` is asked before each piece; if it says no there is no index, and nothing was lost but time. */
export async function indexDocument(embedder: Embedder, document: Document, goesOn: () => boolean = () => true): Promise<Bundle | undefined> {
  const vectors: Float32Array[] = [];
  // One at a time: a question asked meanwhile doesn't wait long, and what comes out doesn't depend on the neighbours,
  // as it would with 8-bit weights, whose range is taken from everything computed at once.
  for (const c of chunkMarkdown(document.text)) {
    if (!goesOn()) return undefined;
    // The title and the headings say what a piece is about, which its text alone often doesn't.
    vectors.push(...(await embedder.embed([[document.title, ...c.headingPath, c.text].join("\n")], "document")));
  }
  return { model: modelId, format: bundleFormat, dimensions, textHash: await hashOf(document), vectors: packVectors(vectors) };
}

const readable = (b: Bundle) => b.model === modelId && b.format === bundleFormat && b.dimensions === dimensions && b.vectors.length % dimensions === 0;

/** Whether the index can be used for this text; if not, index the document again. */
export const isCurrent = (bundle: Bundle, textHash: string): boolean => readable(bundle) && bundle.textHash === textHash;

export interface Hit<D extends Document> {
  document: D;
  chunk: Chunk;
  /** The cosine, up to 1. */
  score: number;
}

/** The nearest piece of each document that is near enough, best first. An index of another model or format is passed over. */
export async function search<D extends Document>(embedder: Embedder, question: string, documents: Iterable<readonly [D, Bundle]>, limit: number, least = 0): Promise<Hit<D>[]> {
  const [query] = await embedder.embed([question], "query");
  if (!query) throw new Error("The question has no vector.");
  const near: { document: D; at: number; score: number }[] = [];
  for (const [document, bundle] of documents) {
    if (!readable(bundle)) continue;
    let [at, score] = [-1, least];
    similarities(query, bundle.vectors).forEach((s, i) => s > score && ([at, score] = [i, s]));
    if (at >= 0) near.push({ document, at, score });
  }
  // The text may have changed since, and then have fewer pieces.
  return near.sort((a, b) => b.score - a.score).slice(0, limit).flatMap(({ document, at, score }) => {
    const chunk = chunkMarkdown(document.text)[at];
    return chunk ? [{ document, chunk, score }] : [];
  });
}
