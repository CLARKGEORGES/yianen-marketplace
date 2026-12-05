# @yianen/database

Modèle relationnel YIANEN (Prisma 6.19 + MySQL 8.4 LTS) : schéma, migrations, contraintes SQL, seeds de référence.

## Contenu

| Élément | Rôle |
|---|---|
| `prisma/schema.prisma` | Source de vérité : 91 tables, 66 énumérations |
| `prisma/migrations/20261125000000_init` | Migration initiale (91 tables, 143 clés étrangères) |
| `sql/constraints.sql` | 30 contraintes CHECK (montants, taux, partie double, quantités…) — Prisma ne les gère pas |
| `scripts/apply-sql.mjs` | Après migration : CHECK + triggers d'immuabilité (12 tables en ajout seul) + droits du compte applicatif. Idempotent |
| `seeds/` | Référentiels : 52 permissions, 12 rôles, zones Z1–Z3 + 32 communes/villes, plan de comptes (18), 22 paramètres métier |
| `scripts/verify-integrity.mjs` | Vérifie en base que les protections sont actives (à lancer en CI) |
| `scripts/generate-reference-ddl.mjs` | Régénère le DDL depuis le schéma, sans binaire Prisma (contrôle hors-ligne) |

## Deux comptes MySQL

- `MIGRATION_DATABASE_URL` : compte DDL, utilisé **uniquement** par les migrations et `apply-sql`.
- `DATABASE_URL` : compte applicatif (`yianen_app`), **sans UPDATE ni DELETE** sur le grand livre, les commissions, les mouvements de stock, l'audit, etc.

Le client Prisma tourne sans moteur Rust (`engineType = "client"` + `@prisma/adapter-mariadb`, compatible MySQL).

## Mise en route (DEVELOPMENT)

```bash
cp .env.example .env            # puis renseigner les mots de passe
pnpm install
pnpm db:generate
pnpm db:migrate:dev             # 1er lancement : applique init ; doit répondre "Already in sync"
pnpm --filter @yianen/database apply-sql
pnpm db:seed
pnpm --filter @yianen/database verify
```

Production : `pnpm db:migrate:deploy` (applique les migrations puis `apply-sql`).
Sur AWS RDS, activer `log_bin_trust_function_creators = 1` dans le parameter group (création des triggers).

## Paramètres à renseigner par l'administration avant ouverture

Le seed les crée à `null` : le service concerné refuse de fonctionner tant qu'ils ne sont pas saisis.
`logistics.volumetric_divisor`, `logistics.weight_rounding_step_kg`, `logistics.max_delivery_attempts`,
`payout.min_amount`, `payout.method_change_cooldown_hours`, `returns.commission_refund_mode` (+ `_percent`),
`cod.max_order_amount`, `seller.accept_deadline_hours`, `seller.reapply_delay_days`.

Aucune règle de commission ni grille tarifaire n'est créée : tant qu'il n'existe pas de règle de commission `DEFAULT` active et de grille pour la zone, le checkout est refusé.
