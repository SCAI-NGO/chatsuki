// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Kept, recordType } from "../storage/records";

/**
 * The recovery key, as a person writes it down. All devices have the same one, so whoever has one device open can see
 * it again, and each device can make it open its own lock (spec hestia-sync §4). Only with a connection; a lock alone
 * keeps its recovery key nowhere.
 */
export const recoveryType = recordType<Kept & { key: string }>("recovery", { key: ["", (v) => typeof v === "string"] }, {});
export const recoveryId = "recovery";
