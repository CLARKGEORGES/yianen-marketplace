# Déploiement sur le serveur Windows (VPS OVH, Windows Server 2022)

> **État au 12/12/2026.** Tout a été répété sur le poste de développement : publication construite, API, worker et trois sites
> démarrés depuis la publication, migrations hors ligne, référentiels, contrôle d'intégrité, stockage local (tests automatiques).
> **Le script n'a pas encore été lancé sur le serveur.** Il n'a pas pu être répété sur un vrai Windows Server : IIS, services Windows,
> droits NTFS, MySQL pour Windows, Memurai, ClamAV.
> Ces étapes sont marquées ⚠ : à valider lors de la première installation.

Même principe que la plateforme AkwabaHotels :
- **tout fonctionne sur le VPS**, sans S3 ni Vercel ;
- **la publication est construite à l'avance** sur le poste de build : le serveur n'a besoin ni de Git, ni de pnpm, ni d'accès à npm ;
- **les secrets sont générés sur le serveur**, ne sont jamais affichés et ne sont jamais régénérés ;
- **on peut revenir à la version précédente** ; la sauvegarde est automatique chaque nuit, avec un contrôle de restauration.

## 1. Vue d'ensemble

| Élément | Adresse publique | Service Windows (127.0.0.1) |
|---|---|---|
| Boutique | `https://www.<domaine>` (+ `<domaine>`) | `yianen-storefront` :3000 |
| Images publiques | `https://www.<domaine>/media/…` | servies par IIS depuis `C:\YIANEN\data\storage\public` |
| Espace vendeur | `https://vendeur.<domaine>` | `yianen-seller` :3001 |
| Back-office | `https://admin.<domaine>` | `yianen-admin` :3002 |
| API | `https://api.<domaine>` | `yianen-api` :4000 |
| Worker (tâches de fond) | — | `yianen-worker` |
| Base de données | — | `yianen-mysql` (MySQL 8.4) :3306 |
| Cache et files d'attente | — | Memurai (Redis pour Windows) :6379 |
| Recherche | — | `yianen-meilisearch` :7700 |
| Antivirus des pièces | — | `ClamD` :3310 |
| Sauvegardes | — | tâche « YIANEN - sauvegarde », 02:30 |

Seul IIS est exposé (ports 80 et 443). Tous les autres services n'écoutent que sur `127.0.0.1` : les scripts le vérifient et
s'arrêtent sinon. Les sites existants du serveur (IRESTO, WebDev…) ne sont pas modifiés : `configure-iis.ps1` refuse de continuer
si un des noms est déjà utilisé.

**Fichiers déposés** (stockage local, `STORAGE_DRIVER=local`) :
- **Envoi** : le navigateur envoie le fichier à l'API au moyen d'un lien signé valable 10 minutes. Ce lien vaut pour un seul fichier, et sa taille est plafonnée. L'API contrôle ensuite le contenu réel : type, dimensions, antivirus.
- **Images publiques** : elles sont lues directement par IIS.
- **Pièces privées** (justificatifs des vendeurs, preuves de livraison) : elles sont rangées dans `data\storage\private`, inaccessible à IIS. L'administrateur les consulte par un lien signé de l'API, valable 5 minutes.

```
C:\YIANEN\
  app\              version en service (publication)      app.previous\  version précédente (retour arrière)
  config\           api.env, worker.env, sites.env, meilisearch.toml (lisibles par le compte des services)
  secrets\          mots de passe et clés générés (administrateurs et SYSTEM uniquement)
  data\storage\     public\ (images) et private\ (pièces)   data\meilisearch\  index de recherche
  mysql\  mysql-data\   configuration et données MySQL (administrateurs et SYSTEM uniquement)
  services\         lanceurs WinSW des services            logs\  journaux de chaque service
  iis\              web.config des sites IIS               backups\  sauvegardes (+ storage\ en miroir)
  deploy\           copie des scripts (utilisée par la tâche de sauvegarde)
```

## 2. Prérequis du serveur

