// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Answer, answer, type Request, type Tool, type Trace, type Turn } from "./chat.ts";
import { type Effort, effortsOf, levels, type Send, type Sends } from "./effort.ts";
import { plainPicture } from "./picture.ts";
import type { Fact, Profile } from "./profile.ts";
import { effortsByRender, effortsByWord, sendFor } from "./render.ts";
import { about, askJson, type Server, ServerError } from "./server.ts";

export interface Watch {
  signal?: AbortSignal;
  /** Awaited before each question, so that a chat can go first. */
  turn?: () => Promise<void>;
  /** After each question: how many are done, and of how many at most. */
  step?: (done: number, of: number) => void;
}

/** Below this a chat forgets its beginning too soon, so more is asked for. */
const enough = 16_384;
/** Long enough for a model that thinks a lot about little. */
const most = 3_000;

const weather: Tool = {
  name: "get_weather",
  description: "Get the current weather for a city",
  input: { type: "object", properties: { city: { type: "string", description: "City name" } }, required: ["city"] },
};
const cities = ["Vienna", "Oslo", "Lima", "Nairobi", "Osaka", "Porto", "Quito", "Dakar", "Hanoi", "Turin", "Bergen", "Lyon", "Perth", "Busan", "Accra", "Tampa", "Cusco", "Gdansk", "Malmo", "Izmir"];
const colours = { red: [220, 20, 20], green: [20, 160, 40], blue: [20, 40, 220], yellow: [250, 220, 20], black: [0, 0, 0], orange: [250, 130, 10] } as const;

const between = (low: number, high: number) => low + Math.floor(Math.random() * (high - low + 1));
const one = <T>(all: readonly T[]): T => all[between(0, all.length - 1)]!;
const sky = () => JSON.stringify({ temp_c: between(-9, 38), sky: "clear" });
const user = (text: string): Turn => ({ role: "user", text });
/** Never the same twice: an answer from a cache once hid what a model really does. */
const riddle = () => [user(`A crate holds ${between(12, 40)} jars. ${between(3, 9)} crates arrive and ${between(2, 11)} jars are broken. How many whole jars are there? Give the number and one short sentence.`)];

const tagged = /<\/?think>/;
const thought = (a: Answer) => a.thinking.length > 0 || tagged.test(a.text);

/** The words in which a server says that a model can't, whatever status it gives them. */
const cannot = { tools: /does not support tools|no endpoints found that support tool use|tools? (is|are) not supported|tool-call-parser|enable-auto-tool-choice/i, pictures: /not a multimodal|no endpoints found that support image input|image input is not supported|does not support (image|vision|multimodal)|(images?|vision) (is|are) not supported|missing data required for image/i };

/** How often a busy server is asked the same again, and how long it may want to be left alone before it isn't, in seconds. */
const patience = { times: 5, wait: 60 };
const rest = (seconds: number, signal?: AbortSignal) =>
  new Promise<void>((done, fail) => {
    const over = () => {
      clearTimeout(timer);
      fail(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", over);
      done();
    }, seconds * 1000);
    signal?.addEventListener("abort", over, { once: true });
  });

/** The most questions a check can take; it is mostly fewer. */
export const questions = 31;
/** About what a check reads and writes, in tokens, for those who pay for them. */
export const tokensOfCheck = { read: 5_000, written: 15_000 };

/**
 * Finds out what a model can do, by fixed questions whose answers are judged by their shape. No model judges another.
 * Throws where the server can't be reached or refuses the simplest question; a single question that fails leaves its
 * fact unknown.
 */
