# Backend YIANEN sur Windows Server 2022 (sans Docker)

Les 3 sites restent sur Vercel. Ce serveur héberge : **MySQL 8.4, Memurai (Redis), Meilisearch, ClamAV, l'API et le worker**.
Les photos et pièces justificatives vont sur **AWS S3** (MinIO n'est plus distribué ni maintenu depuis 2025-2026).

## 1. Pré-requis (installateurs officiels, à faire une fois)

| Logiciel | Où le trouver | Remarque |
|---|---|---|
| Node.js 22 LTS (MSI x64) | https://nodejs.org/fr/download | cocher « Add to PATH » |
| Git pour Windows | https://git-scm.com/download/win | |
| MySQL 8.4 LTS | https://dev.mysql.com/downloads/installer/ | noter le mot de passe root ; port 3306 non exposé à Internet |
| Memurai (Redis pour Windows) | https://www.memurai.com/get-memurai | édition Developer gratuite **pour tests** ; en production : Memurai Enterprise (payant) |
| ClamAV (MSI x64) | https://www.clamav.net/downloads | antivirus des pièces vendeurs (obligatoire hors développement) |
| IIS + URL Rewrite + Application Request Routing | Gestionnaire de serveur ; https://www.iis.net/downloads/microsoft/url-rewrite ; https://www.iis.net/downloads/microsoft/application-request-routing | reverse proxy HTTPS |
| win-acme | https://www.win-acme.com/ | certificat Let's Encrypt gratuit |

Le serveur doit avoir **4 Go de RAM libres** au minimum pour YIANEN (ClamAV ≈ 1,5 Go à lui seul).

## 2. DNS
Créer un enregistrement **A** `api.<ton-domaine>` → adresse IP du VPS OVH.

## 3. Stockage AWS S3
1. Créer deux buckets en `eu-west-3` (Paris) : `yianen-public-<suffixe>` et `yianen-private-<suffixe>`.
2. Bucket public : désactiver « Bloquer tout accès public » **uniquement pour lui**, puis politique de lecture publique :
   ```json
   {"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":"*","Action":"s3:GetObject","Resource":"arn:aws:s3:::yianen-public-<suffixe>/*"}]}
   ```
3. CORS sur les **deux** buckets (envoi direct depuis le navigateur) :
   ```json
   [{"AllowedOrigins":["https://yianen-seller.vercel.app","https://yianen-admin.vercel.app","https://yianen-storefront.vercel.app"],"AllowedMethods":["POST"],"AllowedHeaders":["*"],"MaxAgeSeconds":3000}]
   ```
4. Utilisateur IAM dédié, droits limités aux deux buckets (`s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:HeadObject` sur `arn:aws:s3:::yianen-*-<suffixe>/*`), puis créer une clé d'accès.

## 4. Installation
PowerShell **en administrateur** :
```powershell
cd $env:TEMP
git clone https://github.com/CLARKGEORGES/yianen-marketplace.git yianen-kit
powershell -ExecutionPolicy Bypass -File .\yianen-kit\infrastructure\windows\install-yianen.ps1 `
  -ApiDomain api.<ton-domaine> -AdminEmail <ton-email> `
  -S3Bucket yianen-public-<suffixe> -S3PrivateBucket yianen-private-<suffixe>
```
Le script demande le mot de passe root MySQL et le mot de passe du super administrateur (saisis masqués, jamais enregistrés en clair).
Il génère les secrets **sur le serveur** (`C:\YIANEN\config`, accès administrateurs uniquement), crée la base et les deux comptes
(`yianen_migrator` pour le schéma, `yianen_app` sans UPDATE/DELETE sur les tables comptables), applique migrations, contraintes,
triggers et référentiels, contrôle l'intégrité, installe Meilisearch, configure ClamAV, crée les services Windows
**YIANEN API**, **YIANEN Worker**, **YIANEN Meilisearch** (redémarrage automatique) et le site IIS.

Ensuite :
1. Compléter `C:\YIANEN\config\s3.env` avec la clé IAM, puis `Restart-Service yianen-api`.
2. Lancer `wacs.exe` (win-acme) → site **YIANEN-API** → certificat HTTPS.
3. Vérifier `https://api.<ton-domaine>/health/ready`.
4. Donner cette URL à Claude : elle est reportée dans les 3 projets Vercel (`API_INTERNAL_URL`).

## 5. Exploitation
| Besoin | Commande |
|---|---|
| Mettre à jour | `powershell -ExecutionPolicy Bypass -File C:\YIANEN\app\infrastructure\windows\update-yianen.ps1` |
| Journaux | `C:\YIANEN\logs\yianen-api.out.log` / `.err.log` (rotation automatique) |
| Redémarrer | `Restart-Service yianen-api, yianen-worker` |
| Sauvegarde | tâche planifiée `mysqldump --single-transaction yianen` vers un autre disque / stockage externe (à mettre en place) |

**Sécurité** : seuls les ports 80/443 sont ouverts sur Internet. MySQL, Memurai, Meilisearch, ClamAV et l'API écoutent sur 127.0.0.1.
Ne jamais copier `C:\YIANEN\config` ailleurs ; en cas de fuite, régénérer les secrets (supprimer `secrets.json` puis relancer le script
invalide toutes les sessions et rend illisibles les coordonnées de reversement chiffrées : à faire seulement avant la mise en production).
