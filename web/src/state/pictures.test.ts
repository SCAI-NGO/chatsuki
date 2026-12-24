// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messageType, pathTo, unsentType } from "../chats/chat";
import { type Pictured, pictureType, sightType, unsentPictureType } from "../pictures/picture";
import { newPersona, type Persona } from "../personas/persona";
import { memoryStorage } from "../storage/memory";
import type { Storage } from "../storage/records";
import { type Asked, fakeOllama } from "../test/models";
import { beginChat, branch, deleteChat, keepUnsent, openChat, quiet, rereadMessages, rewrite, send, setUnsentPictures, tryAgain, unsentKey, chatOf, useChats } from "./chats";
import { addPersona, deletePersona, startData } from "./data";
import { canSee, check, chooseEyes, chooseUsual, connect, disconnect, useModels } from "./models";
import { takePicture } from "./pictures";

vi.mock("../pictures/draw", async (real) => ({
  ...(await real<object>()),
  // Without a canvas: the file's letters stand for what it shows.
  drawPicture: async (file: File) => ({ type: "image/jpeg", bytes: new Uint8Array(await file.arrayBuffer()), width: 280, height: 140 }),
}));

let storage: Storage;
let persona: Persona;
let asked: Asked[];
const isTitle = (a: Asked) => a.messages.at(-1)!.content.startsWith("Generate a short");
const isDescribing = (a: Asked) => a.messages[0]!.content.startsWith("Please describe this image");
const reply = (a: Asked) => (isTitle(a) ? "Pier" : isDescribing(a) ? `A picture of ${atob(a.messages[1]!.images![0]!)}.` : "I see.");
/** What was asked of the one that chats, without what is asked beside it. */
const said = () => asked.filter((a) => a.messages[0]!.role === "system" && !isTitle(a) && !isDescribing(a));
const settle = () => vi.waitFor(() => expect(useModels.getState().checks.size).toBe(0));
const photo = (shows: string, name = `${shows}.HEIC`) => takePicture(new File([shows], name, { type: "image/heic" }));
const begin = () => {
  beginChat(persona.id);
  return useChats.getState().begun.get(persona.id)!.id;
};
const last = (id: string, by: "user" | "persona" = "user") => pathTo(useChats.getState().messages, chatOf(id)!.tip).findLast((m) => m.by === by)!;
const ref = (model: string) => ({ connection: useModels.getState().connections[0]!.id, model });

async function start(sees: string[], usual = "tiny") {
  asked = fakeOllama(reply, { models: ["tiny", "eyes"], sees });
  storage = memoryStorage();
  await startData(storage);
  persona = { ...newPersona(), name: "Ren", timeAwareness: false };
  await addPersona(persona);
  await connect("localhost:11434", "");
  await chooseUsual(ref(usual));
}
beforeEach(() => start(["eyes"]));
afterEach(async () => {
  await quiet();
  await settle();
  vi.unstubAllGlobals();
});

