// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Asker, beginSignIn, findSignIn, type Reach, type SignIn } from "@chatsuki/tools";
import { allow, via, type Way } from "../../net/ways";

/** Where a server's sign-in sends the person back to: a page that only passes on what it brings (SignedIn.tsx). */
export const signedInPath = "/signed-in";
const channel = "chatsuki.signed-in";

/** Calls an address the server named, on the way its calls take. */
export const reachBy = (way: Way): Reach => async (address, init) => {
  await allow(way, address);
  return via(way)(address, init);
};

const asker = (): Asker => ({ name: "Chatsuki", back: window.location.origin + signedInPath, document: window.location.protocol === "https:" ? `${window.location.origin}/oauth-client.json` : "" });

/** Everything up to where the person has to go. */
export async function prepareSignIn(address: string, way: Way, challenge: string): Promise<{ address: string; host: string; state: string; finish(answer: string): Promise<SignIn> }> {
  const reach = reachBy(way);
  const begun = await beginSignIn(await findSignIn(address, challenge, reach), asker(), reach);
  return { ...begun, host: new URL(begun.address).host };
}

/** Listens for the answer the other tab brings, and says there that it has arrived. */
export function awaitAnswer(state: string, arrived: (answer: string) => void): () => void {
  const line = new BroadcastChannel(channel);
  line.onmessage = ({ data }: MessageEvent<{ answer?: string }>) => {
    if (typeof data.answer !== "string" || new URLSearchParams(data.answer).get("state") !== state) return;
    line.postMessage({ taken: data.answer });
    arrived(data.answer);
  };
  return () => line.close();
}

/** Passes an answer on to the tab that waits for it. False: none does. */
export function handOver(answer: string, ms = 2_000): Promise<boolean> {
  const line = new BroadcastChannel(channel);
  return new Promise((done) => {
    const end = (taken: boolean) => {
      clearTimeout(timer);
      line.close();
      done(taken);
    };
    const timer = setTimeout(() => end(false), ms);
    line.onmessage = ({ data }: MessageEvent<{ taken?: string }>) => data.taken === answer && end(true);
    line.postMessage({ answer });
  });
}

/** What somebody pasted: the whole address they came back to, or what stands behind its "?". */
export const answerIn = (pasted: string): string => pasted.trim().replace(/^[^?]*\?/, "");
