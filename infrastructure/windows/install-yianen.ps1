<#
  Installe OU met à jour YIANEN MARKETPLACE sur le serveur Windows, à partir d'une publication autonome
  (build-release.mjs, construite sur le poste de build) : aucun Git, pnpm ni accès à npm sur le serveur.

  Prérequis (voir docs/DEPLOIEMENT_WINDOWS.md) : Node.js 22 LTS, Memurai (Redis pour Windows), ClamAV,
  install-mysql.ps1 déjà passé. IIS est configuré ensuite par configure-iis.ps1.

  Première installation (PowerShell administrateur, depuis le dossier deploy\ de la publication décompressée) :
    .\install-yianen.ps1 -Root C:\YIANEN -Release C:\temp\yianen-AAAAMMJJ-HHMMSS -Domain yianen.ci -AdminEmail direction@yianen.ci
  Mise à jour : la même commande avec la nouvelle publication, sans -AdminEmail.

  Déroulé :
    1. contrôles (Node, MySQL, Memurai, ClamAV, publication complète et construite pour ce domaine) ;
    2. arrêt des services YIANEN, version en place gardée dans <Root>\app.previous (retour arrière : rollback-yianen.ps1),
       copie de la nouvelle version dans <Root>\app ;
    3. secrets créés à la PREMIÈRE installation puis toujours réutilisés, jamais affichés (<Root>\secrets) ;
    4. configuration (<Root>\config\*.env) ;
    5. base : migrations, contraintes et droits, référentiels, contrôle d'intégrité ; à la première installation,
       super administrateur (mot de passe saisi masqué, jamais écrit sur le disque) ;
    6. antivirus ClamAV (service clamd + mise à jour quotidienne des signatures) ;
    7. services Windows : yianen-meilisearch, yianen-api, yianen-worker, yianen-storefront, yianen-seller, yianen-admin
       (compte LocalService, redémarrage automatique, journaux dans <Root>\logs) ;
    8. contrôles : santé de l'API, page /etat des trois sites, tous les ports limités à 127.0.0.1.
  Une mise à jour coupe les sites quelques dizaines de secondes : la faire hors affluence, après une sauvegarde
  (Start-ScheduledTask 'YIANEN - sauvegarde').
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $Root,
  [Parameter(Mandatory)] [string] $Release,
  [Parameter(Mandatory)] [string] $Domain,
  [string] $StorefrontHost = '',
  [string] $SellerHost = '',
  [string] $AdminHost = '',
  [string] $ApiHost = '',
  [string] $AdminEmail = '',
  [ValidateSet('STAGING', 'PRODUCTION')] [string] $AppEnv = 'STAGING',
  [int] $MySqlPort = 3306,
  [int] $RedisPort = 6379,
  [string] $ClamAvDir = 'C:\Program Files\ClamAV',
  [int] $ApiPort = 4000,
  [int] $StorefrontPort = 3000,
  [int] $SellerPort = 3001,
  [int] $AdminPort = 3002,
  [int] $MeiliPort = 7700,
  [int] $ClamdPort = 3310
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
Assert-Admin

if (-not $StorefrontHost) { $StorefrontHost = "www.$Domain" }
if (-not $SellerHost) { $SellerHost = "vendeur.$Domain" }
if (-not $AdminHost) { $AdminHost = "admin.$Domain" }
if (-not $ApiHost) { $ApiHost = "api.$Domain" }
$Release = (Resolve-Path $Release).Path
$app = Join-Path $Root 'app'
$Sites = [ordered]@{ storefront = $StorefrontPort; seller = $SellerPort; admin = $AdminPort }
$Ours = @('yianen-storefront', 'yianen-seller', 'yianen-admin', 'yianen-worker', 'yianen-api', 'yianen-meilisearch')

