// SPDX-License-Identifier: AGPL-3.0-or-later
import { answer, type Call, chat as ask, contextOf, type Effort, effortFor, type Profile, type Turn, usesTools } from "@chatsuki/models";
import { stripTeal } from "@chatsuki/voice";
import { lookNow } from "../theme/look";
import { create } from "zustand";
import { type Chat, chatType, endFrom, givenPictures, type Message, type Messages, messageType, opens, pathTo, plainText, stillRead, tidyTitle, titleFrom, titleRequest, turnsFor, unsentType } from "../chats/chat";
import { type Attached, givenBy } from "../chats/attached";
import { argsOf, type Step, stepId } from "../chats/step";
import { type ModelRef, shortModel } from "../models/records";
import { type Hands, type OpenVault, openVaults, vaultTools } from "../notes/tools";
import { memoryTool } from "../memory/tool";
import { broughtIn } from "../notes/triggers";
import type { Pictured } from "../pictures/picture";
import type { Persona } from "../personas/persona";
import { composeInstructions, type General } from "../prompt/compose";
import type { Storage } from "../storage/records";
import { calculator } from "../tools/calculator/toolbox";
import { expertNow } from "../tools/expert/services";
import { type Doing, expertTool } from "../tools/expert/toolbox";
import { callMcp, useMcp } from "../tools/mcp/services";
import { mcpTools } from "../tools/mcp/toolbox";
import { ours, type Toolbox, useFrom } from "../tools/toolbox";
import { searcherNow } from "../tools/web/services";
import { webTools } from "../tools/web/toolbox";
import { dropBookmarks } from "./bookmarks";
import { findByMeaning } from "./meaning";
import { connectionOf, type Failure, failureOf, freshen, learn, profileOf, serverOf, useModels } from "./models";
import { addNote, changeNote, useNotes, writeNotes } from "./notes";
import { deletePictures, dropUnsentPictures, pictureFor, startPictures, sweepUnsentPictures, viewsOf } from "./pictures";
import { keepFact, rememberedOf, toldTo } from "./remembered";
import { useHidePrivate } from "./privacy";
import { numbered } from "./numbered";
import { apart, isDue, useTrash } from "./trash";

/** An answer that is still coming. */
export interface Coming {
  id: string;
  before: string | null;
  thinking: string;
  text: string;
  steps: readonly Step[];
  /** It waits until its model has been looked at, because its tools were chosen and nobody knows whether it can use them. */
  checks: boolean;
  /** It waits until another model has said what is in a picture. */
  describes?: boolean;
  /** Somebody else is asked at the moment. */
  expert?: { name: string; doing: Doing };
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
  /** What is to go along with it. */
  unsentFiles: ReadonlyMap<string, readonly Attached[]>;
  unsentPictures: ReadonlyMap<string, readonly Pictured[]>;
}
export const useChats = create<Chats>(() => ({ chats: [], begun: new Map(), messages: new Map(), coming: new Map(), failed: new Map(), unsent: new Map(), unsentFiles: new Map(), unsentPictures: new Map() }));

const changed = <V>(map: ReadonlyMap<string, V>, id: string, value: V | undefined): ReadonlyMap<string, V> => {
  const next = new Map(map);
  if (value === undefined) next.delete(id);
  else next.set(id, value);
  return next;
};

let storage: Storage;
let general: () => General;
let answered: (chat: string, persona: string, model: ModelRef) => Promise<void> = async () => {};
const byUse = (a: Chat, b: Chat) => b.usedAt - a.usedAt || a.id.localeCompare(b.id);

const answers = new Map<string, { stop: AbortController; done: Promise<void>; checks?: boolean }>();
let loadingAll: Promise<void> | undefined;
let waitingUnsent = new Set<string>();
let unsentTimer: ReturnType<typeof setTimeout> | undefined;

