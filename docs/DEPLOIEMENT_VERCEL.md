# Déploiement des applications web sur Vercel

> **Remplacé le 12/12/2026** par l'hébergement complet sur le serveur Windows : voir [DEPLOIEMENT_WINDOWS.md](DEPLOIEMENT_WINDOWS.md). Ce document reste valable pour un hébergement cloud.

Vercel héberge **les trois applications Next.js** (site marchand, portail vendeur, back-office).
Il n'héberge **pas** le reste de la plateforme, qui tourne en continu ou garde des données :

| Composant | Où l'héberger | Pourquoi pas Vercel |
|---|---|---|
| API NestJS (`apps/api`) | Railway, Render, AWS ECS (Phase 15), VPS | serveur permanent, connexions MySQL / Redis |
| Worker BullMQ (`apps/worker`) | même hébergeur que l'API | traitement en continu (outbox, 48 h, maintenance) |
| MySQL 8.4 | RDS, Railway, PlanetScale (MySQL compatible) | base de données |
| Redis, Meilisearch, stockage S3 | Upstash / Railway, Meilisearch Cloud, S3 ou R2 | services avec état |

**Sans API en ligne, les applications s'affichent mais toutes les données sont indisponibles.** Déployer l'API d'abord.

## 1. Pré-requis
- Le code dans un dépôt Git (GitHub, GitLab ou Bitbucket) connecté à Vercel.
- L'API accessible en HTTPS (ex. `https://api.yianen.ci`), base migrée (`pnpm db:migrate:deploy`, `pnpm db:seed`) et premier super administrateur créé (`create-super-admin`, voir SECURITY.md §9).
- Buckets de stockage avec règle CORS autorisant `POST` depuis les domaines du portail vendeur et du back-office.

## 2. Trois projets Vercel (un par application)

| Projet | Root Directory | Domaine conseillé |
|---|---|---|
| yianen-storefront | `apps/storefront` | `yianen.ci` |
| yianen-seller | `apps/seller` | `vendeur.yianen.ci` |
| yianen-admin | `apps/admin` | `admin.yianen.ci` |

Chaque dossier contient un `vercel.json` : installation pnpm à la racine du monorepo et construction Turborepo de l'application et de ses paquets partagés. Laisser activée l'option « Include files outside the root directory ». Région conseillée : la plus proche de l'API.

## 3. Variables d'environnement

| Variable | Site | Vendeur | Admin | Valeur |
|---|---|---|---|---|
| `API_INTERNAL_URL` | ✔ | ✔ | ✔ | URL HTTPS de l'API, sans `/v1` |
| `PUBLIC_SITE_URL` | ✔ | | | `https://yianen.ci` |
| `APP_ENV` | ✔ | ✔ | ✔ | `PRODUCTION` uniquement en production (sinon rien n'est indexable) |
| `SUPPORT_PHONE` / `SUPPORT_EMAIL` / `SUPPORT_HOURS` | ✔ | | | facultatif (masqué si vide) |
| `NEXT_PUBLIC_STOREFRONT_URL` | | ✔ | | `https://yianen.ci` (lue à la construction) |

Côté API : `COOKIE_SECURE=true`, `TRUST_PROXY` réglé pour l'hébergeur de l'API (les applications transmettent l'IP du client dans `X-Forwarded-For`).

## 4. Vérifications après déploiement
- `https://<domaine>/etat` sur chaque application : API et dépendances « Opérationnel ».
- Connexion au back-office avec le super administrateur ; connexion d'un client refusée.
- `robots.txt` : `Disallow: /` hors production ; portail vendeur et back-office toujours en `noindex`.

## 5. Points d'attention
- L'API étant exposée sur Internet (Vercel ne peut pas joindre un réseau privé), la limitation de débit se fie à `X-Forwarded-For` : à durcir avant l'ouverture publique (secret partagé entre les applications et l'API, ou API derrière un pare-feu applicatif) — prévu en Phase 14.
- Ne pas ouvrir le paiement en ligne ni la production publique tant que la Phase 9 et les validations juridiques ne sont pas faites.

## 6. Backend sur Railway

Services (un projet Railway « yianen ») :

| Service | Source | Variables clés |
|---|---|---|
| MySQL 8 | modèle Railway | — |
| Redis | modèle Railway | — |
| Meilisearch | image `getmeili/meilisearch:v1.12` + volume `/meili_data` | `MEILI_MASTER_KEY`, `MEILI_ENV=production` |
| ClamAV | image `clamav/clamav:stable` (port 3310, réseau privé) | — |
| migrate (ponctuel) | dépôt GitHub, `RAILWAY_DOCKERFILE_PATH=infrastructure/railway/migrate.Dockerfile` | `MIGRATION_DATABASE_URL` (root), `DATABASE_URL` (root), `APP_DB_USER`, `APP_DB_PASSWORD`, `SEED_SUPERADMIN_EMAIL`, `SEED_SUPERADMIN_PASSWORD_HASH` |
| api | dépôt GitHub, `RAILWAY_DOCKERFILE_PATH=infrastructure/railway/api.Dockerfile`, domaine public | `DATABASE_URL` (compte applicatif), `REDIS_URL`, `MEILISEARCH_HOST`/`_API_KEY`, `JWT_ACCESS_SECRET`, `OTP_PEPPER`, `PAYOUT_DATA_KEY`, `CLAMAV_HOST`, `S3_*`, `APP_ENV=STAGING`, `TRUST_PROXY=true`, `API_PORT=4000` |
| worker | dépôt GitHub, `RAILWAY_DOCKERFILE_PATH=infrastructure/railway/worker.Dockerfile` | mêmes connexions que l'API |

Les Dockerfiles Railway n'utilisent pas de cache BuildKit (contrainte Railway). `prepare-mysql.mjs` crée le compte applicatif sans droits ; `apply-sql.mjs` attribue ensuite les droits limités (aucun UPDATE/DELETE sur les tables en ajout seul).
Les secrets sont générés aléatoirement et saisis directement dans Railway ; ils ne sont jamais écrits dans le dépôt.
