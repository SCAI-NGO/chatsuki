// SPDX-License-Identifier: AGPL-3.0-or-later
import { maskCodeRegions, replaceShowers, resolveTealBracket, stripTeal, TEAL_BRACKET_RX } from "@chatsuki/voice";
import { piecesOf, type Step } from "../chats/step";
import { showersIn } from "../shower/find";
import { committedLength } from "./committed";

/**
 * Cuts what a persona said into the pieces that are spoken one after the other. From Chatsundere.
 *
 * It works on the text as the model wrote it, never on the one that is shown: there `[laugh]` is an emoji, and emojis
 * aren't spoken. `spokenText` keeps TEAL's tags; `speak` takes out those a service can't speak.
 *
 * A mood holds until the next one or the end of its paragraph. Each sentence is spoken on its own, so a later one gets
 * the mood put in front of it again; the narrator never gets the character's.
 */

export interface SpeechSegment {
  /** `${blockIndex}:${ordinal}` — stable addressing, tap-to-replay-ready. */
  segmentId: string;
  spokenText: string;
  blockIndex: number;
  /** Nth blank-line-separated paragraph within the block (skipped/dropped ones still count). */
  paragraphIndex: number;
  /** Its place among all pieces of the paragraph, whoever speaks them. */
  ordinalInParagraph: number;
  /** Range in the RAW block text. */
  charRange: [number, number];
  voice: "dialogue" | "narrator";
}
/** A piece of a whole answer; `showers`: how many emoji showers stand before its end, from the answer's beginning. */
export type AnswerPiece = SpeechSegment & { showers: number };

export interface SegmentationOpts {
  mode: "paragraph" | "sentence";
  roleplay: boolean;
}

/** Minimum spoken length before any segment has been emitted in the call. */
const MIN_FIRST = 20;
/** Minimum spoken length once at least one segment has been emitted. */
const MIN_REST = 30;

/** PUA sentinels emitted by `preprocessTeal`; stripped defensively. */
const TEAL_PUA = /[\u{E000}-\u{E002}]/gu;

/**
 * Blank-line paragraph splitting over a code-masked copy of `source`, so
 * fenced blocks containing blank lines never split. Returns `[start, end)`
 * half-open ranges into the original `source` (trailing whitespace trimmed off
 * each range's end, leading whitespace off its start). Empty input yields `[]`.
 */
export function paragraphRanges(source: string): Array<[number, number]> {
  if (source.length === 0) return [];
  // maskCodeRegions is NOT length-preserving, so we cannot split on the masked
  // copy and map offsets back cheaply. Instead we scan the RAW source
  // line-by-line with our own fence awareness — equivalent to
  // masking-then-splitting, but it keeps raw offsets exact. A blank line
  // outside a fence ends the current paragraph; blank lines inside a fence are
  // not boundaries.
  const ranges: Array<[number, number]> = [];
  let inFence = false;
  let fenceMarker = "";
  let paraStart: number | null = null;
  let lineStart = 0;

  const pushPara = (end: number): void => {
    if (paraStart === null) return;
    const [s, e] = trimRange(source, paraStart, end);
    if (e > s) ranges.push([s, e]);
    paraStart = null;
  };

  for (let i = 0; i <= source.length; i++) {
    const atEnd = i === source.length;
    if (!atEnd && source[i] !== "\n") continue;
    const line = source.slice(lineStart, i);
    const trimmed = line.trim();
    const fenceOpen = /^(```|~~~)/.exec(trimmed);

    if (inFence) {
      // CommonMark §4.5: a closing fence is ONLY the marker, optionally followed
      // by whitespace — a line like "```yaml" inside an open fence is content.
      if (fenceOpen && trimmed.startsWith(fenceMarker) && trimmed.slice(fenceMarker.length).trim() === "") inFence = false;
      // inside a fence: blank lines are never boundaries
    } else if (fenceOpen) {
      inFence = true;
      fenceMarker = fenceOpen[1] ?? "```";
      if (paraStart === null) paraStart = lineStart;
    } else if (trimmed === "") {
      pushPara(lineStart);
    } else if (paraStart === null) {
      paraStart = lineStart;
    }

    lineStart = i + 1;
  }
  pushPara(source.length);
  return ranges;
}

