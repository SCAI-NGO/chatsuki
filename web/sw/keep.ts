// SPDX-License-Identifier: AGPL-3.0-or-later
// Keeping a build's files and handing them out. Any script of this origin can write the browser's cache, so a file
// counts only while its bytes are those the build listed. The list stands in the worker's own script, which no page
// reaches.
import { type Build, policyFor } from "./shell";

/** As much of the browser's cache as this needs. */
export interface Kept {
  match(path: string): Promise<Response | undefined>;
  put(path: string, response: Response): Promise<void>;
  delete(path: string): Promise<boolean>;
}
export interface Store {
  open(name: string): Promise<Kept>;
  keys(): Promise<string[]>;
  delete(name: string): Promise<boolean>;
}
type Fetch = (path: string) => Promise<Response>;

export const prefix = "chatsuki-app-";

async function sha256(bytes: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The file's bytes if they are the build's. */
async function checked(answer: Response | undefined, sha: string): Promise<ArrayBuffer | undefined> {
  if (answer?.status !== 200) return undefined;
  const bytes = await answer.arrayBuffer();
  return (await sha256(bytes)) === sha ? bytes : undefined;
}

/** Never with the headers it was kept with: they could be changed as well. */
const answerWith = (build: Build, path: string, bytes: ArrayBuffer) =>
  new Response(bytes, { headers: { ...build.headers.always, "Content-Security-Policy": policyFor(build.headers, path), "Content-Type": build.files[path]!.type } });

/**
 * Keeps a whole build, or fails. What an older one has already isn't loaded again; of what comes later, only that is
 * taken along.
 */
export async function keepBuild(store: Store, build: Build, fetchIt: Fetch): Promise<void> {
  const older = await Promise.all((await store.keys()).filter((n) => n.startsWith(prefix) && n !== build.name).map((n) => store.open(n)));
  const cache = await store.open(build.name);
  await Promise.all(
    Object.entries(build.files).map(async ([path, { sha256: sha, later }]) => {
      let bytes: ArrayBuffer | undefined;
      for (const from of [cache, ...older]) bytes ??= await checked(await from.match(path), sha);
      if (!bytes && later) return;
      bytes ??= await checked(await fetchIt(path), sha);
      if (!bytes) throw new Error(`The server's ${path} is not this build's.`);
      await cache.put(path, answerWith(build, path, bytes));
    }),
  );
}

/** Deletes the files of every other build. */
export async function dropOthers(store: Store, build: Build): Promise<void> {
  await Promise.all((await store.keys()).filter((n) => n.startsWith(prefix) && n !== build.name).map((n) => store.delete(n)));
}

/**
 * A file of the build: the kept one, without asking the server. Where it is missing or was changed, what the server
 * sends, which is kept if it is the build's.
 */
export async function answer(store: Store, build: Build, path: string, fetchIt: () => Promise<Response>): Promise<Response> {
  const { sha256: sha } = build.files[path]!;
  const cache = await store.open(build.name);
  const kept = await cache.match(path);
  const bytes = await checked(kept, sha);
  if (bytes) return answerWith(build, path, bytes);
  if (kept) await cache.delete(path);
  const fresh = await fetchIt().catch(() => Response.error());
  const loaded = await checked(fresh.clone(), sha);
  if (!loaded) return fresh;
  // A full disk is no reason not to hand it out.
  await cache.put(path, answerWith(build, path, loaded)).catch(() => {});
  return answerWith(build, path, loaded);
}
