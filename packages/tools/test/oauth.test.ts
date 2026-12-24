// SPDX-License-Identifier: AGPL-3.0-or-later
import { ServerError } from "@chatsuki/models";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { beginSignIn, challengeOf, findSignIn, renew, type Reach, type SignIn } from "../src/index.ts";

const address = "https://mcp.example/mcp/7";
const about = { resource: address, authorization_servers: ["https://id.example/team"], scopes_supported: ["notes"] };
const meta = {
  issuer: "https://id.example/team",
  authorization_endpoint: "https://id.example/authorize?x=1",
  token_endpoint: "https://id.example/token",
  registration_endpoint: "https://id.example/register",
  code_challenge_methods_supported: ["S256"],
  scopes_supported: ["notes", "offline_access"],
};
const at = { about: "https://mcp.example/.well-known/oauth-protected-resource/mcp/7", meta: "https://id.example/.well-known/oauth-authorization-server/team" };
type Page = object | ((init: RequestInit) => Response);
const web = (pages: Record<string, Page>) => {
  const asked: { address: string; body: string }[] = [];
  const reach: Reach = async (to, init) => {
    asked.push({ address: to, body: String(init.body ?? "") });
    expect(init).toMatchObject({ redirect: "error", credentials: "omit" });
    const page = pages[to];
    return !page ? new Response("", { status: 404 }) : typeof page === "function" ? page(init) : Response.json(page);
  };
  return { asked, reach };
};
const usual = { [at.about]: about, [at.meta]: meta, "https://id.example/register": { client_id: "c1" } };
const asker = { name: "Chatsuki", back: "https://chat.example/signed-in", document: "https://chat.example/oauth.json" };

it("reads what a server says at the door", () => {
  expect(challengeOf('Basic realm="a, bearer b", Bearer error="invalid_token", scope="a b", resource_metadata="https://a/\\"x"')).toEqual({ error: "invalid_token", scope: "a b", resource_metadata: 'https://a/"x' });
  expect(challengeOf('Bearer resource_metadata=https://a/b , DPoP algs="x"')).toEqual({ resource_metadata: "https://a/b" });
  expect(challengeOf("Bearer")).toEqual({});
  expect(challengeOf("")).toEqual({});
});

describe("finds where to sign in", () => {
  it("by the well-known paths, or where the server points", async () => {
    expect(await findSignIn(address, "", web(usual).reach)).toMatchObject({ issuer: meta.issuer, resource: address, scope: "notes offline_access", namesItself: false });
    const { asked, reach } = web({ "https://mcp.example/meta": about, [at.meta]: meta });
    expect(await findSignIn(address, 'Bearer resource_metadata="https://mcp.example/meta", scope="read"', reach)).toMatchObject({ scope: "read offline_access" });
    expect(asked[0]!.address).toBe("https://mcp.example/meta");
  });
  it("at the server itself, where it is from before that", async () => {
    const own = { ...meta, issuer: "https://mcp.example" };
    expect(await findSignIn(address, "", web({ "https://mcp.example/.well-known/oauth-authorization-server": own }).reach)).toMatchObject({ issuer: "https://mcp.example", scope: "" });
  });
  it.each([
    ["none", {}],
    ["wrong", { ...usual, [at.about]: { ...about, resource: "https://other.example/mcp" } }],
    ["wrong", { ...usual, [at.about]: { ...about, resource: "https://mcp.example/mcp/70" } }],
    ["wrong", { ...usual, [at.meta]: { ...meta, issuer: "https://bank.example" } }],
    ["wrong", { ...usual, [at.meta]: { ...meta, code_challenge_methods_supported: ["plain"] } }],
    ["wrong", { ...usual, [at.meta]: { ...meta, authorization_endpoint: "javascript:alert(1)" } }],
    ["wrong", { ...usual, [at.meta]: { ...meta, token_endpoint: "http://192.168.0.1/token" } }],
    ["wrong", { ...usual, [at.about]: { ...about, authorization_servers: [] } }],
  ])("and stops where something is %s", async (problem, pages) => {
    await expect(findSignIn(address, "", web(pages as Record<string, Page>).reach)).rejects.toMatchObject({ problem });
  });
  it("tells whom somebody has to allow first", async () => {
    await expect(findSignIn(address, "", async () => { throw new ServerError("forbidden", 0, "https://id.example"); })).rejects.toMatchObject({ trouble: "forbidden" });
  });
});

