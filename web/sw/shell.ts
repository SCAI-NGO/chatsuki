// SPDX-License-Identifier: AGPL-3.0-or-later
// What the app's service worker keeps and answers: the app's own files, and nothing else. Shared by the worker
// (worker.ts) and the build that lists its files (vite.config.ts), so it uses nothing of the DOM or of Node.

/** A file of the build. `later`: large, or seldom needed whole, so it is kept once somebody uses it. */
export interface Listed {
  sha256: string;
  type: string;
  later?: true;
}

/** One build: its cache's name, its files by path, and the headers the server sends them with. */
export interface Build {
  name: string;
  files: Record<string, Listed>;
  headers: Headers;
}

/** The files to keep, of all those the build has made. What the server answers by itself is asked for each time. */
export const keepable = (built: readonly string[]): string[] => built.filter((name) => !/^(sw\.js|server\.json|\.well-known\/.*|.*\.md)$/.test(name));

/** Fonts come in some 280 parts, of which a page needs a few; the runtime for speech and meaning is 14 MB. */
export const isForLater = (path: string): boolean => /\.(woff2?|ttf|wasm|onnx)$/.test(path);

const types: Record<string, string> = {
  html: "text/html",
  js: "text/javascript",
  mjs: "text/javascript",
  css: "text/css",
  json: "application/json",
  svg: "image/svg+xml",
  png: "image/png",
  webp: "image/webp",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  wasm: "application/wasm",
  onnx: "application/octet-stream",
};

/** A kept file's content type. One of another kind stops the build rather than go without. */
export function contentType(path: string): string {
  const type = types[path.slice(path.lastIndexOf(".") + 1)];
  if (!type) throw new Error(`The service worker has no content type for ${path}.`);
  return type;
}

/** What to do with a request: answer it with a file of the build, with the app's page, or stay out of it. */
export function route(request: { url: string; method: string; mode: string }, origin: string, files: Readonly<Record<string, Listed>>): string | undefined {
  const { origin: from, pathname } = new URL(request.url);
  if (request.method !== "GET" || from !== origin) return undefined;
  if (Object.hasOwn(files, pathname)) return pathname;
  // Every address of the app is its one page. A file, or something the server answers by itself, is none of them.
  const isFile = /\.[^/]*$/.test(pathname) || /^\/(model\/|\.well-known\/|healthz$|LICENSE$)/.test(pathname);
  return request.mode === "navigate" && !isFile ? "/index.html" : undefined;
}

/** The headers the server sends: the same for every file but the policy, of which the first that fits applies. */
export interface Headers {
  always: Record<string, string>;
  policies: { path?: string; matching?: string; policy: string }[];
}

/** Reads them from the web server's configuration (deploy/nginx.conf), so that they stand in one place only. */
export function headersIn(conf: string): Headers {
  const map = /map \$uri \$content_security_policy \{\n([\s\S]*?)\n\}/.exec(conf)?.[1];
  const policies = [...(map ?? "").matchAll(/^ *(?:default|"([^"]+)") "([^"]+)";$/gm)].map(([, key, policy]) =>
    key === undefined ? { policy: policy! } : key.startsWith("~") ? { matching: key.slice(1), policy: policy! } : { path: key, policy: policy! },
  );
  // As nginx: what is named applies before what only matches, and the default last.
  const rank = (p: Headers["policies"][number]) => (p.path ? 0 : p.matching ? 1 : 2);
  policies.sort((a, b) => rank(a) - rank(b));
  // Those of the whole server stand four spaces in; a single place's stand deeper.
  const always = Object.fromEntries([...conf.matchAll(/^ {4}add_header ([\w-]+) (?:"([^"]*)"|([^\s"$;]+)) always;$/gm)].map(([, name, quoted, plain]) => [name!, quoted ?? plain!]));
  if (!policies.some((p) => !p.path && !p.matching) || Object.keys(always).length === 0) throw new Error("The web server's configuration doesn't say its headers the way the service worker reads them.");
  return { always, policies };
}

export const policyFor = ({ policies }: Headers, path: string): string => policies.find((p) => (p.path ? p.path === path : !p.matching || new RegExp(p.matching).test(path)))!.policy;