describe("a model that sees", () => {
  beforeEach(() => chooseUsual(ref("eyes")));

  it("gets none from an answer that brought one along from another app", async () => {
    const id = begin();
    await send(id, persona, "Draw a boat");
    const picture = { id: `${id}/boat`, name: "boat.jpg", width: 280, height: 140 };
    await storage.put(pictureType, { id: picture.id, type: "image/jpeg", bytes: new Uint8Array([1]) });
    const answer = last(id, "persona");
    await storage.change(messageType, answer.id, { pictures: [picture] });
    await rereadMessages([answer.id]);
    await send(id, persona, "Thank you");
    expect(said().at(-1)!.messages.every((m) => !m.images?.length)).toBe(true);
  });

  it("is looked at before the first picture, gets it with its name, and again in the answers after", async () => {
    const id = begin();
    const pier = await photo("pier");
    expect(pier).toMatchObject({ name: "pier.jpg", width: 280, height: 140 });
    await send(id, persona, "Where is this?", [], [pier]);
    expect(canSee(ref("eyes"))).toBe(true);
    expect(said()[0]!.messages.at(-1)).toEqual({ role: "user", content: "Picture: pier.jpg\n\nWhere is this?", images: [btoa("pier")] });
    const { pictures } = last(id);
    expect(pictures).toEqual([{ ...pier, id: expect.stringMatching(new RegExp(`^${id}/`)) }]);
    expect(String.fromCharCode(...(await storage.get(pictureType, pictures[0]!.id))!.bytes)).toBe("pier");
    expect(await storage.list(unsentPictureType)).toEqual([]);
    await startData(storage);
    await openChat(id);
    await send(id, persona, "And when?");
    expect(said().at(-1)!.messages.map((m) => m.images?.length)).toEqual([undefined, 1, undefined, undefined]);
  });

  it("gets a message of pictures alone, which gives the chat its first title", async () => {
    const id = begin();
    persona = { ...persona, chatMode: "ongoing" };
    await send(id, persona, "", [], [await photo("pier"), await photo("boat")]);
    expect(said()[0]!.messages.at(-1)).toMatchObject({ content: "Pictures, in this order: pier.jpg, boat.jpg", images: [btoa("pier"), btoa("boat")] });
    expect(chatOf(id)!.title).toBe("pier.jpg");
  });

  it("gets the newest ones of many, and is told of the others", async () => {
    const id = begin();
    for (let n = 0; n < 3; n++) await send(id, persona, `Round ${n}`, [], await Promise.all(Array.from({ length: 7 }, (_, i) => photo(`p${n}${i}`))));
    const { messages } = said().at(-1)!;
    expect(messages.flatMap((m) => m.images ?? []).map(atob)).toEqual(["p13", "p14", "p15", "p16", ...Array.from({ length: 7 }, (_, i) => `p2${i}`)]);
    expect(messages[1]!.content).toContain("Picture: p00.jpg. You can't see it here.");
  });

  it("keeps the pictures of a message that is written anew, or some of them", async () => {
    const id = begin();
    await send(id, persona, "Look", [], [await photo("pier"), await photo("boat")]);
    const first = last(id);
    await rewrite(first.id, persona, "Look there");
    expect(last(id).pictures).toEqual(first.pictures);
    await rewrite(first.id, persona, "Look there", [], first.pictures.slice(1));
    expect(said().at(-1)!.messages.at(-1)!.images).toEqual([btoa("boat")]);
    expect(await storage.list(pictureType)).toHaveLength(2);
  });
});

describe("a model that can't see", () => {
  it("is told so, and what another one saw as soon as there is one, which looks once", async () => {
    const id = begin();
    await send(id, persona, "Where is this?", [], [await photo("pier")]);
    expect(said()[0]!.messages.at(-1)).toMatchObject({ content: "Picture: pier.jpg. You can't see it here. If it matters, say so, and never guess what it shows.\n\nWhere is this?" });
    expect(said()[0]!.messages.at(-1)!.images).toBeUndefined();
    expect(useChats.getState().failed.size).toBe(0);
    await chooseEyes(ref("eyes"));
    await tryAgain(id, persona);
    const looked = asked.filter(isDescribing);
    expect(looked).toHaveLength(1);
    expect(looked[0]).toMatchObject({ model: "eyes", options: { temperature: 0.2 } });
    expect(looked[0]!.messages[0]!.content).toMatch(/Never write such content about a minor[\s\S]*take them seriously\.$/);
    expect(said().at(-1)!.messages.at(-1)!.content).toBe("Picture: pier.jpg. You can't see it here; another model looked at it for you and wrote:\n```\nA picture of pier.\n```\n\nWhere is this?");
    expect(await storage.list(sightType)).toEqual([{ id: last(id).pictures[0]!.id, text: "A picture of pier.", model: "eyes" }]);
    await startData(storage);
    await openChat(id);
    await send(id, persona, "And when?");
    expect(asked.filter(isDescribing)).toHaveLength(1);
    expect(said().at(-1)!.messages[1]!.content).toContain("A picture of pier.");
  });

  it("answers all the same when nobody could describe it, and says so", async () => {
    asked = fakeOllama((a) => (isDescribing(a) ? { status: 500, error: "out of memory" } : reply(a)), { models: ["tiny", "eyes"], sees: ["eyes"] });
    await chooseEyes(ref("eyes"));
    const id = begin();
    await send(id, persona, "Look", [], [await photo("pier")]);
    expect(last(id, "persona")).toMatchObject({ text: "I see.", end: "done" });
    expect(useChats.getState().failed.get(id)).toEqual({ trouble: "undescribed", detail: "out of memory" });
    asked = fakeOllama(reply, { models: ["tiny", "eyes"], sees: ["eyes"] });
    await tryAgain(id, persona);
    expect(useChats.getState().failed.size).toBe(0);
    expect(said().at(-1)!.messages.at(-1)!.content).toContain("A picture of pier.");
  });

  it("loses its helper with the helper's server", async () => {
    await chooseEyes(ref("eyes"));
    await startData(storage);
    expect(useModels.getState().eyes).toEqual(ref("eyes"));
    await disconnect(ref("eyes").connection);
    expect(useModels.getState().eyes).toBeNull();
    expect(useModels.getState().usual).toBeNull();
  });
});

