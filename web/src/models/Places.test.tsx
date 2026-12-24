// SPDX-License-Identifier: AGPL-3.0-or-later
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../i18n/i18n";
import { type HomeService, type Proxy, setProxy, type Way } from "../net/ways";
import { McpServers } from "../settings/McpServers";
import { Models } from "../settings/Models";
import { startData } from "../state/data";
import { useModels } from "../state/models";
import { memoryStorage } from "../storage/memory";
import { useMcp } from "../tools/mcp/services";
import { ConnectForm } from "./ConnectForm";

// The ids are the same on both computers, as they are when the names come from a file.
const at = (home: string, computer: string, id: string, name: string, speaks: string[]): HomeService => ({ way: { by: "service", home, id, name, at: computer }, address: `https://${id}.home.invalid`, speaks });
const ollama = at("h1", "Attic", "5e", "Ollama", ["llm::ollama", "llm::openai"]);
const other = at("h2", "Cellar", "5e", "Ollama", ["llm::ollama"]);
const lamps = at("h1", "Attic", "7a", "Lamps", ["mcp::http"]);

let asked: string[];
let needsKey: boolean;
const proxy: Proxy = {
  offered: async () => [],
  services: async () => [ollama, other, lamps],
  allow: async () => true,
  fetch: async (way: Way, input, init) => {
    const { origin, pathname } = new URL(String(input));
    asked.push(`${(way as HomeService["way"]).at} ${origin}${pathname}`);
    if (needsKey) return new Response("", { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
    if (origin === lamps.address) {
      const { id, method } = JSON.parse(init!.body as string);
      return Response.json({ jsonrpc: "2.0", id, result: method === "tools/list" ? { tools: [{ name: "dim", inputSchema: {} }] } : { serverInfo: { name: "lampd" } } });
    }
    const answers: Record<string, unknown> = { "/v1/models": { data: [{ id: "tiny" }] }, "/api/version": { version: "1" }, "/api/tags": { models: [{ name: "tiny" }] }, "/api/show": { capabilities: ["completion"] } };
    return Response.json(answers[pathname] ?? {}, { status: pathname in answers ? 200 : 404 });
  },
};
beforeEach(async () => {
  asked = [];
  needsKey = false;
  vi.stubGlobal("fetch", async (to: string) => {
    asked.push(`browser ${to}`);
    throw new TypeError("Failed to fetch");
  });
  setProxy(["service"], proxy);
  await startData(memoryStorage());
});
afterEach(() => {
  setProxy(["service"], undefined);
  vi.unstubAllGlobals();
});
const connections = () => useModels.getState().connections;
const connect = async (name: string) => {
  await userEvent.click(await screen.findByRole("radio", { name }));
  await userEvent.click(screen.getByRole("button", { name: "Connect" }));
};

it("connects a model server at home by its name alone, and asks only that computer", async () => {
  render(<ConnectForm />);
  await userEvent.click(await screen.findByRole("radio", { name: "Ollama · Attic" }));
  expect(screen.queryByLabelText("Address")).not.toBeInTheDocument();
  expect(screen.getByText(/can't read any of it/)).toBeInTheDocument();
  // It has tools, not models.
  expect(screen.queryByRole("radio", { name: /Lamps/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Connect" }));
  await waitFor(() => expect(connections()).toMatchObject([{ kind: "ollama", own: true, way: ollama.way, address: ollama.address }]));
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.every((a) => a.startsWith("Attic https://5e.home.invalid/"))).toBe(true);
});

it("keeps servers of two computers apart, and offers neither another way", async () => {
  render(<Models />);
  await connect("Ollama · Attic");
  await screen.findByRole("region", { name: "Ollama · Attic" });
  await userEvent.click(screen.getByRole("button", { name: "Connect a server" }));
  await connect("Ollama · Cellar");
  const cellar = await screen.findByRole("region", { name: "Ollama · Cellar" });
  expect(connections()).toHaveLength(2);
  await userEvent.click(cellar.querySelector("button[aria-expanded]")!);
  expect(await screen.findByText(/can't read any of it/)).toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: "Directly" })).not.toBeInTheDocument();
});

it("connects a server with tools at home", async () => {
  render(<McpServers />);
  await userEvent.click(screen.getByRole("button", { name: "Connect a server" }));
  await connect("Lamps · Attic");
  await waitFor(() => expect(useMcp.getState().servers).toMatchObject([{ name: "Lamps", way: lamps.way, tools: [{ name: "dim" }] }]));
  expect(screen.getByRole("button", { name: /Lamps.*Attic · / })).toBeInTheDocument();
  expect(asked.every((a) => a === "Attic https://7a.home.invalid/")).toBe(true);
});

it("asks for a key and for no sign-in where a server at home wants one", async () => {
  needsKey = true;
  render(<McpServers />);
  await userEvent.click(screen.getByRole("button", { name: "Connect a server" }));
  await connect("Lamps · Attic");
  expect(await screen.findByRole("alert")).toHaveTextContent(/wants another key/);
  expect(asked.every((a) => a === "Attic https://7a.home.invalid/")).toBe(true);
});
