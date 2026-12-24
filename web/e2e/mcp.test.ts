// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect } from "@playwright/test";
import { connect, connected, field, guarded, make, test } from "./base";

test("a persona uses a server's tool once it is allowed", async ({ page, models }) => {
  connected.add("mcp.example");
  const used: unknown[] = [];
  await page.route("https://mcp.example/**", async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, authorization, mcp-protocol-version, mcp-method, mcp-name" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const { id, method, params } = route.request().postDataJSON();
    if (method === "tools/call") used.push(params.arguments);
    const result = method === "tools/list" ? { tools: [{ name: "tide", title: "Tide table", description: "Says when the tide turns.", inputSchema: { type: "object", properties: { place: { type: "string" }, days: { type: "integer" } } } }] } : method === "server/discover" ? { serverInfo: { name: "Harbour" } } : { content: [{ type: "text", text: "It turns at nine." }] };
    return route.fulfill({ headers, json: { jsonrpc: "2.0", id, result } });
  });
  await make(page, "Marisol");
  await page.goto("/settings/tools");
  await page.getByRole("button", { name: "Connect a server" }).click();
  await page.getByLabel("Address").fill("mcp.example/mcp");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await page.getByRole("button", { name: /^Harbour/ }).click();
  await expect(page.getByRole("switch", { name: "Tide table" })).toBeChecked();
  await page.getByRole("switch", { name: "Marisol" }).click();
  const other = await page.context().newPage();
  await other.goto("/settings/tools");
  await other.getByRole("button", { name: /^Harbour/ }).click();
  await expect(other.getByRole("switch", { name: "Marisol" })).toBeChecked();
  await other.close();
  await connect(page, models);
  await page.goto("/chats/new");
  models.use("harbour_tide", { place: "Fogmoor", days: 2 } as never);
  await field(page).fill("When does the tide turn?");
  await page.getByRole("button", { name: "Send" }).click();
  const question = page.getByRole("alertdialog", { name: "Marisol wants to use “Tide table”" });
  await expect(question).toContainText("Fogmoor");
  await expect(question).toContainText("mcp.example");
  expect(used).toEqual([]);
  await question.getByRole("button", { name: "Allow", exact: true }).click();
  await page.getByRole("button", { name: "Used Harbour: Tide table" }).click();
  await expect(page.getByText("It turns at nine.").first()).toBeVisible();
  expect(used).toEqual([{ place: "Fogmoor", days: 2 }]);
});

test("a person signs in to a server in another tab", async ({ page, context }) => {
  for (const host of ["mcp.example", "id.example"]) connected.add(host);
  guarded.add("mcp.example");
  let challenge = "";
  await context.route("https://*.example/**", async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, authorization, mcp-protocol-version, mcp-method, mcp-name", "access-control-expose-headers": "www-authenticate" };
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const url = new URL(request.url());
    const back = new URL("/signed-in", page.url()).href;
    switch (url.pathname) {
      case "/mcp": {
        if (request.headers().authorization !== "Bearer a1") return route.fulfill({ status: 401, headers: { ...headers, "www-authenticate": 'Bearer resource_metadata="https://mcp.example/about"' } });
        const { id, method } = request.postDataJSON();
        return route.fulfill({ headers, json: { jsonrpc: "2.0", id, result: method === "tools/list" ? { tools: [{ name: "tide", inputSchema: {} }] } : { serverInfo: { name: "Harbour" } } } });
      }
      case "/about":
        return route.fulfill({ headers, json: { resource: "https://mcp.example/mcp", authorization_servers: ["https://id.example"] } });
      case "/.well-known/oauth-authorization-server":
        return route.fulfill({ headers, json: { issuer: "https://id.example", authorization_endpoint: "https://id.example/authorize", token_endpoint: "https://id.example/token", registration_endpoint: "https://id.example/register", code_challenge_methods_supported: ["S256"] } });
      case "/register":
        expect(request.postDataJSON().redirect_uris).toEqual([back]);
        return route.fulfill({ status: 201, headers, json: { client_id: "c1" } });
      case "/authorize":
        challenge = url.searchParams.get("code_challenge")!;
        return route.fulfill({ status: 302, headers: { location: `${back}?code=k1&state=${url.searchParams.get("state")}` } });
      case "/token":
        expect(new URLSearchParams(request.postData()!).get("code")).toBe("k1");
        return route.fulfill({ headers, json: { access_token: "a1", token_type: "Bearer", refresh_token: "r1" } });
    }
    return route.fulfill({ status: 404, headers });
  });
  await make(page, "Marisol");
  await page.goto("/settings/tools");
  await page.getByRole("button", { name: "Connect a server" }).click();
  await page.getByLabel("Address").fill("mcp.example/mcp");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  const opened = context.waitForEvent("page");
  await page.getByRole("link", { name: "Sign in at id.example" }).click();
  const other = await opened;
  await expect(other.getByRole("heading", { name: "You are signed in" })).toBeVisible();
  expect(new URL(other.url()).search).toBe("");
  expect(challenge).toMatch(/^[\w-]{43}$/);
  await expect(page.getByRole("button", { name: /^Harbour/ })).toBeVisible();
});