/** Trim leading/trailing whitespace off a `[start, end)` range. */
function trimRange(source: string, start: number, end: number): [number, number] {
  let s = start;
  let e = end;
  while (s < e && /\s/.test(source[s] ?? "")) s++;
  while (e > s && /\s/.test(source[e - 1] ?? "")) e--;
  return [s, e];
}

/**
 * Intl.Segmenter sentence boundaries over `paragraph`, WITHOUT the merge rule
 * (raw boundaries). Returns `[start, end)` ranges into `paragraph`. Internal to
 * this module.
 */
function sentenceRanges(paragraph: string): Array<[number, number]> {
  if (paragraph.length === 0) return [];
  const ranges: Array<[number, number]> = [];
  for (const { segment, index } of SENTENCE_SEGMENTER.segment(paragraph)) {
    if (segment.length === 0) continue;
    ranges.push([index, index + segment.length]);
  }
  return ranges;
}

interface VoiceRange {
  start: number;
  end: number;
  voice: "dialogue" | "narrator";
}

/**
 * Module-level sentence segmenter. `Intl.Segmenter` instances are reentrant
 * (they hold no per-call state), so one instance shared across calls is safe
 * and avoids repeated construction overhead.
 */
const SENTENCE_SEGMENTER = new Intl.Segmenter(undefined, { granularity: "sentence" });

/** `(?<!\*)\*(?!\*)…\*(?!\*)` — a single-asterisk span, not bold, not nested. */
const SINGLE_ASTERISK = /(?<!\*)\*(?!\*)([^*\n]+)\*(?!\*)/g;

/**
 * Within a paragraph `[start, end)`, split into ordered narrator/dialogue
 * sub-ranges when `roleplay` is on. Narrator ranges are the inner text of
 * single-asterisk spans; everything else is dialogue. Matches inside masked
 * code regions never fire. Whitespace-only sub-ranges are not emitted. When
 * `roleplay` is off, the whole paragraph is one dialogue range.
 */
function voiceRanges(source: string, start: number, end: number, roleplay: boolean, isCode: (offset: number) => boolean): VoiceRange[] {
  if (!roleplay) return [{ start, end, voice: "dialogue" }];

  const slice = source.slice(start, end);
  const out: VoiceRange[] = [];
  let cursor = start;

  const pushDialogue = (from: number, to: number): void => {
    if (to <= from) return;
    if (source.slice(from, to).trim() === "") return;
    out.push({ start: from, end: to, voice: "dialogue" });
  };

  SINGLE_ASTERISK.lastIndex = 0;
  for (let m = SINGLE_ASTERISK.exec(slice); m !== null; m = SINGLE_ASTERISK.exec(slice)) {
    const openAt = start + m.index;
    if (isCode(openAt)) continue;
    const inner = m[1] ?? "";
    const innerStart = openAt + 1;
    const innerEnd = innerStart + inner.length;
    pushDialogue(cursor, openAt);
    if (source.slice(innerStart, innerEnd).trim() !== "") {
      out.push({ start: innerStart, end: innerEnd, voice: "narrator" });
    }
    cursor = innerEnd + 1; // skip the closing '*'
  }
  pushDialogue(cursor, end);
  return out;
}

interface StripOpts {
  /** Strip single-`*` emphasis pairs. False inside roleplay (the cut consumed them). */
  stripSingleAsteriskEmphasis: boolean;
}

/**
 * Reduce a raw Markdown slice to plain spoken text. Order matters; see inline
 * comments. TEAL bracket tags such as `[laugh]` are deliberately preserved
 * (canonical speech text). Returns the collapsed, trimmed result.
 */
