// SPDX-License-Identifier: AGPL-3.0-or-later
import "./fonts";
import "./index.css";
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App, Notice, Safety } from "./App";
import { startLanguage } from "./i18n/i18n";
import { saveNow, startData } from "./state/data";
import { openStorage } from "./storage/sealed";
import { startLook } from "./theme/look";

startLook();

const root = createRoot(document.getElementById("root")!);
const show = (content: ReactNode) =>
  root.render(
    <StrictMode>
      <Safety>{content}</Safety>
    </StrictMode>,
  );

async function start(): Promise<void> {
  await startLanguage();
  if (!window.isSecureContext) {
    show(<Notice kind="insecure" />);
    return;
  }
  try {
    await startData(await openStorage("chatsuki"));
  } catch (e) {
    console.error(e);
    show(<Notice kind="failed" />);
    return;
  }
  // A phone may never come back to a page it has left.
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && void saveNow());
  show(
    <BrowserRouter>
      <App />
    </BrowserRouter>,
  );
}

void start();
