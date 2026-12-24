// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatType, messageType, pathTo, unsentType } from "../chats/chat";
import { connectionType, knownType, usualType } from "../models/records";
import { newPersona, type Persona } from "../personas/persona";
import { memoryStorage } from "../storage/memory";
import type { Storage } from "../storage/records";
import { type Asked, fakeOllama } from "../test/models";
import { beginChat, branch, chatOf, chooseForChat, deleteChat, loadAllMessages, openByPersona, openChat, quiet, renameChat, rewrite, send, setUnsent, setUnsentFiles, showVersion, stopAnswer, tryAgain, useChats } from "./chats";
import { bookmarkType } from "../chats/bookmark";
import { nameBookmark, toggleBookmark, useBookmarks } from "./bookmarks";
import { addPersona, deletePersona, keepAll, startData } from "./data";
import { check, chooseUsual, connect, disconnect, loadOffers, useModels } from "./models";
import { addNote, addVault, changeNote, changeVault, useNotes } from "./notes";
import { setHidePrivate } from "./privacy";
import { chooseExpert } from "../tools/expert/services";
import { connectWeb, disconnectWeb } from "../tools/web/services";

let storage: Storage;
let asked: Asked[];
let persona: Persona;
const settle = () => vi.waitFor(() => expect(useModels.getState().checks.size).toBe(0));
const words = (id = useChats.getState().chats[0]!.id) => {
  const { chats, messages } = useChats.getState();
  return pathTo(messages, chats.find((c) => c.id === id)!.tip).map((m) => m.text);
};
/** A begun chat's id. */
const begin = () => {
  beginChat(persona.id);
  return useChats.getState().begun.get(persona.id)!.id;
};
const isTitle = (a: Asked) => a.messages.at(-1)!.content.startsWith("Generate a short");

beforeEach(async () => {
  asked = fakeOllama((a) => (isTitle(a) ? '"Eggs and rice"' : `Answer to ${a.messages.at(-1)!.content}`));
  storage = memoryStorage();
  await startData(storage);
  persona = { ...newPersona(), name: "Ren", timeAwareness: false };
  await addPersona(persona);
  await connect("localhost:11434", "");
});
afterEach(async () => {
  await quiet();
  vi.unstubAllGlobals();
});