describe("signs in", () => {
  const begin = async (pages: Record<string, Page> = {}, change: object = {}) => {
    const { asked, reach } = web({ ...usual, "https://id.example/token": { access_token: "a1", token_type: "Bearer", refresh_token: "r1", expires_in: 60 }, ...pages });
    const place = await findSignIn(address, "", reach);
    return { asked, reach, ...(await beginSignIn({ ...place, ...change }, asker, reach)) };
  };
  it("there and back", async () => {
    const { asked, address: to, state, finish } = await begin();
    const sent = new URL(to).searchParams;
    expect(Object.fromEntries(sent)).toMatchObject({ x: "1", response_type: "code", client_id: "c1", redirect_uri: asker.back, state, resource: address, code_challenge_method: "S256", scope: "notes offline_access" });
    const signIn = await finish(`?code=k&state=${state}&iss=${encodeURIComponent(meta.issuer)}`);
    expect(signIn).toMatchObject({ access: "a1", refresh: "r1", client: "c1", issuer: meta.issuer });
    expect(signIn.ends! - signIn.at).toBe(60_000);
    const body = new URLSearchParams(asked.at(-1)!.body);
    expect(Object.fromEntries(body)).toMatchObject({ grant_type: "authorization_code", code: "k", client_id: "c1", resource: address });
    expect(createHash("sha256").update(body.get("code_verifier")!).digest("base64url")).toBe(sent.get("code_challenge"));
  });
  it("takes no answer that isn't one to this question", async () => {
    const { finish, state } = await begin();
    await expect(finish("?code=k&state=other")).rejects.toMatchObject({ problem: "other" });
    await expect(finish("?code=k")).rejects.toMatchObject({ problem: "other" });
    await expect(finish(`?code=k&state=${state}&iss=https://bank.example`)).rejects.toMatchObject({ problem: "other" });
    await expect(finish(`?error=access_denied&state=${state}`)).rejects.toMatchObject({ problem: "declined" });
    const strict = await begin({}, { namesItself: true });
    await expect(strict.finish(`?code=k&state=${strict.state}`)).rejects.toMatchObject({ problem: "other" });
  });
  it("introduces itself by a document where it can't be entered, or not at all", async () => {
    const none = { "https://id.example/register": () => new Response("", { status: 403 }) };
    expect(new URL((await begin(none, { readsDocument: true })).address).searchParams.get("client_id")).toBe(asker.document);
    await expect(begin(none)).rejects.toMatchObject({ problem: "stranger" });
  });
});

describe("renews", () => {
  const signIn: SignIn = { issuer: "i", token: "https://id.example/token", client: "c", secret: "s", resource: address, access: "a", refresh: "r", ends: 1, at: 1 };
  it("and keeps what the server doesn't give anew", async () => {
    const { asked, reach } = web({ "https://id.example/token": { access_token: "b", token_type: "bearer" } });
    expect(await renew(signIn, reach)).toMatchObject({ access: "b", refresh: "r", ends: null });
    expect(Object.fromEntries(new URLSearchParams(asked[0]!.body))).toEqual({ grant_type: "refresh_token", refresh_token: "r", client_id: "c", client_secret: "s", resource: address });
  });
  it("and tells an end from a pause", async () => {
    const saying = (status: number, error: string) => renew(signIn, web({ "https://id.example/token": () => Response.json({ error }, { status }) }).reach);
    await expect(saying(400, "invalid_grant")).rejects.toMatchObject({ problem: "ended" });
    await expect(saying(503, "")).rejects.toMatchObject({ trouble: "busy" });
    await expect(renew(signIn, async () => { throw new TypeError("no"); })).rejects.toMatchObject({ trouble: "unreachable" });
  });
});
