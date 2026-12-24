// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Tool } from "@chatsuki/models";
import type { Step } from "../chats/step";

/** What a tool did. */
export type Done = Pick<Step, "result" | "ok" | "note" | "by"> & { /** Where it is kept other than it was asked, so that it can be taken back. */ input?: Record<string, string> };

export interface Using {
  /** Letters a result may have. */
  room: number;
  signal: AbortSignal;
  /** The input as the model gave it: `input` has everything as text. */
  args: Record<string, unknown>;
  /** What was done for this answer before. */
  steps: readonly Step[];
}

/** Tools that belong together. A chat is written with several of them (state/chats.ts). */
export interface Toolbox {
  /** What the model is told about them beyond each one's description. */
  about: string;
  tools: readonly Tool[];
  /** Somebody opened it for this chat: a model nobody has looked at is looked at first, and thinks if it needs that for tools. */
  wanted: boolean;
  use(tool: string, input: Record<string, string>, using: Using): Promise<Done>;
}

/** What a persona or a chat may use besides its vaults: "web", or a server's id. */
export const isTools = (v: unknown): v is string[] => Array.isArray(v) && v.every((t) => typeof t === "string");
export const withTool = (tools: readonly string[], tool: string, on: boolean): string[] => [...tools.filter((t) => t !== tool), ...(on ? [tool] : [])];

export const no = (result: string): Done => ({ result, ok: false, note: null });

/** Uses the tool, whichever box it is in. */
export async function useFrom(boxes: readonly Toolbox[], tool: string, input: Record<string, string>, using: Using): Promise<Done> {
  const box = boxes.find((b) => b.tools.some((t) => t.name === tool));
  return box ? box.use(tool, input, using) : no(`There is no tool "${tool}".`);
}