export async function probe(server: Server, model: string, watch: Watch = {}): Promise<Profile> {
  const { signal } = watch;
  let done = 0;
  const wait = async () => {
    await watch.turn?.();
    signal?.throwIfAborted();
  };
  const step = () => watch.step?.(++done, questions);

  await wait();
  const said = await about(server, model, signal);
  // At a service each prompt would be a real question, and cost.
  const shown = server.kind === "ollamacloud" ? undefined : await effortsByRender(server, model, said, signal);
  const worded = shown ? undefined : effortsByWord(server, said);

  // Ollama may give a model a small part of what it could read. What it gives stands fast once the model is loaded.
  let { served } = said.context;
  let room: number | null = null;
  if (server.kind === "ollama") {
    const running = await askJson(server, "/api/ps", undefined, signal).then((p) => (Array.isArray(p.models) ? (p.models as { name?: string; model?: string; context_length?: number }[]) : []), () => []);
    served = running.find((m) => [m.name, m.model].includes(model))?.context_length ?? served;
    const wanted = Math.min(enough, said.context.model ?? enough);
    if (served !== null && served < wanted) room = wanted;
  }

  const put = async (turns: Turn[], send: Send | undefined, more: Partial<Request> = {}): Promise<Answer> => {
    try {
      for (let n = 1; ; n++) {
        await wait();
        try {
          return await answer(server, model, { turns, send, most, room, signal, trace: "none", ...more });
        } catch (e) {
          // Some services let only a few questions through in a short time. That says nothing about the model.
          const pause = e instanceof ServerError && e.trouble === "busy" ? (e.wait ?? 2 ** n) : Number.POSITIVE_INFINITY;
          if (n >= patience.times || pause > patience.wait) throw e;
          await rest(pause, signal);
        }
      }
    } finally {
      step();
    }
  };
  /** An answer, or why there is none. What keeps the whole server from answering ends the check. */
  const tried = async (...how: Parameters<typeof put>): Promise<Answer | ServerError> => {
    try {
      return await put(...how);
    } catch (e) {
      if (e instanceof ServerError && !["unreachable", "key", "busy"].includes(e.trouble)) return e;
      throw e;
    }
  };

  // How it is by itself. Its thinking may arrive in three ways, or not at all.
  const sends: Sends = { ...(shown?.sends ?? worded) };
  const plain = await put(riddle(), sends.default);
  const traceOf = (a: Answer): Trace => (a.thinking ? "field" : /^\s*<think>/.test(a.text) ? "tags" : a.text.includes("</think>") ? "open" : "none");
  let trace = traceOf(plain);
  // Some think only when they are told to.
  if (trace === "none" && said.thinks && !shown && !sends.default) {
    const told = await tried(riddle(), sendFor.on(server.kind));
    if (!(told instanceof ServerError) && traceOf(told) !== "none") {
      trace = traceOf(told);
      sends.default = sendFor.on(server.kind);
    }
  }
  if (trace !== "none" && !sends.default) sends.default = {};
  // It keeps its thoughts to itself: then only the service knows of its levels.
  if (worded && !sends.default && effortsOf(sends).length > 0) sends.default = sends.off ? sendFor.on(server.kind) : {};
  // Without shown prompts, whether it can be told not to think is tried.
  if (trace !== "none" && !shown && !worded) sends.off ??= sendFor.off(server.kind).at(-1)!;

  if (sends.off) {
    const usual = plain.text.replace(/^[\s\S]*<\/think>/, "").trim().length;
    for (let n = 0; n < 3 && sends.off; n++) {
      const a = await tried(riddle(), sends.off);
      // Told not to think, some think aloud in their answer.
      const real = !(a instanceof ServerError) && !thought(a) && (a.text.length < 500 || a.text.length < 2 * usual);
      if (!real) delete sends.off;
    }
  }

  // nano-gpt says which level it made of the one it was asked for: some that it lists are another one in truth.
  if (server.kind === "nano-gpt" && worded) {
    for (const level of levels) {
      if (!sends[level]) continue;
      const a = await tried(riddle(), sends[level]);
      const other = a instanceof ServerError ? undefined : a.effort;
      if (a instanceof ServerError ? a.trouble === "refused" && a.status === 400 : other && other !== level && other !== "none" && sends[other]) delete sends[level];
    }
  }

  // Whether more effort is more thinking, where nobody says so: every long answer has to be clearly longer than every
  // short one. Services take level names that do nothing, and one long answer proves nothing.
  if (!shown && !worded && sends.default && trace !== "none") {
    const lengths = { low: [] as number[], high: [] as number[] };
    let apart = true;
    for (let n = 0; n < 6 && apart; n++) {
      const level = n % 2 ? "high" : "low";
      const a = await tried(riddle(), sendFor.level(server.kind, level));
      if (a instanceof ServerError) apart = false;
      else lengths[level].push(a.thinking.length || a.text.replace(/<\/think>[\s\S]*$/, "").length);
      if (lengths.high.length > 0) apart &&= Math.min(...lengths.high) > 1.5 * Math.max(...lengths.low);
    }
    if (apart) for (const level of ["low", "high"] as const) sends[level] = sendFor.level(server.kind, level);
  }

  const tools = { thinking: "unknown" as Fact, plain: "unknown" as Fact };
  let results: Fact = "unknown";
  let replays: Fact = "unknown";
  const lacks: Profile["lacks"] = [];
  if (server.kind === "vllm" && (trace === "tags" || trace === "open")) lacks.push("reasoning parser");

  // No city twice: one service gives the answer it gave before to a question it has had before.
  let left: string[] = [];
  const city = (): string => {
    if (left.length === 0) left = [...cities];
    return left.splice(between(0, left.length - 1), 1)[0]!;
  };
  /** The last time it used the tool well. */
  let good: Turn[] | undefined;
  const fires = async (effort: Effort | undefined): Promise<Fact> => {
    const where = city();
    const question = user(`What is the weather in ${where} right now?`);
    const a = await tried([question], effort && sends[effort], { tools: [weather] });
    if (a instanceof ServerError) {
      if (/tool-call-parser|enable-auto-tool-choice/.test(a.detail) && !lacks.includes("tool parser")) lacks.push("tool parser");
      return cannot.tools.test(a.detail) ? "no" : "unknown";
    }
    if (!a.calls.some((c) => c.name === weather.name && JSON.stringify(c.input).toLowerCase().includes(where.toLowerCase()))) return "no";
    if (effort === (sends.default && "default")) good = [question, { role: "assistant", text: a.text, thinking: a.thinking, calls: a.calls, sealed: a.sealed }, ...a.calls.map((call): Turn => ({ role: "tool", text: sky(), call }))];
    return "yes";
  };
  /** Five of five, or after one miss three more of three. Twice wrong, or once refused, is enough to know. */
  const reliable = async (effort: Effort | undefined): Promise<Fact> => {
    let misses = 0;
    for (let n = 0; n < 5 + (misses ? 3 : 0); n++) {
      const fact = await fires(effort);
      if (fact === "unknown" || lacks.includes("tool parser")) return fact;
      if (fact === "no" && (++misses > 1 || n >= 5)) return "no";
      // A model without tools never fires; don't ask it five times.
      if (fact === "no" && n === 0 && (await fires(effort)) !== "yes") return "no";
    }
    return "yes";
  };

  if (!said.tools) tools.thinking = tools.plain = results = "no";
  else {
    if (sends.default) tools.thinking = await reliable("default");
    if (sends.off || !sends.default) tools.plain = lacks.includes("tool parser") ? "no" : await reliable(sends.off && "off");
    // Always thinking, or never: the other way doesn't exist.
    if (!sends.default) tools.thinking = "no";
    if (sends.default && !sends.off) tools.plain = "no";
    if (tools.thinking === "yes" || tools.plain === "yes") {
      const send = tools.thinking === "yes" ? sends.default : sends.off;
      const used = (city: string, result: string): Turn[] => [
        user(`What is the weather in ${city} right now?`),
        { role: "assistant", text: "", calls: [{ id: "call_abc123", name: weather.name, input: { city } }] },
        { role: "tool", text: result, call: { id: "call_abc123", name: weather.name } },
      ];
      for (let n = 0; n < 2 && results !== "no"; n++) {
        // Once with its own call, as in a chat; some refuse one that isn't theirs.
        const a = await tried(n === 0 && good && tools.thinking === "yes" ? good : used(city(), sky()), send, { tools: [weather] });
        if (a instanceof ServerError) break;
        // Words, or another proper call; not silence, and not a call written out as text.
        results = a.calls.length > 0 || (a.text.trim() && !a.text.includes(weather.name)) ? "yes" : "no";
      }
      const b = await tried([...used("Oslo", "4 C"), { role: "assistant", text: "It is 4 C." }, user("Thanks! Say hi.")], send);
      if (!(b instanceof ServerError)) replays = "yes";
      else if (b.trouble === "refused") replays = "no";
    } else results = tools.thinking === "unknown" || tools.plain === "unknown" ? "unknown" : "no";
  }

  let pictures: Fact = said.pictures ? "unknown" : "no";
  if (said.pictures) {
    const colour = one(Object.keys(colours) as (keyof typeof colours)[]);
    const data = await plainPicture(colours[colour]);
    const a = await tried([{ role: "user", text: "What colour is this image? Answer with one word.", pictures: [{ type: "image/png", data }] }], sends.off ?? sends.default);
    if (!(a instanceof ServerError)) pictures = a.text.replace(/^[\s\S]*<\/think>/, "").toLowerCase().includes(colour) ? "yes" : "no";
    else if (cannot.pictures.test(a.detail)) pictures = "no";
  }

  const kept: Sends = {};
  for (const effort of effortsOf(sends)) kept[effort] = sends[effort]!;
  watch.step?.(questions, questions);
  return { format: 1, sends: kept, trace, tools, results, replays, pictures, context: { model: said.context.model, served, room }, lacks, mark: said.mark, checkedAt: Date.now() };
}