# ------------------------------------------------------------------------------------------------ 1. Contrôles
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw 'Node.js introuvable : installer Node.js 22 LTS (pour tous les utilisateurs).' }
$major = [int]((& $node --version).TrimStart('v').Split('.')[0])
if ($major -lt 22) { throw "Node.js $major détecté : version 22 ou plus récente requise." }
foreach ($p in @('api\dist\main.js', 'api\node_modules\@yianen\database\dist\seed.cjs', 'api\node_modules\@node-rs\argon2-win32-x64-msvc', 'worker\dist\main.js',
                 'sites\storefront\server.js', 'sites\seller\server.js', 'sites\admin\server.js', 'bin\meilisearch.exe', 'bin\WinSW-x64.exe', 'VERSION')) {
  if (-not (Test-Path (Join-Path $Release $p))) { throw "Publication incomplète : $p introuvable dans $Release." }
}
$version = Get-Content -Raw (Join-Path $Release 'VERSION')
if ($version -notmatch [regex]::Escape("boutique https://$StorefrontHost")) {
  throw "Cette publication a été construite pour une autre adresse de boutique (voir VERSION) : relancer build-release.mjs --storefront-url https://$StorefrontHost"
}
if (-not (Get-Service 'yianen-mysql' -ErrorAction SilentlyContinue)) { throw 'Service yianen-mysql absent : lancer d''abord install-mysql.ps1.' }
if ((Get-Service 'yianen-mysql').Status -ne 'Running') { Start-Service 'yianen-mysql' }
$migPass = Get-StoredSecret $Root 'mysql-yianen-migrator'
$appPass = Get-StoredSecret $Root 'mysql-yianen-app'
if (-not $migPass -or -not $appPass) { throw "Mots de passe MySQL introuvables dans $Root\secrets : lancer install-mysql.ps1." }
$memurai = Get-Service -Name 'Memurai*' -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $memurai) { throw 'Memurai (Redis pour Windows) absent : l''installer (https://www.memurai.com).' }
if ($memurai.Status -ne 'Running') { Start-Service $memurai.Name }
Assert-LoopbackOnly $RedisPort
$clamd = Join-Path $ClamAvDir 'clamd.exe'
$freshclam = Join-Path $ClamAvDir 'freshclam.exe'
if (-not (Test-Path $clamd)) { throw "ClamAV introuvable dans $ClamAvDir (-ClamAvDir)." }
foreach ($port in @($ApiPort, $MeiliPort) + $Sites.Values) {
  $owner = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($owner) {
    $proc = (Get-CimInstance Win32_Process -Filter "ProcessId=$($owner.OwningProcess)").CommandLine
    if ($proc -notmatch 'YIANEN|yianen|meilisearch') { throw "Le port $port est déjà utilisé par un autre programme ($proc)." }
  }
}
$firstInstall = -not (Test-Path (Join-Path $app 'api\dist\main.js'))
if ($firstInstall -and -not $AdminEmail) { throw 'Première installation : -AdminEmail obligatoire (super administrateur).' }
$adminPassword = $null
if ($AdminEmail) {
  $s1 = Read-Host "Mot de passe du super administrateur $AdminEmail (12 caractères minimum, lettres et chiffres)" -AsSecureString
  $s2 = Read-Host 'Confirmer le mot de passe' -AsSecureString
  $plain = { param($s) [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)) }
  $adminPassword = & $plain $s1
  if ($adminPassword -ne (& $plain $s2)) { throw 'Les deux mots de passe diffèrent.' }
  if ($adminPassword.Length -lt 12 -or $adminPassword -notmatch '\p{L}' -or $adminPassword -notmatch '\d') { throw 'Mot de passe trop faible : 12 caractères minimum, avec lettres et chiffres.' }
}

# ------------------------------------------------------------------------------------------------ 2. Copie
Write-Host '== Arrêt des services YIANEN'
foreach ($s in $Ours) {
  $svc = Get-Service $s -ErrorAction SilentlyContinue
  if ($svc -and $svc.Status -ne 'Stopped') { Stop-Service $s -Force; $svc.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(60)) }
}
Write-Host '== Copie de la nouvelle version'
if (-not $firstInstall) {
  robocopy $app "$app.previous" /MIR /R:3 /W:5 /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Copie de sauvegarde de la version en place en échec (robocopy $LASTEXITCODE)." }
}
robocopy $Release $app /MIR /R:3 /W:5 /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copie de la publication en échec (robocopy $LASTEXITCODE)." }
robocopy (Join-Path $Release 'deploy') (Join-Path $Root 'deploy') /MIR /NFL /NDL /NJH /NJS /NP | Out-Null