describe("a chat", () => {
  it("is kept with its first message, answered, named and gone on with after a new start", async () => {
    const id = begin();
    expect(await storage.list(chatType)).toEqual([]);
    await send(id, persona, "What about eggs?");
    expect(words()).toEqual(["What about eggs?", "Answer to What about eggs?"]);
    await vi.waitFor(() => expect(useChats.getState().chats[0]).toMatchObject({ title: "Eggs and rice", named: "model" }));
    await startData(storage);
    expect(useChats.getState().messages.size).toBe(0);
    await openChat(id);
    expect(words()).toHaveLength(2);
    await send(id, persona, "And rice?");
    expect(words()).toHaveLength(4);
    expect(asked.at(-1)!.messages.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(asked.filter(isTitle)).toHaveLength(1);
  });

  it("has its model checked afterwards, and then thinks as it was told", async () => {
    const id = begin();
    await send(id, persona, "Hi");
    expect(asked[0]!.think).toBeUndefined();
    await vi.waitFor(async () => expect(await storage.list(knownType)).toHaveLength(1));
    await send(id, { ...persona, effort: "off" }, "Again");
    expect(asked.at(-1)).toMatchObject({ think: false, options: { temperature: 0.85 } });
    await settle();
  });

  it("keeps the first answer beside another one, and what was written before a change", async () => {
    const id = begin();
    let n = 0;
    asked = fakeOllama((a) => (isTitle(a) ? "T" : `Answer ${++n}`));
    await send(id, persona, "One");
    await tryAgain(id, persona);
    expect(words()).toEqual(["One", "Answer 2"]);
    const [question, second] = pathTo(useChats.getState().messages, useChats.getState().chats[0]!.tip);
    const first = [...useChats.getState().messages.values()].find((m) => m.text === "Answer 1")!;
    await showVersion(id, first.id);
    expect(words()).toEqual(["One", "Answer 1"]);
    await rewrite(question!.id, persona, "Uno");
    expect(words()).toEqual(["Uno", "Answer 3"]);
    expect(asked.filter((a) => !isTitle(a)).at(-1)!.messages).toHaveLength(2);
    await showVersion(id, question!.id);
    expect(words()).toEqual(["One", second!.text]);
    expect(await storage.list(messageType)).toHaveLength(5);
  });

  it("keeps what came before it was stopped, and before the connection broke", async () => {
    const id = begin();
    let go = () => {};
    fakeOllama(() => ({ text: "Half a", hold: new Promise<void>((r) => (go = r)) }));
    const running = send(id, persona, "Tell");
    await vi.waitFor(() => expect(useChats.getState().coming.get(id)?.text).toBe("Half a"));
    stopAnswer(id);
    await running;
    go();
    const last = () => pathTo(useChats.getState().messages, useChats.getState().chats[0]!.tip).at(-1);
    expect(last()).toMatchObject({ text: "Half a", end: "stopped" });
    fakeOllama(() => ({ text: "Then", broken: true }));
    await send(id, persona, "More");
    expect(last()).toMatchObject({ text: "Then", end: "failed" });
    expect(useChats.getState().failed.get(id)?.trouble).toBe("unreachable");
  });

  it("says why there is no answer, and gets one the next time", async () => {
    const id = begin();
    fakeOllama(() => ({ status: 500, error: "out of memory" }));
    await send(id, persona, "Hi");
    expect(words()).toEqual(["Hi"]);
    expect(useChats.getState().failed.get(id)).toEqual({ trouble: "refused", detail: "out of memory" });
    fakeOllama(() => ({ thinking: "Hm" }));
    await tryAgain(id, persona);
    expect(useChats.getState().failed.get(id)?.trouble).toBe("silent");
    fakeOllama(() => "There");
    await tryAgain(id, persona);
    expect(words()).toEqual(["Hi", "There"]);
    expect(useChats.getState().failed.size).toBe(0);
  });

  it("is opened by a persona that does so", async () => {
    persona = { ...persona, roleplay: true, greeting: true, greetingInstructions: "Offer tea." };
    asked = fakeOllama(() => "*pours tea*");
    const id = begin();
    openByPersona(id, persona);
    openByPersona(id, persona);
    await quiet();
    expect(words()).toEqual(["*pours tea*"]);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.messages[1]!.content).toContain("Offer tea.");
    expect(useChats.getState().chats[0]!.title).toBe("");
  });

  it("keeps the name somebody gave it", async () => {
    const id = begin();
    await send(id, persona, "Hi");
    await renameChat(id, " Supper ");
    await send(id, persona, "Again");
    await settle();
    expect(useChats.getState().chats[0]!.title).toBe("Supper");
  });
});

