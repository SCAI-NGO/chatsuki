// SPDX-License-Identifier: AGPL-3.0-or-later
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import "../i18n/i18n";
import { direct, type Proxy, setProxy, type Way } from "../net/ways";
import { WayChoice } from "./WayChoice";

const home: Way = { by: "home", id: "h1" };
const proxy: Proxy = {
  offered: async () => [
    { way: { by: "hestia" }, name: "hestia.example", online: true, reads: true },
    { way: home, name: "Attic", online: true, reads: false },
  ],
  fetch: async () => new Response(),
  allow: async () => true,
};
afterEach(() => setProxy(["hestia", "home"], undefined));

it("isn't there where there is nothing to choose", () => {
  const { container } = render(<WayChoice way={direct} change={() => {}} address="https://api.example.com" />);
  expect(container).toBeEmptyDOMElement();
});

it("says who can read along, and takes the one chosen", async () => {
  setProxy(["hestia", "home"], proxy);
  const change = vi.fn();
  render(<WayChoice way={direct} change={change} address="https://api.example.com" />);
  expect(await screen.findByRole("radio", { name: /hestia\.example/ })).toHaveAccessibleDescription(/can read it/);
  expect(screen.getByRole("radio", { name: /^Directly/ })).toBeChecked();
  await userEvent.click(screen.getByRole("radio", { name: /Attic/ }));
  expect(change).toHaveBeenCalledWith(home);
});

it("says why an address without https goes only directly", async () => {
  setProxy(["hestia", "home"], proxy);
  render(<WayChoice way={direct} change={() => {}} address="http://localhost:11434" />);
  const attic = await screen.findByRole("radio", { name: /Attic/ });
  expect(attic).toBeDisabled();
  expect(attic).toHaveAccessibleDescription(/https.*service in the program there/);
  expect(screen.getByRole("radio", { name: /hestia\.example/ })).not.toHaveAccessibleDescription(/service/);
});

it("doesn't pass a way that has gone off as the direct one", async () => {
  render(<WayChoice way={home} change={() => {}} address="https://api.example.com" />);
  expect(await screen.findByRole("radio", { name: /Nobody there/ })).toBeChecked();
  expect(screen.getByRole("radio", { name: /^Directly/ })).not.toBeChecked();
});
