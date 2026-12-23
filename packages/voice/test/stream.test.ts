// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listeners, streamWords } from "../src/index.ts";

const scribe = listeners.find((l) => l.service === "elevenlabs")!;

/** The service's end of each connection. */
let sockets: FakeSocket[];
class FakeSocket {
  static readonly OPEN = 1;
  readyState = 0;
  sent: { audio_base_64: string; commit: boolean; message_type: string; sample_rate: number }[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  onerror?: () => void;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    sockets.push(this);
  }
  send(text: string) {
    this.sent.push(JSON.parse(text));
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.();
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  says(message_type: string, text?: string) {
    this.onmessage?.({ data: JSON.stringify({ message_type, ...(text !== undefined && { text }) }) });
  }
}
let asked: { url: string; key: string }[];
let status: number;
const send = async (url: unknown, init?: RequestInit) => {
  asked.push({ url: String(url), key: (init!.headers as Record<string, string>)["xi-api-key"]! });
  return status === 200 ? Response.json({ token: `once ${asked.length}` }) : new Response("{}", { status });
};
beforeEach(() => {
  sockets = [];
  asked = [];
  status = 200;
  vi.stubGlobal("WebSocket", FakeSocket);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const begun = () => streamWords(scribe, { key: "secret", fetch: send })!;
const connection = async (n = 1) => {
  await vi.waitFor(() => expect(sockets).toHaveLength(n));
  return sockets[n - 1]!;
};
const second = () => new Float32Array(16_000).fill(0.5);
const seconds = (s: FakeSocket) => s.sent.reduce((sum, m) => sum + atob(m.audio_base_64).length, 0) / 32_000;

describe("words while somebody speaks", () => {
  it("are only had from a service that has them", () => {
    expect(listeners.filter((l) => streamWords(l, { key: "k", fetch: send })).map((l) => l.service)).toEqual(["elevenlabs"]);
    expect(asked).toEqual([]);
  });

  it("come with a token for one connection, and the key stays out of the address", async () => {
    const stream = begun();
    const seen: string[] = [];
    const piece = stream.piece((w) => seen.push(w));
    piece.add(second());
    const socket = await connection();
    expect(asked).toEqual([{ url: "https://api.elevenlabs.io/v1/single-use-token/realtime_scribe", key: "secret" }]);
    const url = new URL(socket.url);
    expect(url.origin + url.pathname).toBe("wss://api.elevenlabs.io/v1/speech-to-text/realtime");
    expect(Object.fromEntries(url.searchParams)).toEqual({ model_id: "scribe_v2_realtime", token: "once 1", audio_format: "pcm_16000", commit_strategy: "manual" });
    // What was said before it was open isn't lost.
    socket.open();
    expect(seconds(socket)).toBe(1);
    socket.says("session_started");
    socket.says("partial_transcript", "Is the");
    piece.add(second());
    socket.says("partial_transcript", "Is the lighthouse");
    const words = piece.end();
    expect(socket.sent.map((m) => m.commit)).toEqual([...socket.sent.slice(1).map(() => false), true]);
    expect(seconds(socket)).toBe(2);
    socket.says("committed_transcript", " Is the lighthouse open? ");
    expect(await words).toBe("Is the lighthouse open?");
    expect(seen).toEqual(["Is the", "Is the lighthouse"]);
  });

  it("use one connection for several pieces, each with its own words", async () => {
    const stream = begun();
    const [first, next] = [stream.piece(() => {}), stream.piece(() => {})];
    first.add(second());
    const a = first.end();
    next.add(second());
    const b = next.end();
    const socket = await connection();
    socket.open();
    socket.says("committed_transcript", "One.");
    socket.says("committed_transcript", "Two.");
    expect([await a, await b]).toEqual(["One.", "Two."]);
    expect(sockets).toHaveLength(1);
    // The service hangs up when nobody speaks; the next piece connects again.
    socket.close();
    const third = stream.piece(() => {});
    third.add(second());
    const c = third.end();
    const again = await connection(2);
    expect(new URL(again.url).searchParams.get("token")).toBe("once 2");
    again.open();
    again.says("committed_transcript", "Three.");
    expect(await c).toBe("Three.");
  });

  it("fail where the service does, so that the recording can be sent instead", async () => {
    const stream = begun();
    const piece = stream.piece(() => {});
    piece.add(second());
    const words = piece.end();
    (await connection()).says("quota_exceeded");
    await expect(words).rejects.toThrow("refused");
    expect(sockets[0]!.readyState).toBe(3);
  });

  it("aren't asked for again where the first connection never came about", async () => {
    status = 401;
    const stream = begun();
    await expect(stream.piece(() => {}).end()).rejects.toThrow("key");
    await expect(stream.piece(() => {}).end()).rejects.toThrow("key");
    expect(asked).toHaveLength(1);
    expect(sockets).toEqual([]);
  });

  it("are given up when no answer comes, and for a piece longer than the service takes", async () => {
    vi.useFakeTimers();
    const stream = begun();
    const slow = stream.piece(() => {});
    slow.add(second());
    const words = slow.end();
    const lost = expect(words).rejects.toThrow("unreachable");
    await vi.advanceTimersByTimeAsync(10_000);
    await lost;
    const long = stream.piece(() => {});
    for (let n = 0; n < 40; n++) long.add(second());
    await expect(long.end()).rejects.toThrow("refused");
    expect(sockets.every((s) => s.readyState === 3)).toBe(true);
  });

  it("end with the microphone, but not before what was said is written down", async () => {
    const stream = begun();
    const said = stream.piece(() => {});
    said.add(second());
    const words = said.end();
    const socket = await connection();
    socket.open();
    stream.close();
    expect(socket.readyState).toBe(1);
    socket.says("committed_transcript", "Yes.");
    expect(await words).toBe("Yes.");
    expect(socket.readyState).toBe(3);
  });

  it("forget a piece that is broken off", async () => {
    const stream = begun();
    stream.piece(() => {}).add(second());
    const socket = await connection();
    socket.open();
    stream.close();
    expect(socket.readyState).toBe(3);
    expect(socket.sent.some((m) => m.commit)).toBe(false);
  });
});
