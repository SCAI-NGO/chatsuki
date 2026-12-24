// SPDX-License-Identifier: AGPL-3.0-or-later
import { isWebService, searchers, type WebServiceId } from "@chatsuki/tools";
import { direct, isWay, type Way } from "../../net/ways";
import { type Kept, recordType } from "../../storage/records";

/** A service that searches the web for the user; its id is the service's. */
export interface WebKey extends Kept {
  /** Empty: the one given for a model server or a voice at the same service. */
  key: string;
  way: Way;
}
export const webKeyType = recordType<WebKey>("webServices", { key: ["", (v) => typeof v === "string"], way: [direct, isWay] }, {});
export const isKnownWebKey = (k: WebKey): k is WebKey & { id: WebServiceId } => isWebService(k.id);

export interface WebSettings extends Kept {
  /** What searches; null: the first there is. */
  searcher: string | null;
}
export const webSettingsId = "web";
export const webSettingsType = recordType<WebSettings>("settings", { searcher: [null, (v) => v === null || searchers.some((s) => s.id === v)] }, { only: [webSettingsId] });
