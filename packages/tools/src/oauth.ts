// SPDX-License-Identifier: AGPL-3.0-or-later
// Signing in to an MCP server with OAuth 2.1, as a page without a secret: where to go (RFC 9728, RFC 8414), who asks
// (RFC 7591, or a metadata document), the way there and back (RFC 6749 with RFC 7636, 8707 and 9207), and renewing.
import { ServerError } from "@chatsuki/models";

export type SignInProblem =
  /** The server says nothing about signing in. */
  | "none"
  /** What it says can't be right, or isn't safe. */
  | "wrong"
  /** It takes only apps that its owner has entered. */
  | "stranger"
  /** The person said no, or the server did. */
  | "declined"
  /** What came back isn't an answer to this question. */
  | "other"
  /** The access has ended for good. */
  | "ended";
export class SignInError extends Error {
  readonly problem: SignInProblem;
  constructor(problem: SignInProblem, detail = "") {
    super(detail);
    this.name = "SignInError";
    this.problem = problem;
  }
}

/** An access as it is kept. */
export interface SignIn {
  issuer: string;
  token: string;
  client: string;
  /** Some servers give one also to those who can't keep it; then they want it back. */
  secret: string;
  /** What the access is for. */
  resource: string;
  access: string;
  /** Empty: when the access ends, somebody has to sign in again. */
  refresh: string;
  /** When the access ends; null: nobody said. */
  ends: number | null;
  /** When it was given. Of two, the later one is good. */
  at: number;
}

/** Makes a call; it may ask the person first whether that address may be called. */
export type Reach = (address: string, init: RequestInit) => Promise<Response>;
type Json = Record<string, unknown>;
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);

const atHome = (url: URL) => url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
/** An address a secret may go to, or that a person may be sent to. */
function safe(address: string): string {
  let url: URL | undefined;
  try {
    url = new URL(address);
  } catch {
    // Said below.
  }
  if (!url || !(url.protocol === "https:" || (url.protocol === "http:" && atHome(url))) || url.username || url.password) throw new SignInError("wrong", address.slice(0, 200));
  return address;
}

