// SPDX-License-Identifier: AGPL-3.0-or-later
import { answer, chat as ask, contextOf, type Effort, effortFor, type Profile, type Turn } from "@chatsuki/models";
import { create } from "zustand";
import { type Chat, chatType, endFrom, type Message, type Messages, messageType, opens, pathTo, tidyTitle, titleFrom, titleRequest, turnsFor, unsentType } from "../chats/chat";
import { type ModelRef, shortModel } from "../models/records";
import type { Persona } from "../personas/persona";
import { composeInstructions, type General } from "../prompt/compose";
import type { Storage } from "../storage/records";
import { connectionOf, type Failure, failureOf, freshen, profileOf, useModels } from "./models";

/** An answer that is still coming. */
export interface Coming {
  id: string;
  before: string | null;
  thinking: string;
  text: string;
}

interface Chats {
  /** Those that somebody has written in, or that a persona has opened. */
  chats: Chat[];
  /** Those nobody has written in yet, by persona. They are kept with their first message. */
  begun: ReadonlyMap<string, Chat>;
  /** As far as they are loaded: the open chats' at once, all others when they are looked for. */
  messages: Messages;
  coming: ReadonlyMap<string, Coming>;
  /** Why the last answer didn't come, by chat. */
  failed: ReadonlyMap<string, Failure>;
  unsent: ReadonlyMap<string, string>;
}
export const useChats = create<Chats>(() => ({ chats: [], begun: new Map(), messages: new Map(), coming: new Map(), failed: new Map(), unsent: new Map() }));

const changed = <V>(map: ReadonlyMap<string, V>, id: string, value: V | undefined): ReadonlyMap<string, V> => {
  const next = new Map(map);
  if (value === undefined) next.delete(id);
  else next.set(id, value);
  return next;
};

let storage: Storage;
let general: () => General;
const byUse = (a: Chat, b: Chat) => b.usedAt - a.usedAt || a.id.localeCompare(b.id);

const answers = new Map<string, { stop: AbortController; done: Promise<void> }>();
let loadingAll: Promise<void> | undefined;
let waitingUnsent = new Set<string>();
let unsentTimer: ReturnType<typeof setTimeout> | undefined;

async function loadChats(): Promise<void> {
  const chats = (await storage.list(chatType)).sort(byUse);
  useChats.setState({ chats });
}

export async function startChats(from: Storage, currentGeneral: () => General): Promise<void> {
  storage = from;
  general = currentGeneral;
  answers.clear();
  loadingAll = undefined;
  waitingUnsent = new Set();
  useChats.setState({ begun: new Map(), messages: new Map(), coming: new Map(), failed: new Map(), unsent: new Map((await storage.list(unsentType)).map((u) => [u.id, u.text])) });
  await loadChats();
  storage.watch(chatType.collection, () => void loadChats());
}

/** Settled as soon as no chat waits for an answer. */
export async function quiet(): Promise<void> {
  while (answers.size > 0) await Promise.all([...answers.values()].map((a) => a.done));
}

const setBegun = (persona: string, chat: Chat | undefined) => useChats.setState(({ begun }) => ({ begun: changed(begun, persona, chat) }));
/** Makes ready a new chat with a persona; the same one until something is written. */
export function beginChat(persona: string): void {
  if (useChats.getState().begun.has(persona)) return;
  const now = Date.now();
  setBegun(persona, { ...chatType.fresh(crypto.randomUUID()), persona, createdAt: now, usedAt: now });
}

const begunAs = (id: string) => [...useChats.getState().begun.values()].find((c) => c.id === id);
const chatOf = (id: string) => useChats.getState().chats.find((c) => c.id === id) ?? begunAs(id);

