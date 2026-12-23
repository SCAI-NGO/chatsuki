// SPDX-License-Identifier: AGPL-3.0-or-later
import "./fonts";
import "./index.css";
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App, Notice, Safety } from "./App";
import { startLanguage } from "./i18n/i18n";
import { LockScreen } from "./lock/LockScreen";
import { saveNow, startData } from "./state/data";
import { startVault } from "./state/vault";
import { openStorage, type Vaulted } from "./storage/sealed";
import { startLook } from "./theme/look";

startLook();

const root = createRoot(document.getElementById("root")!);
const show = (content: ReactNode) =>
  root.render(
    <StrictMode>
      <Safety>{content}</Safety>
    </StrictMode>,
  );

/** Everything that needs the opened storage. */
async function startWith(storage: Vaulted): Promise<void> {
  await startData(storage);
  await startVault(storage);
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
  await startLanguage();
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
