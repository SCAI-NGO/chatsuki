# syntax=docker/dockerfile:1
# Chatsuki is files and nothing else: a build, and a web server that hands them out.

# The same bytes whatever machine builds them, so the builder runs natively and only the server is per platform.
FROM --platform=$BUILDPLATFORM node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
# The bill of materials names what the app was built from, which the final image alone wouldn't show.
ARG BUILDKIT_SBOM_SCAN_STAGE=true
RUN npm install -g pnpm@10.32.1
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY web/package.json web/
COPY web/vendor web/vendor
COPY packages/crypto/package.json packages/crypto/
COPY packages/embeddings/package.json packages/embeddings/
COPY packages/models/package.json packages/models/
COPY packages/tools/package.json packages/tools/
COPY packages/voice/package.json packages/voice/
RUN pnpm install --frozen-lockfile --filter @chatsuki/web...
COPY version.txt LICENSE THIRD-PARTY-NOTICES.md ./
COPY packages packages
COPY web web
# The service worker answers with the same headers as the server.
COPY deploy/nginx.conf deploy/
ARG VERSION
ARG GIT_SHA
RUN CHATSUKI_VERSION="$VERSION" CHATSUKI_GIT_SHA="$GIT_SHA" pnpm -C web build \
    && cp LICENSE THIRD-PARTY-NOTICES.md web/dist/

# The embedding model, about 310 MB: whoever searches by meaning loads it from here, as the app asks no other address.
# The script pins it by commit and SHA-256. In a stage of its own, so that it is fetched only when the script changes.
FROM --platform=$BUILDPLATFORM node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS model
COPY packages/embeddings/scripts/fetch-model.mjs /
RUN node /fetch-model.mjs /model

FROM nginxinc/nginx-unprivileged:1.30-alpine-slim@sha256:5d8bb9437d74a600ec5dbf90c035451c724dc33eac8d3a71078f6f8612c345f6
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/50-hestia.sh /docker-entrypoint.d/
COPY --from=model /model /usr/share/nginx/html/model
COPY --from=build /src/web/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