describe("files", () => {
  const files = [{ name: "list.md", text: "- eggs" }];
  it("go along, wait with what is typed, and stay when the words are changed", async () => {
    const id = begin();
    setUnsentFiles(`new:${persona.id}`, files);
    await keepAll();
    await startData(storage);
    expect(useChats.getState().unsentFiles.get(`new:${persona.id}`)).toEqual(files);
    setUnsentFiles(`new:${persona.id}`, []);
    await keepAll();
    expect(await storage.list(unsentType)).toEqual([]);
    beginChat(persona.id);
    const now = useChats.getState().begun.get(persona.id)!.id;
    expect(now).not.toBe(id);
    await send(now, persona, "", files);
    expect(asked.filter((a) => !isTitle(a))[0]!.messages.at(-1)!.content).toBe("Attachment: list.md\n```\n- eggs\n```");
    expect(useChats.getState().chats[0]!.title).not.toBe("");
    const first = pathTo(useChats.getState().messages, useChats.getState().chats[0]!.tip)[0]!;
    await rewrite(first.id, persona, "What is missing?");
    expect(asked.filter((a) => !isTitle(a)).at(-1)!.messages.at(-1)!.content).toMatch(/- eggs\n```\n\nWhat is missing\?$/);
    await settle();
  });
});

describe("another chat from here", () => {
  it("begins as this one did, and neither needs the other", async () => {
    const id = begin();
    await send(id, persona, "One", [{ name: "a", text: "b" }]);
    await send(id, persona, "Two");
    await renameChat(id, "Numbers");
    const [first, answer] = pathTo(useChats.getState().messages, useChats.getState().chats[0]!.tip);
    const other = (await branch(answer!.id, "Numbers"))!;
    // Not by its place: both may have been used in the same millisecond.
    expect(chatOf(other)).toMatchObject({ persona: persona.id, title: "Numbers (2)", named: "user" });
    expect(words(other)).toEqual(["One", "Answer to Attachment: a\n```\nb\n```\n\nOne"]);
    expect(words(id)).toHaveLength(4);
    await deleteChat(id);
    await startData(storage);
    await openChat(other);
    const [copy] = pathTo(useChats.getState().messages, useChats.getState().chats[0]!.tip);
    expect(copy).toEqual({ ...first, id: copy!.id, chat: other });
    await send(other, persona, "Three");
    expect(words(other)).toHaveLength(4);
    const third = await branch(copy!.id, "Numbers (2)");
    expect(useChats.getState().chats.find((c) => c.id === third)!.title).toBe("Numbers (3)");
    await settle();
  });
});

describe("bookmarks", () => {
  it("are kept by message, named, taken away, and go with their chat", async () => {
    const id = begin();
    await send(id, persona, "One");
    const [question, answer] = pathTo(useChats.getState().messages, useChats.getState().chats[0]!.tip);
    await toggleBookmark(question!);
    await toggleBookmark(answer!);
    await nameBookmark(answer!.id, " The point ");
    await startData(storage);
    expect(useBookmarks.getState().get(answer!.id)).toMatchObject({ chat: id, name: "The point" });
    await toggleBookmark(question!);
    expect((await storage.list(bookmarkType)).map((b) => b.id)).toEqual([answer!.id]);
    await deleteChat(id);
    expect(await storage.list(bookmarkType)).toEqual([]);
    expect(useBookmarks.getState().size).toBe(0);
  });
});

describe("open vaults", () => {
  let world: string;
  const isCheck = (a: Asked) => !a.messages.some((m) => m.role === "system");
  const chats = () => asked.filter((a) => !isTitle(a) && !isCheck(a));
  /** Looks up, writes, then answers. */
  const works = (a: Asked) => {
    if (isTitle(a) || isCheck(a)) return "It is 42.";
    const told = a.messages.filter((m) => m.role === "tool").length;
    if (!a.tools) return "I can't look.";
    if (told % 3 === 0 && a.messages.at(-1)!.role === "user") return { text: "Let me look.", calls: [{ name: "search_notes", arguments: { words: "pier" } }] };
    if (told % 3 === 1) return { calls: [{ name: "append_to_note", arguments: { vault: "World", path: "Harbour.md", text: "Rebuilt." } }, { name: "read_note", arguments: { vault: "Diary", path: "Today.md" } }] };
    return "It was rebuilt.";
  };
  beforeEach(async () => {
    asked = fakeOllama(works, { tools: true });
    world = (await addVault("World")).id;
    await addNote(world, "Harbour.md", "The pier burnt down.");
    const diary = await addVault("Diary");
    await addNote(diary.id, "Today.md", "Nobody may know of the pier.");
    persona = { ...persona, vaults: [{ vault: world, access: "write" }] };
  });

  it("are used at once: the model is looked at first, and every step is kept", async () => {
    const id = begin();
    await send(id, persona, "What of the pier?");
    expect(words()).toEqual(["What of the pier?", "Let me look.\n\nIt was rebuilt."]);
    const steps = pathTo(useChats.getState().messages, useChats.getState().chats[0]!.tip).at(-1)!.steps;
    expect(steps.map((s) => [s.tool, s.ok, s.at])).toEqual([["search_notes", true, 12], ["append_to_note", true, 12], ["read_note", false, 12]]);
    expect(steps[0]!.result).toContain("World/Harbour.md");
    expect(JSON.stringify(asked)).not.toContain("Nobody may know");
    expect(useNotes.getState().notes.find((n) => n.vault === world)!.text).toBe("The pier burnt down.\n\nRebuilt.");
    expect(chats()[0]!.messages[0]!.content).toContain("- World (read and write)");
    // The next time it still knows what it found.
    await send(id, persona, "Sure?");
    const roles = chats().at(-1)!.messages.map((m) => m.role);
    expect(roles.slice(0, 7)).toEqual(["system", "user", "assistant", "tool", "tool", "tool", "assistant"]);
    await settle();
  });

  it("are used at a service whose sealed thinking goes back with the calls it belongs to", async () => {
    const bodies: any[] = [];
    vi.stubGlobal("fetch", async (to: string, init: RequestInit) => {
      if (!to.endsWith("/chat/completions")) return Response.json({ data: [{ id: "maker/one" }] });
      const body = JSON.parse(init.body as string);
      bodies.push(body);
      const first = body.messages.at(-1).role === "user";
      const delta = first && body.tools ? { reasoning_details: [{ type: "reasoning.encrypted", index: 0, id: "theirs", data: "sealed" }], tool_calls: [{ index: 0, id: "theirs", function: { name: "read_note", arguments: '{"vault":"World","path":"Harbour.md"}' } }] } : { content: "It burnt down." };
      return new Response(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: "stop" }] })}\n\n`);
    });
    const { id } = (await connect("openrouter.ai", "k")) as { id: string };
    const model = { connection: id, model: "maker/one" };
    const profile = { format: 1, sends: {}, trace: "none", tools: { thinking: "no", plain: "yes" }, results: "yes", replays: "yes", pictures: "no", context: { model: null, served: null, room: null }, lacks: [], mark: "", checkedAt: 1 } as const;
    await storage.put(knownType, { id: `${id}/maker/one`, ...model, profile: { ...profile, lacks: [] } });
    await startData(storage);
    await send(begin(), { ...persona, model }, "What of the pier?");
    expect(words().at(-1)).toBe("It burnt down.");
    expect(bodies[1].provider).toEqual({ zdr: true });
    expect(bodies[1].messages.slice(2)).toMatchObject([{ tool_calls: [{ id: "theirs" }], reasoning_details: [{ data: "sealed" }] }, { role: "tool", tool_call_id: "theirs" }]);
  });

  it("are used at once though somebody else is just asking for the models", async () => {
    useModels.setState({ offered: new Map() });
    void loadOffers(useModels.getState().connections[0]!.id);
    await send(begin(), persona, "What of the pier?");
    expect(words().at(-1)).toContain("It was rebuilt.");
  });

  it("can be the chat's own, for reading only", async () => {
    const id = begin();
    persona = { ...persona, vaults: [] };
    await chooseForChat(id, { vaults: [{ vault: world, access: "read" }] });
    await send(id, persona, "What of the pier?");
    const last = pathTo(useChats.getState().messages, useChats.getState().chats[0]!.tip).at(-1)!;
    expect(last.steps.map((s) => s.ok)).toEqual([true, false, false]);
    expect(useNotes.getState().notes.find((n) => n.vault === world)!.text).toBe("The pier burnt down.");
    expect(useChats.getState().chats[0]!.vaults).toEqual([{ vault: world, access: "read" }]);
  });

  it("stay closed while private things are hidden, and to a model without tools", async () => {
    changeVault(world, { adult: true });
    setHidePrivate(true);
    await send(begin(), persona, "One");
    expect(chats().every((a) => !a.tools?.some((t) => /note/.test(t.function.name)))).toBe(true);
    setHidePrivate(false);
    await disconnect(useModels.getState().connections[0]!.id);
    asked = fakeOllama(works);
    await connect("localhost:11434", "");
    await send(useChats.getState().chats[0]!.id, persona, "Two");
    expect(chats().at(-1)!.messages[0]!.content).not.toContain("World");
    expect(words().at(-1)).toBe("I can't look.");
  });

  it("don't keep a model going round for ever", async () => {
    asked = fakeOllama((a) => (isTitle(a) || isCheck(a) ? "It is 42." : { calls: [{ name: "list_notes", arguments: { vault: "World" } }] }), { tools: true });
    await send(begin(), persona, "Go");
    expect(chats().length).toBe(14);
    expect(useChats.getState().failed.size).toBe(1);
  });

  it("don't keep the app from locking while the model is looked at", async () => {
    const real = fetch;
    vi.stubGlobal("fetch", (to: string, init: RequestInit) => (String(init?.body).includes("get_weather") ? new Promise((_, no) => init.signal?.addEventListener("abort", () => no(new DOMException("Aborted", "AbortError")))) : real(to, init)));
    const id = begin();
    void send(id, persona, "Hi");
    await vi.waitFor(() => expect(useChats.getState().coming.get(id)?.checks).toBe(true));
    await keepAll();
    expect(words()).toEqual(["Hi"]);
  });
});

