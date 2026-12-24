// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Bundle } from "@chatsuki/embeddings";
import { recordType } from "../storage/records";

/** What a note means, as vectors, under the note's id. It is made from the note and says a good deal about it, so it is sealed as well. */
export interface Meaning extends Bundle {
  id: string;
}

const text = (v: unknown) => typeof v === "string";
export const meaningType = recordType<Meaning>(
  "meanings",
  { model: ["", text], format: ["", text], dimensions: [0, (v) => typeof v === "number"], textHash: ["", text], vectors: [new Uint8Array(), (v) => v instanceof Uint8Array] },
  {
    partOf: ({ id }) => ({ collection: "notes", id }),
    deletionWins: true,
    // One device's or the other's, never a mixture: the vectors belong to their text.
    settle: (_, { model, format, dimensions, textHash, vectors }) => ({ model, format, dimensions, textHash, vectors }),
  },
);
