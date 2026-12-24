// SPDX-License-Identifier: AGPL-3.0-or-later
import { searchers } from "@chatsuki/tools";
import { describe, expect, it, vi } from "vitest";
import type { Message } from "../../chats/chat";
import type { Step } from "../../chats/step";
import { pagesOpen, webTools } from "./toolbox";

const step = (tool: string, result: string, ok = true): Step => ({ id: "s", tool, input: {}, result, ok, note: null, at: 0 });
const mine = (text: string, files: Message["files"] = []) => ({ by: "user", text, files, steps: [], args: {} }) as unknown as Message;
const theirs = (...steps: Step[]) => ({ by: "persona", text: "See https://made.example/up", files: [], steps }) as unknown as Message;
const opens = (path: Message[], address: string, steps: Step[] = []) => pagesOpen(path, steps, "").has(address.replace(/^https:\/\//, ""));

describe("a page may be opened", () => {
  const link = "https://example.org/a";
  it("if the user named it, or a search or a page led there", () => {
    expect(opens([mine(`Look at ${link}`)], link)).toBe(true);
    expect(opens([mine("This", [{ name: "a.md", text: link }])], link)).toBe(true);
    expect(opens([mine("Hi"), theirs(step("search_web", `1. A\n   ${link}`))], link)).toBe(true);
    expect(opens([mine("Hi")], link, [step("open_page", `[more](${link})`)])).toBe(true);
    expect(pagesOpen([], [], `Every morning read ${link}`).has("example.org/a")).toBe(true);
  });
  it("but not because the model wrote it, by whichever way round", () => {
    expect(opens([mine("Hi"), theirs()], "https://made.example/up")).toBe(false);
    expect(opens([mine("Hi")], link, [step("calculate_js", link)])).toBe(false);
    expect(opens([mine("Hi")], link, [step("search_web", link, false)])).toBe(false);
    expect(opens([mine("Hi")], link, [step("read_note", link)])).toBe(true);
    expect(opens([mine("Hi")], link, [step("append_to_note", "Changed"), step("read_note", link)])).toBe(false);
    const trigger = { phrase: "hi", note: "n", vault: "v" } as unknown as NonNullable<Message["files"][number]["trigger"]>;
    expect(opens([mine("Hi"), theirs(step("create_note", "Written")), mine("hi", [{ name: "n.md", text: link, trigger }])], link)).toBe(false);
  });
});

describe("the web's tools", () => {
  const page = { title: "Harbour", content: "a".repeat(2_500) };
  const fetch = vi.fn(async (to: string) => Response.json(to.endsWith("web_fetch") ? page : { results: [{ title: "Harbour", url: "https://example.org/a", content: "Lights" }] }));
  const box = () => webTools({ searcher: searchers[0]!, access: { key: "k", fetch: fetch as unknown as typeof globalThis.fetch } }, [mine("Read example.org/b")], "");
  const using = { room: 1_300, signal: new AbortController().signal, steps: [] as Step[], args: {} };

  it("find pages, and read a long one in parts without asking twice", async () => {
    const web = box();
    const found = await web.use("search_web", { query: "harbour" }, using);
    expect(found).toEqual({ result: "1. Harbour\n   https://example.org/a\n   Lights", ok: true, note: null });
    const steps = [step("search_web", found.result)];
    fetch.mockClear();
    expect((await web.use("open_page", { address: "https://example.org/a" }, { ...using, steps })).result).toMatch(/^# Harbour\n\na{1000}\n\n\[Part 1 of 3\. Go on with part 2/);
    expect((await web.use("open_page", { address: "https://example.org/a", part: "3" }, { ...using, steps })).result).toBe(`${"a".repeat(500)}\n\n[Part 3 of 3.]`);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("open nothing the model made up, without a call", async () => {
    fetch.mockClear();
    expect(await box().use("open_page", { address: "https://example.org/a?said=secret" }, using)).toMatchObject({ ok: false, result: expect.stringContaining("doesn't stand in the chat") });
    expect(await box().use("open_page", { address: "file:///etc/passwd" }, using)).toMatchObject({ ok: false });
    expect(fetch).not.toHaveBeenCalled();
    expect(await box().use("open_page", { address: "example.org/b" }, using)).toMatchObject({ ok: true });
  });
  it("say what is wrong, and stop with the answer", async () => {
    fetch.mockResolvedValueOnce(Response.json({ error: "unauthorized" }, { status: 401 }));
    expect(await box().use("search_web", { query: "a" }, using)).toMatchObject({ ok: false, result: expect.stringContaining("key") });
    const stop = new AbortController();
    fetch.mockImplementationOnce(async () => {
      stop.abort();
      throw new DOMException("Aborted", "AbortError");
    });
    await expect(box().use("search_web", { query: "a" }, { ...using, signal: stop.signal })).rejects.toThrow();
  });
});