function stripForSpeech(text: string, { stripSingleAsteriskEmphasis }: StripOpts): string {
  let out = text;

  // 1. Remove code regions entirely.
  out = maskCodeRegions(out).masked.replace(/\0CODE\d+\0/g, "");
  // 2. Defensive: drop any TEAL PUA sentinels (raw LLM text should not carry them).
  out = out.replace(TEAL_PUA, "");
  // An emoji shower is seen, not heard; before its emojis go and leave the rest of the tag.
  out = replaceShowers(out, () => "");
  // 3. Images before links (image syntax is a superset of link syntax).
  out = out.replace(/!\[[^\]]*\]\([^)]*\)/g, "");
  // 4. Links → label. Bracket spans without a following `(` (e.g. `[laugh]`) stay.
  out = out.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  // 5. Headings: leading `#` run.
  out = out.replace(/^[ \t]*#{1,6}[ \t]+/gm, "");
  // 6. Blockquote markers.
  out = out.replace(/^[ \t]*>[ \t]?/gm, "");
  // 7. List markers.
  out = out.replace(/^[ \t]*(?:[-*+]|\d+\.)[ \t]+/gm, "");
  // 8. Bold / italic. `**`/`__` always; `_`; single `*` only when asked.
  // Known limitation: nested emphasis such as `**bold *inner* bold**` is not
  // unwrapped recursively — the non-recursive strip leaves markers in spokenText
  // for that rare case.
  out = out.replace(/\*\*([^*]+)\*\*/g, "$1");
  out = out.replace(/__([^_]+)__/g, "$1");
  out = out.replace(/(?<![A-Za-z0-9])_([^_\n]+)_(?![A-Za-z0-9])/g, "$1");
  if (stripSingleAsteriskEmphasis) {
    out = out.replace(/(?<!\*)\*(?!\*)([^*\n]+)\*(?!\*)/g, "$1");
  }
  // 9. Bare URLs.
  out = out.replace(/\bhttps?:\/\/\S+/g, "");
  // 10. Emoji: pictographics, ZWJ sequences, variation selectors, skin tones.
  // The modifier is an alternation (not a character class) because the
  // skin-tone modifiers are themselves Extended_Pictographic, which Biome's
  // noMisleadingCharacterClass forbids inside a class.
  const EMOJI_MOD = "(?:\\u{FE0F}|[\\u{1F3FB}-\\u{1F3FF}])?";
  const emoji = new RegExp(`\\p{Extended_Pictographic}${EMOJI_MOD}(?:\\u{200D}\\p{Extended_Pictographic}${EMOJI_MOD})*`, "gu");
  out = out.replace(emoji, "");
  // 11. Collapse whitespace and trim.
  out = out.replace(/\s+/g, " ").trim();
  return out;
}

/** A piece of a paragraph that is spoken on its own. */
export interface EmittedRange {
  /** `[start, end)` offsets into the paragraph slice passed in. */
  range: [number, number];
  /** The canonical spoken text of this segment (already stripped/collapsed). */
  spokenText: string;
  voice: "dialogue" | "narrator";
}

/**
 * The pieces of one paragraph: narration and speech apart in roleplay, then sentences, short ones joined with the next.
 * `firstInBlock`: the first piece of all may be shorter, so that something is heard sooner.
 */
export function emittedRangesForParagraph(paragraphSource: string, opts: SegmentationOpts, firstInBlock: boolean): EmittedRange[] {
  const codeSpans = findCodeSpans(paragraphSource);
  const isCode = (offset: number): boolean => codeSpans.some(([s, e]) => offset >= s && offset < e);

  const stripSingle = !opts.roleplay;
  const vRanges = voiceRanges(paragraphSource, 0, paragraphSource.length, opts.roleplay, isCode);

  const out: EmittedRange[] = [];
  // Bracket content of the last mood seen in this paragraph per voice, carried
  // into that voice's later sentence segments. Keyed by voice so a
  // character's mood never reaches the narrator. Updated before the
  // speakability gate so a mood in a dropped segment still holds.
  const activeMood: Record<VoiceRange["voice"], string | null> = {
    dialogue: null,
    narrator: null,
  };
  const collect = (range: [number, number], spokenText: string, voice: VoiceRange["voice"]): void => {
    // Speakability gate: a segment without a single letter or digit (thematic
    // breaks like `---`, stray emphasis rubble, bare ellipses) must never reach
    // synthesis — providers reject such input (device finding 2026-06-11).
    // Judged on the fully TEAL-stripped text (level 0): a tag-only segment such
    // as `[laugh]` or `[sad]` would survive a raw test but reach an offering
    // below the tag's level as EMPTY input. A lone tag says nothing on its own
    // at any level, so dropping it everywhere is right.
    const carried = opts.mode === "sentence" ? activeMood[voice] : null;
    activeMood[voice] = lastMood(spokenText) ?? activeMood[voice];
    if (!/[\p{L}\p{N}]/u.test(stripTeal(spokenText))) return;
    const spoken = carried !== null && !opensWithMood(spokenText) ? `[${carried}] ${spokenText}` : spokenText;
    out.push({ range, spokenText: spoken, voice });
  };

  for (const v of vRanges) {
    if (opts.mode === "paragraph") {
      const spoken = stripForSpeech(paragraphSource.slice(v.start, v.end), {
        stripSingleAsteriskEmphasis: stripSingle,
      });
      collect([v.start, v.end], spoken, v.voice);
      continue;
    }
    // Sentence mode: split this voice range into sentences, with merge-forward.
    emitSentences(paragraphSource, v, stripSingle, firstInBlock && out.length === 0, collect);
  }

  return out;
}

