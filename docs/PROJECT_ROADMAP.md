# YIANEN MARKETPLACE — PLAN DE DÉVELOPPEMENT, RISQUES ET RESSOURCES (Phase 1)

Version : 0.1 — à valider

---

## 1. Plan de développement

Chaque phase se termine par : tests verts en CI, documentation à jour, PROJECT_STATUS.md mis à jour, démonstration sur l'environnement STAGING (à partir de la Phase 5).

| Phase | Contenu | Livrable vérifiable | Dépend de |
|---|---|---|---|
| 1 | Analyse & architecture | Ce dossier validé | — |
| 2 | Modèle de données & règles | `schema.prisma` complet, migrations initiales, seeds référentiels (zones Z1–Z3, rôles, permissions, plan de comptes), `packages/domain` (commission, poids facturable, arrondis) **testé à 100 %** | 1 |
| 3 | Monorepo & infra locale | pnpm + Turborepo, Docker Compose (MySQL 8.4, Redis, Meilisearch, MinIO, Mailpit), CI GitHub Actions (lint, typecheck, tests) | 2 |
| 4 | Design system | Tokens, identité YIANEN, composants shadcn/ui, Storybook, maquettes des parcours clés | 3 |
| 5 | Auth & permissions | Inscription/OTP/login/refresh rotatif, RBAC, audit logs, rate limiting ; tests de permissions | 3 |
| 6 | Catalogue & vendeurs | Onboarding vendeur + KYC + validation admin ; produits/variantes/images/modération ; indexation Meilisearch | 5 |
| 7 | Panier & commandes | Panier multivendeur, checkout transactionnel, réservations, expiration ; tests de concurrence | 6, (10 pour le devis) |
| 8 | Commissions & finances | Moteur de commission, ledger partie double, wallets, holds, éligibilité 48 h, reversements manuels contrôlés | 7 |
| 9 | Paiements | Gateway + adaptateurs CinetPay / PayDunya (sandbox) + COD ; webhooks, revérification, remboursements, rapprochement | 7, 8, **comptes marchands** |
| 10 | Logistique | Tarification versionnée, devis, collectes, hub/QC, consolidation, tournées, PWA livreur, OTP/preuves, retours | 6 (le moteur de tarif est livré en début de Phase 7) |
| 11 | Storefront & espace client | Toutes les pages, SEO (SSR/ISR, sitemap, schema.org), recherche, suivi, factures | 6–10 |
| 12 | Espace vendeur & admin | Tableaux de bord, écrans de paramétrage, finance, logistique, litiges | 6–10 |
| 13 | Notifications & intégrations | Email, SMS, WhatsApp Business, in-app ; reprises, DLQ | 5, fournisseurs |
| 14 | Sécurité & performance | Revue OWASP ASVS, tests de pénétration ciblés, tests de charge k6 (palier 10k → 100k), optimisation | 11–13 |
| 15 | Production | Terraform AWS, ECS Fargate, RDS Multi-AZ, PITR, alertes, runbooks, test de restauration réel, go-live progressif (bêta fermée vendeurs) | 14, validations juridiques |

Remarque d'ordonnancement : le moteur de tarification logistique (Phase 10) est nécessaire au checkout (Phase 7). Je propose d'en livrer le **noyau de calcul** dès la Phase 2 (`packages/domain`) et les écrans de paramétrage en Phase 7, le reste de la logistique opérationnelle restant en Phase 10.

### Jalons proposés
- **M1 — Fondations** (Phases 2–5) : on peut se connecter, les rôles fonctionnent, la base est en place.
- **M2 — Vendre en interne** (6–8) : un vendeur validé publie, un client commande (paiement COD en staging), les commissions et soldes sont justes.
- **M3 — Encaisser et livrer** (9–10) : paiement Mobile Money sandbox de bout en bout, livraison avec preuve, reversement 48 h.
- **M4 — Ouvrir** (11–15) : site public complet, bêta fermée avec 10–20 vendeurs pilotes, puis ouverture.

---

## 2. Registre des risques

