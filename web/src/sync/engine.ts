// SPDX-License-Identifier: AGPL-3.0-or-later
import { encodeJson, decodeJson } from "@chatsuki/crypto";
import { type Kept, type Place, recordType, type RecordType, type SyncRule } from "../storage/records";
import type { Vaulted } from "../storage/sealed";
import { type Entry, entryId, entryType, noted, placeOf, waits } from "./entry";
import { changed, merge, type Row, sameRow } from "./merge";
import type { Remote, RemoteRecord, RemoteWrite } from "./remote";

/** How far this device has read what the server has. */
interface Cursor extends Kept {
  epoch: string;
  next: number;
  /** The collections this version syncs. A newer one that knows more reads everything again. */
  knows: string;
}
export const cursorType = recordType<Cursor>("device", { epoch: ["", (v) => typeof v === "string"], next: [0, (v) => typeof v === "number"], knows: ["", (v) => typeof v === "string"] });
const cursorId = "cursor";

/** The most items one write may have, and how many bytes: less than Hestia takes, as sealing adds some. */
const batchItems = 100;
const batchBytes = 4_000_000;
/** The largest record, as JSON. What could be larger is made to fit (ADR 0031). */
export const largestRecord = 1_000_000;
/** What a value takes once it is sealed: padded to the next power of two. */
const sealedSize = (bytes: number) => 2 ** Math.ceil(Math.log2(Math.max(1024, bytes + 200)));

export interface Outcome {
  /** Records that stay here only because they are too large. */
  tooLarge: Place[];
  /** Records the server sent damaged, or older than they were before. What is here was kept. */
  suspicious: number;
}

const places = (place: Place): [Place, Place] => [place, { collection: entryType.collection, id: entryId(place) }];
const freshEntry = (place: Place): Entry => ({ ...entryType.fresh(entryId(place)) });
const wholeById = ({ partOfId }: Pick<SyncRule<Kept>, "partOfId">, id: string): Place | undefined => partOfId && { collection: partOfId.collection, id: partOfId.from(id) };
/** Everything in it counts as changed here, on top of what the server has (or doesn't). */
const allOf = (row: Row, base: Partial<Row> = {}) => changed(base, row);

/**
 * Brings this device and a backend together: reads what others changed, merges it, and sends what was changed here.
 * It holds no state that matters: whatever is interrupted is done again the next time (spec hestia-sync §6).
 */
export class SyncEngine {
  private touched = new Map<string, Place>();
  /** Whether everything has been looked through for changes that nobody told this page about. */
  private scanned = false;
  private suspicious = new Set<string>();
  private tooLarge = new Map<string, Place>();
  private knows: string;
  private stopped = false;
  private unfollow: () => void;

  constructor(
    private storage: Vaulted,
    private remote: Remote,
    private types: readonly RecordType<Kept>[],
    /** Something here changed that the server doesn't know yet. */
    changedHere: () => void = () => {},
  ) {
    this.knows = types.map((t) => t.collection).join();
    this.unfollow = storage.follow((all) => {
      const synced = all.filter((p) => this.ruleOf(p));
      for (const p of synced) {
        this.touched.set(entryId(p), p);
        this.tooLarge.delete(entryId(p));
      }
      if (synced.length > 0) changedHere();
    });
  }

  /** Ends a run that is under way before its next step. */
  stop(): void {
    this.stopped = true;
    this.unfollow();
  }

  private goOn(): void {
    if (this.stopped) throw new Error("Syncing was stopped.");
  }

  /** Reads and sends until both sides are the same. */
  async run(): Promise<Outcome> {
    await this.pull();
    await this.push();
    return { tooLarge: [...this.tooLarge.values()], suspicious: this.suspicious.size };
  }

  private typeOf({ collection, id }: Place): RecordType<Kept> | undefined {
    return this.types.find((t) => t.collection === collection && (!t.sync?.only || t.sync.only.includes(id)));
  }
  private ruleOf(place: Place): SyncRule<Row> | undefined {
    return this.typeOf(place)?.sync as SyncRule<Row> | undefined;
  }

