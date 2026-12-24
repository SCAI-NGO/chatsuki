// SPDX-License-Identifier: AGPL-3.0-or-later
import { search, type Searcher, searchers, type WebAccess, type WebServiceId, webServices } from "@chatsuki/tools";
import { services as speechServices } from "@chatsuki/voice";
import { create } from "zustand";
import type { Connection } from "../../models/records";
import { allow, via, type Way } from "../../net/ways";
import { type Failure, failureOf, useModels } from "../../state/models";
import type { Storage } from "../../storage/records";
import { useSpeech } from "../../voice/services";
import { isKnownWebKey, webKeyType, webSettingsId, webSettingsType } from "./records";

interface Entry {
  key: string;
  way: Way;
}
interface Web {
  keys: ReadonlyMap<WebServiceId, Entry>;
  /** Chosen in the settings; null: the first there is. */
  searcher: string | null;
}
export const useWeb = create<Web>(() => ({ keys: new Map(), searcher: null }));

let storage: Storage;
const loadKeys = async () => useWeb.setState({ keys: new Map((await storage.list(webKeyType)).filter(isKnownWebKey).map(({ id, key, way }) => [id, { key, way }])) });
const loadSettings = async () => useWeb.setState({ searcher: (await storage.get(webSettingsType, webSettingsId))?.searcher ?? null });

export async function startWeb(from: Storage): Promise<void> {
  storage = from;
  storage.watch(webKeyType.collection, () => void loadKeys());
  storage.watch(webSettingsType.collection, () => void loadSettings());
  await Promise.all([loadKeys(), loadSettings()]);
}

/** The key given for a model server or a voice at the same service: it is the same account. */
function sharedKey(service: WebServiceId, connections: readonly Connection[], speech: ReturnType<typeof useSpeech.getState>["keys"]): string | undefined {
  const at = (address: string) => new URL(address).origin === new URL(webServices[service].address).origin;
  return connections.find((c) => c.key && at(c.address))?.key ?? [...speech].find(([id]) => at(speechServices[id].address))?.[1].key;
}
export function useSharedKey(service: WebServiceId): string | undefined {
  const connections = useModels((m) => m.connections);
  const speech = useSpeech((s) => s.keys);
  return sharedKey(service, connections, speech);
}
const keyOf = (service: WebServiceId): string | undefined => useWeb.getState().keys.get(service)?.key || sharedKey(service, useModels.getState().connections, useSpeech.getState().keys);

/** Connects a service, if it can be asked that way and takes the key. An empty key: the shared one. */
export async function connectWeb(service: WebServiceId, typed: string, way: Way): Promise<Failure | undefined> {
  const key = typed.trim();
  try {
    await allow(way, webServices[service].address);
    // The only question both services know, and it goes the whole way that a search goes later.
    await search(searchers.find((s) => s.service === service)!, { key: key || keyOf(service) || "", fetch: via(way) }, "weather");
    await storage.put(webKeyType, { id: service, key, way });
  } catch (e) {
    return failureOf(e);
  }
  useWeb.setState(({ keys }) => ({ keys: new Map(keys).set(service, { key, way }) }));
  return undefined;
}

export async function disconnectWeb(service: WebServiceId): Promise<void> {
  await storage.delete(webKeyType, service);
  useWeb.setState(({ keys }) => ({ keys: new Map([...keys].filter(([id]) => id !== service)) }));
}

export async function chooseSearcher(searcher: string): Promise<void> {
  useWeb.setState({ searcher });
  const row = await storage.change(webSettingsType, webSettingsId, { searcher });
  if (!row) await storage.put(webSettingsType, { ...webSettingsType.fresh(webSettingsId), searcher });
}

const among = ({ keys }: Web): Searcher[] => searchers.filter((s) => keys.has(s.service));
/** What can search, and which one of them does. */
export function useSearchers(): { all: Searcher[]; now: Searcher | undefined } {
  const web = useWeb();
  const all = among(web);
  return { all, now: all.find((s) => s.id === web.searcher) ?? all[0] };
}

/** What searches now, and how it is asked. Undefined: nothing is connected. */
export function searcherNow(): { searcher: Searcher; access: WebAccess } | undefined {
  const web = useWeb.getState();
  const all = among(web);
  const searcher = all.find((s) => s.id === web.searcher) ?? all[0];
  // Without a key the service says itself that it wants one.
  return searcher && { searcher, access: { key: keyOf(searcher.service) ?? "", fetch: via(web.keys.get(searcher.service)!.way) } };
}
