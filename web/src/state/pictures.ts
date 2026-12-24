// SPDX-License-Identifier: AGPL-3.0-or-later
import { answer, effortFor, ServerError } from "@chatsuki/models";
import { create } from "zustand";
import type { Message } from "../chats/chat";
import { type ModelRef, shortModel } from "../models/records";
import { drawPicture } from "../pictures/draw";
import { type Drawn, mostPictures, type Pictured, pictureId, pictureType, type Sight, sightType, unsentPictureType } from "../pictures/picture";
import { newest, type View, type Views } from "../pictures/view";
import { adultsOnly, describesPictures } from "../prompt/texts";
import type { Storage } from "../storage/records";
import { canSee, connectionOf, type Failure, failureOf, profileOf, serverOf, useModels } from "./models";

let storage: Storage;
/** Pictures a model refused to describe: it isn't asked for them again with every message. */
const refused = new Set<string>();

/** What was seen in pictures, as far as somebody has asked; null: nobody has described it. */
export const useSights = create<{ sights: ReadonlyMap<string, Sight | null> }>(() => ({ sights: new Map() }));
const setSight = (id: string, sight: Sight | null) => useSights.setState(({ sights }) => ({ sights: new Map(sights).set(id, sight) }));

export function startPictures(from: Storage): void {
  storage = from;
  refused.clear();
  useSights.setState({ sights: new Map() });
  storage.watch(sightType.collection, () => void Promise.all([...useSights.getState().sights].filter(([, s]) => !s).map(([id]) => loadSight(id))).catch(() => {}));
}

export async function loadSight(id: string): Promise<Sight | null> {
  const known = useSights.getState().sights.get(id);
  if (known) return known;
  const sight = (await storage.get(sightType, id)) ?? null;
  if (known === undefined || sight) setSight(id, sight);
  return sight;
}

/** One that waits has no chat in its id. */
const isUnsent = (id: string) => !id.includes("/");
/** What a picture shows. Undefined: it hasn't come from the device it was sent on. */
export const pictureOf = (id: string): Promise<Drawn | undefined> => (isUnsent(id) ? storage.get(unsentPictureType, id) : storage.get(pictureType, id));
/** Calls back when pictures came in from another device. */
export const watchPictures = (came: () => void): (() => void) => storage.watch(pictureType.collection, came);

/** Makes a file ready to go along with a message; until then it waits on this device. */
export async function takePicture(file: File): Promise<Pictured> {
  const { type, bytes, width, height } = await drawPicture(file);
  const id = crypto.randomUUID();
  await storage.put(unsentPictureType, { id, type, bytes, at: Date.now() });
  const name = file.name.replace(/\s+/g, " ").trim().replace(/\.[a-z0-9]{1,5}$/i, "");
  return { id, name: `${name || "picture"}.jpg`, width, height };
}

export async function dropUnsentPictures(pictures: readonly Pictured[]): Promise<void> {
  for (const { id } of pictures) if (isUnsent(id)) await storage.delete(unsentPictureType, id);
}

const day = 24 * 3_600_000;
/** Clears what a page left behind that was closed at the wrong moment, and says which pictures there are. */
export async function sweepUnsentPictures(named: ReadonlySet<string>): Promise<ReadonlySet<string>> {
  const there = await storage.list(unsentPictureType);
  for (const { id, at } of there) if (!named.has(id) && Date.now() - at > day) await storage.delete(unsentPictureType, id);
  return new Set(there.map((p) => p.id));
}

