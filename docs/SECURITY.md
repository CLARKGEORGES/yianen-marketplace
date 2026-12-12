# YIANEN — SÉCURITÉ (état Phase 5)

Référentiel : OWASP ASVS 4 (niveau 2 visé), OWASP Top 10. Loi ivoirienne n° 2013-450 (données personnelles, ARTCI) : démarches à mener avec un juriste.

## 1. Authentification

| Mesure | Mise en œuvre |
|---|---|
| Identifiants | E-mail **ou** téléphone ivoirien (normalisé E.164) |
| Mots de passe | argon2id (m = 19 Mio, t = 2, p = 1 — recommandation OWASP) ; 10 à 128 caractères, au moins une lettre et un chiffre |
| Vérification du compte | Code à 6 chiffres (SMS de préférence, sinon e-mail) obligatoire avant la première connexion |
| Codes OTP | Générateur cryptographique ; empreinte HMAC-SHA256 avec poivre serveur (jamais le code en clair en base) ; 10 min ; 5 essais ; usage unique atomique ; un seul code valide par cible ; 1 envoi/min |
| Anti-énumération | Inscription, demande de code et « mot de passe oublié » répondent toujours la même chose ; connexion : même erreur pour compte inconnu et mauvais mot de passe ; vérification argon2 factice pour égaliser les temps |
| Force brute | Verrouillage du compte après 5 échecs (15 min, paramétrable) + limitation Redis par IP **et** par compte visé (429 + `Retry-After`) |
| Mot de passe oublié | Code reçu + nouveau mot de passe ; **toutes les sessions sont fermées** |
| Changement de mot de passe | Mot de passe actuel exigé ; les autres appareils sont déconnectés |

## 2. Sessions et jetons

| Élément | Détail |
|---|---|
| Jeton d'accès | JWT HS256, 15 min, émetteur/audience vérifiés ; contient uniquement l'identifiant public de l'utilisateur et de la session (aucun ID interne) ; conservé **en mémoire** par les applications web |
| Jeton de rafraîchissement | Opaque 256 bits, stocké **haché** (SHA-256), 30 jours, à usage unique, cookie `yn_rt` : `HttpOnly; Secure; SameSite=Strict; Path=/v1/auth` |
| Rotation | À chaque rafraîchissement ; verrou de ligne MySQL : deux rafraîchissements simultanés → un seul réussit |
| Détection de vol | Réutilisation d'un jeton déjà consommé ⇒ révocation de toute la famille de jetons **et** de la session (accès coupé immédiatement), événement d'audit `auth.refresh_reuse_detected` |
| CSRF | Routes qui lisent le cookie (`/auth/refresh`, `/auth/logout`) : double soumission (cookie `yn_csrf` lisible + en-tête `X-CSRF-Token` identique, comparaison en temps constant) + `SameSite=Strict`. Les autres routes utilisent l'en-tête `Authorization` (non envoyé automatiquement par le navigateur) |
| Révocation | Effet immédiat : l'état de session est mis en cache 60 s dans Redis et effacé à la révocation |
| Appareils | L'utilisateur liste et ferme ses sessions ; impossible d'agir sur la session d'un autre (404) |

## 3. Autorisations (RBAC)

- Toute route est **protégée par défaut** (garde globale) ; les routes publiques sont explicitement marquées `@Public()`.
- Permissions `ressource:action` (52), regroupées en 12 rôles ; matrice éditable par le super administrateur.
- `@RequirePermissions(...)` pour la plateforme ; `@RequireSellerPermission(...)` + `AccessService.assertSeller()` pour les données d'une boutique : **le vendeur est déterminé par le jeton, jamais par un paramètre**.
- Droits mis en cache 60 s, **invalidés immédiatement** lors d'une attribution/retrait de rôle.
- Règles : seul un super administrateur nomme un super administrateur ; impossible de retirer le dernier ; un rôle de boutique exige une boutique ; on ne peut pas désactiver son propre compte.
- Désactivation d'un compte : toutes ses sessions sont fermées sur-le-champ.

