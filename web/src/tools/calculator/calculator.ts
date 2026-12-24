// SPDX-License-Identifier: AGPL-3.0-or-later
// Runs one script a model wrote, and nothing else ever: the page ends this worker with the answer. The web server gives
// this file a policy of its own (deploy/nginx.conf): it may turn text into a script, and it reaches no address at all.
// The policy says nothing about the browser's storage, where the sealed records and a key's handle are, so everything
// but the language itself is taken away before the script runs, and it doesn't run where something can't be.
import { empty, evaluate, type Outcome } from "./evaluate";

const answer = self.postMessage.bind(self) as (outcome: Outcome) => void;
self.addEventListener(
  "message",
  ({ data }: MessageEvent<string>) => {
    const left = empty(self);
    if (left.length > 0) answer({ output: `Scripts can't run in this browser: ${left.join(", ")} would be within their reach.`, ok: false });
    else void evaluate(data).then(answer);
  },
  { once: true },
);
