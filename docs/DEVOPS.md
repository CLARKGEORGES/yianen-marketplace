# YIANEN — DEVOPS (état Phase 3)

## Environnements

| | DEVELOPMENT | STAGING | PRODUCTION |
|---|---|---|---|
| Infra | Docker Compose local | AWS (Phase 15) | AWS (Phase 15) |
| Secrets | `.env` (jamais commité) | Secrets Manager | Secrets Manager |
| Swagger | `/docs` | `/docs` | désactivé |
| Indexation moteurs | interdite | interdite | storefront uniquement |

## Docker Compose (`infrastructure/docker/docker-compose.yml`)

Services : MySQL 8.4 (fuseau UTC, comptes migrations/app créés au premier démarrage), Redis 7.4 (`noeviction`, requis par BullMQ), Meilisearch 1.12, MinIO (S3 local), Mailpit (capture des e-mails). Tous les ports sont liés à `127.0.0.1`.
Profil `apps` : tâche `migrate` (migrations + `apply-sql` + seeds), puis `api`, `worker`, `storefront`, `seller`, `admin`.

## Images

| Fichier | Usage | Particularités |
|---|---|---|
| `node-service.Dockerfile` (`APP=api\|worker`) | API, worker | `turbo prune` → install figée → build → `pnpm deploy --prod` ; image finale sans outils de build, utilisateur `node` |
| `next-app.Dockerfile` (`APP=storefront\|seller\|admin`) | Applications web | Next.js `standalone` ; seuls le serveur et les fichiers statiques sont copiés |
| `migrate.Dockerfile` | Tâche de migration | `prisma migrate deploy` + `apply-sql` + seeds |

Le client Prisma est généré dans `database/generated/client` (moteur TypeScript, sans binaire Rust) et embarqué tel quel dans les images.

## Intégration continue (`.github/workflows/ci.yml`)

1. **quality** : install figée, lint, typecheck, tests unitaires, contrôle que `openapi.json` et le client typé sont à jour.
2. **integration** (MySQL 8.4, Redis, Meilisearch en services) : build, comptes MySQL, `migrate deploy` + contraintes + droits, **contrôle schéma ↔ migrations** (`prisma migrate diff --exit-code`), seeds ×2, `db:verify`, e2e API et worker, démarrage des applications, Playwright.
3. **docker** : construction des 5 images (sans publication), cache GitHub Actions.

Publication des images (ECR), déploiement ECS, Terraform, sauvegardes/PITR, alertes : Phase 15.

## Variables d'environnement

Toutes listées et commentées dans `.env.example`. API et worker refusent de démarrer si une variable est absente ou invalide (message listant toutes les erreurs).


## Site marchand (Phase 11)

- Le navigateur n'appelle que le site : `/v1/*` est relayé côté serveur vers `API_INTERNAL_URL` (cookies de session, jeton CSRF, en-têtes utiles, `X-Forwarded-For`). Aucun CORS à ouvrir pour le site marchand ; l'API peut rester sur le réseau privé.
- `TRUST_PROXY` de l'API doit correspondre au nombre de relais devant elle (ALB + site marchand) pour que la limitation de débit voie l'IP réelle du client.
- Variables du site : `API_INTERNAL_URL` (obligatoire en production), `PUBLIC_SITE_URL` (liens canoniques, plan du site, données structurées), `APP_ENV` (`PRODUCTION` seul rend le site indexable), `SUPPORT_PHONE` / `SUPPORT_EMAIL` / `SUPPORT_HOURS` (pied de page, masqués s'ils sont vides).
- Toutes les pages sont rendues à la demande ; les réponses publiques de l'API sont mises en cache par Next.js (catégories 5 min, listes 1 min, fiches produit 1 min, plan du site 1 h). Rien ne dépend de l'API pendant la construction de l'image.
- Serveur autonome Next.js : copier `.next/static` à côté de `server.js` (fait dans l'image Docker et en CI).
- Parcours Playwright : `tests/e2e/fixtures/storefront-data.ts` prépare une boutique, deux produits, une règle de commission, une grille Z1, deux clients et remet à zéro les compteurs de limitation (interdit si `APP_ENV=PRODUCTION`) ; `E2E_SEED=0` pour s'en passer.

## Portail vendeur et back-office (Phase 12)

- Même architecture que le site marchand : chaque application relaie `/v1/*` vers `API_INTERNAL_URL` (obligatoire en production). Pages d'état technique sur `/etat` (supervision, tests de fumée).
- `NEXT_PUBLIC_STOREFRONT_URL` (portail vendeur, à la construction) : liens vers l'inscription et la boutique publique.
- **Stockage** : les navigateurs envoient photos et pièces directement au bucket (formulaire présigné). En production, poser sur les buckets une règle CORS autorisant `POST` depuis les origines du portail vendeur et du back-office (Terraform, Phase 15) ; le bucket public doit être lisible pour l'affichage des images (ou servi par CloudFront).
- Développement local sans Docker (moto) : créer les buckets `yianen-public` / `yianen-private` (`curl -X PUT http://127.0.0.1:9000/yianen-public`).
- Parcours Playwright back-office : comptes et données créés par la même fixture (`E2E_SEED=0` pour s'en passer) ; variables `SELLER_URL`, `ADMIN_URL`, `API_URL`.
- Vercel (applications Next.js uniquement) : voir `docs/DEPLOIEMENT_VERCEL.md` ; chaque application a son `vercel.json`.

- **Hébergement retenu (12/12/2026) : le VPS Windows Server 2022**, tout sur le serveur (sites, API, worker, MySQL, Memurai, Meilisearch, ClamAV, fichiers), sans S3 ni Vercel. Publication autonome construite hors du serveur (`infrastructure/windows/build-release.mjs`), installation, mise à jour, retour arrière et sauvegardes par scripts PowerShell : voir `docs/DEPLOIEMENT_WINDOWS.md`.