$config = Join-Path $Root 'config'
$storage = Join-Path $Root 'data\storage'
$meiliData = Join-Path $Root 'data\meilisearch'
$logs = Join-Path $Root 'logs'
foreach ($d in @("$storage\public", "$storage\private", $meiliData, $logs)) { New-Item -ItemType Directory -Force -Path $d | Out-Null }
# Racine fermée aux utilisateurs du serveur (par défaut, C:\ donne la lecture à tous) ; chaque dossier reçoit ensuite ses droits.
Protect-Dir $Root @($LocalServiceAccount)
Protect-Dir (Join-Path $Root 'secrets')
Protect-Dir $config @($LocalServiceAccount)
Protect-Dir $app @($LocalServiceAccount)
& icacls (Join-Path $Root 'data') /grant "${LocalServiceAccount}:(OI)(CI)M" | Out-Null
& icacls $logs /grant "${LocalServiceAccount}:(OI)(CI)M" | Out-Null
# Fichiers publics (images produits) lisibles par IIS ; fichiers privés (pièces KYC, preuves) : API seule
& icacls "$storage\private" /inheritance:r /grant:r "${AdminsGroup}:(OI)(CI)F" "${SystemAccount}:(OI)(CI)F" "${LocalServiceAccount}:(OI)(CI)M" | Out-Null
& icacls "$storage\public" /grant "${IisUsers}:(OI)(CI)RX" | Out-Null
# Cache des sites Next.js (écrit à l'exécution)
foreach ($site in $Sites.Keys) { & icacls (Join-Path $app "sites\$site\.next") /grant "${LocalServiceAccount}:(OI)(CI)M" | Out-Null }

# ------------------------------------------------------------------------------------------------ 3. Secrets
$jwt = Get-OrCreateSecret $Root 'jwt-access-secret'
$otp = Get-OrCreateSecret $Root 'otp-pepper'
$payout = Get-OrCreateSecret $Root 'payout-data-key' { New-Base64Key }
$meiliKey = Get-OrCreateSecret $Root 'meilisearch-master-key'
$storageKey = Get-OrCreateSecret $Root 'storage-signing-key'