async function read(response: Response): Promise<Json> {
  const said: unknown = await response.json().catch(() => undefined);
  return typeof said === "object" && said !== null && !Array.isArray(said) ? (said as Json) : {};
}
const time = () => AbortSignal.timeout(20_000);
const plain = { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store" } as const;
/** A document that may not be there. */
async function look(reach: Reach, address: string): Promise<Json | undefined> {
  let response: Response;
  try {
    response = await reach(safe(address), { ...plain, headers: { Accept: "application/json" }, signal: time() });
  } catch (e) {
    // Whoever has to be asked first is asked, and everything begins anew.
    if (e instanceof SignInError || (e instanceof ServerError && e.trouble !== "unreachable" && e.trouble !== "refused")) throw e;
    return undefined;
  }
  const said = await read(response);
  return response.ok && Object.keys(said).length > 0 ? said : undefined;
}

/** What a server says about signing in where it lets nobody in: `Bearer resource_metadata="…", scope="…"`. */
export function challengeOf(header: string): Record<string, string> {
  const found: Record<string, string> = {};
  // Not a word within quotes.
  const from = /(?:^|,)\s*bearer(?=\s|$)/i.exec(header.replace(/"(?:[^"\\]|\\.)*"/g, (quoted) => "_".repeat(quoted.length)));
  if (!from) return found;
  const pair = /[\s,]*([a-z0-9_-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s",]+))/iy;
  pair.lastIndex = from.index + from[0].length;
  for (let m = pair.exec(header); m; m = pair.exec(header)) found[m[1]!.toLowerCase()] ??= m[2]?.replace(/\\(.)/g, "$1") ?? m[3]!;
  return found;
}

export interface SignInPlace {
  issuer: string;
  resource: string;
  authorize: string;
  token: string;
  register: string;
  /** It reads who is asking from a document at the asker's own address. */
  readsDocument: boolean;
  /** It says who it is with its answer. */
  namesItself: boolean;
  scope: string;
}

const bare = (address: string) => {
  const url = new URL(address);
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
};
/** Whether what a server calls itself covers the address the person typed: the same one, or one above it. */
const covers = (resource: string, address: string) => {
  try {
    return bare(address) === bare(resource) || bare(address).startsWith(`${bare(resource)}/`);
  } catch {
    return false;
  }
};

/** Finds out where to sign in for a server. */
export async function findSignIn(address: string, challenge: string, reach: Reach): Promise<SignInPlace> {
  safe(address);
  const { origin, pathname } = new URL(address);
  const said = challengeOf(challenge);
  const path = pathname.replace(/\/+$/, "");
  const known = `${origin}/.well-known/oauth-protected-resource`;
  let about: Json | undefined;
  for (const at of [...new Set([said.resource_metadata, `${known}${path}`, known])]) if (at) about ??= await look(reach, at);
  if (about && !covers(text(about.resource), address)) throw new SignInError("wrong", text(about.resource).slice(0, 200));
  // Servers from before that document existed are their own place to sign in.
  const issuer = about ? texts(about.authorization_servers)[0] : origin;
  if (!issuer) throw new SignInError("wrong");
  const at = new URL(safe(issuer));
  const below = at.pathname.replace(/\/+$/, "");
  let meta: Json | undefined;
  for (const doc of [...new Set([`${at.origin}/.well-known/oauth-authorization-server${below}`, `${at.origin}/.well-known/openid-configuration${below}`, `${at.origin}${below}/.well-known/openid-configuration`])]) meta ??= await look(reach, doc);
  if (!meta) throw new SignInError("none");
  // Otherwise one server could have people sign in at another one in its name.
  if (text(meta.issuer) !== issuer && !(!about && text(meta.issuer).replace(/\/$/, "") === issuer)) throw new SignInError("wrong", text(meta.issuer).slice(0, 200));
  if (!texts(meta.code_challenge_methods_supported).includes("S256")) throw new SignInError("wrong", "PKCE");
  const wanted = (said.scope ?? texts(about?.scopes_supported).join(" ")).split(/\s+/).filter(Boolean);
  // What lets an access be renewed; asked for only beside something else.
  if (wanted.length > 0 && texts(meta.scopes_supported).includes("offline_access") && !wanted.includes("offline_access")) wanted.push("offline_access");
  return {
    issuer: text(meta.issuer),
    resource: about ? text(about.resource) : `${origin}${pathname}`,
    authorize: safe(text(meta.authorization_endpoint)),
    token: safe(text(meta.token_endpoint)),
    register: meta.registration_endpoint ? safe(text(meta.registration_endpoint)) : "",
    readsDocument: meta.client_id_metadata_document_supported === true,
    namesItself: meta.authorization_response_iss_parameter_supported === true,
    scope: wanted.join(" "),
  };
}

const letters = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = () => letters(crypto.getRandomValues(new Uint8Array(32)));

export interface Asker {
  name: string;
  /** Where the answer comes to. */
  back: string;
  /** Where a document about the asker lies that everybody can read; empty: nowhere. */
  document: string;
}

/** Who asks, as the server knows it. Entering oneself comes first: the document is of use only where the server can reach it, and an app at home it can't. */
async function introduce(place: SignInPlace, { name, back, document }: Asker, reach: Reach): Promise<{ client: string; secret: string }> {
  if (place.register) {
    const response = await reach(place.register, {
      ...plain,
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ client_name: name, redirect_uris: [back], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", application_type: "web", ...(place.scope && { scope: place.scope }) }),
      signal: time(),
    });
    const said = await read(response);
    if (response.ok && text(said.client_id)) return { client: text(said.client_id), secret: text(said.client_secret) };
  }
  if (place.readsDocument && document) return { client: document, secret: "" };
  throw new SignInError("stranger");
}

/** Where to send the person, and what to do with the answer. Nothing of it is kept: whoever leaves the page begins anew. */
export async function beginSignIn(place: SignInPlace, asker: Asker, reach: Reach): Promise<{ address: string; state: string; finish(answer: string): Promise<SignIn> }> {
  const { client, secret } = await introduce(place, asker, reach);
  const [state, verifier] = [random(), random()];
  const address = new URL(place.authorize);
  const set = { response_type: "code", client_id: client, redirect_uri: asker.back, state, code_challenge: letters(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))), code_challenge_method: "S256", resource: place.resource, ...(place.scope && { scope: place.scope }) };
  for (const [key, value] of Object.entries(set)) address.searchParams.set(key, value);
  return {
    address: address.href,
    state,
    /** `answer`: what stands behind the "?" of the address the person came back to. */
    async finish(answer) {
      const said = new URLSearchParams(answer);
      if (said.get("state") !== state) throw new SignInError("other");
      const from = said.get("iss");
      if (from === null ? place.namesItself : from !== place.issuer) throw new SignInError("other");
      const code = said.get("code");
      if (!code) throw new SignInError("declined", said.get("error_description") ?? said.get("error") ?? "");
      return fetchAccess({ issuer: place.issuer, token: place.token, client, secret, resource: place.resource }, { grant_type: "authorization_code", code, redirect_uri: asker.back, code_verifier: verifier }, "", reach);
    },
  };
}

type Holder = Pick<SignIn, "issuer" | "token" | "client" | "secret" | "resource">;
async function fetchAccess(holder: Holder, ask: Record<string, string>, refresh: string, reach: Reach): Promise<SignIn> {
  const at = Date.now();
  let response: Response;
  try {
    response = await reach(safe(holder.token), {
      ...plain,
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ ...ask, client_id: holder.client, ...(holder.secret && { client_secret: holder.secret }), resource: holder.resource }).toString(),
      signal: time(),
    });
  } catch (e) {
    throw e instanceof ServerError || e instanceof SignInError ? e : new ServerError("unreachable");
  }
  const said = await read(response);
  const access = text(said.access_token);
  if (!response.ok || !access) {
    if (["invalid_grant", "invalid_client", "unauthorized_client"].includes(text(said.error))) throw new SignInError("ended", text(said.error_description));
    throw new ServerError(response.status === 429 || response.status >= 500 ? "busy" : "refused", response.status, text(said.error_description) || text(said.error));
  }
  if (text(said.token_type).toLowerCase() !== "bearer") throw new SignInError("wrong", text(said.token_type).slice(0, 50));
  const lasts = Number(said.expires_in);
  return { ...holder, access, refresh: text(said.refresh_token) || refresh, ends: lasts > 0 ? at + lasts * 1_000 : null, at };
}

/** A new access for the old one. Many servers take each `refresh` only once: two at the same time end it for both. */
export const renew = (signIn: SignIn, reach: Reach): Promise<SignIn> => fetchAccess(signIn, { grant_type: "refresh_token", refresh_token: signIn.refresh }, signIn.refresh, reach);