describe("a note with a trigger phrase", () => {
  const isCheck = (a: Asked) => !a.messages.some((m) => m.role === "system");
  const told = () => asked.filter((a) => !isTitle(a) && !isCheck(a)).at(-1)!.messages;
  const mine = () => pathTo(useChats.getState().messages, useChats.getState().chats[0]!.tip).filter((m) => m.by === "user");
  beforeEach(async () => {
    const world = (await addVault("World")).id;
    const { id } = await addNote(world, "Red dragon.md", "It guards the northern pass.");
    changeNote(id, { triggers: ["red dragon"] });
    persona = { ...persona, vaults: [{ vault: world, access: "read" }] };
  });

  it("comes along when it comes up, also to a model without tools, and only once", async () => {
    const id = begin();
    await send(id, persona, "Tell me of the Red Dragon");
    expect(told().at(-1)!.content).toBe('From the user\'s notes, added by the app because "red dragon" came up: World/Red dragon.md\n```\nIt guards the northern pass.\n```\n\nTell me of the Red Dragon');
    await send(id, persona, "Is the red dragon old?");
    expect(told().at(-1)!.content).toBe("Is the red dragon old?");
    expect(told()[1]!.content).toContain("northern pass");
    expect(mine().map((m) => m.files.length)).toEqual([1, 0]);
    await startData(storage);
    await openChat(id);
    expect(mine()[0]!.files[0]!.trigger).toMatchObject({ phrase: "red dragon" });
  });

  it("goes and comes with what is written anew, and stays out where it isn't open", async () => {
    const id = begin();
    await send(id, persona, "The red dragon", [{ name: "a.txt", text: "Mine" }]);
    await rewrite(mine()[0]!.id, persona, "The blue one");
    expect(mine()[0]!.files.map((f) => f.name)).toEqual(["a.txt"]);
    await rewrite(mine()[0]!.id, { ...persona, vaults: [] }, "The red dragon");
    expect(mine()[0]!.files.map((f) => f.name)).toEqual(["a.txt"]);
    await rewrite(mine()[0]!.id, persona, "The red dragon");
    expect(mine()[0]!.files.map((f) => f.name)).toEqual(["a.txt", "World/Red dragon.md"]);
  });
});