async function loadChats(): Promise<void> {
  showChats(await storage.list(chatType));
}
function showChats(all: readonly Chat[]): void {
  const [chats, trashed] = apart(all);
  useChats.setState({ chats: chats.sort(byUse) });
  useTrash.setState({ chats: trashed });
}
const allChats = () => [...useChats.getState().chats, ...useTrash.getState().chats];

/** Another tab or device wrote: what is new in a chat that is loaded is loaded as well. */
export async function lookAtChats(): Promise<void> {
  const before = new Map(useChats.getState().chats.map((c) => [c.id, c.tip]));
  await loadChats();
  const { chats, messages } = useChats.getState();
  const loaded = (id: string) => loadingAll !== undefined || messages.has(before.get(id) ?? "");
  for (const c of chats) if (c.tip !== null && !messages.has(c.tip) && loaded(c.id)) await openChat(c.id);
}

/** `whenAnswered`: what else is to be done once an answer is there. */
export async function startChats(from: Storage, currentGeneral: () => General, whenAnswered = answered): Promise<void> {
  storage = from;
  answered = whenAnswered;
  general = currentGeneral;
  answers.clear();
  loadingAll = undefined;
  waitingUnsent = new Set();
  startPictures(storage);
  const typed = await storage.list(unsentType);
  const pictures = await sweepUnsentPictures(new Set(typed.flatMap((u) => u.pictures.map((p) => p.id))));
  useChats.setState({
    begun: new Map(),
    messages: new Map(),
    coming: new Map(),
    failed: new Map(),
    unsent: new Map(typed.filter((u) => u.text).map((u) => [u.id, u.text])),
    unsentFiles: new Map(typed.filter((u) => u.files.length > 0).map((u) => [u.id, u.files])),
    unsentPictures: new Map(typed.map((u) => [u.id, u.pictures.filter((p) => pictures.has(p.id))] as const).filter(([, all]) => all.length > 0)),
  });
  await loadChats();
  storage.watch(chatType.collection, () => void lookAtChats());
}

/** Settled as soon as no chat waits for an answer. */
export async function quiet(): Promise<void> {
  while (answers.size > 0) await Promise.all([...answers.values()].map((a) => a.done));
}
/** The same for a check: an answer that itself waits for one doesn't hold it up. */
export async function quietForCheck(): Promise<void> {
  for (;;) {
    const busy = [...answers.values()].filter((a) => !a.checks);
    if (busy.length === 0) return;
    await Promise.all(busy.map((a) => a.done));
  }
}

const setBegun = (persona: string, chat: Chat | undefined) => useChats.setState(({ begun }) => ({ begun: changed(begun, persona, chat) }));
/** Makes ready a new chat with a persona; the same one until something is written. */
export function beginChat(persona: string): void {
  if (useChats.getState().begun.has(persona)) return;
  const now = Date.now();
  setBegun(persona, { ...chatType.fresh(crypto.randomUUID()), persona, createdAt: now, usedAt: now });
}

const begunAs = (id: string) => [...useChats.getState().begun.values()].find((c) => c.id === id);
/** A chat, also one nobody has written in yet. */
export const chatOf = (id: string) => useChats.getState().chats.find((c) => c.id === id) ?? begunAs(id);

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

/** Reads messages anew that an import gave pictures. */
export async function rereadMessages(ids: Iterable<string>): Promise<void> {
  const read = await Promise.all([...ids].filter((id) => useChats.getState().messages.has(id)).map((id) => storage.get(messageType, id)));
  useChats.setState(({ messages }) => ({ messages: new Map([...messages, ...read.flatMap((m) => (m ? [[m.id, m] as const] : []))]) }));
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
    // As for a persona: perhaps this browser has the only copy.
    void navigator.storage?.persist?.().catch(() => false);
    return;
  }
  showChats(allChats().map((c) => (c.id === id ? { ...c, ...change } : c)));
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
export const chosen = (chat: Pick<Chat, "model" | "effort">, persona: Persona) => {
  const { usual, connections } = useModels.getState();
  return choiceOf(chat, persona, usual, connections);
};

