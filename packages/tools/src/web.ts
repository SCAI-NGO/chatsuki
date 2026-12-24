// SPDX-License-Identifier: AGPL-3.0-or-later
import { askJson, ServerError } from "@chatsuki/models";

export const webServiceIds = ["ollama", "nano-gpt"] as const;
export type WebServiceId = (typeof webServiceIds)[number];
export const isWebService = (v: unknown): v is WebServiceId => webServiceIds.includes(v as WebServiceId);

/** Services that search the web and read pages. As tried in Chatsundere, neither answers a web page's calls itself. */
export const webServices: Readonly<Record<WebServiceId, { name: string; address: string; /** Where to get a key. */ keys: string }>> = {
  ollama: { name: "Ollama Cloud", address: "https://ollama.com", keys: "https://ollama.com/settings/keys" },
  "nano-gpt": { name: "nano-gpt", address: "https://nano-gpt.com", keys: "https://nano-gpt.com/api" },
};

/** What searches. nano-gpt passes a search on to one of several. */
export interface Searcher {
  /** Kept in the settings. */
  id: string;
  service: WebServiceId;
  name: string;
  /** What nano-gpt calls it. */
  provider?: string;
}
/** In the order in which one is taken if nobody chose. */
export const searchers: readonly Searcher[] = [
  { id: "ollama", service: "ollama", name: "Ollama" },
  { id: "nano-gpt/linkup", service: "nano-gpt", name: "Linkup", provider: "linkup" },
  { id: "nano-gpt/brave", service: "nano-gpt", name: "Brave", provider: "brave" },
  { id: "nano-gpt/exa", service: "nano-gpt", name: "Exa", provider: "exa" },
];

/** What it takes to ask a service. */
export interface WebAccess {
  key: string;
  /** Makes the calls; see `Server` in @chatsuki/models. */
  fetch: typeof fetch;
}

export interface Found {
  title: string;
  address: string;
  /** What the page says about it, cut short. */
  text: string;
}
const mostFound = 8;
const mostText = 600;
const seconds = 45;

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => typeof x === "object" && x !== null) : []);

async function ask(service: WebServiceId, { key, fetch }: WebAccess, path: string, body: object, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const late = AbortSignal.timeout(seconds * 1000);
  try {
    return await askJson({ address: webServices[service].address, key, fetch }, path, body, signal ? AbortSignal.any([signal, late]) : late);
  } catch (e) {
    if (late.aborted && !signal?.aborted) throw new ServerError("unreachable");
    throw e;
  }
}

/** Searches the web. */
export async function search({ service, provider }: Searcher, access: WebAccess, query: string, signal?: AbortSignal): Promise<Found[]> {
  const said =
    service === "ollama"
      ? await ask(service, access, "/api/web_search", { query, max_results: mostFound }, signal)
      : await ask(service, access, "/api/web", { query, provider, outputType: "searchResults" }, signal);
  const found = service === "ollama" ? said.results : said.data;
  // Ollama says null where it found nothing.
  if (found !== null && !Array.isArray(found)) throw new ServerError("stranger", 200);
  return list(found)
    .map((f) => ({ title: text(f.title).replace(/\s+/g, " ").trim(), address: text(f.url), text: text(f.content).replace(/\s+/g, " ").trim().slice(0, mostText) }))
    .filter((f) => /^https?:\/\//.test(f.address))
    .slice(0, mostFound);
}

/** Has a service open a page and gives its text. */
export async function readPage(service: WebServiceId, access: WebAccess, address: string, signal?: AbortSignal): Promise<{ title: string; text: string }> {
  if (service === "ollama") {
    const said = await ask(service, access, "/api/web_fetch", { url: address }, signal);
    return { title: text(said.title).trim(), text: text(said.content).trim() };
  }
  const page = list((await ask(service, access, "/api/scrape-urls", { urls: [address] }, signal)).results)[0];
  if (!page) throw new ServerError("stranger", 200);
  if (page.success === false) throw new ServerError("refused", 200, text(page.error));
  return { title: text(page.title).trim(), text: (text(page.markdown) || text(page.content)).trim() };
}
