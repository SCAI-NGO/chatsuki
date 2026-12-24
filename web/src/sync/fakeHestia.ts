// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Hestia, OpenedRecord, TokenStore } from "hestia-client";
import { FakeServer } from "./fakeRemote";
import type { MakeHestia } from "./hestia";
import type { RemoteRecord, RemoteWrite } from "./remote";

class HestiaError extends Error {
  override name = "HestiaError";
  constructor(
    readonly code: string,
    readonly status?: number,
  ) {
    super(code);
  }
}

/** One person's space on a Hestia in memory. What isn't needed here is tested with a real one (e2e/hestia.test.ts). */
export class FakeAccount {
  server = new FakeServer();
  /** How often the key was changed; undefined: no vault yet. */
  key: number | undefined;
  codes = new Set<string>();
  recovery = "";
  recoveries = 0;
  /** Accesses that were ended. */
  ended = new Set<string>();
  reachable = true;
  /** Addresses its proxy may call, and those somebody has asked for. */
  allowed = new Set<string>();
  wanted = new Set<string>();
  /** Its computers at home, and which of them Chatsuki is linked with. The code for one is "hestia-link:" and its id. */
  homes = new Map<string, { name: string; online: boolean; linked: boolean; /** What it lets Chatsuki use. */ services?: { id: string; name: string; classes: string[] }[] }>();
  /** What it says about computers at home if it has none: 403 without the right, 404 where they are off. */
  noHomes: 403 | 404 | undefined;
  private made = 0;
  constructor(readonly space: string) {}

  code(prefix: string): string {
    return `${prefix}${++this.made}`;
  }
}

// The form of a real one, with its check.
export const recoveryKeys = ["G20R-50W4-GP38-F249-HA5R-S3CE-HY89-34MK-JJAS-D5WR-K6D9-Q74X-KTFG-3", "0000-0000-0000-0000-0000-0000-0000-0000-0000-0000-0000-0000-0000-0"];

