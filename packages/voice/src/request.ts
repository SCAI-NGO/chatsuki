// SPDX-License-Identifier: AGPL-3.0-or-later
import { type ServiceId, services } from "./services.ts";

/** Why a service gave nothing that can be used. The words are those of @chatsuki/models. */
export type SpeechTrouble =
  /** Nothing came back in time, or at all. */
  | "unreachable"
  | "key"
  | "busy"
  /** It answered with something else than it should. */
  | "stranger"
  /** It doesn't take this; `detail` is its own words. */
  | "refused";

export class SpeechError extends Error {
  override name = "SpeechError";
  readonly trouble: SpeechTrouble;
  readonly status: number;
  readonly detail: string;

  constructor(trouble: SpeechTrouble, status = 0, detail = "") {
    super(`${trouble} ${status || ""}`.trim());
    this.trouble = trouble;
    this.status = status;
    this.detail = detail;
  }
}

/** The service's own words in an answer that is an error, if it has any. */
function says(body: string): string {
  try {
    const said = JSON.parse(body) as { error?: unknown; message?: unknown; detail?: unknown };
    for (const place of [said.error, said.detail, said.message]) {
      if (typeof place === "string") return place;
      const inside = (place as { message?: unknown } | null | undefined)?.message;
      if (typeof inside === "string") return inside;
    }
  } catch {
    // Not JSON: a web page, which is no message.
  }
  return "";
}

/** What it takes to ask a service. */
export interface Access {
  key: string;
  /**
   * Makes the calls: the browser's own, or one that goes another way. Required, so that nobody takes the browser's by
   * forgetting to say. If it knows why a call can't be made, it throws an error of its own, which is passed on.
   */
  fetch: typeof fetch;
}

export interface Asking extends Access {
  service: ServiceId;
  signal?: AbortSignal;
}

/** Asks a service. `path` begins with a slash and follows its address, or is a whole address on the same server. */
export async function request({ service, key, signal, fetch }: Asking, path: string, body: FormData | object | undefined, seconds: number): Promise<Response> {
  const headers: Record<string, string> = service === "elevenlabs" ? { "xi-api-key": key } : { Authorization: `Bearer ${key}` };
  // The browser writes the header of a form itself, with the line between its parts.
  const form = body instanceof FormData;
  if (body && !form) headers["Content-Type"] = "application/json";
  const late = AbortSignal.timeout(seconds * 1000);
  let response: Response;
  try {
    response = await fetch(path.startsWith("/") ? services[service].address + path : path, {
      method: body ? "POST" : "GET",
      headers,
      signal: signal ? AbortSignal.any([signal, late]) : late,
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      ...(body && { body: form ? body : JSON.stringify(body) }),
    });
  } catch (e) {
    // A browser's own says no more than that nothing came back.
    if (signal?.aborted || !(e instanceof TypeError || e instanceof DOMException)) throw e;
    throw new SpeechError("unreachable");
  }
  if (response.ok) return response;
  const { status } = response;
  const detail = says(await response.text().catch(() => "")).slice(0, 300);
  throw new SpeechError(status === 401 || status === 403 ? "key" : status === 408 || status === 429 || status >= 500 ? "busy" : "refused", status, detail);
}

/** What was answered, if it is JSON. */
export async function json(response: Response, signal?: AbortSignal): Promise<unknown> {
  try {
    return await response.json();
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new SpeechError("stranger", response.status);
  }
}