# ------------------------------------------------------------------------------------------------ 4. Configuration
$appUrl = "mysql://yianen_app:$appPass@127.0.0.1:$MySqlPort/yianen"
$migUrl = "mysql://yianen_migrator:$migPass@127.0.0.1:$MySqlPort/yianen"
$common = @"
NODE_ENV=production
APP_ENV=$AppEnv
DATABASE_URL=$appUrl
REDIS_URL=redis://127.0.0.1:$RedisPort
MEILISEARCH_HOST=http://127.0.0.1:$MeiliPort
MEILISEARCH_API_KEY=$meiliKey
LOG_LEVEL=info
"@
Write-Utf8 "$config\api.env" ($common + @"

API_PORT=$ApiPort
CORS_ORIGINS=https://$StorefrontHost,https://$SellerHost,https://$AdminHost,https://$Domain
TRUST_PROXY=true
SWAGGER_ENABLED=false
JWT_ACCESS_SECRET=$jwt
OTP_PEPPER=$otp
OTP_DELIVERY=disabled
COOKIE_SECURE=true
PAYOUT_DATA_KEY=$payout
CLAMAV_HOST=127.0.0.1
CLAMAV_PORT=$ClamdPort
STORAGE_DRIVER=local
STORAGE_LOCAL_DIR=$storage
STORAGE_SIGNING_KEY=$storageKey
PUBLIC_API_URL=https://$ApiHost
PUBLIC_ASSETS_BASE_URL=https://$StorefrontHost/media
"@)
Write-Utf8 "$config\worker.env" $common
Write-Utf8 "$config\sites.env" @"
NODE_ENV=production
APP_ENV=$AppEnv
HOSTNAME=127.0.0.1
API_INTERNAL_URL=http://127.0.0.1:$ApiPort
PUBLIC_SITE_URL=https://$StorefrontHost
NEXT_TELEMETRY_DISABLED=1
"@
Write-Utf8 "$config\meilisearch.toml" @"
db_path = "$($meiliData -replace '\\', '/')"
http_addr = "127.0.0.1:$MeiliPort"
env = "production"
master_key = "$meiliKey"
no_analytics = true
"@
$jwt = $otp = $payout = $storageKey = $null

# ------------------------------------------------------------------------------------------------ 5. Base de données
Write-Host '== Base de données'
$dbScripts = Join-Path $app 'api\node_modules\@yianen\database'
function Invoke-Node([string] $Label, [string[]] $NodeArgs) {
  & $node @NodeArgs
  if ($LASTEXITCODE -ne 0) { throw "$Label en échec." }
}
try {
  $env:MIGRATION_DATABASE_URL = $migUrl
  $env:APP_DB_USER = 'yianen_app'
  $env:APP_DB_HOST = '127.0.0.1'
  Invoke-Node 'Migrations' @("$dbScripts\scripts\migrate-deploy.mjs")
  Invoke-Node 'Contraintes et droits' @("$dbScripts\scripts\apply-sql.mjs")
  $env:DATABASE_URL = $migUrl
  if ($AdminEmail) { $env:SEED_SUPERADMIN_EMAIL = $AdminEmail; $env:SEED_SUPERADMIN_PASSWORD = $adminPassword }
  Invoke-Node 'Référentiels' @("$dbScripts\dist\seed.cjs")
  $env:DATABASE_URL = $appUrl
  Invoke-Node 'Contrôle d''intégrité' @("$dbScripts\scripts\verify-integrity.mjs")
} finally {
  foreach ($v in @('MIGRATION_DATABASE_URL', 'APP_DB_USER', 'APP_DB_HOST', 'DATABASE_URL', 'SEED_SUPERADMIN_EMAIL', 'SEED_SUPERADMIN_PASSWORD')) { Remove-Item "Env:$v" -ErrorAction SilentlyContinue }
  $adminPassword = $null
}

# ------------------------------------------------------------------------------------------------ 6. Antivirus
if (-not (Get-Service 'ClamD' -ErrorAction SilentlyContinue)) {
  Write-Host '== Antivirus ClamAV'
  $db = Join-Path $ClamAvDir 'database'
  New-Item -ItemType Directory -Force -Path $db | Out-Null
  Write-Utf8 (Join-Path $ClamAvDir 'freshclam.conf') "DatabaseDirectory `"$db`"`r`nDatabaseMirror database.clamav.net`r`n"
  Write-Utf8 (Join-Path $ClamAvDir 'clamd.conf') "DatabaseDirectory `"$db`"`r`nTCPSocket $ClamdPort`r`nTCPAddr 127.0.0.1`r`nStreamMaxLength 25M`r`nLogFile `"$logs\clamd.log`"`r`n"
  & $freshclam "--config-file=$(Join-Path $ClamAvDir 'freshclam.conf')"
  if ($LASTEXITCODE -ne 0) { throw 'Téléchargement des signatures ClamAV en échec (accès Internet du serveur ?).' }
  & $clamd --install-service | Out-Null
  Set-Service 'ClamD' -StartupType Automatic
  $action = New-ScheduledTaskAction -Execute $freshclam -Argument "--config-file=`"$(Join-Path $ClamAvDir 'freshclam.conf')`""
  $trigger = New-ScheduledTaskTrigger -Daily -At 3am
  Register-ScheduledTask -TaskName 'YIANEN - signatures antivirus' -Action $action -Trigger $trigger -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
}
if ((Get-Service 'ClamD').Status -ne 'Running') { Start-Service 'ClamD' }

# ------------------------------------------------------------------------------------------------ 7. Services
Write-Host '== Services Windows'
$winsw = Join-Path $app 'bin\WinSW-x64.exe'
function Get-ServiceXml([string] $Id, [string] $Name, [string] $Exe, [string] $Arguments, [string] $WorkDir, [hashtable] $Env = @{}, [string[]] $Depends = @()) {
  $envXml = ($Env.GetEnumerator() | ForEach-Object { "  <env name=`"$($_.Key)`" value=`"$(Escape-Xml $_.Value)`"/>" }) -join "`r`n"
  $depXml = ($Depends | ForEach-Object { "  <depend>$_</depend>" }) -join "`r`n"
  @"