/** The vaults open in a chat: the persona's and the chat's own. None that is private while private things are hidden. */
export const vaultsIn = (chat: Pick<Chat, "vaults">, persona: Pick<Persona, "vaults">, hide = useHidePrivate.getState()): OpenVault[] =>
  openVaults(
    useNotes.getState().vaults.filter((v) => !(hide && v.adult)),
    persona.vaults,
    chat.vaults,
  );
const hands: Hands = {
  notes: () => useNotes.getState().notes,
  // The model may still have to be loaded, or not work: then the words are enough.
  near: (notes, words, most) =>
    Promise.race([
      findByMeaning(notes, words, most).then(
        (hits) => hits.map(({ document, chunk }) => ({ note: document.note, line: [...chunk.headingPath, chunk.text].join(": ") })),
        () => [],
      ),
      new Promise<[]>((done) => setTimeout(() => done([]), 20_000)),
    ]),
  add: addNote,
  change: async (id, text) => {
    changeNote(id, { text });
    await writeNotes();
  },
};

/** Whether a persona may use something here: always, or in this chat. */
export const mayUse = (chat: Pick<Chat, "tools">, persona: Pick<Persona, "tools">, tool: string) => persona.tools.includes(tool) || chat.tools.includes(tool);

/** Whether a model uses tools when it thinks this long, or a little longer where it can only then. */
export const canUseTools = (profile: Profile, effort: Effort): boolean => usesTools(profile, effortFor(profile, effort, true));

export const requestFor = (profile: Profile | null, effort: Effort, withTools = false) => {
  const real = profile ? effortFor(profile, effort, withTools) : undefined;
  return { send: real && profile?.sends[real], trace: profile?.trace, room: profile?.context.room ?? null };
};