/** {@link TEAL_BRACKET_RX} anchored at the start of the text. */
const LEADING_BRACKET = new RegExp(`^${TEAL_BRACKET_RX.source}`);

/** Trimmed content of the last mood bracket in `text`, or null if none. */
function lastMood(text: string): string | null {
  let found: string | null = null;
  for (const m of text.matchAll(TEAL_BRACKET_RX)) {
    const content = m[1] ?? "";
    if (resolveTealBracket(content)?.kind === "mood") found = content.trim();
  }
  return found;
}

/** Whether `text` opens with a mood bracket (it then needs no carried prefix). */
function opensWithMood(text: string): boolean {
  const m = LEADING_BRACKET.exec(text);
  return m !== null && resolveTealBracket(m[1] ?? "")?.kind === "mood";
}

/**
 * Segment one block of raw text into speakable segments. `blockIndex` is the
 * index of this block among the message's content blocks (so `segmentId`s are
 * stable across a message).
 */
export function segmentBlock(source: string, blockIndex: number, opts: SegmentationOpts): SpeechSegment[] {
  const paragraphs = paragraphRanges(source);
  const segments: SpeechSegment[] = [];
  let emittedOrdinal = 0;
  const ordinalByParagraph = new Map<number, number>();

  const nextOrdinalInParagraph = (paragraphIndex: number): number => {
    const n = ordinalByParagraph.get(paragraphIndex) ?? 0;
    ordinalByParagraph.set(paragraphIndex, n + 1);
    return n;
  };

  paragraphs.forEach(([pStart, pEnd], paragraphIndex) => {
    const slice = source.slice(pStart, pEnd);
    // `firstInBlock` is true until the block has emitted its first segment; this
    // reproduces the previous MIN_FIRST-once-per-block behaviour exactly.
    const emitted = emittedRangesForParagraph(slice, opts, segments.length === 0);
    for (const e of emitted) {
      segments.push({
        segmentId: `${blockIndex}:${emittedOrdinal}`,
        spokenText: e.spokenText,
        blockIndex,
        paragraphIndex,
        ordinalInParagraph: nextOrdinalInParagraph(paragraphIndex),
        // Re-base the paragraph-relative range onto the block.
        charRange: [pStart + e.range[0], pStart + e.range[1]],
        voice: e.voice,
      });
      emittedOrdinal++;
    }
  });

  return segments;
}

/**
 * Split a voice range into sentences and emit them with the merge-forward rule:
 * a sentence shorter than the running minimum merges with the FOLLOWING
 * sentence (range union, spokenText re-stripped from the merged slice); a
 * trailing short sentence merges backward. `collect` receives ranges in the
 * same offset space as `source` (the paragraph slice).
 */
