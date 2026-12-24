// SPDX-License-Identifier: AGPL-3.0-or-later
import { answer, contextOf } from "@chatsuki/models";
import { create } from "zustand";
import { type Chat, type Message, pathTo, tokensOf } from "../chats/chat";
import { consolidateNow, consolidationRequest, extractionRequest, extractNow, factsIn, unknownOf, withoutPasted } from "../memory/texts";
import type { ModelRef } from "../models/records";
import type { Persona } from "../personas/persona";
import { chatOf, chosen, learnedUntil, loadAllMessages, openChat, requestFor, useChats } from "./chats";
import { useData } from "./data";
import { connectionOf, type Failure, failureOf, profileOf, serverOf } from "./models";
import { keepFact, rememberedOf, replaceMemory } from "./remembered";

/*
 * Chatsundere's automatic memory: after an answer the model looks through what the user wrote lately and names lasting
 * facts; now and then it works those into one text. `persona.memory` switches it off. Only this file makes a memory by
 * itself, so another way of remembering can take its place.
 */

/** It looks when there are so many new messages of the user, */
const enough = 6;
/** at so many at once. */
const mostMessages = 20;
/** Letters of them at most, and of a single one. */
const [mostLetters, longest] = [24_000, 8_000];
/** So many facts may wait. */
const mostFacts = 50;
/** With so many the text is written anew, except for the latest ones, */
const [workInFrom, stayFacts] = [17, 5];
/** in turns of so many. */
const mostAtOnce = 40;
/** Tokens the text may have; it is asked for 3,000, and our count is rather high. */
const longestText = 4_000;

interface Memory {
  /** The personas whose memory is worked on; `left`: messages still to be looked through, where somebody asked for it. */
  busy: ReadonlyMap<string, { left: number | null }>;
  /** Why the last thing somebody asked for didn't work. */
  failed: ReadonlyMap<string, Failure>;
}
export const useMemory = create<Memory>(() => ({ busy: new Map(), failed: new Map() }));
const set = <V>(map: ReadonlyMap<string, V>, id: string, value: V | undefined): ReadonlyMap<string, V> => new Map([...map, [id, value] as const].filter((e): e is [string, V] => e[1] !== undefined && (e[0] !== id || e[1] === value)));

/** One at a time for each persona. */
const running = new Map<string, { stop: AbortController; done: Promise<void> }>();

/** Runs it unless this persona's memory is being worked on: what was left out then is found the next time. */
function alone(persona: string, work: (signal: AbortSignal) => Promise<void>): Promise<void> {
  if (running.has(persona)) return Promise.resolve();
  const stop = new AbortController();
  useMemory.setState(({ busy }) => ({ busy: set(busy, persona, { left: null }) }));
  const done = work(stop.signal).finally(() => {
    running.delete(persona);
    useMemory.setState(({ busy }) => ({ busy: set(busy, persona, undefined) }));
  });
  running.set(persona, { stop, done });
  return done;
}

/** Stops working on a persona's memory, or on all. What was found so far stays. */
export async function stopLearning(persona?: string): Promise<void> {
  const some = [...running].filter(([id]) => persona === undefined || id === persona).map(([, r]) => r);
  for (const r of some) r.stop.abort();
  await Promise.allSettled(some.map((r) => r.done));
}

/** The persona, as long as it is there and is to remember. */
const remembering = (id: string): Persona | undefined => useData.getState().personas.find((p) => p.id === id && p.memory);

async function ask(model: ModelRef, instructions: string, now: string, most: number, signal: AbortSignal): Promise<{ text: string; cut: boolean }> {
  const connection = connectionOf(model);
  if (!connection) throw new Error("The model's server is gone.");
  const said = await answer(serverOf(connection), model.model, {
    turns: [
      { role: "system", text: instructions },
      { role: "user", text: now },
    ],
    ...requestFor(profileOf(model), "off"),
    temperature: 0.3,
    most,
    signal,
  });
  signal.throwIfAborted();
  return { text: said.text.trim(), cut: said.end === "length" };
}

/** What the model can't have meant as an answer. */
class Silent extends Error {}
const troubleOf = (e: unknown): Failure => (e instanceof Silent ? { trouble: "silent", detail: "" } : failureOf(e));

/** What the user wrote in this chat since it was looked through last, the oldest first. */
const newIn = (chat: Chat): Message[] => pathTo(useChats.getState().messages, chat.tip).filter((m) => m.by === "user" && m.createdAt > chat.learnedUntil);

