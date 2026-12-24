// SPDX-License-Identifier: AGPL-3.0-or-later
// Keeps the app's files, so that Chatsuki opens without a connection (docs/adr/0037). It sees no data: it answers
// for the build's own files and stays out of every other request. Built as /sw.js, with the build's list of files.
import { answer, dropOthers, keepBuild } from "./keep";
import { type Build, route } from "./shell";

declare const self: ServiceWorkerGlobalScope;

/** The build writes it here (vite.config.ts). */
const build = "__CHATSUKI_BUILD__" as unknown as Build;

self.addEventListener("install", (event) => {
  // Past the browser's own cache, which may hold an older page.
  event.waitUntil(keepBuild(caches, build, (path) => fetch(path, { cache: path.startsWith("/assets/") ? "default" : "no-cache" })));
});

// A new build waits until no window runs the old one, or until somebody says so: the open windows still need the old
// one's files.
self.addEventListener("message", ({ data }) => {
  if (data === "take over") void self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(dropOthers(caches, build).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const path = route(request, self.location.origin, build.files);
  if (path) event.respondWith(answer(caches, build, path, () => fetch(request)));
});
