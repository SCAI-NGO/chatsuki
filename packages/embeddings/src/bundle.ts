// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Chunk, chunkMarkdown } from "./chunker.ts";
import { dimensions, type Kind, modelId } from "./model.ts";
import { packVectors, similarities, vectorFormat } from "./vectors.ts";

/** Turns texts into vectors: the engine, or a test's stand-in. */
export interface Embedder {
  embed(texts: string[], kind: Kind): Promise<Float32Array[]>;
}

/**
 * A document's index: its pieces and their vectors in one record, not a record per piece, so that how many pieces a
 * document has stays inside when the record is sealed. It names what made it; anything else can't be compared with it.
 */
export interface Bundle {
  model: string;
  format: string;
  dimensions: number;
  /** SHA-256 of the text, in hex: whether the index is still that of the document. */
  textHash: string;
  chunks: Chunk[];
  vectors: Uint8Array<ArrayBuffer>;
}

export async function hashText(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Enough for the worker to be busy, few enough that a question asked meanwhile doesn't wait long.
const batch = 8;

export async function indexDocument(embedder: Embedder, text: string): Promise<Bundle> {
  const chunks = chunkMarkdown(text);
  const vectors: Float32Array[] = [];
  for (let i = 0; i < chunks.length; i += batch) {
    // The headings say what a piece is about, which its text alone often doesn't.
    const inputs = chunks.slice(i, i + batch).map((c) => [...c.headingPath, c.text].join("\n"));
    vectors.push(...(await embedder.embed(inputs, "document")));
  }
  return { model: modelId, format: vectorFormat, dimensions, textHash: await hashText(text), chunks, vectors: packVectors(vectors) };
}

const readable = (b: Bundle) => b.model === modelId && b.format === vectorFormat && b.dimensions === dimensions;

/** Whether the index can be used for this text; if not, index the document again. */
export const isCurrent = (bundle: Bundle, textHash: string): boolean => readable(bundle) && bundle.textHash === textHash;

export interface Hit {
  document: string;
  chunk: Chunk;
  /** The cosine, up to 1. */
  score: number;
}

/** The pieces nearest to a question, best first. An index of another model or format is passed over. */
export async function search(embedder: Embedder, question: string, documents: Iterable<readonly [id: string, bundle: Bundle]>, limit: number): Promise<Hit[]> {
  const [query] = await embedder.embed([question], "query");
  if (!query) throw new Error("The question has no vector.");
  const hits: Hit[] = [];
  for (const [document, bundle] of documents) {
    if (!readable(bundle) || bundle.chunks.length === 0) continue;
    similarities(query, bundle.vectors).forEach((score, i) => hits.push({ document, chunk: bundle.chunks[i]!, score }));
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