/** Loads the messages a chat shows, from the last one back. */
export async function openChat(id: string): Promise<void> {
  const found: Message[] = [];
  for (let at = chatOf(id)?.tip ?? null; at !== null && !useChats.getState().messages.has(at) && !found.some((m) => m.id === at); ) {
    const m = await storage.get(messageType, at);
    if (!m) break;
    found.push(m);
    at = m.before;
  }
  if (found.length > 0) useChats.setState(({ messages }) => ({ messages: new Map([...messages, ...found.map((m) => [m.id, m] as const)]) }));
}

/** Loads all messages there are, once a visit: for the search, and for other versions of a message. */
export function loadAllMessages(): Promise<void> {
  loadingAll ??= storage.list(messageType).then(
    // What is in memory already may be newer than what was read.
    (all) => useChats.setState(({ messages }) => ({ messages: new Map([...all.map((m) => [m.id, m] as const), ...messages]) })),
    (e: unknown) => {
      loadingAll = undefined;
      throw e;
    },
  );
  return loadingAll;
}

async function changeChat(id: string, change: Partial<Chat>): Promise<void> {
  const fresh = begunAs(id);
  if (fresh) {
    const chat = { ...fresh, ...change };
    // Still nothing in it: it isn't kept.
    if (chat.tip === null) {
      setBegun(chat.persona, chat);
      return;
    }
    useChats.setState(({ chats, begun }) => ({ chats: [chat, ...chats].sort(byUse), begun: changed(begun, chat.persona, undefined) }));
    await storage.put(chatType, chat);
    // As for a persona: until there is sync, this browser has the only copy.
    void navigator.storage?.persist?.().catch(() => false);
    return;
  }
  useChats.setState(({ chats }) => ({ chats: chats.map((c) => (c.id === id ? { ...c, ...change } : c)).sort(byUse) }));
  await storage.change(chatType, id, change);
}

/** Keeps a message and makes it the chat's last one. The message first: a chat never names one that isn't there. */
async function add(message: Message, change: Partial<Chat> = {}): Promise<void> {
  useChats.setState(({ messages }) => ({ messages: changed(messages, message.id, message) }));
  try {
    await storage.put(messageType, message);
  } finally {
    await changeChat(message.chat, { ...change, tip: message.id, usedAt: message.createdAt });
  }
}

const fail = (chat: string, why: Failure | undefined) => useChats.setState(({ failed }) => ({ failed: changed(failed, chat, why) }));
const newMessage = (chat: string, before: string | null, by: Message["by"]): Message => ({
  ...messageType.fresh(crypto.randomUUID()),
  chat,
  before,
  by,
  createdAt: Date.now(),
  offset: -new Date().getTimezoneOffset(),
});

/** The model and the effort of a chat: its own, else the persona's, else the usual. A model that is gone counts as none. */
export function choiceOf(chat: Pick<Chat, "model" | "effort">, persona: Pick<Persona, "model" | "effort">, usual: ModelRef | null, connections: readonly { id: string }[]): { model: ModelRef | null; effort: Effort; from: "chat" | "persona" | "usual" } {
  const there = (m: ModelRef | null) => (m && connections.some((c) => c.id === m.connection) ? m : null);
  const [own, theirs] = [there(chat.model), there(persona.model)];
  return { model: own ?? theirs ?? there(usual), effort: chat.effort ?? persona.effort ?? "default", from: own ? "chat" : theirs ? "persona" : "usual" };
}
const chosen = (chat: Chat, persona: Persona) => {
  const { usual, connections } = useModels.getState();
  return choiceOf(chat, persona, usual, connections);
};

const requestFor = (profile: Profile | null, effort: Effort) => {
  const real = profile ? effortFor(profile, effort, false) : undefined;
  return { send: real && profile?.sends[real], trace: profile?.trace, room: profile?.context.room ?? null };
};

/** Has the persona answer after this message; null: it opens the chat. */
function respond(chatId: string, persona: Persona, before: string | null): Promise<void> {
  if (answers.has(chatId)) return answers.get(chatId)!.done;
  const stop = new AbortController();
  const done = write(chatId, persona, before, stop.signal).finally(() => {
    answers.delete(chatId);
    useChats.setState(({ coming }) => ({ coming: changed(coming, chatId, undefined) }));
  });
  answers.set(chatId, { stop, done });
  return done;
}

