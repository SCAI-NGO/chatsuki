// SPDX-License-Identifier: AGPL-3.0-or-later

export const serviceIds = ["openrouter", "nano-gpt", "tensorx", "ollamacloud"] as const;
/** A service whose own ways are known here. Any other is asked as OpenAI's servers are. */
export type ServiceId = (typeof serviceIds)[number];
export const isService = (v: unknown): v is ServiceId => serviceIds.includes(v as ServiceId);

export interface Service {
  name: string;
  /** Without a slash or "/v1" at its end. */
  address: string;
  /** Where to get a key. */
  keys: string;
  /** Other hosts people know it by. */
  hosts: readonly string[];
  /** It answers no web page, so the browser can't ask it itself. */
  closed: boolean;
}

/** Whether they let web pages in was tried in Chatsundere. */
export const services: Readonly<Record<ServiceId, Service>> = {
  openrouter: { name: "OpenRouter", address: "https://openrouter.ai/api", keys: "https://openrouter.ai/settings/keys", hosts: ["openrouter.ai", "www.openrouter.ai"], closed: false },
  "nano-gpt": { name: "nano-gpt", address: "https://nano-gpt.com/api", keys: "https://nano-gpt.com/api", hosts: ["nano-gpt.com", "www.nano-gpt.com", "api.nano-gpt.com"], closed: false },
  tensorx: { name: "TensorX", address: "https://api.tensorx.ai", keys: "https://app.tensorx.ai", hosts: ["api.tensorx.ai", "tensorx.ai", "www.tensorx.ai"], closed: false },
  ollamacloud: { name: "Ollama Cloud", address: "https://ollama.com", keys: "https://ollama.com/settings/keys", hosts: ["ollama.com", "www.ollama.com", "api.ollama.com"], closed: true },
};

/** The service at a host or an address, if it is one of them. */
export function serviceAt(address: string): ServiceId | undefined {
  try {
    const { hostname } = new URL(address);
    return serviceIds.find((id) => services[id].hosts.includes(hostname));
  } catch {
    return undefined;
  }
}