1. **Windows Server 2022** à jour, horloge synchronisée.
2. **IIS**, avec ces deux modules : *URL Rewrite 2.1* (https://www.iis.net/downloads/microsoft/url-rewrite) et *Application Request Routing 3*
   (https://www.iis.net/downloads/microsoft/application-request-routing).
3. **Node.js 22 LTS**, installé pour tous les utilisateurs (https://nodejs.org/fr/download), avec `node` dans le PATH.
4. **MySQL Community Server 8.4 LTS**, archive ZIP Windows x64 (https://dev.mysql.com/downloads/mysql/), décompressée par exemple dans
   `C:\Program Files\MySQL\mysql-8.4.6-winx64`.
5. **Memurai**, l'équivalent de Redis pour Windows recommandé par Redis (https://www.memurai.com/get-memurai), installé en service, en écoute sur
   127.0.0.1:6379. ⚠ *Licence* : l'édition Developer, gratuite, est réservée au développement et aux tests. Elle s'arrête au bout de
   10 jours de fonctionnement et doit alors être relancée ; les versions récentes demandent aussi un fichier de licence (voir la documentation Memurai).
   La production demande l'édition Enterprise, payante.
6. **ClamAV pour Windows**, MSI x64 (https://www.clamav.net/downloads), installé dans `C:\Program Files\ClamAV`. Le serveur doit pouvoir joindre
   `database.clamav.net` pour mettre à jour les signatures chaque jour.
7. **win-acme** (`wacs.exe`, https://www.win-acme.com), décompressé par exemple dans `C:\outils\win-acme`.
8. **Pare-feu** : seuls les ports 80 et 443 sont ouverts en entrée. **Mémoire** : prévoir 4 Go libres à côté d'IRESTO, dont environ
   1,5 Go pour ClamAV et 1 Go pour MySQL (`-BufferPoolMB`).

Meilisearch et WinSW sont **fournis dans la publication** (`bin\`) : il n'y a rien à télécharger pour eux.

## 3. Construire la publication (poste de build)

Sur un poste avec le dépôt, Node 22 et pnpm :

```bash
pnpm install --frozen-lockfile
node infrastructure/windows/build-release.mjs --storefront-url https://www.<domaine>
# → release/yianen-AAAAMMJJ-HHMMSS/ et release/yianen-AAAAMMJJ-HHMMSS.zip (environ 150 Mo)
```

La publication contient :
- l'API et le worker compilés, avec leurs `node_modules` de production. Le binaire argon2 inclus est celui de Windows x64 ;
- les trois sites Next.js autonomes (`server.js`) ;
- `meilisearch.exe` et `WinSW-x64.exe` ;
- les scripts `deploy\` ;
- un fichier `VERSION` (commit, date, adresse de la boutique).

L'adresse de la boutique est intégrée au moment du build, pour les liens de l'espace vendeur. Le script d'installation refuse donc une publication construite pour un autre domaine.

## 4. Première installation

Copier le `.zip` sur le serveur, le décompresser (par exemple `C:\temp\yianen-…`). Toutes les commandes se lancent dans **PowerShell administrateur**, depuis
`C:\temp\yianen-…\deploy` (`Set-ExecutionPolicy -Scope Process Bypass` si besoin).

| # | Étape | Commande | Vérifié par le script |
|---|---|---|---|
| 1 | MySQL (⚠) | `.\install-mysql.ps1 -Root C:\YIANEN -MySqlHome 'C:\Program Files\MySQL\mysql-8.4.6-winx64'` | version 8.4, écoute 127.0.0.1 seulement, comptes `yianen_migrator` et `yianen_app`, base utf8mb4 |
| 2 | Application (⚠ services) | `.\install-yianen.ps1 -Root C:\YIANEN -Release C:\temp\yianen-… -Domain <domaine> -AdminEmail <e-mail>` | migrations, contraintes, droits, référentiels, intégrité, super administrateur, services démarrés, `/health/ready` et `/etat` des 3 sites, ports locaux |
| 3 | Sites IIS (⚠) | `.\configure-iis.ps1 -Root C:\YIANEN -Domain <domaine>` | modules présents, aucun conflit de nom, redirection HTTPS |
| 4 | DNS (zone OVH) | enregistrements A de `www`, `vendeur`, `admin`, `api` et de la racine du domaine vers l'IP du VPS | — |
| 5 | Certificats (⚠) | `.\install-certificates.ps1 -Domain <domaine> -Wacs C:\outils\win-acme\wacs.exe -Email <e-mail>` | DNS vers ce serveur, HTTPS de chaque site |
| 6 | Sauvegardes | `.\install-backup-task.ps1 -Root C:\YIANEN -MySqlHome '…'`, puis `Start-ScheduledTask 'YIANEN - sauvegarde'` | journal `C:\YIANEN\backups\sauvegardes.log` |
| 7 | **Restauration testée** | `.\restore-check.ps1 -Root C:\YIANEN -MySqlHome '…' -Backup C:\YIANEN\backups\yianen-….sql.zip` | effectifs de chaque table identiques à la sauvegarde |

- **Port 3306 déjà pris** (par WAMP ou un autre MySQL) : `install-mysql.ps1 -Port 3307`, puis `install-yianen.ps1 -MySqlPort 3307`.
- **Domaine racine non utilisé** pour la boutique : ajouter `-NoApex` à `configure-iis.ps1` et à `install-certificates.ps1`.
- **Environnement** : `-AppEnv STAGING` est la valeur par défaut. Passer en `PRODUCTION` seulement quand les paiements (Phase 9) et les envois de codes (Phase 13) seront prêts.

**Secrets.**
- `install-mysql.ps1` et `install-yianen.ps1` génèrent les secrets dans `C:\YIANEN\secrets` : mots de passe MySQL, clés JWT, poivre des codes, clé de chiffrement des coordonnées de reversement, clé Meilisearch, clé des liens de fichiers.
- Ils ne sont **jamais affichés** et **jamais régénérés**. Changer la clé de reversement rendrait illisibles les coordonnées bancaires et mobile money déjà enregistrées.
- **Copier ce dossier dans un coffre hors du serveur.** Avec une sauvegarde, il suffit à reconstruire la plateforme.

**Super administrateur.** Son mot de passe est demandé, masqué, pendant l'étape 2. Il n'est écrit nulle part : seule son empreinte argon2id est enregistrée en base.

## 5. Mises à jour et retour arrière

1. Construire une nouvelle publication (§3) et la copier sur le serveur.
2. `Start-ScheduledTask 'YIANEN - sauvegarde'`, puis vérifier la ligne `OK` dans `sauvegardes.log`.
3. `.\install-yianen.ps1 -Root C:\YIANEN -Release C:\temp\yianen-<nouvelle> -Domain <domaine>` (sans `-AdminEmail`).
   Les sites sont coupés quelques dizaines de secondes : faire la mise à jour hors affluence.

**Retour arrière** : `.\rollback-yianen.ps1 -Root C:\YIANEN` échange `app` et `app.previous`.
- La configuration, les secrets, les fichiers et la base ne sont pas touchés.
- Une migration de base déjà appliquée n'est **pas** défaite. Si elle pose problème, restaurer la sauvegarde de l'étape 2 avec `restore-check.ps1 … -Apply`, qui demande une confirmation tapée.

## 6. Contrôles après installation

| Contrôle | Attendu |
|---|---|
| `https://www.<domaine>/etat`, `https://vendeur.<domaine>/etat`, `https://admin.<domaine>/etat` | 200, API « Opérationnel » |
| `https://api.<domaine>/health/ready` | `{"status":"ok", …}` (MySQL, Redis, Meilisearch) |
| `http://www.<domaine>/` | 301 vers HTTPS |
| Connexion au back-office avec le super administrateur | tableau de bord |
| Vendeur : dépôt d'une pièce puis d'une image produit | fichier dans `data\storage\private` puis `public`, image visible sous `/media/…` |
| `Get-NetTCPConnection -State Listen` | 3000-3002, 4000, 3306, 6379, 7700 et 3310 sur 127.0.0.1 uniquement |
| Journaux | `C:\YIANEN\logs\yianen-*\*.log` sans erreur répétée |

## 7. Limites connues

- **Inscription des clients et vendeurs.** Les codes de vérification (SMS et e-mail) arrivent avec la Phase 13. D'ici là, `OTP_DELIVERY=disabled` : aucun nouveau compte ne peut être vérifié. Le super administrateur, lui, est créé directement.
- **Paiements.** Ils attendent la Phase 9 (comptes sandbox CinetPay ou PayDunya).
- **Type des images.** Les noms des fichiers d'images n'ont pas d'extension : IIS les sert en `image/jpeg`. Les navigateurs affichent correctement les PNG et WebP.
- **Version Vercel.** Les trois projets Vercel restent en ligne sur l'ancienne architecture et ne sont plus nécessaires. On peut les supprimer depuis le tableau de bord Vercel.
