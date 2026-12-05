# Image Railway du service « worker » : identique à infrastructure/docker/node-service.Dockerfile,
# sans montage de cache BuildKit (Railway exige des identifiants de cache propres à chaque service).
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable

FROM base AS pruner
WORKDIR /repo
COPY . .
RUN pnpm dlx turbo@2 prune @yianen/worker --docker

FROM base AS builder
WORKDIR /repo
COPY --from=pruner /repo/out/json/ .
RUN pnpm install --frozen-lockfile
COPY --from=pruner /repo/out/full/ .
COPY tsconfig.base.json ./
RUN pnpm turbo run build --filter=@yianen/worker...
RUN pnpm --filter @yianen/worker deploy --prod --legacy /out

FROM node:22-bookworm-slim AS runner
ENV NODE_ENV=production
WORKDIR /app
COPY --from=builder --chown=node:node /out .
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]