async function write(chatId: string, persona: Persona, before: string | null, signal: AbortSignal): Promise<void> {
  const chat = chatOf(chatId);
  if (!chat) return;
  const { model, effort } = chosen(chat, persona);
  const connection = connectionOf(model);
  if (!model || !connection) return;
  fail(chatId, undefined);
  const message = { ...newMessage(chatId, before, "persona"), model: shortModel(model.model) };
  const now: Coming = { id: message.id, before, thinking: "", text: "" };
  let shown: ReturnType<typeof setTimeout> | undefined;
  const show = () => {
    shown = undefined;
    useChats.setState(({ coming }) => ({ coming: changed(coming, chatId, { ...now }) }));
  };
  show();
  let why: Failure | undefined;
  try {
    await openChat(chatId);
    const profile = profileOf(model);
    const turns = turnsFor(persona, composeInstructions(persona, general()), pathTo(useChats.getState().messages, before), profile && contextOf(profile));
    for await (const part of ask(connection, model.model, { turns, ...requestFor(profile, effort), temperature: persona.temperature, signal })) {
      if (part.type === "thinking" || part.type === "text") {
        now[part.type] += part.text;
        // Often enough to look alive; drawing each piece alone would keep a phone busy.
        shown ??= setTimeout(show, 60);
      } else if (part.type === "usage") message.usage = { input: part.input, output: part.output };
      else if (part.type === "end") message.end = part.why;
    }
    if (!now.text.trim()) why = { trouble: "silent", detail: "" };
  } catch (e) {
    message.end = signal.aborted ? "stopped" : "failed";
    if (!signal.aborted) why = failureOf(e);
  }
  clearTimeout(shown);
  if (gone.has(chatId)) return;
  // What has come is kept, however it ended.
  if (now.text.trim()) {
    try {
      await add({ ...message, text: now.text.trimEnd(), thinking: now.thinking.trim(), createdAt: Date.now() });
    } catch {
      why = { trouble: "unsaved", detail: "" };
    }
  }
  if (why) fail(chatId, why);
  else if (message.end === "done") void after(chatId, persona, model);
}

/** What can wait until the answer is there: a title, and a look at a model nobody has checked. */
async function after(chatId: string, persona: Persona, model: ModelRef): Promise<void> {
  await nameChat(chatId, persona, model).catch(() => {});
  await freshen(model).catch(() => {});
}

async function nameChat(chatId: string, persona: Persona, model: ModelRef): Promise<void> {
  const chat = chatOf(chatId);
  const connection = connectionOf(model);
  if (!chat?.title || chat.named !== "start" || persona.chatMode !== "topic" || !connection) return;
  const path = pathTo(useChats.getState().messages, chat.tip).slice(0, 4);
  const profile = profileOf(model);
  const turns: Turn[] = turnsFor(persona, composeInstructions(persona, general()), path, null);
  if (turns.at(-1)?.role !== "assistant") return;
  const said = await answer(connection, model.model, { turns: [...turns, { role: "user", text: titleRequest }], ...requestFor(profile, "off"), temperature: 0.3, most: 2_000 });
  const title = tidyTitle(said.text);
  // Somebody may have named it meanwhile.
  if (title && chatOf(chatId)?.named === "start") await changeChat(chatId, { title, named: "model" });
}

/** Sends what somebody wrote. */
export async function send(chatId: string, persona: Persona, text: string): Promise<void> {
  const chat = chatOf(chatId);
  if (!chat || !text.trim() || answers.has(chatId)) return;
  await say(chat, persona, chat.tip, text);
}

