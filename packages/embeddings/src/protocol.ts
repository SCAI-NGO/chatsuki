// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Kind } from "./model.ts";

/** What the page and the worker say to each other. */
export type Request = { id: number; type: "start"; modelPath: string } | { id: number; type: "embed"; texts: string[]; kind: Kind };
export type Answer =
  | { id: number; type: "started"; threads: number }
  | { id: number; type: "vectors"; vectors: Float32Array<ArrayBuffer>[] }
  | { id: number; type: "failed"; message: string }
  /** While the model loads: a file's share so far, 0 to 1. */
  | { id: number; type: "loading"; file: string; share: number };
