// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { derive } from "../storage/kdf";
import { fixture, tarGz, zip } from "../test/archives";
import { UnreadableFile } from "./archive";
import { nearestSpot, stepFrom } from "./chatsundere";
import { ownPersona, parcelFrom } from "./foreign";
import { openExport } from "./open";
import { countsOf, type Parcel } from "./parcel";

const start = Date.UTC(2026, 5, 1, 9);
const parcelIn = async (file: File): Promise<Parcel> => {
  const opened = await openExport(file);
  if (opened.kind !== "parcel") throw new Error(opened.kind);
  return opened.parcel;
};
const foreignIn = async (file: File) => {
  const opened = await openExport(file);
  if (opened.kind !== "foreign") throw new Error(opened.kind);
  return opened.foreign;
};
const note = (p: Parcel, title: string) => p.notes.find((n) => n.title === title);

describe("Chatsundere", () => {
  it("is read whole, and what has no place here is counted", async () => {
    const parcel = await parcelIn(fixture("account.tar.gz"));
    // The chat in which nobody said anything isn't one.
    expect(countsOf(parcel)).toEqual({ personas: 2, chats: 2, messages: 3, pictures: 1, vaults: 4, notes: 9 });
    expect(parcel.left).toEqual({ media: 1, voices: 1, services: 1, summaries: 1, looks: 1, drafts: 1 });
    expect(parcel.missing).toEqual(["lost.jpg · Mara · The harbour"]);
    expect(parcel.general).toEqual({ instructions: "Be brief.", aboutMe: "Likes lighthouses." });
  });

  it("keeps a persona as it was set", async () => {
    const { personas, pictures } = await parcelIn(fixture("account.tar.gz"));
    expect(personas[0]).toMatchObject({
      id: "mara", name: "Mara", tagline: "Knows the tides", spot: "blue", font: "serif", instructions: "You keep the lighthouse.", temperature: 0.7, adult: false, createdAt: start,
      voice: { speaker: "xai/grok-tts", voice: "eve", name: "Eve" },
      model: null,
      deletedAt: null,
    });
    expect(personas[0]!.vaults.map((g) => g.access)).toEqual(["read", "read"]);
    expect(personas[1]).toMatchObject({ name: "Odo", adult: true, voice: null, vaults: [] });
    expect([...pictures.keys()]).toEqual(["mara"]);
  });

  it("keeps a chat with its thoughts, steps, files and bookmarks", async () => {
    const { talks } = await parcelIn(fixture("account.tar.gz"));
    const [harbour, fog] = ["harbour", "fog"].map((id) => talks.find((k) => k.chat.id === id));
    expect(harbour!.chat).toMatchObject({ id: "harbour", persona: "mara", title: "The harbour", named: "user", tip: "h2", vaults: [{ vault: "coast", access: "read" }], createdAt: start, usedAt: start + 2 });
    expect(harbour!.messages).toMatchObject([
      { id: "h1", by: "user", before: null, text: "When is high water?", offset: 120, files: [{ name: "boats.txt", text: "Green boat, red boat." }, { name: "lost.jpg", text: "This picture stayed in the export." }] },
      { id: "h2", by: "persona", before: "h1", text: "At **six**.", thinking: "I look it up.", steps: [{ tool: "search_web", input: { query: "tides" }, result: "High water 06:00", ok: true, at: 0 }] },
    ]);
    expect(harbour!.pictures.get("h1")).toMatchObject([{ name: "pier.jpg", sight: { text: "A pier at dawn.", model: "Chatsundere" } }]);
    expect((await harbour!.pictures.get("h1")![0]!.open()).size).toBe(3);
    expect(harbour!.bookmarks).toMatchObject([{ id: "h2", chat: "harbour", name: "High water" }]);
    expect(fog!.chat).toMatchObject({ title: "How thick is the fog?", named: "start" });
  });

  it("finds the pictures of an answer, and counts what belongs to none", async () => {
    const manifest = { format: "chatsundere/account", version: 1, counts: {} };
    const made = (id: string, kind = "image") => ({ id, chatId: "c", personaId: "p", kind, title: `Drawn ${id}`, fileName: `${id}.png` });
    const parcel = await parcelIn(
      tarGz({
        "manifest.json": manifest,
        "personas.json": [{ id: "p", name: "Mara" }],
        "chats.json": [{ id: "c", personaId: "p", title: "Boats" }],
        "messages.json": [{ id: "m", chatId: "c", role: "persona", createdAt: start, contentBlocks: [{ type: "pill", pillId: "x" }] }],
        "pills.json": [{ id: "x", kind: "tool-call", status: "completed", payload: { name: "generate_image", argumentsJson: "{}", result: "ok", artefactIds: ["a", "gone"] } }],
        "artefacts.json": [made("a"), made("gone"), made("loose"), made("film", "video")],
        "blobs/a.png": new Uint8Array(4),
        "blobs/loose.png": new Uint8Array(4),
      }),
    );
    expect(parcel.talks[0]!.pictures.get("m")).toMatchObject([{ name: "a.png" }]);
    expect(parcel.left).toEqual({ media: 3 });
  });

  it("knows its own tools again under their names there", () => {
    const pill = (name: string, input: object) => stepFrom({ kind: "tool-call", status: "completed", payload: { name, argumentsJson: JSON.stringify(input), result: "Said" } }, 0);
    expect(pill("web_fetch", { url: "https://example.org/tides" })).toMatchObject({ tool: "open_page", input: { address: "https://example.org/tides" } });
    expect(pill("other_tool", { url: "https://example.org" })).toMatchObject({ tool: "other_tool", input: { url: "https://example.org" } });
  });

  it("turns libraries, projects, templates, artefacts and memories into notes", async () => {
    const parcel = await parcelIn(fixture("account.tar.gz"));
    expect(parcel.vaults.map((v) => v.name)).toEqual(["Coast", "Mara – from Chatsundere", "Templates – from Chatsundere", "Novel"]);
    expect(note(parcel, "Tides / basics")).toMatchObject({ id: "tides", vault: "coast", text: "# Tides\n\nTwice a day.", triggers: ["high water"], triggeredByPersona: true });
    expect(note(parcel, "one")).toMatchObject({ vault: "novel", folder: "parts", text: "Once." });
    expect(note(parcel, "Tide table")!.text).toBe("```py\nprint(6)\n```");
    expect(note(parcel, "First night")!.text).toBe("At sea\n\n**Persona:** Ahoy.\n\n**You:** Hello");
    expect(note(parcel, "Memory")).toMatchObject({ folder: "", text: "Robin has a boat." });
    expect(note(parcel, "Version 1")).toMatchObject({ folder: "Earlier", text: "Robin rows." });
    expect(note(parcel, "2026-06")!.text).toBe("- 2026-06-01 (fact): The boat is green.");
    expect(note(parcel, "2026-07")!.text).toBe("- 2026-07-11 [not confirmed]: May sell it.");
  });

  it("opens with its password only", async () => {
    const opened = await openExport(fixture("account-encrypted.tar.gz"), derive);
    if (opened.kind !== "locked") throw new Error(opened.kind);
    expect(await opened.unlock("red boat at dawn")).toBeNull();
    expect((await opened.unlock("green boat at dawn"))!.personas).toHaveLength(2);
  }, 60_000);

  it("reads the files with one persona and one library", async () => {
    const one = await parcelIn(fixture("persona.tar.gz"));
    expect(countsOf(one)).toEqual({ personas: 1, chats: 1, messages: 2, pictures: 1, vaults: 1, notes: 6 });
    expect(one.talks[0]!.chat).toMatchObject({ id: "harbour", persona: one.personas[0]!.id });
    expect(one.pictures.size).toBe(1);
    const library = await parcelIn(fixture("library.tar.gz"));
    expect(countsOf(library)).toEqual({ personas: 0, chats: 0, messages: 0, pictures: 0, vaults: 1, notes: 1 });
  });

  it("isn't taken for whole when something is missing, nor when it is newer", async () => {
    const manifest = { format: "chatsundere/account", version: 1, counts: { chats: 2 } };
    await expect(openExport(tarGz({ "manifest.json": manifest, "chats.json": [{ id: "a" }] }))).rejects.toThrow(UnreadableFile);
    await expect(openExport(tarGz({ "manifest.json": { ...manifest, version: 2, counts: {} } }))).rejects.toThrow(UnreadableFile);
  });

  it("finds the nearest colour", () => {
    expect(nearestSpot("#3b82f6")).toBe("blue");
    expect(nearestSpot("#dc2626")).toBe("crimson");
    expect(nearestSpot("url(x)")).toBe("crimson");
  });
});