async function say(chat: Chat, persona: Persona, before: string | null, text: string): Promise<void> {
  const message = { ...newMessage(chat.id, before, "user"), text: text.trim() };
  try {
    await add(message, chat.title ? {} : { title: titleFrom(text) });
  } catch {
    fail(chat.id, { trouble: "unsaved", detail: "" });
    return;
  }
  await respond(chat.id, persona, message.id);
}

/** Another version of something the user wrote, and an answer to it. The first one stays. */
export async function rewrite(id: string, persona: Persona, text: string): Promise<void> {
  const old = useChats.getState().messages.get(id);
  const chat = old && chatOf(old.chat);
  if (!old || !chat || !text.trim() || answers.has(chat.id)) return;
  await say(chat, persona, old.before, text);
}

/** Another answer in the place of this one, which stays; or the answer that never came. */
export async function tryAgain(chatId: string, persona: Persona): Promise<void> {
  const tip = useChats.getState().messages.get(chatOf(chatId)?.tip ?? "");
  await respond(chatId, persona, tip?.by === "persona" ? tip.before : (tip?.id ?? null));
}

/** The persona's own beginning, where it has one and nothing was said yet. */
export function openByPersona(chatId: string, persona: Persona): void {
  const chat = chatOf(chatId);
  if (chat && chat.tip === null && opens(persona) && !useChats.getState().failed.has(chatId)) void respond(chatId, persona, null);
}

export const showVersion = async (chatId: string, message: string): Promise<void> => {
  fail(chatId, undefined);
  await changeChat(chatId, { tip: endFrom(useChats.getState().messages, message) });
};

export const stopAnswer = (chatId: string): void => answers.get(chatId)?.stop.abort();

/** Ends every answer and keeps what has come of them: the app is about to lock. */
export async function stopAllAnswers(): Promise<void> {
  for (const a of answers.values()) a.stop.abort();
  await quiet();
}

export const renameChat = (id: string, title: string): Promise<void> => changeChat(id, { title: title.trim(), named: "user" });
export const chooseForChat = (id: string, change: Partial<Pick<Chat, "model" | "effort">>): Promise<void> => changeChat(id, change);

const gone = new Set<string>();
/** The chat with all its messages, every version. They go first: a chat without them can still be seen and deleted again. */
export async function deleteChat(id: string): Promise<void> {
  gone.add(id);
  const running = answers.get(id);
  running?.stop.abort();
  await running?.done;
  await loadAllMessages();
  const own = [...useChats.getState().messages.values()].filter((m) => m.chat === id);
  for (const m of own) await storage.delete(messageType, m.id);
  await storage.delete(chatType, id);
  setUnsent(id, "");
  useChats.setState(({ chats, messages }) => ({ chats: chats.filter((c) => c.id !== id), messages: new Map([...messages].filter(([, m]) => m.chat !== id)) }));
}

/** A persona's chats go with it. */
export async function deleteChatsWith(persona: string): Promise<void> {
  setBegun(persona, undefined);
  setUnsent(`new:${persona}`, "");
  for (const c of useChats.getState().chats.filter((c) => c.persona === persona)) await deleteChat(c.id);
}

/** Where what is typed in a chat waits: one nobody has written in goes by its persona. */
export const unsentKey = (chat: Chat): string => (chat.tip === null ? `new:${chat.persona}` : chat.id);

export function setUnsent(key: string, text: string): void {
  if ((useChats.getState().unsent.get(key) ?? "") === text) return;
  useChats.setState(({ unsent }) => ({ unsent: changed(unsent, key, text || undefined) }));
  waitingUnsent.add(key);
  clearTimeout(unsentTimer);
  unsentTimer = setTimeout(() => void keepUnsent().catch(() => {}), 1_000);
}

export async function keepUnsent(): Promise<void> {
  clearTimeout(unsentTimer);
  for (const id of [...waitingUnsent]) {
    waitingUnsent.delete(id);
    const text = useChats.getState().unsent.get(id);
    if (text) await storage.put(unsentType, { id, text });
    else await storage.delete(unsentType, id);
  }
}