/** How often a persona may go and look something up within one answer. */
const mostRounds = 12;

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
  const now: Coming = { id: message.id, before, thinking: "", text: "", steps: [], checks: false };
  let shown: ReturnType<typeof setTimeout> | undefined;
  const show = () => {
    shown = undefined;
    useChats.setState(({ coming }) => ({ coming: changed(coming, chatId, { ...now }) }));
  };
  show();
  let why: Failure | undefined;
  try {
    await openChat(chatId);
    const path = pathTo(useChats.getState().messages, before);
    const { instructions, aboutMe } = general();
    const searcher = searcherNow();
    const looksUp = () => (searcher ? webTools(searcher, path, [persona.instructions, instructions, persona.aboutMe, aboutMe].join("\n")) : undefined);
    const web = mayUse(chat, persona, "web") && looksUp();
    const expert = mayUse(chat, persona, "expert") && expertNow();
    const askedExpert = expert && { name: shortModel(expert.model.model), server: serverOf(expert.connection), model: expert.model.model, profile: profileOf(expert.model), web: expert.web ? looksUp() : undefined };
    const own: Toolbox[] = [
      ...vaultTools(vaultsIn(chat, persona), hands),
      ...(web ? [web] : []),
      ...(askedExpert
        ? [
            expertTool(askedExpert, (doing) => {
              now.expert = doing && { name: askedExpert.name, doing };
              show();
            }),
          ]
        : []),
      calculator,
      ...(persona.memory ? [memoryTool(() => rememberedOf(persona.id), (fact) => keepFact(persona.id, fact))] : []),
    ];
    const servers = useMcp.getState().servers.filter((s) => mayUse(chat, persona, s.id));
    const all = [...own, ...mcpTools(servers, chatId, ours, callMcp)];
    const wanted = all.some((b) => b.wanted);
    const looks = givenPictures(path).length > 0;
    if ((wanted || looks) && !profileOf(model)) {
      const mine = answers.get(chatId);
      if (mine) mine.checks = true;
      now.checks = true;
      show();
      await Promise.race([learn(model), new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true }))]);
      if (mine) mine.checks = false;
      now.checks = false;
      show();
      signal.throwIfAborted();
    }
    const profile = profileOf(model);
    // Nobody asked for the calculator: a model doesn't think longer for its sake.
    const usable = profile !== null && (wanted ? canUseTools(profile, effort) : usesTools(profile, effortFor(profile, effort, false)));
    const boxes = usable ? all : [];
    const tools = boxes.flatMap((b) => b.tools);
    const room = profile && contextOf(profile);
    const { views, trouble } = await viewsOf(path, model, {
      signal,
      describing: () => {
        now.describes = true;
        show();
      },
    });
    if (now.describes) {
      now.describes = false;
      show();
    }
    why = trouble;
    const turns = turnsFor(persona, composeInstructions(persona, general(), boxes.map((b) => b.about).filter(Boolean).join("\n\n"), lookNow().shower, toldTo(persona, room)), path, room, tools, views);
    for (let round = 1; ; round++) {
      const calls: Call[] = [];
      let sealed: unknown[] | undefined;
      const [textBefore, thinkingBefore] = [now.text, now.thinking];
      for await (const part of ask(serverOf(connection), model.model, { turns, tools, ...requestFor(profile, effort, usable), temperature: persona.temperature, signal })) {
        if (part.type === "thinking" || part.type === "text") {
          const apart = now[part.type] && now[part.type] === (part.type === "text" ? textBefore : thinkingBefore) ? "\n\n" : "";
          now[part.type] += apart + part.text;
          // Often enough to look alive; drawing each piece alone would keep a phone busy.
          shown ??= setTimeout(show, 60);
        } else if (part.type === "call") calls.push(part.call);
        else if (part.type === "sealed") sealed = part.sealed;
        else if (part.type === "usage") message.usage = { input: part.input, output: part.output };
        else if (part.type === "end") message.end = part.why;
      }
      // One that asks for more and more tools never comes to an answer.
      if (calls.length === 0 || !usable || round > mostRounds + 1) break;
      now.text = now.text.trimEnd();
      const made: Step[] = [];
      for (const { name, input } of calls) {
        signal.throwIfAborted();
        const asked = Object.fromEntries(Object.entries(input).flatMap(([k, v]) => (v === null || v === undefined ? [] : [[k, typeof v === "string" ? v : JSON.stringify(v)]])));
        const done = round > mostRounds ? { result: "That was the last look for this answer. Answer now with what you have.", ok: false, note: null } : await useFrom(boxes, name, asked, { room: Math.min(12_000, room ?? 12_000), signal, steps: now.steps, args: input });
        made.push({ id: stepId(), tool: name, input: asked, ...(Object.values(input).some((v) => typeof v !== "string") && { args: JSON.stringify(input) }), at: now.text.length, ...done });
        now.steps = [...now.steps, made.at(-1)!];
        show();
      }
      // Sealed thinking belongs to the calls by the names the model gave them.
      const idOf = (n: number) => (sealed && calls[n]!.id) || made[n]!.id;
      turns.push({ role: "assistant", text: now.text.slice(textBefore.length).trim(), thinking: now.thinking.slice(thinkingBefore.length).trim(), calls: made.map((s, n) => ({ id: idOf(n), name: s.tool, input: argsOf(s) })), sealed }, ...made.map(({ tool, result }, n): Turn => ({ role: "tool", text: result, call: { id: idOf(n), name: tool } })));
    }
    if (!now.text.trim()) why = { trouble: "silent", detail: "" };
  } catch (e) {
    message.end = signal.aborted ? "stopped" : "failed";
    if (!signal.aborted) why = failureOf(e);
  }
  clearTimeout(shown);
  if (gone.has(chatId)) return;
  // What has come is kept, however it ended.
  if (now.text.trim() || now.steps.length > 0) {
    try {
      await add({ ...message, text: now.text.trimEnd(), thinking: now.thinking.trim(), steps: [...now.steps], createdAt: Date.now() });
    } catch {
      why = { trouble: "unsaved", detail: "" };
    }
  }
  if (why) fail(chatId, why);
  if ((!why || why.trouble === "undescribed") && message.end === "done") void after(chatId, persona, model, now.steps);
}