it("goes by what a service says of a model until it was checked", async () => {
  await check(ref("tiny"));
  useModels.setState((m) => ({ offered: new Map([[ref("a").connection, [{ id: "a", elsewhere: false, pictures: true }, { id: "tiny", elsewhere: false, pictures: true }, { id: "b", elsewhere: false }]]]), known: m.known }));
  expect(["a", "b", "tiny"].map((m) => canSee(ref(m)))).toEqual([true, false, false]);
});

it("waits with what is typed; what nobody waits for any more goes after a day", async () => {
  const id = begin();
  const key = unsentKey(chatOf(id)!);
  const pier: Pictured = await photo("pier");
  setUnsentPictures(key, [pier, { ...pier, id: "lost" }]);
  await keepUnsent();
  expect(await storage.list(unsentType)).toHaveLength(1);
  await storage.put(unsentPictureType, { ...unsentPictureType.fresh("old"), at: Date.now() - 25 * 3_600_000 });
  await storage.put(unsentPictureType, { ...unsentPictureType.fresh("new"), at: Date.now() });
  await startData(storage);
  expect(useChats.getState().unsentPictures.get(key)).toEqual([pier]);
  expect((await storage.list(unsentPictureType)).map((p) => p.id).sort()).toEqual([pier.id, "new"].sort());
  await deletePersona(persona);
  expect((await storage.list(unsentPictureType)).map((p) => p.id)).toEqual(["new"]);
});

it("another chat from here has pictures of its own, and each goes with its chat", async () => {
  await chooseEyes(ref("eyes"));
  const id = begin();
  await send(id, persona, "Look", [], [await photo("pier")]);
  await quiet();
  const other = (await branch(last(id).id, "Pier"))!;
  expect(last(other).pictures[0]!.id).toMatch(new RegExp(`^${other}/`));
  expect(await storage.list(pictureType)).toHaveLength(2);
  await deleteChat(id);
  expect((await storage.list(pictureType)).map((p) => p.id)).toEqual([last(other).pictures[0]!.id]);
  expect((await storage.list(sightType)).map((p) => p.id)).toEqual([last(other).pictures[0]!.id]);
  await deleteChat(other);
  expect([...(await storage.list(pictureType)), ...(await storage.list(sightType)), ...(await storage.list(messageType))]).toEqual([]);
});

it("gives the pictures and words back when there is no room to keep them", async () => {
  const id = begin();
  const key = unsentKey(chatOf(id)!);
  const pier = await photo("pier");
  const put = storage.put;
  storage.put = async (type, record) => {
    if (type.collection === "pictures") throw new DOMException("Full", "QuotaExceededError");
    return put(type, record);
  };
  await send(id, persona, "Look", [], [pier]);
  const { unsent, unsentPictures, failed, chats } = useChats.getState();
  expect([unsent.get(key), unsentPictures.get(key), failed.get(id)?.trouble, chats.length]).toEqual(["Look", [pier], "unsaved", 0]);
  expect(await storage.list(unsentPictureType)).toHaveLength(1);
});

