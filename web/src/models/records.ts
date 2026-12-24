// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Effort, isEffort, isProfile, type Kind, kinds, type Profile, serviceAt, services } from "@chatsuki/models";
import { direct, isWay, type Way } from "../net/ways";
import { recordType } from "../storage/records";

/** A model server the user connected. */
export interface Connection {
  id: string;
  address: string;
  /** Empty: it asks for none. */
  key: string;
  kind: Kind;
  /** It costs nothing to ask it, so models are checked without asking the user. */
  own: boolean;
  /** OpenRouter only: nothing but providers that keep no chats. */
  keepsNothing: boolean;
  /** Who asks it. */
  way: Way;
  createdAt: number;
}

/** A model, by the connection it is reached through. */
export interface ModelRef {
  connection: string;
  model: string;
}
export const isModelRef = (v: unknown): v is ModelRef => typeof (v as ModelRef | null)?.connection === "string" && typeof (v as ModelRef).model === "string";
export const sameModel = (a: ModelRef | null | undefined, b: ModelRef | null | undefined) => a?.connection === b?.connection && a?.model === b?.model;

/** What was found out about a model. */
export interface KnownModel extends ModelRef {
  id: string;
  profile: Profile | null;
}
/** The same model on the same connection is one record, whoever makes it. */
export const knownId = ({ connection, model }: ModelRef) => `${connection}/${model}`;

const text = (v: unknown) => typeof v === "string";
const flag = (v: unknown) => typeof v === "boolean";
const isWebAddress = (v: unknown) => text(v) && /^https?:\/\//.test(v as string);

export const connectionType = recordType<Connection>("connections", {
  address: ["http://localhost", isWebAddress],
  key: ["", text],
  kind: ["openai", (v) => kinds.includes(v as Kind)],
  own: [false, flag],
  keepsNothing: [true, flag],
  way: [direct, isWay],
  createdAt: [0, (v) => typeof v === "number"],
}, {});
export const knownType = recordType<KnownModel>("models", { connection: ["", text], model: ["", text], profile: [null, (v) => v === null || isProfile(v)] }, {});

export const usualId = "model";
export const eyesId = "pictures";
/** The model of every persona and chat without one of its own, and the one that describes pictures; one record each. */
export const usualType = recordType<{ id: string; model: ModelRef | null }>("settings", { model: [null, (v) => v === null || isModelRef(v)] }, { only: [usualId, eyesId] });

export const orNoModel: [ModelRef | null, (v: unknown) => boolean] = [null, (v) => v === null || isModelRef(v)];
export const orNoEffort: [Effort | null, (v: unknown) => boolean] = [null, (v) => v === null || isEffort(v)];

/** How a connection is called: people know a service by its name and their servers by address, or by what they called one at home. */
export function nameOf({ address, way }: Pick<Connection, "address" | "way">): string {
  if (way.by === "service") return `${way.name} · ${way.at}`;
  const service = serviceAt(address);
  return service ? services[service].name : address.replace(/^https?:\/\//, "");
}
/** A model's name without what says nothing. */
export const shortModel = (model: string) => model.replace(/:latest$/, "").replace(/^.*\//, "");