describe("Chatsune", () => {
  const manifest = { format: "chatsune/persona", version: 1, exported_at: "2026-06-01T09:00:00Z" };
  const persona = { name: "Wren", tagline: "Sings", system_prompt: "You sing.", nsfw: false, use_memory: true };
  const session = {
    original_id: "s1",
    session_fields: { title: "Songs", created_at: "2026-05-01T09:00:00Z" },
    messages: [
      { id: "1", role: "user", content: "Sing", created_at: "2026-05-01T09:00:00Z", attachments: [{ display_name: "score.png" }] },
      { id: "2", role: "assistant", content: "La", thinking: "Which key?", created_at: "2026-05-01T09:00:05Z" },
      { id: "3", role: "tool", content: "nothing" },
    ],
  };
  const memory = { memory_bodies: [{ content: "Likes D minor.", version: 3 }], journal_entries: [{ content: "Sang twice.", created_at: "2026-05-02T00:00:00Z", state: "committed" }] };

  it("gives a persona with its chats and memories, the same ids each time", async () => {
    const file = () => tarGz({ "manifest.json": manifest, "persona.json": persona, "sessions.json": { sessions: [session, { ...session, original_id: "s2", session_fields: { deleted_at: "2026-05-03" } }] }, "memory.json": memory });
    const parcel = await parcelIn(file());
    expect(countsOf(parcel)).toEqual({ personas: 1, chats: 1, messages: 2, pictures: 0, vaults: 1, notes: 2 });
    expect(parcel.personas[0]).toMatchObject({ name: "Wren", instructions: "You sing.", createdAt: Date.UTC(2026, 4, 1, 9) });
    expect(parcel.talks[0]!.messages).toMatchObject([{ by: "user", text: "Sing", files: [{ name: "score.png" }] }, { by: "persona", text: "La", thinking: "Which key?" }]);
    expect(parcel.left).toEqual({ media: 1 });
    expect((await parcelIn(file())).talks).toEqual(parcel.talks);
  });

  it("gives a library", async () => {
    const parcel = await parcelIn(tarGz({ "manifest.json": { ...manifest, format: "chatsune/knowledge" }, "library.json": { name: "Songs", nsfw: true }, "documents.json": { documents: [{ title: "One", content: "la", trigger_phrases: ["sing"] }] } }));
    expect(parcel.vaults).toMatchObject([{ name: "Songs", adult: true }]);
    expect(parcel.notes).toMatchObject([{ title: "One", text: "la", triggers: ["sing"] }]);
  });
});