/** What can wait until the answer is there: a title, a look at a model nobody has checked, and the persona's memory. */
async function after(chatId: string, persona: Persona, model: ModelRef, steps: readonly Step[]): Promise<void> {
  await nameChat(chatId, persona, model).catch(() => {});
  await freshen(model).catch(() => {});
  const expert = steps.some((s) => s.tool === "ask_expert") && expertNow();
  if (expert) await freshen(expert.model).catch(() => {});
  await answered(chatId, persona.id, model).catch((e: unknown) => console.warn(e));
}

async function nameChat(chatId: string, persona: Persona, model: ModelRef): Promise<void> {
  const chat = chatOf(chatId);
  const connection = connectionOf(model);
  if (!chat?.title || chat.named !== "start" || persona.chatMode !== "topic" || !connection) return;
  const path = pathTo(useChats.getState().messages, chat.tip).slice(0, 4);
  const profile = profileOf(model);
  const turns: Turn[] = turnsFor(persona, composeInstructions(persona, general(), "", lookNow().shower), path, null, [], (await viewsOf(path, model)).views);
  if (turns.at(-1)?.role !== "assistant") return;
  const said = await answer(serverOf(connection), model.model, { turns: [...turns, { role: "user", text: titleRequest }], ...requestFor(profile, "off"), temperature: 0.3, most: 2_000 });
  const title = tidyTitle(stripTeal(said.text));
  // Somebody may have named it meanwhile.
  if (title && chatOf(chatId)?.named === "start") await changeChat(chatId, { title, named: "model" });
}

/** Sends what somebody wrote, or only files or pictures. */
export async function send(chatId: string, persona: Persona, text: string, files: readonly Attached[] = [], pictures: readonly Pictured[] = []): Promise<void> {
  const chat = chatOf(chatId);
  if (!chat || !(text.trim() || files.length > 0 || pictures.length > 0) || answers.has(chatId)) return;
  await say(chat, persona, chat.tip, text, files, pictures);
}

async function say(chat: Chat, persona: Persona, before: string | null, text: string, files: readonly Attached[], pictures: readonly Pictured[]): Promise<void> {
  const message = { ...newMessage(chat.id, before, "user"), text: text.trim(), files: [...files] };
  try {
    message.pictures = await pictureFor(chat.id, pictures);
  } catch {
    // Most likely there is no room for them. They wait where they were, with the words.
    const key = unsentKey(chat);
    setUnsentPictures(key, pictures.filter((p) => !p.id.includes("/")));
    if (before === chat.tip) {
      setUnsent(key, text);
      setUnsentFiles(key, files);
    }
    fail(chat.id, { trouble: "unsaved", detail: "" });
    return;
  }
  try {
    message.files.push(...(await notesFor(chat, persona, before, message)));
    await add(message, chat.title ? {} : { title: titleFrom(text.trim() || (files[0] ?? pictures[0])!.name) });
    await dropUnsentPictures(pictures);
  } catch {
    fail(chat.id, { trouble: "unsaved", detail: "" });
    return;
  }
  await respond(chat.id, persona, message.id);
}

