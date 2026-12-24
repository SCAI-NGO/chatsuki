// SPDX-License-Identifier: AGPL-3.0-or-later
import "./fonts";
import "./index.css";
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App, Notice, Safety } from "./App";
import { startLanguage } from "./i18n/i18n";
import { LockScreen } from "./lock/LockScreen";
import { startConnection, wantsPassphrase } from "./state/connection";
import { saveNow, startData } from "./state/data";
import { startMeaning } from "./state/meaning";
import { startTrashDuty } from "./state/trashDuty";
import { startVault } from "./state/vault";
import { startVersion } from "./state/version";
import { lockedPasskeys, openStorage, type Vaulted } from "./storage/sealed";
import { takeArrival } from "./sync/arrival";
import { hestiaAddress } from "./sync/server";
import { startInstall } from "./state/install";
import { startLook } from "./theme/look";
import { SignedIn } from "./tools/mcp/SignedIn";
import { handOver, signedInPath } from "./tools/mcp/signingIn";

startLook();
startInstall();

const root = createRoot(document.getElementById("root")!);
const show = (content: ReactNode) =>
  root.render(
    <StrictMode>
      <Safety>{content}</Safety>
    </StrictMode>,
  );

// Back from the sign-in of a server with tools, in a tab of its own: the answer goes to the tab that asked, before
// anything here opens.
const back = window.location.pathname === signedInPath ? window.location.search : undefined;
if (back !== undefined) window.history.replaceState(null, "", signedInPath);

// The app doesn't wait for the server's address, except where somebody comes from there.
const address = hestiaAddress();
const arrival = address.then((server) => takeArrival(server ?? ""));

/** Everything that needs the opened storage. `typed`: the passphrase or recovery key, where one was typed. */
async function startWith(storage: Vaulted, typed?: string): Promise<void> {
  await startData(storage);
  await startVault(storage);
  startMeaning(storage);
  await startConnection(storage, await address, await arrival, storage.openedBy === "recovery" ? undefined : typed);
  startTrashDuty();
  // A phone may never come back to a page it has left.
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && void saveNow());
}

const showApp = () =>
  show(
    <BrowserRouter>
      <App />
    </BrowserRouter>,
  );

async function start(): Promise<void> {
  if (back !== undefined) {
    const [taken] = await Promise.all([handOver(back), startLanguage()]);
    show(<SignedIn answer={back} taken={taken} />);
    return;
  }
  await Promise.all([startLanguage(), arrival]);
  if (!window.isSecureContext) {
    show(<Notice kind="insecure" />);
    return;
  }
  try {
    const storage = await openStorage();
    if (!storage) {
      const passkeys = await lockedPasskeys();
      const wants = async (opened: Vaulted) => wantsPassphrase(opened, await arrival);
      show(<LockScreen passkeys={passkeys} open={(given) => openStorage(undefined, given)} wants={wants} start={startWith} enter={showApp} />);
      return;
    }
    await startWith(storage);
  } catch (e) {
    console.error(e);
    show(<Notice kind="failed" />);
    return;
  }
  showApp();
}

void start();
// After it: what a first visit needs comes before what is kept for the next one.
window.addEventListener("load", () => void startVersion());