function emitSentences(
  source: string,
  v: VoiceRange,
  stripSingle: boolean,
  noneEmittedYet: boolean,
  collect: (range: [number, number], spokenText: string, voice: VoiceRange["voice"]) => void,
): void {
  const slice = source.slice(v.start, v.end);
  const rawRanges = sentenceRanges(slice).map(([s, e]): [number, number] => [v.start + s, v.start + e]);

  // Build merged-forward groups. `firstEmitted` tracks whether ANY segment has
  // been emitted in the whole call yet (drives the 20 vs 30 minimum).
  const strip = (s: number, e: number): string => stripForSpeech(source.slice(s, e), { stripSingleAsteriskEmphasis: stripSingle });

  const groups: Array<[number, number]> = [];
  let pendingStart: number | null = null;
  let anyEmittedBefore = !noneEmittedYet;

  for (const [rangeStart, e] of rawRanges) {
    const start: number = pendingStart ?? rangeStart;
    const text = strip(start, e);
    if (text.length === 0) {
      // Empty so far; keep accumulating to absorb into the next sentence.
      pendingStart = start;
      continue;
    }
    const min = anyEmittedBefore || groups.length > 0 ? MIN_REST : MIN_FIRST;
    if (text.length < min) {
      // Too short — merge forward by carrying the start into the next sentence.
      pendingStart = start;
      continue;
    }
    groups.push([start, e]);
    pendingStart = null;
    anyEmittedBefore = true;
  }
  // Trailing leftover (short final sentence) merges backward into the last group.
  if (pendingStart !== null) {
    const last = groups[groups.length - 1];
    if (last) {
      last[1] = v.end;
    } else {
      // No prior group: the whole range is one (possibly short) group.
      groups.push([pendingStart, v.end]);
    }
  }

  for (const [s, e] of groups) {
    const spoken = strip(s, e);
    if (spoken.length > 0) collect([s, e], spoken, v.voice);
  }
}

/**
 * Find `[start, end)` raw-offset ranges of fenced and inline code regions.
 *
 * Fenced blocks are detected with a line-based scan applying the same
 * CommonMark §4.5 close rule as `paragraphRanges`: a closing fence line must
 * consist of ONLY the opening marker (optionally followed by whitespace), so a
 * line like "```yaml" inside an open fence is content, not a closer.
 */
function findCodeSpans(source: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];

  // --- Fenced blocks (line-based) ---
  let inFence = false;
  let fenceMarker = "";
  let fenceStart = 0;
  let lineStart = 0;

  for (let i = 0; i <= source.length; i++) {
    const atEnd = i === source.length;
    if (!atEnd && source[i] !== "\n") continue;
    const trimmed = source.slice(lineStart, i).trim();
    const fenceOpen = /^(```|~~~)/.exec(trimmed);

    if (inFence) {
      // Closing fence: only the marker, optionally followed by whitespace.
      if (fenceOpen && trimmed.startsWith(fenceMarker) && trimmed.slice(fenceMarker.length).trim() === "") {
        spans.push([fenceStart, i]); // include up to (but not past) the newline
        inFence = false;
      }
    } else if (fenceOpen) {
      inFence = true;
      fenceMarker = fenceOpen[1] ?? "```";
      fenceStart = lineStart;
    }

    lineStart = i + 1;
  }
  // Unclosed fence: treat the rest as a code span.
  if (inFence) {
    spans.push([fenceStart, source.length]);
  }

  // --- Inline code (backtick runs) ---
  const inline = /(`+)([\s\S]*?)\1/g;
  for (let m = inline.exec(source); m !== null; m = inline.exec(source)) {
    const start = m.index;
    const end = start + m[0].length;
    // Skip inline matches that fall inside an already-recorded fence.
    if (spans.some(([s, e]) => start >= s && start < e)) continue;
    spans.push([start, end]);
  }
  return spans;
}

/**
 * All pieces of an answer, cut at the persona's tool steps as it is shown. While it still comes (`done` is false), only
 * the paragraphs that are finished; those already there never change.
 */
export function segmentsOf(text: string, steps: readonly Step[], done: boolean, opts: SegmentationOpts): AnswerPiece[] {
  const pieces = piecesOf(text, steps);
  let before = 0;
  return pieces.flatMap((piece, n) => {
    const found = segmentBlock(done || n < pieces.length - 1 ? piece.text : piece.text.slice(0, committedLength(piece.text)), n, opts).map((s) => ({ ...s, showers: before + showersIn(piece.text.slice(0, s.charRange[1])).length }));
    before += showersIn(piece.text).length;
    return found;
  });
}