/** `signedIn`: whose access a sign-in brings. */
export function fakeHestia(world: { signedIn: FakeAccount }): MakeHestia {
  const accounts = new Map<string, FakeAccount>();
  return async (_, store: TokenStore) => {
    const account = async (): Promise<FakeAccount> => {
      const access = (await store.get("tokens")) as string | undefined;
      const found = access && accounts.get(access);
      if (!found || found.ended.has(access)) throw new HestiaError("signed_out");
      if (!found.reachable) throw new HestiaError("unreachable");
      return found;
    };
    let open = false;
    const kept = async () => (await store.get("vault")) as { secret: string; key: number } | undefined;
    const keep = async (secret: string, key: number) => {
      await store.set("vault", { secret, key });
      open = true;
    };
    const current = async () => {
      if (!open) throw new HestiaError("locked");
      const a = await account();
      if ((await kept())?.key !== a.key) throw new HestiaError("key_changed");
      return a;
    };
    const homes = async () => {
      const a = await current();
      if (a.noHomes) throw new HestiaError("refused", a.noHomes);
      return [...a.homes].map(([id, home]) => ({ id, ...home }));
    };
    const receive = async (good: (a: FakeAccount) => boolean, secret: string) => {
      const a = await account();
      if (!good(a)) throw new HestiaError("bad_code");
      await keep(secret, a.key!);
    };
    const full = (r: RemoteRecord): OpenedRecord => ({ id: "", seq: 0, ...r }) as OpenedRecord;
    const remote = (a: FakeAccount) => a.server.connect();
    return {
      signIn: async () => {
        await store.set("pending:here", "verifier");
      },
      completeSignIn: async () => {
        if (!(await store.get("pending:here"))) throw new HestiaError("refused");
        await store.delete("pending:here");
        const access = `access-${accounts.size}`;
        accounts.set(access, world.signedIn);
        await store.set("tokens", access);
        return "signed-in";
      },
      signedIn: async () => (await store.get("tokens")) !== undefined,
      space: async () => accounts.get((await store.get("tokens")) as string)?.space,
      signOut: async () => store.delete("tokens"),
      onChange: () => () => {},
      proxy: {
        routes: async () => [
          ...(await homes()).filter((h) => h.linked).map(({ id, name, online }) => ({ id, name, online, readsTraffic: false })),
          { id: "hestia", name: "Hestia", readsTraffic: true, online: true },
        ],
        via: (id: string) => ({
          ask: async (origin: string) => {
            const a = await account();
            a.wanted.add(origin);
            return a.allowed.has(origin) ? "approved" : "waiting";
          },
          fetch: async (url: string) => {
            try {
              if (id !== "hestia") {
                const home = (await homes()).find((h) => h.id === id && h.linked);
                if (!home?.online) throw new HestiaError(home ? "home_offline" : "not_linked");
              }
              if (!(await account()).allowed.has(new URL(url).origin)) throw new HestiaError("target_not_approved");
            } catch (cause) {
              throw new TypeError("no answer", { cause });
            }
            return new Response(`${id} ${url}`);
          },
        }),
      },
      services: async () => {
        const linked = (await homes()).filter((h) => h.linked);
        if (linked.length > 0 && linked.every((h) => !h.online)) throw new HestiaError("home_offline");
        return linked.filter((h) => h.online).flatMap((home) =>
          (home.services ?? []).map((service) => ({
            ...service,
            home,
            // The same for services of the same id on two computers, as Hestia's are.
            url: `https://${service.id}.home.invalid`,
            fetch: async (url: string) => {
              const now = (await homes()).find((h) => h.id === home.id);
              const code = !now?.linked || !now.services?.some((s) => s.id === service.id) ? "not_linked" : !now.online ? "home_offline" : undefined;
              if (code) throw new TypeError("no answer", { cause: new HestiaError(code) });
              return new Response(`${home.name}: ${service.name} ${new URL(url).pathname}`);
            },
          })),
        );
      },
      link: {
        homes,
        add: async (code: string) => {
          const id = code.replace("hestia-link:", "");
          if (!(await homes()).some((h) => h.id === id)) throw new HestiaError("bad_code");
          const home = (await account()).homes.get(id)!;
          if (!home.online) throw new HestiaError("home_offline");
          home.linked = true;
        },
        remove: async (id: string) => {
          (await account()).homes.get(id)!.linked = false;
        },
      },
      records: {
        changes: async ({ since }: { since: number }) => {
          const page = await remote(await current()).changes(since);
          return { ...page, records: page.records.map(full) };
        },
        write: async (items: readonly RemoteWrite[]) => remote(await current()).write(items),
        get: async ([{ collection, key }]: [{ collection: string; key: string }]) => {
          const found = (await current()).server.stored.get(`${collection}/${key}`);
          return { epoch: "", records: [found ? full({ state: "ok", rev: found.rev, collection, key, value: found.value }) : null] };
        },
      },
      vault: {
        state: async () => ((await kept()) ? (open ? "unlocked" : "locked") : "none"),
        create: async (secret: string) => {
          const a = await account();
          if (a.key !== undefined) throw new HestiaError("vault_exists");
          a.key = 1;
          await keep(secret, 1);
        },
        unlock: async ({ passphrase }: { passphrase: string }) => {
          if ((await kept())?.secret !== passphrase) throw new HestiaError("wrong_passphrase");
          open = true;
        },
        forget: async () => {
          await store.delete("vault");
          open = false;
        },
        createRecoveryKey: async () => {
          const a = await current();
          return (a.recovery = recoveryKeys[a.recoveries++ % 2]!);
        },
        restore: (key: string, secret: string) => receive((a) => key === a.recovery, secret),
        createDeviceCode: async () => {
          const a = await current();
          const code = a.code("hestia-device:");
          a.codes.add(code);
          return { code, expiresAt: Date.now() / 1000 + 600, used: async () => !a.codes.has(code), cancel: async () => void a.codes.delete(code) };
        },
        join: (code: string, secret: string) => receive((a) => a.codes.delete(code), secret),
        removeOtherDevices: async () => {
          const a = await current();
          const mine = (await store.get("tokens")) as string;
          for (const [access, of] of accounts) if (of === a && access !== mine) a.ended.add(access);
          a.key!++;
          a.recovery = "";
          await keep((await kept())!.secret, a.key!);
        },
      },
    } as unknown as Hestia;
  };
}
