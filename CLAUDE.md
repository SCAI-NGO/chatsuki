# Chatsuki: notes for Claude

A self-hosted, end-to-end encrypted client for AI companions and experts, the successor of Chatsundere. `README.md` says what there is and how to run it, `docs/security-architecture.md` what it protects, `docs/adr/` what was decided.

## Working with the maintainer

- Talk with the maintainer in **German**. Everything in the repository is **British English**.
- Short replies, the result first, at most one question.
- Merges, tags, deployments and deletions only on an explicit yes. Merge only when every check is green.
- Specs go to `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`. A lasting decision gets a record in `docs/adr/`.

## How we build

- Nothing that is still being designed gets a stand-in. An option without its feature is listed in the editor under "Later" and isn't stored.
- Features use `Storage`, never IndexedDB. A record type declares its fields once, with a check for each.
- Colours come from `web/src/theme/schemes.ts` only, through the CSS variables. No colour values in components.
- No word straight in a component: `web/src/i18n/locales/en.ts`, then the other eleven. Tests hold both.
- Fewer clicks: no sub-page and no dialog where unfolding in place does it. An unavailable option says why.
- No request to another address, no inline script or style. The end-to-end tests fail on either.
- The adults-only rule (`web/src/prompt/texts.ts`) stays last and without a switch.
- Never put anything personal about the maintainer in examples or test data.
- Tests first for features and fixes. Comments only where the reason isn't obvious. Source files start with the SPDX line.

## Build and test

See README, "Develop". In a container with its own Chromium, set `CHROMIUM=/path/to/chromium` for `e2e` and `smoke`.

## Git and releases

- Branches as in [ADR 0002](docs/adr/0002-branches-and-releases-as-in-kumbu.md): pull requests to `development/X.Y.Z`, squash merge, commit messages imperative and free-form.
- A pull request that changes something for users adds its entry to `CHANGELOG.md`.
- A release, only when asked for: the version in `version.txt` and the `package.json` files, the date in `CHANGELOG.md`, `docs/security-architecture.md` up to date, `Expires` in `web/public/.well-known/security.txt` a year ahead. Then `development/X.Y.Z` into `master` with a merge commit. The maintainer tags it: `git tag -a vX.Y.Z -m "Chatsuki X.Y.Z"`, `git push origin vX.Y.Z`.
