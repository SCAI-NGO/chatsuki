// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";
import { type Bookmark, bookmarkType } from "../chats/bookmark";
import type { Message } from "../chats/chat";
import type { Storage } from "../storage/records";

/** By their message's id. */
export const useBookmarks = create<ReadonlyMap<string, Bookmark>>(() => new Map());

let storage: Storage;
const load = async () => useBookmarks.setState(new Map((await storage.list(bookmarkType)).map((b) => [b.id, b])), true);
const show = (id: string, bookmark?: Bookmark) => {
  const all = new Map(useBookmarks.getState());
  if (bookmark) all.set(id, bookmark);
  else all.delete(id);
  useBookmarks.setState(all, true);
};

export async function startBookmarks(from: Storage): Promise<void> {
  storage = from;
  await load();
  storage.watch(bookmarkType.collection, () => void load());
}

/** Sets a bookmark, or takes it away again. If it can't be kept, what is shown says so. */
export async function toggleBookmark({ id, chat }: Pick<Message, "id" | "chat">): Promise<void> {
  const there = useBookmarks.getState().has(id);
  const bookmark = { ...bookmarkType.fresh(id), chat, createdAt: Date.now() };
  show(id, there ? undefined : bookmark);
  await (there ? storage.delete(bookmarkType, id) : storage.put(bookmarkType, bookmark)).catch(load);
}

export async function nameBookmark(id: string, name: string): Promise<void> {
  const bookmark = useBookmarks.getState().get(id);
  if (!bookmark) return;
  show(id, { ...bookmark, name: name.trim() });
  await storage.change(bookmarkType, id, { name: name.trim() });
}

/** They go with their chat. */
export async function dropBookmarks(chat: string): Promise<void> {
  for (const b of await storage.list(bookmarkType)) {
    if (b.chat !== chat) continue;
    await storage.delete(bookmarkType, b.id);
    show(b.id);
  }
}
