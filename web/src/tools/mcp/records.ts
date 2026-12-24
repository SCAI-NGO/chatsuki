// SPDX-License-Identifier: AGPL-3.0-or-later
import type { McpTool, SignIn } from "@chatsuki/tools";
import { direct, isWay, type Way } from "../../net/ways";
import { type Kept, recordType } from "../../storage/records";

/** When somebody is asked before a tool is used: each time, only where it may change something, or never. */
export const askings = ["always", "changes", "never"] as const;
export type Asking = (typeof askings)[number];

/** A server that offers tools, over the Model Context Protocol. */
export interface McpServer extends Kept {
  /** What the user calls it. */
  name: string;
  address: string;
  /** Empty: it wants none. */
  key: string;
  /** Given by the server's own sign-in, in place of a key. Without `access` it has ended. */
  signIn: SignIn | null;
  way: Way;
  /** What it says about itself, for models. */
  about: string;
  /** As they were when the user last asked for them: a server can't slip in others, or tell models something else. */
  tools: McpTool[];
  /** The names of those that nobody may use. */
  off: string[];
  asking: Asking;
  createdAt: number;
}

const text = (v: unknown) => typeof v === "string";
const isTool = (v: unknown): v is McpTool => {
  const t = (v ?? {}) as Partial<McpTool>;
  return text(t.name) && text(t.title) && text(t.description) && typeof t.input === "object" && t.input !== null && typeof t.reads === "boolean";
};
const isSignIn = (v: unknown): v is SignIn => {
  const s = (v ?? {}) as Partial<SignIn>;
  return [s.issuer, s.token, s.client, s.secret, s.resource, s.access, s.refresh].every(text) && (s.ends === null || typeof s.ends === "number") && typeof s.at === "number";
};
export const mcpServerType = recordType<McpServer>(
  "mcpServers",
  {
    name: ["", text],
    address: ["", text],
    key: ["", text],
    signIn: [null, (v) => v === null || isSignIn(v)],
    way: [direct, isWay],
    about: ["", text],
    tools: [[], (v) => Array.isArray(v) && v.every(isTool)],
    off: [[], (v) => Array.isArray(v) && v.every(text)],
    // Also for a word that only a newer version knows.
    asking: ["always", (v) => askings.includes(v as Asking)],
    createdAt: [0, (v) => typeof v === "number"],
  },
  // Deleted because nobody should reach it any more: a change made elsewhere must not bring its key back.
  {
    deletionWins: true,
    // Two devices renewed it: the server takes back the older one, whoever changed the record last.
    settle: (both, { signIn: mine }, { signIn: theirs }) => (both.has("signIn") && mine && theirs ? { signIn: mine.at >= theirs.at ? mine : theirs } : {}),
  },
);

/** Where it is, for people. */
export const hostOf = ({ address, way }: Pick<McpServer, "address" | "way">): string => (way.by === "service" ? way.at : new URL(address).host);
export const toolsOf = ({ tools, off }: Pick<McpServer, "tools" | "off">): McpTool[] => tools.filter((t) => !off.includes(t.name));
export const asksFor = ({ asking }: Pick<McpServer, "asking">, tool: Pick<McpTool, "reads">): boolean => asking === "always" || (asking === "changes" && !tool.reads);