/** A chat as ChatGPT writes it. */
const gpt = (id: string, title = "Bread") => {
  const said = (role: string, text: string, more: object = {}) => ({ id: `${role}-${text}`, author: { role }, content: { content_type: "text", parts: [text] }, create_time: 1_780_304_400, status: "finished_successfully", recipient: "all", ...more });
  return {
    conversation_id: id,
    title,
    create_time: 1_780_304_400,
    update_time: 1_780_304_500,
    current_node: "e",
    mapping: {
      root: { id: "root", parent: null, message: null },
      sys: { parent: "root", message: said("system", "hidden") },
      a: { parent: "sys", message: said("user", "How long does it bake?") },
      other: { parent: "a", message: said("assistant", "An answer nobody kept") },
      tool: { parent: "a", message: said("assistant", "print(1)", { recipient: "python", content: { content_type: "code", text: "print(1)" } }) },
      b: { parent: "tool", message: said("assistant", "An hour.") },
      e: { parent: "b", message: said("user", "Look", { content: { content_type: "multimodal_text", parts: [{ content_type: "image_asset_pointer" }, "Look"] } }) },
    },
  };
};

describe("ChatGPT", () => {
  it("gives what was shown last, from the zip or the file in it", async () => {
    for (const file of [zip({ "chat.html": "<p>", "user.json": { id: "x" }, "conversations.json": [gpt("1"), "nonsense"] }), new File([JSON.stringify([gpt("1"), "nonsense"])], "conversations.json")]) {
      const foreign = await foreignIn(file);
      expect(foreign).toMatchObject({ from: "ChatGPT", broken: 1, chats: [{ title: "Bread", left: { media: 1, steps: 1 } }] });
      const parcel = parcelFrom(foreign, new Set(foreign.chats.map((c) => c.id)), null);
      expect(parcel.personas).toMatchObject([{ id: ownPersona("ChatGPT"), name: "ChatGPT" }]);
      expect(parcel.talks[0]!.messages.map((m) => [m.by, m.text, m.files.length])).toEqual([["user", "How long does it bake?", 0], ["persona", "An hour.", 0], ["user", "Look", 1]]);
      expect(parcel.talks[0]!.chat).toMatchObject({ title: "Bread", createdAt: start });
      expect(parcel.left).toEqual({ media: 1, steps: 1, broken: 1 });
    }
  });

  it("brings the pictures that are in the zip, those it drew at the answer", async () => {
    const chat = gpt("1");
    const picture = (id: string) => ({ content_type: "image_asset_pointer", asset_pointer: id });
    Object.assign(chat.mapping.e.message, { content: { content_type: "multimodal_text", parts: [picture("file-service://file-Ab1"), picture("file-service://file-Gone"), "Look"] }, metadata: { attachments: [{ id: "file-Ab1", name: "loaf.png" }] } });
    const said = (role: string, more: object) => ({ id: role, author: { role }, status: "finished_successfully", recipient: "all", ...more });
    Object.assign(chat.mapping, {
      f: { parent: "e", message: said("tool", { content: { content_type: "multimodal_text", parts: [picture("sediment://file_00cd")] } }) },
      g: { parent: "f", message: said("assistant", { content: { content_type: "text", parts: ["Like this?"] } }) },
      h: { parent: "g", message: said("tool", { id: "again", content: { content_type: "multimodal_text", parts: [picture("sediment://file_00ef#p_0")] } }) },
    });
    chat.current_node = "h";
    const foreign = await foreignIn(zip({ "conversations.json": [chat], "file-Ab1-loaf.png": new Uint8Array(5), "user-x/file_00cd-1.webp": new Uint8Array(6), "file_00ef.dat": new Uint8Array(7) }));
    const { talks, left } = parcelFrom(foreign, new Set(foreign.chats.map((c) => c.id)), null);
    const [look, like, last] = talks[0]!.messages.slice(-3);
    expect([look, like, last].map((m) => [m!.by, m!.text, m!.files.length])).toEqual([["user", "Look", 1], ["persona", "Like this?", 0], ["persona", "", 0]]);
    const sizes = await Promise.all([look, like, last].map(async (m) => Promise.all(talks[0]!.pictures.get(m!.id)!.map(async (p) => [p.name, (await p.open()).size]))));
    expect(sizes).toEqual([[["loaf.png", 5]], [["Picture", 6]], [["Picture", 7]]]);
    expect(left).toEqual({ media: 1, steps: 1 });
  });

  it("is put together when it comes in several files, and only what is chosen is taken", async () => {
    const foreign = await foreignIn(zip({ "conversations-000.json": [gpt("1")], "conversations-001.json": [gpt("2", "Soup")] }));
    expect(foreign.chats.map((c) => c.title).sort()).toEqual(["Bread", "Soup"]);
    const soup = foreign.chats.find((c) => c.title === "Soup")!;
    const parcel = parcelFrom(foreign, new Set([soup.id]), "mine");
    expect(parcel.personas).toEqual([]);
    expect(parcel.talks.map((k) => k.chat)).toMatchObject([{ title: "Soup", persona: "mine" }]);
  });

  it("doesn't go round in a ring", async () => {
    const chat = gpt("1");
    chat.mapping.a.parent = "e";
    expect((await foreignIn(new File([JSON.stringify([chat])], "c.json"))).chats[0]!.said).toHaveLength(3);
  });
});

