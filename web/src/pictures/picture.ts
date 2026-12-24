// SPDX-License-Identifier: AGPL-3.0-or-later
import { recordType, type SyncRule } from "../storage/records";

/** A picture as a message names it. What it shows is a record of its own. */
export interface Pictured {
  id: string;
  name: string;
  width: number;
  height: number;
}
export const isPictured = (v: unknown): v is Pictured[] =>
  Array.isArray(v) && v.every((p: Partial<Pictured> | null) => typeof p?.id === "string" && typeof p.name === "string" && typeof p.width === "number" && typeof p.height === "number");

/** What a picture shows, drawn anew by this app. */
export interface Drawn {
  type: string;
  bytes: Uint8Array<ArrayBuffer>;
}

/** Its name once it is drawn anew. */
export const jpegName = (name: string): string => `${name.replace(/\s+/g, " ").trim().replace(/\.[a-z0-9]{1,5}$/i, "") || "picture"}.jpg`;

/** The most pictures one message may have. */
export const mostPictures = 10;

/** Whose a picture is stands in its id, so that nobody has to open it to find out. */
export const pictureId = (chat: string, own: string) => `${chat}/${own}`;
const chatOfPicture = (id: string) => id.slice(0, id.indexOf("/"));

const text = (v: unknown) => typeof v === "string";
const drawn = { type: ["image/jpeg", (v: unknown) => text(v) && /^image\/[a-z]+$/.test(v as string)], bytes: [new Uint8Array(), (v: unknown) => v instanceof Uint8Array] } as { type: [string, (v: unknown) => boolean]; bytes: [Uint8Array<ArrayBuffer>, (v: unknown) => boolean] };
const withItsChat: Pick<SyncRule<{ id: string }>, "partOfId" | "deletionWins"> = { partOfId: { collection: "chats", from: chatOfPicture }, deletionWins: true };

export const pictureType = recordType<Drawn & { id: string }>("pictures", drawn, withItsChat);

/** What a model that sees said about a picture, for those that don't. It has the picture's id. */
export interface Sight {
  id: string;
  text: string;
  model: string;
}
export const sightType = recordType<Sight>("sights", { text: ["", text], model: ["", text] }, withItsChat);

/** A picture that waits in a text field, on this device only. */
export const unsentPictureType = recordType<Drawn & { id: string; at: number }>("unsentPictures", { ...drawn, at: [0, (v) => typeof v === "number"] });