| # | Risque | Impact | Probabilité | Mitigation |
|---|---|---|---|---|
| R1 | **Réglementation de l'encaissement pour compte de tiers** : YIANEN encaisse l'argent des clients puis reverse aux vendeurs. Selon la réglementation BCEAO/UEMOA sur les services de paiement, ce schéma peut nécessiter un agrément ou un montage via un établissement agréé. | Critique | Moyenne | Consultation juridique **avant** la Phase 9 ; architecture compatible avec un PSP qui détient les fonds (le ledger reste identique). |
| R2 | **Données personnelles** (loi 2013-450, ARTCI) : déclarations, et transfert hors CEDEAO si hébergement AWS en Europe | Élevé | Élevée | Démarche ARTCI en parallèle du développement ; alternative d'hébergement documentée si refus. |
| R3 | Capacités réelles des PSP (remboursement par API, reversement automatique, signature des webhooks, délais de règlement) inconnues à ce stade | Élevé | Élevée | Ouverture des comptes sandbox dès maintenant ; reversements manuels contrôlés en V1 si l'API n'existe pas. |
| R4 | Délais KYC marchand chez les PSP (plusieurs semaines possibles) | Moyen | Élevée | Démarrer les démarches immédiatement ; COD et sandbox pour avancer. |
| R5 | Fraude COD (refus de colis, livreurs qui ne remettent pas les espèces) | Élevé | Élevée | Plafond COD, score client, OTP, remise de caisse quotidienne, fonds vendeurs bloqués jusqu'au rapprochement. |
| R6 | Adresses imprécises (absence d'adressage normalisé) | Moyen | Élevée | Commune + localité + repère + téléphone obligatoire ; géolocalisation optionnelle ; appel livreur avant passage. |
| R7 | Retour accepté après reversement (fenêtre de retour > 48 h) | Moyen | Moyenne | Dette vendeur compensée ou réserve glissante (décision n°5). |
| R8 | Périmètre très large pour une V1 (4 interfaces, logistique complète) | Élevé | Élevée | Jalons M1–M4 ; bêta fermée ; tout ce qui n'est pas critique (fidélité, campagnes, WhatsApp) peut glisser après l'ouverture. |
| R9 | Coûts AWS au-dessus du budget au démarrage | Moyen | Moyenne | Dimensionnement minimal, auto-scaling, environnement STAGING éteint la nuit, revue mensuelle. |
| R10 | Latence/connexion mobile des utilisateurs | Moyen | Élevée | Mobile-first, CDN, budget de performance, images optimisées, tests sur réseau 3G simulé. |
| R11 | Erreur de paramétrage (taux, tarif) appliquée à des milliers de commandes | Élevé | Faible | Double validation, simulateur, prise d'effet datée, snapshot par commande. |
| R12 | TVA et fiscalité de la commission et des frais de livraison mal traitées | Élevé | Moyenne | Validation par expert-comptable avant M2 ; paramètres fiscaux en base. |

---

## 3. Estimation des ressources techniques

### 3.1 Infrastructure (dimensionnement de départ, ajustable)

| Composant | PRODUCTION (lancement) | STAGING |
|---|---|---|
| API (ECS Fargate) | 2 tâches 0,5 vCPU / 1 Go, auto-scaling jusqu'à 6 | 1 tâche |
| Worker | 1–2 tâches 0,5 vCPU / 1 Go | 1 tâche |
| Front Next.js (4 apps ou 3 si fusion) | 1–2 tâches chacune 0,25–0,5 vCPU, cache CDN | 1 tâche chacune |
| RDS MySQL 8.4 | db.t4g.medium **Multi-AZ**, 100 Go gp3, PITR, rétention 14 j | db.t4g.micro single-AZ |
| ElastiCache Redis | cache.t4g.small (réplica pour la prod) | cache.t4g.micro |
| Meilisearch | 1 tâche Fargate 1 vCPU / 2 Go + volume EFS (ou EC2 t4g.small) | partagé |
| S3 + CloudFront | Images publiques + bucket privé KYC | idem |
| Réseau | VPC 2 AZ, ALB, NAT Gateway | partagés si possible |
| Observabilité | CloudWatch, Sentry (plan payant au-delà du quota gratuit) | — |

Ordre de grandeur indicatif : **quelques centaines de dollars US par mois** pour PRODUCTION + STAGING au lancement (RDS Multi-AZ et NAT Gateway en sont les postes principaux). Chiffre à établir précisément avec l'AWS Pricing Calculator sur la région retenue avant la Phase 15 — je ne garantis pas les prix sans les vérifier.

Coûts externes à prévoir : commissions PSP par transaction, SMS (OTP et suivi), WhatsApp Business (par conversation), nom de domaine `.ci`, Cloudflare (gratuit ou Pro), Sentry.

### 3.2 Ressources humaines recommandées

| Rôle | Besoin |
|---|---|
| Porteur produit (toi) | Validation des règles, paramétrage, relations vendeurs/PSP |
| Développement | Moi (Claude) phase par phase + au moins **un développeur humain** qui relit, exécute et déploie |
| Juriste (ponctuel) | R1, R2, CGV/CGU, politique de retour, contrat vendeur |
| Expert-comptable (ponctuel) | Plan de comptes, TVA, rapprochements |
| Responsable logistique terrain | Hub, livreurs, procédures COD |
| Testeurs | 10–20 vendeurs pilotes + clients bêta |

---

## 4. Questions à valider avant la Phase 2

1. **Applications front** : fusionner storefront + espace client (recommandé) ou garder 4 apps séparées ?
2. **Région AWS** : `eu-west-3` (Paris) recommandée, sous réserve ARTCI — d'accord ?
3. **Reversements V1** : exécution manuelle contrôlée (double validation + référence opérateur) en attendant de vérifier les API PSP — d'accord ?
4. **Remises** : la remise financée par YIANEN ne réduit pas la base commissionnable du vendeur — d'accord ?
5. **Retour après reversement** : dette vendeur compensée sur les reversements suivants, ou réserve glissante (ex. X % retenu N jours) ?
6. **Retour produit** : la commission est-elle rendue au vendeur (totalement / partiellement / pas du tout) ?
7. **COD** : disponible en V1 dans quelles zones (Z1 seulement ? Z1+Z2 ?) et jusqu'à quel montant ?
8. **Hub** : existe-t-il déjà un entrepôt physique à Abidjan pour le contrôle et la consolidation ?
9. **Livreurs** : salariés, indépendants, ou partenaire transporteur pour Z3 (intérieur) ?
10. **Fidélité (loyalty_points)** : table créée mais fonctionnalité désactivée en V1 — d'accord ?
11. **Annulation partielle avant encaissement** : quand une partie seulement de la commande est annulée avant l'encaissement, les frais de livraison restent acquis à YIANEN (proposition) — ou faut-il les rembourser au prorata ? (ajoutée en Phase 8)