describe("Grok", () => {
  it("follows the answers back from the last one", async () => {
    const response = (id: string, parent: string | null, sender: string, message: string, at: number, more = {}) => ({ response: { _id: id, parent_response_id: parent, sender, message, create_time: { $date: { $numberLong: String(at) } }, ...more } });
    const file = zip({
      "ttl/30d/export_data/x/prod-grok-backend.json": {
        conversations: [
          { conversation: { id: "g", title: "Stars", create_time: "2026-06-01T09:00:00Z", modify_time: "2026-06-01T09:01:00Z" }, responses: [response("1", null, "human", "Which star is that?", start), response("2", "1", "assistant", "A first try", start + 1), response("3", "1", "ASSISTANT", "Vega.", start + 2, { thinking_trace: "Bright." })] },
        ],
      },
      "ttl/30d/export_data/x/prod-mc-auth-mgmt-api.json": { user: {} },
    });
    const foreign = await foreignIn(file);
    expect(foreign).toMatchObject({ from: "Grok", broken: 0, chats: [{ title: "Stars", createdAt: start, said: [{ by: "user", text: "Which star is that?", createdAt: start }, { by: "persona", text: "Vega.", thinking: "Bright." }] }] });
  });
});

it("refuses what is none of them", async () => {
  const others = [new File([], "nothing"), new File(["Dear diary"], "diary.txt"), new File(["[1,2]"], "list.json"), zip({ "a.txt": "x" }), zip({ "package.json": {} }), tarGz({ "a.json": 1 }), tarGz({ "manifest.json": { format: "somebody/else", version: 1 } })];
  for (const file of others) await expect(openExport(file), file.name).rejects.toThrow(UnreadableFile);
});
