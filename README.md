# YIANEN MARKETPLACE

Marketplace multivendeur pour la Côte d'Ivoire (FCFA, français, Africa/Abidjan).
Monorepo pnpm + Turborepo — monolithe modulaire NestJS, applications Next.js, MySQL 8.4.

## Structure

```
apps/
  api/          NestJS 11 — API REST /v1, Swagger (/docs hors production), santé /health/live|ready
  worker/       NestJS 11 — relais outbox → BullMQ, indexation recherche, maintenance des commandes, règle des 48 h, contrôle des portefeuilles
  storefront/   Next.js 16 — site marchand + espace client (fusionnés), port 3000
  seller/       Next.js 16 — portail vendeur (candidature, catalogue, commandes, collectes, finances, litiges), port 3001
  admin/        Next.js 16 — back-office (vendeurs, modération, commandes, logistique, caisse, finance, paramétrage, litiges), port 3002
packages/
  domain/       Règles métier pures (argent, commissions, logistique, reversements, grand livre) — couverture 100 %
  utils/        Formatage FCFA, dates Abidjan, téléphones ivoiriens
  validation/   Schémas Zod partagés + validation de l'environnement
  api-client/   Client HTTP typé généré depuis l'OpenAPI de l'API
  search/       Client Meilisearch et indexation des produits
  commerce/     Opérations transactionnelles partagées API/worker (commandes, stock, grand livre, 48 h, retenues)
  ui/           Design system (complété en Phase 4)
  web/          Socle client des 3 applications : relais /v1, session, garde d'accès, formulaires, actions confirmées
  config/       ESLint, TypeScript
database/       Prisma (schéma, migrations), contraintes SQL, seeds de référence
infrastructure/ Docker Compose, Dockerfiles
tests/e2e/      Playwright (desktop + mobile)
docs/           Architecture, règles métier, API, état du projet
```

## Démarrage (DEVELOPMENT)

Prérequis : Node 22, pnpm 10 (`corepack enable`), Docker.

```bash
cp .env.example .env                 # renseigner les mots de passe
pnpm install
pnpm infra:up                        # MySQL 8.4, Redis, Meilisearch, MinIO, Mailpit
pnpm db:generate
pnpm db:migrate:deploy               # migrations + contraintes + triggers + droits
pnpm db:seed
pnpm build
pnpm dev                             # API :4000, storefront :3000, seller :3001, admin :3002
```

Tout en conteneurs : `docker compose -f infrastructure/docker/docker-compose.yml --env-file .env --profile apps up -d --build`.

## Commandes

| Commande | Effet |
|---|---|
| `pnpm lint` · `pnpm typecheck` · `pnpm test` | Qualité et tests unitaires (tous les packages) |
| `pnpm test:e2e` | Tests d'intégration (API, worker) et Playwright — services démarrés requis |
| `pnpm db:verify` | Vérifie en base que les protections (CHECK, immuabilité, droits) sont actives |
| `pnpm openapi:generate` | Régénère `openapi.json` et le client typé après une modification de l'API |

Voir `docs/TESTING.md` et `docs/DEVOPS.md`.
