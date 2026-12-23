# hestia-client

`hestia-client.tgz` is [Hestia](https://github.com/SCAI-NGO/hestia)'s client library (Apache-2.0), which isn't on npm yet. It is what `pnpm --filter hestia-client pack-file` makes of the commit in `HESTIA_COMMIT`, byte by byte. CI builds it again and compares, and runs the end-to-end test against the server of the same commit.

To move it: check out the new commit in a clone of Hestia, `pnpm install`, run that command, copy `packages/client/dist/hestia-client-*.tgz` here, write the commit into `HESTIA_COMMIT`, and `pnpm update hestia-client --filter @chatsuki/web`.