/** Looks through the next messages of a chat. Gives how many are left, or undefined if it can't go on. */
async function look(chatId: string, personaId: string, model: ModelRef, signal: AbortSignal): Promise<number | undefined> {
  const persona = remembering(personaId);
  const chat = chatOf(chatId);
  if (!persona || !chat) return undefined;
  const all = newIn(chat);
  const { text: known, facts } = rememberedOf(personaId);
  if (all.length === 0) return 0;
  if (facts.length >= mostFacts) return undefined;
  const profile = profileOf(model);
  // Of what the model can read, about a third.
  const room = Math.min(mostLetters, (profile && contextOf(profile)) ?? mostLetters);
  const said: string[] = [];
  let taken = 0;
  for (let size = 0; taken < Math.min(all.length, mostMessages); taken++) {
    const words = withoutPasted(all[taken]!.text.slice(0, longest)).slice(0, room);
    size += words.length;
    if (said.length > 0 && size > room) break;
    if (words) said.push(words);
  }
  const until = all[taken - 1]!.createdAt;
  if (said.length > 0) {
    const { text } = await ask(model, extractionRequest(known, facts, said, persona.memoryInstructions), extractNow, 4_000, signal);
    if (!text) throw new Silent();
    // Meanwhile somebody may have switched it off, or written something down by hand.
    if (!remembering(personaId)) return undefined;
    const now = rememberedOf(personaId);
    for (const fact of unknownOf(factsIn(text), now.text, now.facts)) await keepFact(personaId, fact);
  }
  await learnedUntil(chatId, until);
  return all.length - taken;
}

/** Works the oldest facts into the text, all but the last `stay`. */
async function workIn(personaId: string, model: ModelRef, stay: number, signal: AbortSignal): Promise<void> {
  for (;;) {
    const persona = remembering(personaId);
    const { text: before, facts } = rememberedOf(personaId);
    const next = facts.slice(0, Math.max(0, facts.length - stay)).slice(0, mostAtOnce);
    if (!persona || next.length === 0) return;
    const { text, cut } = await ask(model, consolidationRequest(before, next.filter((f) => f.text), persona.memoryInstructions), consolidateNow, 8_000, signal);
    if (!text || cut || tokensOf(text) > longestText) throw new Silent();
    if (!remembering(personaId)) return;
    // Somebody changed it by hand while the model wrote: their word stands, and it is tried again the next time.
    const now = rememberedOf(personaId);
    if (now.text !== before || next.some((f) => !now.facts.some((n) => n.note.id === f.note.id && n.text === f.text))) return;
    await replaceMemory(personaId, text, next.map((f) => f.note));
  }
}

/** How many facts there were when working them in failed: with the same ones it would fail again after every answer. */
const failedWith = new Map<string, number>();

async function workInIfDue(persona: string, model: ModelRef, signal: AbortSignal): Promise<void> {
  const { length } = rememberedOf(persona).facts;
  if (length < workInFrom || failedWith.get(persona) === length) return;
  try {
    await workIn(persona, model, stayFacts, signal);
    failedWith.delete(persona);
  } catch (e) {
    if (!signal.aborted) failedWith.set(persona, length);
    throw e;
  }
}

/** After an answer: looks through what is new, if it is enough. The model is the one that has read it anyway. */
export function learnFrom(chatId: string, persona: string, model: ModelRef): Promise<void> {
  const chat = chatOf(chatId);
  if (!chat || !remembering(persona)) return Promise.resolve();
  return alone(persona, async (signal) => {
    try {
      if (newIn(chat).length >= enough) await look(chatId, persona, model, signal);
      await workInIfDue(persona, model, signal);
    } catch (e) {
      // The next answer brings the next try; nobody waits for this one.
      if (!signal.aborted) console.warn(e);
    }
  });
}

/** What hasn't been looked through yet in this persona's chats. */
export async function unlooked(persona: string): Promise<{ chat: string; messages: number }[]> {
  await loadAllMessages();
  return useChats
    .getState()
    .chats.filter((c) => c.persona === persona)
    .map((c) => ({ chat: c.id, messages: newIn(c).length }))
    .filter((c) => c.messages > 0)
    .reverse();
}

const asked = (persona: string, work: (signal: AbortSignal) => Promise<void>): Promise<void> =>
  alone(persona, async (signal) => {
    const say = (why: Failure | undefined) => useMemory.setState(({ failed }) => ({ failed: set(failed, persona, why) }));
    say(undefined);
    try {
      await work(signal);
    } catch (e) {
      if (!signal.aborted) say(troubleOf(e));
    }
  });

/** Looks through all chats with a persona, because somebody wants it to. */
export const lookThroughAll = (persona: Persona): Promise<void> =>
  asked(persona.id, async (signal) => {
    const chats = await unlooked(persona.id);
    let left = chats.reduce((n, c) => n + c.messages, 0);
    for (const { chat, messages } of chats) {
      let before = messages;
      while (before > 0) {
        useMemory.setState(({ busy }) => ({ busy: set(busy, persona.id, { left }) }));
        const now = chatOf(chat);
        const model = now && chosen(now, persona).model;
        await openChat(chat);
        const after = model ? await look(chat, persona.id, model, signal) : undefined;
        if (after === undefined) break;
        left -= before - after;
        before = after;
        await workInIfDue(persona.id, model!, signal);
      }
    }
  });

/** Works all facts into the text now. */
export const workInNow = (persona: Persona): Promise<void> =>
  asked(persona.id, async (signal) => {
    const { model } = chosen({ model: null, effort: null }, persona);
    if (model) await workIn(persona.id, model, 0, signal);
  });