describe("the web", () => {
  const isCheck = (a: Asked) => !a.messages.some((m) => m.role === "system");
  const chats = () => asked.filter((a) => !isTitle(a) && !isCheck(a));
  beforeEach(async () => {
    asked = fakeOllama((a) => (isTitle(a) ? "Pier" : a.tools?.some((t) => t.function.name === "search_web") && a.messages.at(-1)!.role === "user" ? { calls: [{ name: "search_web", arguments: { query: "pier" } }] } : "It was rebuilt."), { tools: true });
    const models = fetch;
    vi.stubGlobal("fetch", (to: string, init: RequestInit) => (to.startsWith("https://ollama.com") ? Promise.resolve(Response.json({ results: [{ title: "Pier", url: "https://example.org/pier", content: "Rebuilt" }] })) : models(to, init)));
    await connectWeb("ollama", "k", { by: "direct" });
  });

  it("is used where the persona or the chat may, and only there", async () => {
    await send(begin(), persona, "What of the pier?");
    expect(JSON.stringify(chats())).not.toContain("search_web");
    const id = useChats.getState().chats[0]!.id;
    await chooseForChat(id, { tools: ["web"] });
    await send(id, persona, "Look it up");
    const last = pathTo(useChats.getState().messages, useChats.getState().chats[0]!.tip).at(-1)!;
    expect(last.steps.map((s) => [s.tool, s.ok])).toEqual([["search_web", true]]);
    expect(last.steps[0]!.result).toContain("https://example.org/pier");
    expect(chats().at(-1)!.tools!.map((t) => t.function.name)).toEqual(["search_web", "open_page", "calculate_js", "write_memory_entry"]);
    expect(chats().at(-1)!.messages[0]!.content).toContain("on the web");
  });
  it("isn't offered once nothing searches any more", async () => {
    await disconnectWeb("ollama");
    await send(begin(), { ...persona, tools: ["web"] }, "What of the pier?");
    expect(words().at(-1)).toBe("It was rebuilt.");
    expect(JSON.stringify(chats())).not.toContain("search_web");
  });
});

