// SPDX-License-Identifier: AGPL-3.0-or-later
// Encrypts what goes to a computer at home. That is WebAssembly, which the page itself may not run.
import { serveNoise } from "hestia-client/noise-worker";

serveNoise();
