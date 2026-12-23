// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Access, json, request, SpeechError } from "./request.ts";
import type { Listener } from "./services.ts";
import { pcm16 } from "./wav.ts";

/** ElevenLabs ends a piece by itself after about 36 seconds, and then its words come in parts that nobody asked for. */
const longest = 34 * 16_000;
/** So long after the end of a piece its words are waited for, in ms. The recording is still there. */
const patience = 6000;

/** One thing somebody says, as it is said. */
export interface Piece {
  /** Samples at 16 kHz, from -1 to 1. */
  add(samples: Float32Array): void;
  /** Nothing more comes. All its words; rejects with a SpeechError, and then the recording can be sent instead. */
  end(): Promise<string>;
}

/** Words that come while somebody still speaks. It connects with the first piece, and again when the service has hung up. */
export interface WordStream {
  piece(onWords: (soFar: string) => void): Piece;
  /** What has ended still gets its words; what hasn't is forgotten. */
  close(): void;
}

interface Waiting {
  onWords(soFar: string): void;
  samples: number;
  ended?: { resolve(words: string): void; reject(why: SpeechError): void; late: ReturnType<typeof setTimeout> };
}

function base64(samples: Float32Array): string {
  const bytes = pcm16(samples);
  let letters = "";
  for (let at = 0; at < bytes.length; at += 8192) letters += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return btoa(letters);
}
const message = (samples: Float32Array, commit: boolean) => JSON.stringify({ message_type: "input_audio_chunk", audio_base_64: base64(samples), commit, sample_rate: 16_000 });

const troubles: Readonly<Record<string, SpeechError["trouble"]>> = { auth_error: "key", rate_limited: "busy", resource_exhausted: "busy", queue_overflow: "busy" };

/** Undefined: this one only takes whole recordings. */
export function streamWords(listener: Listener, access: Access): WordStream | undefined {
  const { stream: model } = listener;
  if (!model) return undefined;

  let socket: WebSocket | undefined;
  /** Counts connections, so that what comes from one that was given up is noticed. */
  let now = 0;
  let connecting = false;
  let closed = false;
  /** Why there never was a connection. Asking again would only take time. */
  let never: SpeechError | undefined;
  /** For the service, until the connection is there. */
  let outbox: string[] = [];
  /** Those whose words are still to come, the oldest first: that is the order they are answered in. */
  let pieces: Waiting[] = [];

  const hangUp = () => {
    now++;
    connecting = false;
    outbox = [];
    const old = socket;
    socket = undefined;
    old?.close();
  };
  const fail = (why: SpeechError) => {
    const left = pieces;
    pieces = [];
    hangUp();
    for (const { ended } of left) {
      clearTimeout(ended?.late);
      ended?.reject(why);
    }
  };
  const heard = (data: unknown) => {
    let said: { message_type?: unknown; text?: unknown };
    try {
      said = JSON.parse(String(data)) as typeof said;
    } catch {
      return fail(new SpeechError("stranger"));
    }
    const text = typeof said.text === "string" ? said.text.trim() : "";
    const [first] = pieces;
    if (said.message_type === "session_started") return;
    if (said.message_type === "partial_transcript") return void (text && first?.onWords(text));
    if (said.message_type !== "committed_transcript") return fail(new SpeechError(troubles[String(said.message_type)] ?? "refused"));
    // Ended by the service itself: the rest of these words would never come together.
    if (!first?.ended) return fail(new SpeechError("stranger"));
    pieces.shift();
    clearTimeout(first.ended.late);
    first.ended.resolve(text);
    if (closed && !pieces.length) hangUp();
  };

  const connect = async () => {
    const mine = ++now;
    connecting = true;
    const gone = (why: SpeechError) => {
      if (mine !== now) return;
      if (connecting) never = why;
      fail(why);
    };
    try {
      const { token } = (await json(await request({ service: listener.service, ...access }, "/single-use-token/realtime_scribe", {}, patience / 1000))) as { token?: unknown };
      if (mine !== now) return;
      if (typeof token !== "string") return gone(new SpeechError("stranger"));
      const query = new URLSearchParams({ model_id: model, token, audio_format: "pcm_16000", commit_strategy: "manual" });
      const made = new WebSocket(`wss://api.elevenlabs.io/v1/speech-to-text/realtime?${query}`);
      socket = made;
      made.onopen = () => {
        if (mine !== now) return;
        connecting = false;
        for (const m of outbox) made.send(m);
        outbox = [];
      };
      made.onmessage = ({ data }) => mine === now && heard(data);
      made.onclose = () => gone(new SpeechError("unreachable"));
    } catch (e) {
      gone(e instanceof SpeechError ? e : new SpeechError("unreachable"));
    }
  };
  const tell = (samples: Float32Array, commit: boolean) => {
    if (!socket && !connecting) void connect();
    if (socket?.readyState === WebSocket.OPEN) socket.send(message(samples, commit));
    else outbox.push(message(samples, commit));
  };

  return {
    piece(onWords) {
      const mine: Waiting = { onWords, samples: 0 };
      if (!never) pieces.push(mine);
      const lost = () => !pieces.includes(mine);
      return {
        add(samples) {
          if (lost()) return;
          mine.samples += samples.length;
          if (mine.samples > longest) return fail(new SpeechError("refused"));
          // The service takes up to a second at once.
          for (let at = 0; at < samples.length; at += 16_000) tell(samples.subarray(at, at + 16_000), false);
        },
        end: () =>
          new Promise((resolve, reject) => {
            if (lost()) return reject(never ?? new SpeechError("refused"));
            mine.ended = { resolve, reject, late: setTimeout(() => fail(new SpeechError("unreachable")), patience) };
            tell(new Float32Array(0), true);
          }),
      };
    },
    close() {
      closed = true;
      pieces = pieces.filter((p) => p.ended);
      if (!pieces.length) hangUp();
    },
  };
}
