// SPDX-License-Identifier: AGPL-3.0-or-later
import "./fonts";
import "./index.css";
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App, Notice, Safety } from "./App";
import { startLanguage } from "./i18n/i18n";
import { LockScreen } from "./lock/LockScreen";
import { startConnection } from "./state/connection";
import { saveNow, startData } from "./state/data";
import { startMeaning } from "./state/meaning";
import { startTrashDuty } from "./state/trashDuty";
import { startVault } from "./state/vault";
import { openStorage, type Vaulted } from "./storage/sealed";
import { takeArrival } from "./sync/arrival";
import { hestiaAddress } from "./sync/server";
import { startLook } from "./theme/look";

startLook();

const root = createRoot(document.getElementById("root")!);
const show = (content: ReactNode) =>
  root.render(
    <StrictMode>
      <Safety>{content}</Safety>
    </StrictMode>,
  );

// The app doesn't wait for the server's address, except where somebody comes from there.
const address = hestiaAddress();
const arrival = address.then((server) => takeArrival(server ?? ""));

/** Everything that needs the opened storage. `typed`: what opened it. */
async function startWith(storage: Vaulted, typed?: string): Promise<void> {
  await startData(storage);
  await startVault(storage);
  startMeaning(storage);
  await startConnection(storage, await address, await arrival, storage.openedBy === "passphrase" ? typed : undefined);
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
  await Promise.all([startLanguage(), arrival]);
  if (!window.isSecureContext) {
    show(<Notice kind="insecure" />);
    return;
  }
  try {
    const storage = await openStorage();
    if (!storage) {
      show(<LockScreen open={(typed) => openStorage(undefined, typed)} start={startWith} enter={showApp} />);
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