/** The notes a message brings along by itself, because one of their phrases came up in it or right before it. */
async function notesFor(chat: Chat, persona: Persona, before: string | null, { text, files }: Pick<Message, "text" | "files">): Promise<Attached[]> {
  const vaults = vaultsIn(chat, persona).map((o) => o.vault);
  if (vaults.length === 0) return [];
  await openChat(chat.id);
  const profile = profileOf(chosen(chat, persona).model);
  const room = profile && contextOf(profile);
  const path = pathTo(useChats.getState().messages, before);
  const last = path.at(-1);
  return broughtIn({
    words: text,
    before: last?.by === "persona" ? plainText(last) : "",
    vaults,
    notes: useNotes.getState().notes,
    given: [...files, ...stillRead(path, room).flatMap((m) => m.files)],
    // Two thousand tokens or so, and never more than about a quarter of what the model can read.
    most: Math.min(8_000, room ?? 8_000),
  });
}

/** Another version of something the user wrote, and an answer to it. The first one stays. */
export async function rewrite(id: string, persona: Persona, text: string, files?: readonly Attached[], pictures?: readonly Pictured[]): Promise<void> {
  const old = useChats.getState().messages.get(id);
  const chat = old && chatOf(old.chat);
  const along = givenBy(files ?? old?.files ?? []);
  const shown = pictures ?? old?.pictures ?? [];
  if (!old || !chat || !(text.trim() || along.length > 0 || shown.length > 0) || answers.has(chat.id)) return;
  await say(chat, persona, old.before, text, along, shown);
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

/**
 * A chat of its own that begins as this one did, up to a message, and gives its id. The messages are copied: either
 * chat can be deleted without the other.
 */
export async function branch(from: string, title: string): Promise<string | undefined> {
  const { chats, messages } = useChats.getState();
  const old = chatOf(messages.get(from)?.chat ?? "");
  if (!old) return undefined;
  const now = Date.now();
  const chat: Chat = { ...old, id: crypto.randomUUID(), title: numbered(title, chats.map((c) => c.title)), named: "user", createdAt: now, usedAt: now };
  let before: string | null = null;
  const copies = pathTo(messages, from).map((m) => {
    const copy = { ...m, id: crypto.randomUUID(), chat: chat.id, before };
    before = copy.id;
    return copy;
  });
  chat.tip = before;
  try {
    for (const m of copies) {
      m.pictures = await pictureFor(chat.id, m.pictures);
      await storage.put(messageType, m);
    }
    await storage.put(chatType, chat);
  } catch {
    await deletePictures(copies.flatMap((m) => m.pictures.map((p) => p.id)).filter((id) => id.startsWith(`${chat.id}/`))).catch(() => {});
    for (const m of copies) await storage.delete(messageType, m.id).catch(() => {});
    fail(old.id, { trouble: "unsaved", detail: "" });
    return undefined;
  }
  useChats.setState((now) => ({ chats: [chat, ...now.chats.filter((c) => c.id !== chat.id)].sort(byUse), messages: new Map([...now.messages, ...copies.map((m) => [m.id, m] as const)]) }));
  return chat.id;
}

export const stopAnswer = (chatId: string): void => answers.get(chatId)?.stop.abort();

/** Ends every answer and keeps what has come of them: the app is about to lock. */
export async function stopAllAnswers(): Promise<void> {
  for (const a of answers.values()) a.stop.abort();
  await quiet();
}

export const renameChat = (id: string, title: string): Promise<void> => changeChat(id, { title: title.trim(), named: "user" });
export const learnedUntil = (id: string, at: number): Promise<void> => changeChat(id, { learnedUntil: at });
export const chooseForChat = (id: string, change: Partial<Pick<Chat, "model" | "effort" | "vaults" | "tools">>): Promise<void> => changeChat(id, change);

/** Ends an answer and keeps what has come of it. */
async function endAnswer(id: string): Promise<void> {
  stopAnswer(id);
  await answers.get(id)?.done;
}
export async function stopAnswersWith(persona: string): Promise<void> {
  for (const id of [...answers.keys()]) if (chatOf(id)?.persona === persona) await endAnswer(id);
}

/** Puts a chat into the trash as it is. */
export async function trashChat(id: string): Promise<void> {
  await endAnswer(id);
  await changeChat(id, { deletedAt: Date.now() });
}
export const restoreChat = (id: string): Promise<void> => changeChat(id, { deletedAt: null });

const gone = new Set<string>();
/** For good: the chat with all its messages, every version. They go first: a chat without them can still be seen and deleted again. */
export async function deleteChat(id: string): Promise<void> {
  gone.add(id);
  const running = answers.get(id);
  running?.stop.abort();
  await running?.done;
  // Not from memory: other devices may have written some since.
  const own = (await storage.list(messageType)).filter((m) => m.chat === id);
  await deletePictures(own.flatMap((m) => m.pictures.map((p) => p.id)));
  for (const m of own) await storage.delete(messageType, m.id);
  await dropBookmarks(id);
  await storage.delete(chatType, id);
  setUnsent(id, "");
  setUnsentFiles(id, []);
  await dropUnsent(id);
  showChats(allChats().filter((c) => c.id !== id));
  useChats.setState(({ messages }) => ({ messages: new Map([...messages].filter(([, m]) => m.chat !== id)) }));
}

/** A persona's chats go with it. */
export async function deleteChatsWith(persona: string): Promise<void> {
  setBegun(persona, undefined);
  setUnsent(`new:${persona}`, "");
  setUnsentFiles(`new:${persona}`, []);
  await dropUnsent(`new:${persona}`);
  for (const c of (await storage.list(chatType)).filter((c) => c.persona === persona)) await deleteChat(c.id);
}

export async function emptyDueChats(now: number): Promise<void> {
  for (const c of await storage.list(chatType)) if (isDue(c, now)) await deleteChat(c.id);
}

/** Where what is typed in a chat waits: one nobody has written in goes by its persona. */
export const unsentKey = (chat: Chat): string => (chat.tip === null ? `new:${chat.persona}` : chat.id);

export function setUnsent(key: string, text: string): void {
  if ((useChats.getState().unsent.get(key) ?? "") === text) return;
  useChats.setState(({ unsent }) => ({ unsent: changed(unsent, key, text || undefined) }));
  keepUnsentSoon(key);
}

export function setUnsentFiles(key: string, files: readonly Attached[]): void {
  if (files.length === 0 && !useChats.getState().unsentFiles.has(key)) return;
  useChats.setState(({ unsentFiles }) => ({ unsentFiles: changed(unsentFiles, key, files.length > 0 ? files : undefined) }));
  keepUnsentSoon(key);
}

export function setUnsentPictures(key: string, pictures: readonly Pictured[]): void {
  if (pictures.length === 0 && !useChats.getState().unsentPictures.has(key)) return;
  useChats.setState(({ unsentPictures }) => ({ unsentPictures: changed(unsentPictures, key, pictures.length > 0 ? pictures : undefined) }));
  keepUnsentSoon(key);
}
/** The pictures that wait there, for good. */
async function dropUnsent(key: string): Promise<void> {
  const pictures = useChats.getState().unsentPictures.get(key) ?? [];
  setUnsentPictures(key, []);
  await dropUnsentPictures(pictures);
}

function keepUnsentSoon(key: string): void {
  waitingUnsent.add(key);
  clearTimeout(unsentTimer);
  unsentTimer = setTimeout(() => void keepUnsent().catch(() => {}), 1_000);
}

export async function keepUnsent(): Promise<void> {
  clearTimeout(unsentTimer);
  for (const id of [...waitingUnsent]) {
    waitingUnsent.delete(id);
    const text = useChats.getState().unsent.get(id) ?? "";
    const files = useChats.getState().unsentFiles.get(id) ?? [];
    const pictures = useChats.getState().unsentPictures.get(id) ?? [];
    if (text || files.length > 0 || pictures.length > 0) await storage.put(unsentType, { id, text, files: [...files], pictures: [...pictures] });
    else await storage.delete(unsentType, id);
  }
}