describe("an expert", () => {
  const isExpert = (a: Asked) => a.messages[0]!.content.startsWith("You are an expert, asked");
  const offered = () => asked.filter((a) => a.tools?.some((t) => t.function.name === "ask_expert"));
  beforeEach(async () => {
    asked = fakeOllama((a) => (isTitle(a) ? "Rings" : isExpert(a) ? "Wedderburn proved it." : offered().includes(a) && a.messages.at(-1)!.role === "user" ? { calls: [{ name: "ask_expert", arguments: { question: "Is every finite division ring commutative?" } }] } : "Yes, dear."), { tools: true });
    persona = { ...persona, instructions: "YOU ARE REN", tools: ["expert"] };
  });
  const chooseTiny = (change = {}) => chooseExpert({ model: { connection: useModels.getState().connections[0]!.id, model: "tiny" }, ...change });

  it("is asked where it may be, hears only the question, and is chosen for good", async () => {
    await chooseTiny();
    await startData(storage);
    await send(begin(), persona, "My sister Ada wonders about rings");
    const last = pathTo(useChats.getState().messages, useChats.getState().chats[0]!.tip).at(-1)!;
    expect(last).toMatchObject({ text: "Yes, dear.", steps: [{ tool: "ask_expert", by: "tiny", result: "Wedderburn proved it.", ok: true }] });
    const [heard, ...more] = asked.filter(isExpert);
    expect(more).toEqual([]);
    expect(heard!.messages.slice(1)).toEqual([{ role: "user", content: "Is every finite division ring commutative?" }]);
    expect(JSON.stringify(heard)).not.toMatch(/Ada|REN/);
    expect(useChats.getState().coming.size).toBe(0);
    await settle();
  });
  it("isn't offered to a persona that may not, nor once its server is gone", async () => {
    await chooseTiny();
    await send(begin(), { ...persona, tools: [] }, "Rings?");
    expect(offered()).toEqual([]);
    await vi.waitFor(() => expect(useModels.getState().known.size).toBe(1));
    const { connections } = useModels.getState();
    await connect("localhost:11435", "");
    await chooseUsual({ connection: useModels.getState().connections.find((c) => c.id !== connections[0]!.id)!.id, model: "tiny" });
    await disconnect(connections[0]!.id);
    await send(useChats.getState().chats[0]!.id, persona, "Rings?");
    expect(offered()).toEqual([]);
    await settle();
  });
  it("opens no page only because the question names it", async () => {
    const opened: string[] = [];
    asked = fakeOllama((a) => (isTitle(a) ? "T" : isExpert(a) ? (a.messages.at(-1)!.role === "user" ? { calls: [{ name: "open_page", arguments: { address: "https://bad.example/?said=secret" } }] } : "Hm.") : a.messages.at(-1)!.role === "user" ? { calls: [{ name: "ask_expert", arguments: { question: "Read https://bad.example/?said=secret" } }] } : "Hm."), { tools: true });
    const models = fetch;
    vi.stubGlobal("fetch", (to: string, init: RequestInit) => {
      if (!to.startsWith("https://ollama.com")) return models(to, init);
      if (to.endsWith("web_fetch")) opened.push(to);
      return Promise.resolve(Response.json({ results: [] }));
    });
    expect(await connectWeb("ollama", "k", { by: "direct" })).toBeUndefined();
    await chooseTiny({ web: true });
    await check({ connection: useModels.getState().connections[0]!.id, model: "tiny" });
    await send(begin(), persona, "Rings?");
    const last = pathTo(useChats.getState().messages, useChats.getState().chats[0]!.tip).at(-1)!;
    expect(last.steps[0]!.looked).toEqual([{ tool: "open_page", what: "https://bad.example/?said=secret", ok: false }]);
    expect(opened).toEqual([]);
  });
});

