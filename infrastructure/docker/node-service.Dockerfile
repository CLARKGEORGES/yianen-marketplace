# syntax=docker/dockerfile:1.7
# Image d'un service Node (api | worker) — build multi-étapes, image finale sans outils de build.
ARG NODE_VERSION=22
FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable

FROM base AS pruner
ARG APP
WORKDIR /repo
COPY . .
RUN pnpm dlx turbo@2 prune @yianen/${APP} --docker

FROM base AS builder
ARG APP
WORKDIR /repo
COPY --from=pruner /repo/out/json/ .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile
COPY --from=pruner /repo/out/full/ .
COPY tsconfig.base.json ./
RUN pnpm turbo run build --filter=@yianen/${APP}...
RUN pnpm --filter @yianen/${APP} deploy --prod --legacy /out

FROM node:${NODE_VERSION}-bookworm-slim AS runner
ENV NODE_ENV=production
WORKDIR /app
COPY --from=builder --chown=node:node /out .
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]