  private async pull(): Promise<void> {
    const kept = await this.storage.get(cursorType, cursorId);
    // From the beginning again: what is met there is noted, to find what the server doesn't have.
    let all = !kept || kept.next === 0 || kept.knows !== this.knows;
    let since = all ? 0 : kept!.next;
    let epoch = kept?.epoch;
    let met = new Set<string>();
    let turned = false;
    for (;;) {
      this.goOn();
      const page = await this.remote.changes(since);
      const other = epoch !== undefined && page.epoch !== epoch;
      if (since > 0 && (other || since < page.oldest)) {
        [all, since, met] = [true, 0, new Set()];
        turned ||= other;
        epoch = page.epoch;
        continue;
      }
      turned ||= other;
      epoch = page.epoch;
      for (const record of page.records) {
        this.goOn();
        const place = await this.take(record, turned);
        if (place && all) met.add(entryId(place));
      }
      since = page.next;
      // Read in full, it counts only once it is complete.
      if (!all || !page.more) {
        if (all && !page.more) await this.missing(met);
        await this.storage.put(cursorType, { id: cursorId, epoch, next: since, knows: this.knows });
      }
      if (!page.more) return;
    }
  }

  /** Takes over what the server has. `turned`: it was set back, so an older revision there isn't a trick. */
  private async take(record: RemoteRecord, turned = false): Promise<Place | undefined> {
    if (record.state === "unreadable") {
      // Without a name it belongs to a newer version; with one, somebody damaged it.
      if (record.collection !== null) this.suspicious.add(`${record.collection}/?${record.rev}`);
      return undefined;
    }
    const place = { collection: record.collection, id: record.key };
    const type = this.typeOf(place);
    const rule = this.ruleOf(place);
    if (!type || !rule) return undefined;
    const theirs = record.state === "ok" ? this.rowOf(place, record.value) : undefined;
    if (record.state === "ok" && !theirs) {
      this.suspicious.add(entryId(place));
      return place;
    }
    // Asked before the step that writes: it has to look through other records.
    const needed = theirs ? false : await this.isNeeded(place);
    const whole = theirs && (wholeById(rule, place.id) ?? rule.partOf?.(type.read(theirs) as Row));
    const without = whole ? await this.isDeleted(whole) : false;
    const { rev } = record;
    await this.storage.edit(places(place), ([mine, raw]) => {
      const entry = raw && entryType.read(raw);
      if (entry && !turned) {
        if (rev < entry.rev) {
          this.suspicious.add(entryId(place));
          return [];
        }
        if (rev === entry.rev) return [];
      }
      const next = { ...(entry ?? freshEntry(place)), rev, seen: Math.max(rev, entry?.seen ?? 0) };
      const write = (row: Row | null | undefined, change: Partial<Entry>, copies: Row[] = []) => [
        ...(row === undefined ? [] : [{ ...place, row }]),
        ...copies.map((copy) => ({ collection: place.collection, id: copy.id, row: copy })),
        { ...places(place)[1], row: { ...next, was: {}, going: null, ...change } },
      ];
      if (entry && turned && rev < entry.rev) {
        // What is here is newer than what the server went back to.
        if (mine) return write(undefined, { was: allOf(mine, theirs) });
        if (theirs) return write(undefined, { going: entry.going ?? theirs });
      }
      if (!theirs) {
        if (!mine) return write(undefined, {});
        const stays = needed || !entry || (waits(entry) && !rule.deletionWins);
        return stays ? write(undefined, { was: allOf(mine) }) : write(null, {});
      }
      // What it belongs to is deleted, and whoever wrote it didn't know yet.
      if (without) return write(mine && null, { going: theirs });
      if (entry?.going) {
        if (rule.deletionWins) return write(undefined, { going: entry.going });
        // Deleted here. If it is still what was deleted, it goes; if somebody has written in it since, it stays.
        return sameRow(entry.going, theirs) ? write(undefined, { going: entry.going }) : write(theirs, {});
      }
      if (!mine) return write(theirs, {});
      const { row, copies } = merge(rule, entry ? entry.was : null, mine, theirs);
      return write(sameRow(row, mine) ? undefined : row, { was: changed(theirs, row) }, copies);
    });
    if (!theirs && !(await this.has(place))) await this.dropParts(place);
    // Perhaps the record itself stayed as it is, but the server has to hear of it.
    if (!this.suspicious.has(entryId(place))) this.touched.set(entryId(place), place);
    return place;
  }

