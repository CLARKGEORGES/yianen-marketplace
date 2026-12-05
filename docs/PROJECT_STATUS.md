# YIANEN MARKETPLACE — PROJECT STATUS

Dernière mise à jour : 05/12/2026

## Phase en cours
**Phase 12 — Espace vendeur et back-office : livrée.** La Phase 9 (paiements électroniques) reste en attente des comptes sandbox CinetPay / PayDunya.

| Phase | Statut |
|---|---|
| 1 à 8 — Architecture → commissions et finances | ✅ |
| 9 — Paiements électroniques | ⏸ bloquée (comptes sandbox) |
| 10 — Logistique | ✅ |
| 11 — Site marchand et espace client | ✅ |
| 12 — Espace vendeur et back-office | ✅ |
| 13 → 15 | à venir |

## Phase 12 — Livrables et preuves

| Livrable | Preuve |
|---|---|
| **Litiges** (nouveau module API) : ouverture par le client après livraison dans un délai paramétrable, fonds du vendeur bloqués, échanges client / vendeur / support, décision motivée (`disputes:decide`) ; en faveur du vendeur les retenues sont levées, en faveur du client elles restent jusqu'au remboursement | API e2e (3 tests) |
| **Tableaux de bord** calculés en base : `GET /seller/dashboard` (commandes par statut, catalogue, stock bas, ventes 30 j par jour, soldes) et `GET /admin/dashboard` (files d'attente, blocs filtrés selon les permissions) | API e2e + Playwright |
| Socle client partagé `@yianen/web` : relais `/v1`, session (jeton en mémoire), garde d'accès, formulaires avec erreurs par champ, chargement de données, actions confirmées, fil de litige ; le site marchand l'utilise désormais | tests unitaires + 3 applications |
| **Portail vendeur** : candidature (formulaire, pièces envoyées au stockage avec contrôle, soumission, statut), tableau de bord, produits (création, photos, variantes et dimensions, stock motivé, soumission, mise hors ligne, suppression), commandes (accepter / refuser motivé / préparer / prête), collectes, finances (soldes, mouvements, disponibilités 48 h, commissions, retenues, moyens et demandes de reversement), boutique (logo, bannière, vacances), litiges | Playwright |
| **Back-office** : tableau de bord ; vendeurs (examen des pièces, approbation, complément, refus, suspension, réactivation, fermeture, portefeuille) ; modération ; commandes (détail commissions et historique, annulations) ; litiges (arbitrage) | Playwright |
| Logistique : collectes (créneaux), hub (réception, contrôle article par article, refus), emballage, envois (coûts réels, marge, retour), tournées ordonnées, livreurs (recherche du compte par téléphone), hubs ; caisse (remise comptée ligne à ligne, rapprochement, écarts) | Playwright (parcours complet commande → envoi emballé) |
| Finance : reversements manuels contrôlés (préparer → approuver par une autre personne → constater avec référence opérateur), vérification des moyens (affichage journalisé), retenues, grand livre, balance, contrôle portefeuilles, règles de commission (proposition, double validation, fin, simulateur) | Playwright (double validation réelle avec 2 comptes) |
| Paramétrage : zones, communes (desserte, paiement à la livraison), grilles tarifaires (proposition / approbation), coupons, catégories, marques ; journal d'audit | écrans + API e2e existants |
| Site marchand : « Signaler un problème » sur une boutique livrée, espace « Mes litiges » | tests API e2e |
| Accessibilité : 0 violation axe grave sur candidature et comptabilité ; menu tiroir mobile du portail vendeur | Playwright |
| 168 routes documentées (OpenAPI) + client typé régénéré | contrôle CI |

**Total projet : 309 tests automatisés, tous verts** — 185 unitaires, 58 API e2e, 7 worker e2e, 8 contrôles d'intégrité base, 51 Playwright.

## Décisions de la phase
- **Délai d'ouverture d'un litige** : nouveau paramètre `disputes.open_window_days`, laissé à `null` (non inventé) ; tant qu'il n'est pas fixé, l'ouverture répond 503 `SETTING_MISSING`. À fixer avec les CGV.
- **Un agent de support échange, un responsable tranche** : lecture et messages avec `tickets:handle`, décision avec `disputes:decide` (rôles Responsable support, Administrateur, Super administrateur).
- Si les fonds d'une ligne sont déjà reversés, le litige s'ouvre quand même (la retenue impossible est isolée par un point de sauvegarde SQL) et la régularisation passera par une dette vendeur.
- Tableaux de bord : uniquement des agrégats réels ; aucun indicateur estimé.
- Emballage : **un colis par envoi** depuis l'écran (l'API accepte plusieurs colis ; l'écran multi-colis viendra si le besoin est confirmé).
- Les écrans masquent les actions non autorisées, mais l'API reste seule juge (chaque appel est contrôlé).
- Pages d'état technique déplacées sur `/etat` (vendeur et back-office), comme sur le site marchand.
- Notifications : couleurs du design system (contraste AA) au lieu des couleurs par défaut de la bibliothèque.

## Limites
- Gestion des collaborateurs d'une boutique (inviter un employé) et attribution des rôles du personnel depuis l'écran : non livrées dans cette phase (l'API d'attribution des rôles existe) — à ajouter en complément de la Phase 13.
- Avis clients et favoris : non commencés.
- Remboursements et paiement en ligne : Phase 9. Une décision « en faveur du client » garde les fonds bloqués d'ici là.
- Images : affichage public dépendant du stockage (bucket public en dev Docker ; règle CORS `POST` à poser sur le bucket en production — Phase 14).
- Envoi réel des SMS et notifications : Phase 13.
- Tests e2e du worker : sortie forcée de Jest (connexions BullMQ parfois lentes à se fermer après des tests tous réussis).

## Décisions métier toujours ouvertes
Commission en cas de retour (`returns.commission_refund_mode`), paramétrage COD, **11 paramètres à `null`** dont `disputes.open_window_days`.

## Bloquants externes
Comptes sandbox CinetPay / PayDunya, avis juridique (encaissement pour compte de tiers, ARTCI), expert-comptable (TVA).

## Prochaine étape
- **Phase 13 — Notifications et intégrations** (e-mail, SMS, WhatsApp Business, in-app ; reprises, file des échecs) — y compris les messages des litiges, commandes et reversements.
- **Phase 9 — Paiements** dès réception des comptes sandbox.
