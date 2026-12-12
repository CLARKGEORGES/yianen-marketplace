# YIANEN — STRATÉGIE DE TESTS

## Niveaux

| Niveau | Outil | Où | Services requis | Commande |
|---|---|---|---|---|
| Unitaires (règles métier) | Jest | `packages/domain`, `utils`, `validation` | aucun | `pnpm test` |
| Unitaires (API) | Jest | `apps/api/src/**/*.spec.ts` | aucun | `pnpm test` |
| Intégration API | Jest + Supertest | `apps/api/test/*.e2e-spec.ts` | MySQL, Redis, Meilisearch | `pnpm turbo run test:e2e --filter=@yianen/api` |
| Intégration worker | Jest | `apps/worker/test/*.e2e-spec.ts` | MySQL, Redis | `pnpm turbo run test:e2e --filter=@yianen/worker` |
| Base de données | script | `database/scripts/verify-integrity.mjs` | MySQL migré | `pnpm db:verify` |
| Composants UI | Jest + Testing Library + jest-axe | `packages/ui/test` | aucun | `pnpm test` |
| Bout en bout | Playwright | `tests/e2e/specs` | API + 3 applications | `cd tests/e2e && pnpm exec playwright test` |
| Charge | k6 | `tests/load` (Phase 14) | environnement STAGING | — |

## Règles

1. **Seuil de couverture 100 %** (lignes, branches, fonctions) sur `packages/domain`, `utils`, `validation` : tout calcul d'argent, de commission, de tarif ou de délai y vit et y est testé.
2. Les tests d'intégration utilisent de **vrais services** (pas de simulacre de MySQL ou Redis) : c'est là que se cachent les problèmes de verrous, de transactions et de doublons.
3. Chaque test d'intégration **isole ses données** (identifiant unique par exécution) et nettoie derrière lui.
4. Scénarios de concurrence obligatoires pour tout ce qui touche à l'argent ou au stock (ex. deux relais outbox en parallèle).
5. Playwright tourne en **desktop et mobile** (Pixel 7) — la majorité des clients naviguent sur smartphone.
6. Aucun test ne déclenche de paiement réel : prestataires en mode sandbox uniquement (Phase 9).

## Inventaire au 12/12/2026 (Phase 12 + hébergement Windows)

| Suite | Tests | Résultat |
|---|---|---|
| domain | 88 | ✅ couverture 100 % |
| utils | 8 | ✅ couverture 100 % |
| validation | 34 | ✅ couverture 100 % (+ variables du stockage local) |
| search | 4 | ✅ |
| web (socle client) | 4 | ✅ erreurs API, redirections internes, formats, formulaires |
| api (unitaires) | 27 | ✅ + stockage local : clés sûres, liens signés (échéance, falsification), écriture atomique, plafond de taille |
| api (e2e) | 61 | ✅ + **stockage local** (parcours vendeur pièces + image sur disque, consultation admin, liens falsifiés/expirés/de mauvais type, traversée de dossier, faux PNG supprimé) + litiges (délai non paramétré, ouverture, retenue, échanges, décision vendeur / client, refus hors délai ou avant livraison), tableaux de bord (agrégats, blocs selon permissions), recherche d'un compte livreur, file du hub |
| worker (e2e) | 7 | ✅ |
| ui (composants) | 28 | ✅ |
| verify-integrity | 8 | ✅ |
| Playwright | 51 | ✅ **relancés sur la publication Windows (sites autonomes, API en stockage local)** — site marchand (44, inchangés) + **back-office (7)** : client refusé au back-office ; candidature vendeur ; produit créé avec photo envoyée au stockage → stock → modération → publication ; commande acceptée / préparée / prête → collecte ; créneau → tournée → collecte par le livreur (API) → réception au hub → contrôle → emballage → envoi ; règle de commission proposée, refus d'auto-approbation, approbation par un second administrateur ; files d'attente et balance ; menu tiroir mobile ; **axe WCAG 2.1 AA** |
| **Total** | **320** | |

Les parcours Playwright utilisent un jeu de données dédié (`tests/e2e/fixtures/storefront-data.ts`) : un client par appareil simulé, un acheteur pour les parcours back-office, le titulaire de la Boutique E2E (rôle vendeur), un candidat vendeur, deux super-administrateurs (double validation), un livreur et un hub ; compteurs de limitation remis à zéro, stock remis à niveau. Les parcours back-office s'exécutent en série sur le projet desktop (une seule commande traverse toute la chaîne).

Les tests finances appellent directement `recordPaymentCaptured` et `recordDeliveryConfirmed` (paquet `@yianen/commerce`) : ce sont les points d'entrée qu'utiliseront la vérification des paiements (Phase 9) et la confirmation de livraison (Phase 10). Aucune route HTTP ne permet de déclarer un paiement.

Les tests de commandes modifient temporairement des paramètres métier (diviseur volumétrique, COD…) et les **restaurent** en fin de suite ; ils créent leurs propres règles de commission sur des catégories uniques, sans toucher à la règle DEFAULT.
