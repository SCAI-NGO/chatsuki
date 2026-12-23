// SPDX-License-Identifier: AGPL-3.0-or-later
import { beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});
const load = () => import("./settings");

it("begins with the microphone closed while the persona speaks", async () => {
  const { useCarSettings } = await load();
  expect(useCarSettings.getState()).toEqual({ pause: 1_700, mayBarge: false, signs: true });
});

it("keeps what was set", async () => {
  (await load()).setCar({ pause: 3_000, mayBarge: true });
  vi.resetModules();
  expect((await load()).useCarSettings.getState()).toEqual({ pause: 3_000, mayBarge: true, signs: true });
});

it("ignores what can't be", async () => {
  localStorage.setItem("chatsuki.car", '{"pause":9,"mayBarge":"yes"}');
  expect((await load()).useCarSettings.getState()).toMatchObject({ pause: 1_700, mayBarge: false });
});