## 4. Journal d'audit

Table en ajout seul (droits MySQL + déclencheurs). Événements actuels : inscription (et tentative en double), vérification, connexion, échec, verrouillage, connexion pendant verrouillage, mot de passe oublié/réinitialisé/changé, réutilisation de jeton, session fermée, profil modifié, rôle attribué/retiré, compte désactivé, création du super administrateur.
Chaque entrée : acteur, action, ressource, avant/après, IP, agent, identifiant de requête. Les champs sensibles (mot de passe, jeton, code…) sont **masqués** automatiquement. Consultation : `GET /v1/admin/audit-logs` (permission `audit_logs:read`).

## 5. Fichiers (Phase 6)

| Mesure | Détail |
|---|---|
| Envoi direct | Le navigateur envoie le fichier à S3 via un formulaire présigné (10 min, taille bornée par S3) ; l'API ne relaie pas les fichiers |
| Deux buckets | Public (images produits/boutiques, via CDN) ; **privé** (pièces KYC) consultable uniquement par liens signés de 5 min, consultation journalisée |
| Type réel | Contrôle de la signature binaire (PDF, JPEG, PNG, WebP), pas de l'extension ni de l'en-tête déclaré ; un exécutable renommé est refusé et supprimé |
| Antivirus | clamd (protocole INSTREAM) obligatoire hors DEVELOPMENT ; un fichier infecté est supprimé, marqué INFECTED et journalisé ; antivirus indisponible ⇒ refus (jamais « sain » par défaut) |
| Propriété | Les clés d'images sont préfixées par l'identifiant du vendeur : impossible de rattacher l'image d'un autre vendeur |
| Images | Dimensions minimales vérifiées (produit 500 px, logo 200 px, bannière 800 px) |
| Descriptions | HTML assaini (balises de mise en forme uniquement ; scripts, styles, iframes et attributs d'événement supprimés) |
| Dépendance | `sanitize-html` épinglé en 2.17.0 (les versions suivantes embarquent un analyseur ESM incompatible avec Jest) : surveiller les avis de sécurité |

## 6. Isolation des vendeurs (Phase 6)

La boutique est toujours déduite du jeton (`SellerContext`) ; une ressource d'un autre vendeur répond **404** (pas d'indication d'existence). Un vendeur non approuvé ou suspendu ne peut ni soumettre ni publier ; la suspension retire immédiatement ses produits de la recherche et des fiches publiques.

## 6 bis. Commandes (Phase 7)

- **Idempotence** des créations sensibles (`Idempotency-Key`, 16–64 caractères, portée utilisateur + route) : rejeu de la réponse enregistrée, contenu différent → 422, traitement en cours → 409, clé libérée en cas d'échec.
- Aucun montant fourni par le client n'est utilisé : prix, remise, livraison et total sont recalculés ; le total attendu sert uniquement de contrôle.
- Survente impossible : réservations par mise à jour conditionnelle en transaction, verrouillage dans un ordre fixe ; conflit de verrou → 409 `CHECKOUT_CONFLICT` (le client réessaie).
- Jeton de panier invité : 256 bits aléatoires, stocké haché (SHA-256), jamais réutilisable une fois le panier fusionné.
- Vendeur : ne voit que ses sous-commandes **confirmées**, sans coordonnées complètes du client ; client : aucune commission ni coût interne ; ressources d'autrui → 404.
- Paramétrage tarifaire : double validation obligatoire (l'auteur ne peut pas approuver), aucune grille rétroactive, journal d'audit.

## 6 ter. Finances (Phase 8)

- **Grand livre immuable** : `journal_entries`, `journal_entry_lines`, `wallet_entries`, `payout_transactions` en ajout seul (droits MySQL + triggers, vérifié en e2e) ; correction = écriture d'extourne. Chaque écriture est équilibrée (domaine) et idempotente (clé unique).
- **Soldes jamais négatifs** : contrainte SQL `chk_wallet_non_negative` ; une opération qui l'enfreindrait est refusée (409) et rien n'est enregistré.
- **Double validation** : règles de commission (proposition ≠ approbation), reversements (préparateur ≠ approbateur, aussi imposé par un CHECK SQL), grilles tarifaires.
- **Coordonnées de reversement chiffrées** (AES-256-GCM, clé `PAYOUT_DATA_KEY`, format versionné `v1.` pour la rotation) ; seuls les 4 derniers caractères sont exposés ; affichage complet réservé à `payouts:prepare` et journalisé. Nouveau moyen : vérification par la finance + délai de sécurité paramétrable avant utilisation.
- **Aucun reversement automatique** : mode `MANUAL_CONTROLLED` uniquement ; un échec ne relance rien sans contrôle humain. Demande de reversement idempotente (`Idempotency-Key`), bornée au disponible − reversements en cours − dette, sous verrou du portefeuille.
- Contrôle quotidien portefeuilles = grand livre (worker) ; tout écart est journalisé en erreur.

## 6 quater. Logistique (Phase 10)

- **Minimisation** : le livreur ne voit que ses tournées ; nom, téléphone et adresse des destinataires/vendeurs seulement tant que la tournée n'est pas terminée. Le suivi public par numéro ne révèle ni nom, ni téléphone, ni adresse (commune uniquement).
- **Preuve de livraison** : code à 6 chiffres haché (HMAC + poivre), lié à l'envoi, 5 essais, usage unique, expiration ; photo dans le stockage privé, clé liée à l'envoi, type vérifié par signature binaire. Les preuves et le suivi sont en **ajout seul** (droits MySQL + triggers).
- Géolocalisation : coordonnées enregistrées uniquement si le livreur a donné (et n'a pas retiré) son consentement.
- Espèces COD : montant exact imposé, écarts tracés encaissement par encaissement, séparation des rôles (remise : logistique `cod:remit` ; rapprochement et pertes : finance `reconciliations:write`).
- Livreur suspendu : accès coupé immédiatement, plus aucune tournée affectable.

## 6 quinquies. Site marchand (Phase 11)

- **Même origine** : le site relaie `/v1/*` vers l'API ; le cookie de rafraîchissement reste httpOnly, `SameSite=Strict`, limité à `/v1/auth` ; le jeton d'accès ne vit qu'en mémoire (jamais dans le stockage du navigateur) ; renouvellement avec double soumission CSRF.
- Le relais ne transmet qu'une liste blanche d'en-têtes, refuse les chemins avec `..`, limite le corps à 1 Mo et ne met rien en cache.
- Seul le jeton opaque du panier invité est conservé sur l'appareil (`localStorage`) ; il est supprimé après fusion à la connexion.
- Redirections après connexion limitées aux chemins internes (pas de redirection ouverte).
- Données structurées échappées (`<` → `\u003c`) ; descriptions produit nettoyées côté API avant enregistrement (liste blanche).
- Espaces privés, panier, tunnel de commande et suivi non indexés ; hors production, `robots.txt` interdit tout.
- Commande : clé d'idempotence par tentative (un double clic ou une coupure réseau ne crée pas deux commandes), total affiché contrôlé par le serveur.
- Accessibilité contrôlée automatiquement (axe, WCAG 2.1 AA) sur les pages principales, desktop et mobile.

## 6 sexies. Portail vendeur et back-office (Phase 12)

- Même modèle que le site marchand : relais même origine `/v1/*` (socle commun `@yianen/web`), jeton en mémoire, cookie httpOnly ; pages non indexables (`X-Robots-Tag`, `robots.txt`).
- Le back-office refuse la connexion d'un compte sans permission plateforme (session fermée aussitôt) ; menus et boutons filtrés selon les permissions, **mais chaque action reste contrôlée par l'API** (`RequirePermissions` / `RequireSellerPermission`).
- Tableau de bord du back-office : chaque bloc n'est calculé que si la personne a la permission correspondante.
- Double validation conservée de bout en bout (règles de commission, grilles, reversements) : l'écran affiche le refus de l'API si l'auteur tente d'approuver.
- Numéros des moyens de reversement masqués ; affichage complet sur action explicite, journalisé.
- Litiges : un client ne voit que ses litiges, un vendeur que ceux de sa boutique (404 sinon) ; décision réservée à `disputes:decide`, journalisée.
- Recherche d'un compte avant d'en faire un livreur : par téléphone ou e-mail exact uniquement (`couriers:manage`), pas de liste des utilisateurs.
- Envoi de fichiers directement au stockage (formulaire présigné à durée courte, taille et type contrôlés, puis vérification du type réel côté API) ; descriptions produit nettoyées côté API.

## 6 septies. Hébergement sur le serveur Windows et stockage local (12/12/2026)
- **Écoute** : seul IIS est exposé (80/443). L'API, les sites, MySQL, Memurai, Meilisearch et clamd n'écoutent que sur `127.0.0.1`. Les scripts le vérifient et s'arrêtent sinon.
- **Comptes et droits** : les services tournent sous `LocalService`. `secrets\`, `mysql-data\` et `backups\` sont réservés aux administrateurs et à SYSTEM. La racine `C:\YIANEN` est fermée aux autres utilisateurs du serveur.
- **Secrets** : ils sont générés sur le serveur, ne sont jamais affichés et ne sont jamais régénérés. Le mot de passe du super administrateur est saisi masqué : seule son empreinte argon2id est enregistrée.
- **Stockage local** :
  - Envoi et consultation passent par des liens signés HMAC-SHA256 (`STORAGE_SIGNING_KEY`), comparés en temps constant. Ils sont limités à une action (envoi ou lecture), un dossier, une clé, une taille et une échéance (10 min pour l'envoi, 5 min pour la lecture).
  - Les clés sont vérifiées par motif strict : un chemin hors du dossier est impossible, même avec un lien correctement signé.
  - L'écriture est atomique (fichier temporaire, puis renommage). Un dépassement de taille n'écrit rien.
  - Les pièces privées ne sont jamais servies par IIS. L'API les rend avec un type déduit du contenu, `no-store`, `nosniff` et une CSP restrictive.
  - Les images publiques sont servies par IIS sans exécution ni liste du dossier, avec une CSP `sandbox`.

## 7. HTTP

helmet (en-têtes de sécurité), CORS limité aux origines configurées, corps JSON ≤ 1 Mo, `X-Powered-By` retiré, identifiant de requête, format d'erreur unique sans fuite d'information interne, validation stricte de toutes les entrées (Zod, erreurs 422 par champ).

## 8. Configuration et secrets

- API refusée au démarrage si un secret manque ou est trop court (`JWT_ACCESS_SECRET`, `OTP_PEPPER` ≥ 32 caractères, `PAYOUT_DATA_KEY` = 32 octets en base64).
- `OTP_DELIVERY=log` (codes dans les journaux) **interdit hors DEVELOPMENT** ; cookies non sécurisés interdits en PRODUCTION.
- STAGING/PRODUCTION : secrets dans AWS Secrets Manager (Phase 15). Rotation de `JWT_ACCESS_SECRET` = déconnexion douce (les jetons d'accès expirent en 15 min, les sessions restent valides).

## 9. Premier super administrateur

```bash
SUPERADMIN_EMAIL=... SUPERADMIN_PASSWORD=... DATABASE_URL=... pnpm --filter @yianen/api create-super-admin
```
Le mot de passe est haché en argon2id, jamais affiché ; l'opération est journalisée.

## 10. Reste à faire (phases suivantes)

| Sujet | Phase |
|---|---|
| Envoi réel des codes (SMS, e-mail, WhatsApp) — d'ici là, STAGING/PRODUCTION refusent l'envoi de codes | 13 |
| Clé de chiffrement des moyens de reversement dans AWS KMS (chiffrement d'enveloppe) | 15 |
| Double authentification pour le personnel (TOTP) | 14 |
| Tests de pénétration, revue ASVS complète, WAF Cloudflare | 14 / 15 |
