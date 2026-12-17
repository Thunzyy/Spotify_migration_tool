FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund
COPY index.html vite.config.mts tsconfig.json ./
COPY docs/spotify.svg ./docs/
COPY src/ ./src/
RUN npm run build && ./node_modules/.bin/esbuild src/server/background.ts \
    --bundle --platform=node --format=cjs --target=node22 --outfile=runtime/jobs.cjs

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production SPOTIFY_SETTINGS_FILE=/data/settings.env
RUN install -d -m 700 -o node -g node /data /keys
COPY --from=build /app/dist/ ./web/
COPY --from=build /app/runtime/jobs.cjs ./runtime/
COPY src/server/container.cjs src/server/http.cjs src/server/settings-env.cjs src/server/spotify-proxy.cjs ./runtime/
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD ["node","-e","fetch('http://127.0.0.1:8787/health').then(r=>process.exit(r.ok?0:1))"]
CMD ["node", "runtime/container.cjs"]
