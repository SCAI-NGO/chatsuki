// SPDX-License-Identifier: AGPL-3.0-or-later

const written = /https?:\/\/[^\s<>"'`|\\^{}]+|(?<![\w@./-])(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s<>"'`|\\^{}]*)?/giu;

/** One page however its address is written; undefined: it is no address of a web page. */
export function pageOf(address: string): string | undefined {
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(address) ? address : `https://${address}`);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return undefined;
    return url.host + url.pathname.replace(/\/+$/, "") + url.search;
  } catch {
    return undefined;
  }
}

/** The pages whose addresses stand in a text, also without "https://" in front, and in Markdown's links. */
export function pagesIn(text: string): Set<string> {
  const pages = new Set<string>();
  const add = (address: string) => {
    const page = pageOf(address);
    if (page) pages.add(page);
  };
  for (const [found] of text.matchAll(written)) {
    // What ends a sentence or a link ends no address, but an address may hold brackets: both are meant.
    const bare = found.replace(/[.,;:!?*_~\]]+$/, "");
    add(bare);
    let open = bare;
    while (/\)[^)]*$/.test(open) && (open.match(/\)/g)?.length ?? 0) > (open.match(/\(/g)?.length ?? 0)) open = open.slice(0, open.lastIndexOf(")"));
    add(open.replace(/[.,;:!?*_~\]]+$/, ""));
  }
  return pages;
}
