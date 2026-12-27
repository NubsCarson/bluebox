FROM ghcr.io/astral-sh/uv:0.12.3 AS uv

FROM node:26.13.0-bookworm-slim AS tools
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl git && rm -rf /var/lib/apt/lists/*

FROM tools AS voice
COPY --from=uv /uv /usr/local/bin/uv
ENV UV_PYTHON_INSTALL_DIR=/opt/python UV_LINK_MODE=copy UV_NO_CACHE=1 BLUEBOX_VENV_DIR=/opt/voice BLUEBOX_KOKORO_DIR=/opt/kokoro BLUEBOX_DATA_DIR=/tmp/bluebox
COPY packages/voice/native/setup-voice-env.sh packages/voice/native/fetch-kokoro.sh /tmp/
RUN bash /tmp/setup-voice-env.sh

FROM tools AS build
RUN npm install --global pnpm@10.24.0
WORKDIR /bluebox
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build
RUN find . -name node_modules -prune -exec rm -rf {} + \
  && pnpm install --frozen-lockfile --prod --ignore-scripts --filter "@bluebox/cli..." \
  && rm -rf .turbo .cache .spec-cache apps/cloud spec gen

FROM node:26.13.0-bookworm-slim
ENV NODE_ENV=production BLUEBOX_DATA_DIR=/data HF_HOME=/data/voices BLUEBOX_VOICE_PYTHON=/opt/voice/bin/python BLUEBOX_KOKORO_DIR=/opt/kokoro \
  BLUEBOX_COMMAND="docker compose exec bluebox bluebox"
COPY --from=voice --chown=node:node /opt /opt
COPY --from=build /bluebox /bluebox
RUN ln -s /bluebox/packages/cli/src/main.ts /usr/local/bin/bluebox \
  && chmod +x /bluebox/packages/cli/src/main.ts \
  && install -d -o node -g node /data
USER node
WORKDIR /data
VOLUME /data
EXPOSE 4290
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4290/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["bluebox", "serve", "--host", "0.0.0.0", "--issuer", "http://127.0.0.1:4290", "--spawn-voice"]
