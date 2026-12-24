// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";
import type { Connection, ModelRef } from "../../models/records";
import { useModels } from "../../state/models";
import type { Storage } from "../../storage/records";
import { type ExpertSettings, expertId, expertType } from "./records";

type Choice = Pick<ExpertSettings, "model" | "web">;
const nobody: Choice = { model: null, web: false };
const useChoice = create<Choice>(() => nobody);

let storage: Storage;
const load = async () => {
  const { model, web } = (await storage.get(expertType, expertId)) ?? nobody;
  useChoice.setState({ model, web });
};

export async function startExpert(from: Storage): Promise<void> {
  storage = from;
  storage.watch(expertType.collection, () => void load());
  await load();
}

export async function chooseExpert(change: Partial<Choice>): Promise<void> {
  useChoice.setState(change);
  const row = await storage.change<ExpertSettings>(expertType, expertId, change);
  if (!row) await storage.put(expertType, { ...expertType.fresh(expertId), ...change });
}

export interface Expert {
  model: ModelRef;
  connection: Connection;
  web: boolean;
}
const among = ({ model, web }: Choice, connections: readonly Connection[]): Expert | undefined => {
  const connection = connections.find((c) => c.id === model?.connection);
  return model && connection ? { model, connection, web } : undefined;
};
/** Whom personas may ask now. Undefined: nobody was chosen, or its server is gone. */
export const expertNow = (): Expert | undefined => among(useChoice.getState(), useModels.getState().connections);
export function useExpert(): Expert | undefined {
  const connections = useModels((m) => m.connections);
  return among(useChoice(), connections);
}
