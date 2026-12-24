// SPDX-License-Identifier: AGPL-3.0-or-later
import { recordType } from "../storage/records";
import { type Message, plainText, titleFrom } from "./chat";

/** A message somebody wants to find again. A record of its own under the message's id, as messages never change. */
export interface Bookmark {
  id: string;
  chat: string;
  /** What the user called it; empty: by its first words. */
  name: string;
  createdAt: number;
}

export const bookmarkType = recordType<Bookmark>("bookmarks", {
  chat: ["", (v) => typeof v === "string"],
  name: ["", (v) => typeof v === "string"],
  createdAt: [0, (v) => typeof v === "number"],
}, { partOf: ({ chat }) => ({ collection: "chats", id: chat }), deletionWins: true });

/** The first line that says something, without Markdown's signs. */
export function firstWords(message: Pick<Message, "by" | "text" | "files" | "pictures">): string {
  const lines = plainText(message).split("\n").map((l) => l.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|__|~~|`/g, "").replace(/^[\s#>*_|-]+|[*_|\s]+$/g, "")).filter(Boolean);
  return titleFrom(lines[0] ?? message.files[0]?.name ?? message.pictures[0]?.name ?? "") || "…";
}
export const nameOf = (bookmark: Bookmark | undefined, message: Pick<Message, "by" | "text" | "files" | "pictures">): string => bookmark?.name || firstWords(message);