  /** After a full reading: what this device had synced and the server doesn't have is sent again. Rather too much than lost. */
  private async missing(met: ReadonlySet<string>): Promise<void> {
    for (const entry of await this.storage.list(entryType)) {
      if (entry.rev === 0 || met.has(entry.id)) continue;
      const place = placeOf(entry);
      if (!this.ruleOf(place)) continue;
      await this.storage.edit(places(place), ([mine, raw]) => {
        if (!raw) return [];
        return [{ ...places(place)[1], row: { ...entryType.read(raw), rev: 0, was: mine ? allOf(mine) : {}, going: null } }];
      });
      this.touched.set(entry.id, place);
    }
  }

  /** Whether a record here can't do without this one. */
  private async isNeeded({ collection, id }: Place): Promise<boolean> {
    for (const type of this.types) {
      const needs = type.sync?.needs;
      if (!needs || type.collection === collection) continue;
      for (const row of await this.storage.rows(type.collection)) {
        if (needs(type.read(row)).some((p) => p.collection === collection && p.id === id)) return true;
      }
    }
    return false;
  }

  private async has({ collection, id }: Place): Promise<boolean> {
    return (await this.storage.get({ collection, fresh: (i) => ({ id: i }), read: (row) => row as Kept }, id)) !== undefined;
  }
  /** Whether it was there once, for this device or the server, and isn't any more. */
  private async isDeleted(place: Place): Promise<boolean> {
    return !(await this.has(place)) && (await this.storage.get(entryType, entryId(place))) !== undefined;
  }

  /** Deletes what is part of a record that is gone. */
  private async dropParts(whole: Place): Promise<void> {
    for (const type of this.types) {
      const { partOf, partOfId } = type.sync ?? {};
      if (partOfId ? partOfId.collection !== whole.collection : !partOf) continue;
      for (const { id, partOf: of } of await this.parts(type)) {
        if (of?.collection === whole.collection && of.id === whole.id) await this.drop({ collection: type.collection, id });
      }
    }
  }
  /** Every record of a kind, with what it is a part of. */
  private async parts(type: RecordType<Kept>): Promise<{ id: string; partOf?: Place }[]> {
    const { partOf, partOfId } = type.sync ?? {};
    if (!partOfId) return (await this.storage.rows(type.collection)).map((row) => ({ id: row.id, partOf: partOf?.(type.read(row)) }));
    const known = (await this.storage.list(entryType)).map(placeOf).filter((p) => p.collection === type.collection);
    return (await this.storage.ids(type.collection, known.map((p) => p.id))).map((id) => ({ id, partOf: wholeById({ partOfId }, id) }));
  }
  private drop(place: Place): Promise<void> {
    return this.storage.edit(places(place), ([mine, raw]) =>
      mine ? [{ ...place, row: null }, ...(raw ? [{ ...places(place)[1], row: { ...noted(entryType.read(raw), mine, undefined) } }] : [])] : [],
    );
  }

  private rowOf({ id }: Place, value: unknown): Row | undefined {
    const row = typeof value === "object" && value !== null ? (decodeJson(value) as Row) : undefined;
    return row?.id === id ? row : undefined;
  }

  /** Looks for everything the server doesn't know: once for each page, as later changes are told. */
  private async scan(): Promise<void> {
    const known = new Set<string>();
    for (const entry of await this.storage.list(entryType)) {
      known.add(entry.id);
      if (waits(entry)) this.touched.set(entry.id, placeOf(entry));
    }
    for (const type of this.types) {
      const wholes = new Map<string, boolean>();
      for (const { id, partOf: whole } of await this.parts(type)) {
        const place = { collection: type.collection, id };
        if (!this.ruleOf(place)) continue;
        if (whole) {
          // Left behind when the page was closed in the middle of it, or written after it was gone.
          const key = entryId(whole);
          if (!wholes.has(key)) wholes.set(key, await this.isDeleted(whole));
          if (wholes.get(key)) {
            await this.drop(place);
            continue;
          }
        }
        if (!known.has(entryId(place))) this.touched.set(entryId(place), place);
      }
    }
    this.scanned = true;
  }

