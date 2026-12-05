# Tâche ponctuelle Railway : compte applicatif MySQL, migrations, contraintes/triggers/droits, seeds de référence.
FROM node:22-bookworm-slim
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable && apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/config ./packages/config
COPY database ./database
COPY infrastructure/railway/prepare-mysql.mjs ./database/scripts/prepare-mysql.mjs
RUN pnpm install --frozen-lockfile --filter @yianen/database...
WORKDIR /repo/database
RUN pnpm exec prisma generate
CMD ["sh", "-c", "node scripts/prepare-mysql.mjs && pnpm exec prisma migrate deploy && node scripts/apply-sql.mjs && pnpm exec tsx seeds/seed.ts"]
