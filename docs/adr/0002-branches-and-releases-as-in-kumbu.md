# 0002. Branches and releases as in Kumbu²

- **Date:** 2026-12-23
- **Status:** Accepted
- **Decided by:** Chris
- **Spec:** none; Kumbu²'s ADR 0163 has the reasoning in full

## Context

Chris asked for Kumbu²'s versioning and CI. That project settled its branch model after its first full release.

## Decision

| Branch | Role |
|---|---|
| `master` | Released code, the default branch |
| `development/X.Y.Z` | The next minor or major version; pull requests go here |
| `fixes/X.Y.Z` | The next patch release of a released version |
| `maintenance/X.Y` | The released line |

Topic pull requests are squash-merged. Between these branches there are merge commits only. An annotated tag `vX.Y.Z` is the release; `vX.Y.Z-pre.N` is a build to try. `:latest` moves only to the highest stable version, `:prerelease` to the highest of all.

The first pull request goes to `master`, which holds nothing yet. `development/0.1.0` is cut after it.

## Why

The same habits in both projects, and a `master` that never holds half-done work.

## Consequences

- Fixes are merged forward the same day, and the version files conflict there each time.
- `target-branch` in `.github/dependabot.yml` moves with each new development branch.
- The image is signed only once the repository is public: a signature enters a public log together with the repository's name.