/** Gives a chat pictures: copies of those that wait or that another chat has. Its own stay as they are. All or none. */
export async function pictureFor(chat: string, pictures: readonly Pictured[]): Promise<Pictured[]> {
  const made: string[] = [];
  const own: Pictured[] = [];
  try {
    for (const p of pictures) {
      if (p.id.startsWith(`${chat}/`)) {
        own.push(p);
        continue;
      }
      const id = pictureId(chat, crypto.randomUUID());
      const found = await pictureOf(p.id);
      if (found) {
        made.push(id);
        await storage.put(pictureType, { id, type: found.type, bytes: found.bytes });
      }
      const sight = isUnsent(p.id) ? undefined : await storage.get(sightType, p.id);
      if (sight) await storage.put(sightType, { ...sight, id });
      own.push({ ...p, id });
    }
  } catch (e) {
    await deletePictures(made).catch(() => {});
    throw e;
  }
  return own;
}

export async function deletePictures(ids: Iterable<string>): Promise<void> {
  for (const id of new Set(ids)) {
    await storage.delete(sightType, id);
    await storage.delete(pictureType, id);
  }
}

function base64(bytes: Uint8Array): string {
  let text = "";
  for (let from = 0; from < bytes.length; from += 0x8000) text += String.fromCharCode(...bytes.subarray(from, from + 0x8000));
  return btoa(text);
}

/** Has a model that sees say what a picture shows. */
async function describe(eyes: ModelRef, picture: Drawn, signal?: AbortSignal): Promise<string> {
  const profile = profileOf(eyes);
  const effort = profile && effortFor(profile, "off", false);
  const { text } = await answer(serverOf(connectionOf(eyes)!), eyes.model, {
    turns: [
      { role: "system", text: `${describesPictures}\n\n${adultsOnly}` },
      { role: "user", text: "What does this image show?", pictures: [{ type: picture.type, data: base64(picture.bytes) }] },
    ],
    send: effort ? profile.sends[effort] : undefined,
    trace: profile?.trace,
    temperature: 0.2,
    most: 4_000,
    signal,
  });
  // Thoughts a server didn't part from the answer.
  return text.replace(/^[\s\S]*<\/think>/, "").trim();
}

/** The model that describes pictures, if there is one. */
export const eyesNow = (): ModelRef | null => {
  const { eyes } = useModels.getState();
  return connectionOf(eyes) ? eyes : null;
};

/**
 * The pictures of a chat as this model gets them. With `describing` those it can't see are described first, the newest
 * ones, each once and for good; `trouble` says why one of the last message wasn't.
 */
export async function viewsOf(path: readonly Message[], model: ModelRef, { signal, describing }: { signal?: AbortSignal; describing?: () => void } = {}): Promise<{ views: Views; trouble?: Failure }> {
  const all = path.flatMap((m) => m.pictures);
  const views = new Map<string, View>();
  if (all.length === 0) return { views };
  const sees = canSee(model);
  const near = new Set(newest(all).map((p) => p.id));
  for (const { id } of all) {
    const picture = sees && near.has(id) ? await pictureOf(id) : undefined;
    const sight = picture ? null : await loadSight(id);
    if (picture) views.set(id, { type: picture.type, data: base64(picture.bytes) });
    else if (sight) views.set(id, { told: sight.text });
  }
  const eyes = eyesNow();
  if (sees || !describing || !eyes) return { views };
  const now = new Set(path.findLast((m) => m.by === "user")?.pictures.map((p) => p.id));
  let trouble: Failure | undefined;
  for (const { id } of all.slice(-mostPictures).reverse()) {
    if (views.has(id) || (refused.has(id) && !now.has(id))) continue;
    const picture = await pictureOf(id);
    if (!picture) continue;
    describing();
    try {
      const text = await describe(eyes, picture, signal);
      if (!text) throw new ServerError("refused");
      const sight = { id, text, model: shortModel(eyes.model) };
      await storage.put(sightType, sight);
      setSight(id, sight);
      views.set(id, { told: text });
    } catch (e) {
      signal?.throwIfAborted();
      const why = failureOf(e);
      if (now.has(id)) trouble ??= { trouble: "undescribed", detail: why.detail };
      // One picture may be more than it wants to look at; anything else holds for all of them.
      if (why.trouble !== "refused") break;
      refused.add(id);
    }
  }
  return { views, trouble };
}
