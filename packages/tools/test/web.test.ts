// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { pageOf, pagesIn, readPage, search, searchers } from "../src/index.ts";

const [ollama, linkup] = searchers as [(typeof searchers)[0], (typeof searchers)[0]];
const answering = (body: unknown, status = 200) => {
  const asked: { to: string; body: unknown; headers: Record<string, string> }[] = [];
  const fetch = (async (to: string, init: RequestInit) => {
    asked.push({ to, body: JSON.parse(init.body as string), headers: init.headers as Record<string, string> });
    return Response.json(body, { status });
  }) as unknown as typeof globalThis.fetch;
  return { asked, access: { key: "k", fetch } };
};

describe("searching", () => {
  it("asks Ollama", async () => {
    const { asked, access } = answering({ results: [{ title: " Harbour\nlights ", url: "https://example.org/a", content: "x".repeat(900) }, { title: "Odd", url: "javascript:alert(1)" }] });
    const found = await search(ollama, access, "harbour");
    expect(asked[0]).toMatchObject({ to: "https://ollama.com/api/web_search", body: { query: "harbour" }, headers: { Authorization: "Bearer k" } });
    expect(found).toEqual([{ title: "Harbour lights", address: "https://example.org/a", text: "x".repeat(600) }]);
    expect(await search(ollama, answering({ results: null }).access, "nothing")).toEqual([]);
  });
  it("asks one of those behind nano-gpt", async () => {
    const { asked, access } = answering({ data: [{ title: "A", url: "https://example.org/a", content: "b" }] });
    expect(await search(linkup, access, "harbour")).toHaveLength(1);
    expect(asked[0]).toMatchObject({ to: "https://nano-gpt.com/api/web", body: { query: "harbour", provider: "linkup", outputType: "searchResults" } });
  });
  it("says what is wrong", async () => {
    await expect(search(ollama, answering({ error: "unauthorized" }, 401).access, "a")).rejects.toMatchObject({ trouble: "key" });
    await expect(search(ollama, answering({ something: 1 }).access, "a")).rejects.toMatchObject({ trouble: "stranger" });
  });
});

describe("a page", () => {
  it("comes from either service", async () => {
    expect(await readPage("ollama", answering({ title: "T", content: " words " }).access, "https://example.org")).toEqual({ title: "T", text: "words" });
    const { asked, access } = answering({ results: [{ url: "https://example.org", success: true, markdown: "# Words" }] });
    expect(await readPage("nano-gpt", access, "https://example.org")).toEqual({ title: "", text: "# Words" });
    expect(asked[0]).toMatchObject({ to: "https://nano-gpt.com/api/scrape-urls", body: { urls: ["https://example.org"] } });
    await expect(readPage("nano-gpt", answering({ results: [{ success: false, error: "blocked" }] }).access, "https://example.org")).rejects.toMatchObject({ trouble: "refused", detail: "blocked" });
  });
});

describe("addresses in a text", () => {
  it("are found as people and models write them", () => {
    const pages = pagesIn("See https://Example.org/a/, [this](https://example.org/b?x=1#there) and (www.example.net/c). Also example.com! https://example.org/wiki/Moon_(goddess)");
    for (const page of ["https://example.org/a", "http://example.org/a/", "https://example.org/b?x=1", "https://www.example.net/c", "example.com", "https://example.com/", "https://example.org/wiki/Moon_(goddess)"]) expect(pages, page).toContain(pageOf(page));
  });
  it("aren't made up", () => {
    const pages = pagesIn("Write to someone@example.org about https://example.org/a");
    for (const page of ["https://example.org/a?secret=1", "https://example.org/", "https://a.example.org/a"]) expect(pages.has(pageOf(page)!), page).toBe(false);
    expect(pageOf("file:///etc/passwd")).toBeUndefined();
    expect(pageOf("https://me:pw@example.org")).toBeUndefined();
  });
});