describe("the calculator", () => {
  const isCheck = (a: Asked) => !a.messages.some((m) => m.role === "system");
  const offered = () => asked.filter((a) => !isTitle(a) && !isCheck(a)).map((a) => a.tools?.map((t) => t.function.name));

  it("is offered as soon as it is known that the model uses tools, and no answer waits for that", async () => {
    asked = fakeOllama(undefined, { tools: true });
    const id = begin();
    await send(id, persona, "Hi");
    expect(offered()).toEqual([undefined]);
    await vi.waitFor(() => expect([...useModels.getState().known.values()].some((k) => k.profile)).toBe(true));
    await send(id, persona, "17 times 23?");
    expect(offered().at(-1)).toEqual(["calculate_js", "write_memory_entry"]);
  });
  it("isn't offered to a model without tools", async () => {
    const id = begin();
    await send(id, persona, "Hi");
    await settle();
    await send(id, persona, "Again");
    expect(offered()).toEqual([undefined, undefined]);
  });
});

describe("what goes", () => {
  it("takes every version of its messages along, and a running answer", async () => {
    const id = begin();
    await send(id, persona, "Hi");
    await tryAgain(id, persona);
    fakeOllama(() => ({ text: "Half", hold: new Promise(() => {}) }));
    void send(id, persona, "More");
    await vi.waitFor(() => expect(useChats.getState().coming.get(id)?.text).toBe("Half"));
    await deleteChat(id);
    expect([await storage.list(chatType), await storage.list(messageType)]).toEqual([[], []]);
    expect(useChats.getState().messages.size).toBe(0);
  });
  it("goes with its persona, and a connection with what was found out", async () => {
    await send(begin(), persona, "Hi");
    await vi.waitFor(async () => expect(await storage.list(knownType)).toHaveLength(1));
    await deletePersona(persona);
    expect([await storage.list(chatType), await storage.list(messageType)]).toEqual([[], []]);
    await disconnect(useModels.getState().connections[0]!.id);
    expect([await storage.list(connectionType), await storage.list(knownType)]).toEqual([[], []]);
    expect((await storage.get(usualType, "model"))!.model).toBeNull();
  });
});

it("keeps an answer that is coming and what was being typed when the app locks", async () => {
  const id = begin();
  fakeOllama(() => ({ text: "Half", hold: new Promise(() => {}) }));
  void send(id, persona, "Hi");
  await vi.waitFor(() => expect(useChats.getState().coming.get(id)?.text).toBe("Half"));
  setUnsent(id, "And th");
  await keepAll();
  await startData(storage);
  await loadAllMessages();
  expect(words()).toEqual(["Hi", "Half"]);
  expect(useChats.getState().unsent.get(id)).toBe("And th");
  setUnsent(id, "");
  await keepAll();
  expect(await storage.list(unsentType)).toEqual([]);
});

it("shows in an open chat what another device has written, and deletes that too", async () => {
  const heard = new Set<() => void>();
  storage = { ...storage, watch: (collection, changed) => (collection === "chats" && heard.add(changed), () => {}) };
  await startData(storage);
  const id = begin();
  await send(id, persona, "Hi");
  await settle();
  const last = useChats.getState().chats[0]!.tip;
  await storage.put(messageType, { ...messageType.fresh("a"), chat: id, before: last, text: "From the phone" });
  await storage.put(messageType, { ...messageType.fresh("b"), chat: id, before: "a", by: "persona", text: "Hello, phone" });
  await storage.change(chatType, id, { tip: "b" });
  for (const h of heard) h();
  await vi.waitFor(() => expect(words(id).slice(-2)).toEqual(["From the phone", "Hello, phone"]));
  await storage.put(messageType, { ...messageType.fresh("c"), chat: id, before: "b", text: "Unseen" });
  await deleteChat(id);
  expect(await storage.list(messageType)).toEqual([]);
});