<service>
  <id>$Id</id>
  <name>$Name</name>
  <description>YIANEN MARKETPLACE - $Name</description>
  <executable>$(Escape-Xml $Exe)</executable>
  <arguments>$(Escape-Xml $Arguments)</arguments>
  <workingdirectory>$(Escape-Xml $WorkDir)</workingdirectory>
  <startmode>Automatic</startmode>
  <stoptimeout>20 sec</stoptimeout>
  <onfailure action="restart" delay="10 sec"/>
  <resetfailure>1 hour</resetfailure>
  <serviceaccount><domain>NT AUTHORITY</domain><user>LocalService</user><allowservicelogon>true</allowservicelogon></serviceaccount>
  <logpath>$(Escape-Xml (Join-Path $logs $Id))</logpath>
  <log mode="roll-by-size"><sizeThreshold>10240</sizeThreshold><keepFiles>8</keepFiles></log>
$envXml
$depXml
</service>
"@
}
Install-WinSWService $Root $winsw 'yianen-meilisearch' (Get-ServiceXml 'yianen-meilisearch' 'Recherche (Meilisearch)' (Join-Path $app 'bin\meilisearch.exe') "--config-file-path `"$config\meilisearch.toml`"" $meiliData)
Install-WinSWService $Root $winsw 'yianen-api' (Get-ServiceXml 'yianen-api' 'API' $node "--env-file=`"$config\api.env`" dist\main.js" (Join-Path $app 'api') @{} @('yianen-mysql', $memurai.Name, 'yianen-meilisearch', 'ClamD'))
Install-WinSWService $Root $winsw 'yianen-worker' (Get-ServiceXml 'yianen-worker' 'Worker' $node "--env-file=`"$config\worker.env`" dist\main.js" (Join-Path $app 'worker') @{} @('yianen-mysql', $memurai.Name, 'yianen-meilisearch'))
foreach ($site in $Sites.Keys) {
  $label = @{ storefront = 'Boutique'; seller = 'Espace vendeur'; admin = 'Back-office' }[$site]
  Install-WinSWService $Root $winsw "yianen-$site" (Get-ServiceXml "yianen-$site" $label $node "--env-file=`"$config\sites.env`" server.js" (Join-Path $app "sites\$site") @{ PORT = "$($Sites[$site])" } @('yianen-api'))
}
# Les dossiers des services contiennent seulement le lanceur et sa description (aucun secret)
Protect-Dir (Join-Path $Root 'services') @($LocalServiceAccount)

Start-Service 'yianen-meilisearch'
if (-not (Wait-Http "http://127.0.0.1:$MeiliPort/health" 60)) { throw "Meilisearch ne répond pas : voir $logs\yianen-meilisearch." }
Start-Service 'yianen-api'
$ready = Wait-Http "http://127.0.0.1:$ApiPort/health/ready" 90
if (-not $ready -or $ready.StatusCode -ne 200) { throw "L'API ne répond pas « ok » : voir $logs\yianen-api (et /health/ready)." }
Start-Service 'yianen-worker'
foreach ($site in $Sites.Keys) {
  Start-Service "yianen-$site"
  $r = Wait-Http "http://127.0.0.1:$($Sites[$site])/etat" 90
  if (-not $r -or $r.StatusCode -ne 200) { throw "Le site $site ne répond pas : voir $logs\yianen-$site." }
}

# ------------------------------------------------------------------------------------------------ 8. Contrôles
foreach ($port in @($ApiPort, $MeiliPort, $MySqlPort, $RedisPort, $ClamdPort) + $Sites.Values) { Assert-LoopbackOnly $port }
Write-Host ''
Write-Host "YIANEN $(if ($firstInstall) { 'installé' } else { 'mis à jour' }) : $(($version -split "`r?`n")[1]), $(($version -split "`r?`n")[2])."
Write-Host "Tous les services écoutent sur 127.0.0.1 uniquement. Étape suivante$(if ($firstInstall) { ' : configure-iis.ps1 (sites IIS), puis install-certificates.ps1' } else { ' : vérifier https://' + $StorefrontHost + '/etat' })."
if (-not $firstInstall) { Write-Host "Retour arrière si besoin : .\rollback-yianen.ps1 -Root $Root" }
