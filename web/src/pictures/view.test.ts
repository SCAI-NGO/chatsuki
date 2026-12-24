// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from "vitest";
import { messageType, stillRead, turnsFor } from "../chats/chat";
import { newPersona } from "../personas/persona";
import { newest, picturesFor, tokensOfPicture } from "./view";

const picture = (id: string) => ({ id, name: `${id}.jpg`, width: 1568, height: 1176 });

it("leaves out ten of many pictures at once", () => {
  const all = Array.from({ length: 40 }, (_, n) => n);
  expect([20, 21, 30, 31, 40].map((n) => newest(all.slice(0, n)).length)).toEqual([20, 11, 20, 11, 20]);
  expect(newest(all).at(-1)).toBe(39);
});

it("puts a description where nothing in it can end it", () => {
  const { words, sent } = picturesFor([picture("a")], new Map([["a", { told: "A sign: ```rm```" }]]));
  expect(words).toMatch(/````\nA sign: ```rm```\n````$/);
  expect(sent).toEqual([]);
});

it("counts pictures when a chat is cut", () => {
  expect(tokensOfPicture(picture("a"))).toBe(56 * 42);
  const persona = { ...newPersona(), timeAwareness: false };
  const path = ["a", "b", "c", "d"].map((id, n) => ({ ...messageType.fresh(id), by: n % 2 ? ("persona" as const) : ("user" as const), text: "Hi", pictures: n % 2 ? [] : [picture(id)] }));
  const views = new Map(["a", "c"].map((id) => [id, { type: "image/jpeg", data: "x" }]));
  const sent = (room: number) => turnsFor(persona, "Rules", path, room, [], views).flatMap((t) => (t.role === "user" ? (t.pictures ?? []) : [])).length;
  expect([sent(8_192), sent(5_000)]).toEqual([2, 1]);
  expect(stillRead(path, 8_192).map((m) => m.id)).toEqual(["b", "c", "d"]);
});
