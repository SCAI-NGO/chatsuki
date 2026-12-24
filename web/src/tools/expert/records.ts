// SPDX-License-Identifier: AGPL-3.0-or-later
import { type ModelRef, orNoModel } from "../../models/records";
import { type Kept, recordType } from "../../storage/records";

export interface ExpertSettings extends Kept {
  /** Whom personas ask; null: nobody. */
  model: ModelRef | null;
  /** Whether it may search the web for its answer. */
  web: boolean;
}
export const expertId = "expert";
export const expertType = recordType<ExpertSettings>("settings", { model: orNoModel, web: [false, (v) => typeof v === "boolean"] }, { only: [expertId] });