  private async push(): Promise<void> {
    if (!this.scanned) await this.scan();
    // Conflicts bring new things to send. A server that answers with nothing else must not keep the app busy for ever.
    for (let turns = 0; this.touched.size > 0; turns++) {
      this.goOn();
      if (turns > 1000) throw new Error("The server keeps refusing the same changes.");
      const next = await this.batch();
      if (next.length === 0) continue;
      let results;
      try {
        ({ results } = await this.remote.write(next.map(({ item }) => item)));
      } catch (e) {
        for (const { place } of next) this.touched.set(entryId(place), place);
        throw e;
      }
      for (const [i, { place, sent }] of next.entries()) {
        const result = results[i]!;
        if (result.status === "ok") await this.arrived(place, sent, result.rev);
        else {
          if (result.status === "conflict" && result.current?.state === "unreadable") {
            this.suspicious.add(entryId(place));
            continue;
          }
          if (result.status === "conflict" && result.current) await this.take(result.current);
          else if (result.status === "conflict") await this.lost(place);
          // What is there can't be believed, so there is nothing to build on.
          if (!this.suspicious.has(entryId(place))) this.touched.set(entryId(place), place);
        }
      }
    }
  }

  /** The next things to send. They no longer count as touched: what is changed from here on is for the next time. */
  private async batch(): Promise<{ place: Place; item: RemoteWrite; sent: Row | null }[]> {
    // What others need goes first; deletions go last, and the other way round. So a device that has read only a part
    // never finds a note without its vault.
    const order = ({ collection }: Place) => this.types.findIndex((t) => t.collection === collection);
    const sorted = [...this.touched.values()].sort((a, b) => order(a) - order(b));
    const writes: Awaited<ReturnType<typeof this.batch>> = [];
    const deletions: { place: Place; item: RemoteWrite; sent: null }[] = [];
    let bytes = 0;
    for (const place of sorted) {
      if (writes.length === batchItems) break;
      this.touched.delete(entryId(place));
      const found = await this.waiting(place);
      if (!found) continue;
      if (!found.sent) {
        deletions.push({ place, item: found.item, sent: null });
        continue;
      }
      const json = new TextEncoder().encode(JSON.stringify("value" in found.item && found.item.value)).length;
      if (json > largestRecord) {
        this.tooLarge.set(entryId(place), place);
        continue;
      }
      bytes += sealedSize(json);
      if (bytes > batchBytes) {
        this.touched.set(entryId(place), place);
        break;
      }
      writes.push({ place, ...found });
    }
    const last = writes.length === 0 ? deletions.reverse().slice(0, batchItems) : [];
    for (const { place } of deletions) if (!last.some((d) => d.place === place)) this.touched.set(entryId(place), place);
    return [...writes, ...last];
  }

  /** What there is to send for this record, or nothing. */
  private async waiting(place: Place): Promise<{ item: RemoteWrite; sent: Row | null } | undefined> {
    let found: { item: RemoteWrite; sent: Row | null } | undefined;
    const needed = (await this.isGoing(place)) && (await this.isNeeded(place));
    await this.storage.edit(places(place), ([mine, raw]) => {
      found = undefined;
      const entry = raw ? entryType.read(raw) : freshEntry(place);
      const target = { collection: place.collection, key: place.id, base: entry.rev, seen: entry.seen };
      if (mine) {
        if (!raw || waits(entry)) found = { item: { ...target, value: encodeJson(mine) }, sent: mine };
      } else if (entry.going) {
        // Another device wrote in something that needs it, so it comes back.
        if (needed) return [{ ...place, row: entry.going }, { ...places(place)[1], row: { ...entry, going: null } }];
        found = { item: { ...target, deleted: true }, sent: null };
      }
      return [];
    });
    return found;
  }

  private async isGoing(place: Place): Promise<boolean> {
    return (await this.storage.get(entryType, entryId(place)))?.going != null;
  }

  /** The server has it. What was changed here since then still waits. */
  private arrived(place: Place, sent: Row | null, rev: number): Promise<void> {
    return this.storage.edit(places(place), ([mine, raw]) => {
      const entry = raw ? entryType.read(raw) : freshEntry(place);
      const next: Entry = { ...entry, rev, seen: Math.max(rev, entry.seen), was: {}, going: null };
      if (mine) next.was = changed(sent ?? {}, mine);
      else if (sent) next.going = sent;
      return [{ ...places(place)[1], row: { ...next } }];
    });
  }

  /** The server doesn't have what this builds on. */
  private lost(place: Place): Promise<void> {
    return this.storage.edit(places(place), ([mine, raw]) => {
      if (!raw) return [];
      return [{ ...places(place)[1], row: { ...entryType.read(raw), rev: 0, was: mine ? allOf(mine) : {}, going: null } }];
    });
  }
}
