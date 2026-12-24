// SPDX-License-Identifier: AGPL-3.0-or-later
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../i18n/i18n";
import { startData } from "../state/data";
import { changeConnection, chooseUsual, isFree, learn, useModels } from "../state/models";
import { memoryStorage } from "../storage/memory";
import { ConnectForm } from "./ConnectForm";
import { CheckState, Offers } from "./ModelList";

const model = (n: number) => ({ id: `maker/model-${n}`, name: `Maker: Model ${n}`, context_length: 200_000, pricing: { prompt: "0.000001", completion: "0.000002" } });
let asked: string[];

beforeEach(async () => {
  asked = [];
  vi.stubGlobal("fetch", async (to: string, init: RequestInit = {}) => {
    const { host, pathname, search } = new URL(to);
    asked.push(host + pathname + search);
    if (host === "ollama.com") throw new TypeError("Failed to fetch");
    if ((init.headers as Record<string, string>).Authorization !== "Bearer right") return Response.json({ error: { message: "User not found." } }, { status: 401 });
    const all = Array.from({ length: 40 }, (_, n) => model(n + 1));
    return Response.json({ data: search ? all.slice(0, 30) : all });
  });
  await startData(memoryStorage());
});
afterEach(() => vi.unstubAllGlobals());

const connectOpenRouter = async (key = "right") => {
  render(<ConnectForm />);
  await userEvent.click(screen.getByRole("radio", { name: "OpenRouter" }));
  await userEvent.type(screen.getByLabelText("Key"), key);
  await userEvent.click(screen.getByRole("button", { name: "Connect" }));
};

it("connects a service by its key alone, and asks nobody else", async () => {
  await connectOpenRouter();
  await waitFor(() => expect(useModels.getState().connections).toMatchObject([{ kind: "openrouter", address: "https://openrouter.ai/api", own: false, keepsNothing: true }]));
  expect(new Set(asked)).toEqual(new Set(["openrouter.ai/api/v1/models/user", "openrouter.ai/api/v1/models?zdr=true"]));
});

it("says so when the key is wrong, and keeps nothing", async () => {
  await connectOpenRouter("wrong");
  expect(await screen.findByRole("alert")).toHaveTextContent(/wants another key/);
  expect(useModels.getState().connections).toEqual([]);
});

it("knows a service also by its address, and wants its key", async () => {
  render(<ConnectForm />);
  await userEvent.type(screen.getByLabelText("Address"), "openrouter.ai/api/v1");
  expect(screen.getByRole("link", { name: "Get a key from OpenRouter" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Connect" })).toBeDisabled();
});

it("says how to reach a service that lets no web page in", async () => {
  render(<ConnectForm />);
  await userEvent.click(screen.getByRole("radio", { name: "Ollama Cloud" }));
  expect(screen.getByText(/ollama signin/)).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Key"), "k");
  await userEvent.click(screen.getByRole("button", { name: "Connect" }));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent(/ollama signin/);
  expect(alert).not.toHaveTextContent(/OLLAMA_ORIGINS/);
});

it("finds a model among many, and lists more when every provider will do", async () => {
  await connectOpenRouter();
  await waitFor(() => expect(useModels.getState().connections).toHaveLength(1));
  const connection = useModels.getState().connections[0]!;
  const choose = vi.fn();
  render(<Offers connection={connection} chosen={{ connection: connection.id, model: "maker/model-29" }} choose={choose} />);
  // The chosen one is there, however far down it stands.
  expect(screen.getByRole("radio", { name: /Model 29/ })).toBeChecked();
  expect(screen.getAllByRole("radio", { name: /Maker/ })).toHaveLength(12);
  await userEvent.type(screen.getByRole("searchbox"), "maker 17");
  await userEvent.click(screen.getByRole("radio", { name: /Model 17.*\$1\.00 in, \$2\.00 out/ }));
  expect(choose).toHaveBeenCalledWith({ connection: connection.id, model: "maker/model-17" });
  await userEvent.clear(screen.getByRole("searchbox"));
  await userEvent.click(screen.getByRole("button", { name: "Show all 30" }));
  expect(screen.getAllByRole("radio", { name: /Maker/ })).toHaveLength(30);
  await changeConnection(connection.id, { keepsNothing: false });
  await waitFor(() => expect(screen.getAllByRole("radio", { name: /Maker/ })).toHaveLength(40));
});

it("checks a service's model only when it is told to, and names tokens and cost", async () => {
  await connectOpenRouter();
  await waitFor(() => expect(useModels.getState().connections).toHaveLength(1));
  const ref = { connection: useModels.getState().connections[0]!.id, model: "maker/model-1" };
  await chooseUsual(ref);
  // Even if somebody once called it their own.
  await changeConnection(ref.connection, { own: true });
  expect(isFree(ref)).toBe(false);
  await learn(ref);
  expect(asked.some((a) => a.includes("chat"))).toBe(false);
  render(<CheckState model={ref} />);
  expect(screen.getByText(/about 20k tokens.*about \$0\.035/)).toBeInTheDocument();
});
