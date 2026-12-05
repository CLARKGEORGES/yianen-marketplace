<#
.SYNOPSIS
  Installation du backend YIANEN MARKETPLACE sur Windows Server 2022 (sans Docker).

.DESCRIPTION
  Installe et configure : base MySQL (comptes séparés migrations / application), Meilisearch,
  configuration de l'antivirus ClamAV, API et worker NestJS en services Windows (WinSW),
  site IIS de reverse proxy (facultatif). Les secrets sont générés SUR CE SERVEUR et écrits
  dans C:\YIANEN\config (accès réservé aux administrateurs) : ils ne transitent nulle part ailleurs.

  Pré-requis installés à la main (installateurs officiels, voir docs/DEPLOIEMENT_WINDOWS.md) :
  Node.js 22 LTS, Git, MySQL 8.4, Memurai (Redis pour Windows), ClamAV, et pour HTTPS : IIS +
  URL Rewrite + Application Request Routing.

  Le script est relançable : il ne régénère pas les secrets existants et ne recrée pas la base.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install-yianen.ps1 -ApiDomain api.yianen.ci -AdminEmail moi@exemple.com
#>
[CmdletBinding()]
param(
  [string]$Root = 'C:\YIANEN',
  [string]$Repo = 'https://github.com/CLARKGEORGES/yianen-marketplace.git',
  [string]$Branch = 'main',
  [string]$ApiDomain = '',
  [string]$AdminEmail = '',
  [string]$MySqlBin = 'C:\Program Files\MySQL\MySQL Server 8.4\bin',
  [string]$ClamAvDir = 'C:\Program Files\ClamAV',
  [string]$MeiliVersion = 'v1.12.8',
  [string]$WinSwVersion = 'v2.12.0',
  [string]$S3Bucket = '',
  [string]$S3PrivateBucket = '',
  [string]$S3Region = 'eu-west-3',
  [ValidateSet('STAGING', 'PRODUCTION')][string]$AppEnv = 'STAGING',
  [int]$ApiPort = 4000,
  [int]$MeiliPort = 7700
)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Step($m) { Write-Host "`n=== $m ===" -ForegroundColor Cyan }
function Ok($m) { Write-Host "  OK  $m" -ForegroundColor Green }
function Fail($m) { Write-Host "  ERREUR  $m" -ForegroundColor Red; exit 1 }

# ---------------------------------------------------------------- 0. Contrôles
Step 'Contrôles préalables'
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { Fail 'Lancer PowerShell « en tant qu’administrateur ».' }
foreach ($cmd in 'node', 'git') { if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { Fail "$cmd introuvable : installer le pré-requis puis rouvrir PowerShell." } }
$nodeMajor = [int]((node -v).TrimStart('v').Split('.')[0])
if ($nodeMajor -lt 22) { Fail "Node.js 22 ou plus requis (trouvé $(node -v))." }
if (-not (Test-Path "$MySqlBin\mysql.exe")) { Fail "mysql.exe introuvable dans $MySqlBin (paramètre -MySqlBin)." }
$memurai = Get-Service -Name 'Memurai*' -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $memurai) { Fail 'Service Memurai (Redis pour Windows) introuvable.' }
if ($memurai.Status -ne 'Running') { Start-Service $memurai.Name }
if (-not (Test-Path "$ClamAvDir\clamd.exe")) { Fail "ClamAV introuvable dans $ClamAvDir (paramètre -ClamAvDir)." }
Ok "Node $(node -v), Git, MySQL, $($memurai.Name), ClamAV"

foreach ($d in 'app', 'config', 'bin', 'data\meilisearch', 'logs', 'services') { New-Item -ItemType Directory -Force -Path "$Root\$d" | Out-Null }
# Configuration et définitions de services (contiennent des secrets) : administrateurs et SYSTEM uniquement
foreach ($d in 'config', 'services') {
  icacls "$Root\$d" /inheritance:r /grant:r 'Administrateurs:(OI)(CI)F' 'SYSTEM:(OI)(CI)F' 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { icacls "$Root\$d" /inheritance:r /grant:r 'Administrators:(OI)(CI)F' 'SYSTEM:(OI)(CI)F' | Out-Null }
}

# ---------------------------------------------------------------- 1. Secrets (générés ici, une seule fois)
Step 'Secrets'
$secretsFile = "$Root\config\secrets.json"
function RandB64([int]$n) { $b = New-Object byte[] $n; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) }
function RandHex([int]$n) { $b = New-Object byte[] $n; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); ($b | ForEach-Object { $_.ToString('x2') }) -join '' }
if (Test-Path $secretsFile) {
  $s = Get-Content $secretsFile -Raw | ConvertFrom-Json
  Ok 'secrets existants conservés'
} else {
  $s = [pscustomobject]@{
    jwt = RandB64 36; pepper = RandB64 36; payoutKey = RandB64 32
    migratorPassword = RandHex 24; appPassword = RandHex 24; meiliKey = RandHex 24
  }
  $s | ConvertTo-Json | Set-Content -Encoding UTF8 $secretsFile
  Ok "secrets générés dans $secretsFile (ne jamais copier ce fichier ailleurs)"
}

# ---------------------------------------------------------------- 2. MySQL
Step 'Base MySQL'
$rootPwd = Read-Host 'Mot de passe root MySQL' -AsSecureString
$rootPlain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($rootPwd))
$myCnf = "$Root\config\root.cnf"
Set-Content -Encoding ASCII $myCnf "[client]`nuser=root`npassword=$rootPlain`nhost=127.0.0.1`n"
$sql = @"
SET PERSIST log_bin_trust_function_creators = 1;
CREATE DATABASE IF NOT EXISTS yianen CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER IF NOT EXISTS 'yianen_migrator'@'127.0.0.1' IDENTIFIED BY '$($s.migratorPassword)';
ALTER USER 'yianen_migrator'@'127.0.0.1' IDENTIFIED BY '$($s.migratorPassword)';
GRANT ALL PRIVILEGES ON yianen.* TO 'yianen_migrator'@'127.0.0.1' WITH GRANT OPTION;
CREATE USER IF NOT EXISTS 'yianen_app'@'127.0.0.1' IDENTIFIED BY '$($s.appPassword)';
ALTER USER 'yianen_app'@'127.0.0.1' IDENTIFIED BY '$($s.appPassword)';
"@
$sql | & "$MySqlBin\mysql.exe" "--defaults-extra-file=$myCnf"
$mysqlExit = $LASTEXITCODE
Remove-Item $myCnf -Force
$rootPlain = $null
if ($mysqlExit -ne 0) { Fail 'Échec de la préparation MySQL (mot de passe root ?).' }
Ok 'base « yianen », comptes yianen_migrator (schéma) et yianen_app (application, droits posés à l’étape 5)'

# ---------------------------------------------------------------- 3. Code source
Step 'Code source'
if (Test-Path "$Root\app\.git") {
  git -C "$Root\app" fetch origin $Branch; git -C "$Root\app" checkout $Branch; git -C "$Root\app" pull --ff-only origin $Branch
} else {
  git clone --branch $Branch $Repo "$Root\app"
}
if ($LASTEXITCODE -ne 0) { Fail 'Récupération du dépôt impossible (connexion GitHub ?).' }
Ok "dépôt à jour ($(git -C "$Root\app" rev-parse --short HEAD))"

# ---------------------------------------------------------------- 4. Construction
Step 'Installation des dépendances et construction (plusieurs minutes)'
Push-Location "$Root\app"
$env:COREPACK_ENABLE_DOWNLOAD_PROMPT = '0'
corepack enable
pnpm install --frozen-lockfile
if ($LASTEXITCODE -ne 0) { Pop-Location; Fail 'pnpm install a échoué.' }
pnpm turbo run build --filter=@yianen/api... --filter=@yianen/worker...
if ($LASTEXITCODE -ne 0) { Pop-Location; Fail 'La construction a échoué.' }
Pop-Location
Ok 'API et worker construits'

# ---------------------------------------------------------------- 5. Migrations, contraintes, droits, référentiels
Step 'Migrations et référentiels'
$migratorUrl = "mysql://yianen_migrator:$($s.migratorPassword)@127.0.0.1:3306/yianen"
$env:MIGRATION_DATABASE_URL = $migratorUrl
$env:DATABASE_URL = $migratorUrl
$env:APP_DB_USER = 'yianen_app'
$env:APP_DB_HOST = '127.0.0.1'
if ($AdminEmail) {
  $env:SEED_SUPERADMIN_EMAIL = $AdminEmail
  $adm = Read-Host "Mot de passe du super administrateur $AdminEmail (12 caractères minimum ; laissé vide = compte existant conservé)" -AsSecureString
  $admPlain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($adm))
  if ($admPlain) { $env:SEED_SUPERADMIN_PASSWORD = $admPlain }
}
Push-Location "$Root\app\database"
pnpm exec prisma migrate deploy; if ($LASTEXITCODE -ne 0) { Pop-Location; Fail 'prisma migrate deploy a échoué.' }
node scripts/apply-sql.mjs; if ($LASTEXITCODE -ne 0) { Pop-Location; Fail 'apply-sql a échoué.' }
pnpm exec tsx seeds/seed.ts; if ($LASTEXITCODE -ne 0) { Pop-Location; Fail 'Le seed a échoué.' }
$env:DATABASE_URL = "mysql://yianen_app:$($s.appPassword)@127.0.0.1:3306/yianen"
node scripts/verify-integrity.mjs; if ($LASTEXITCODE -ne 0) { Pop-Location; Fail 'Contrôle d’intégrité de la base en échec.' }
Pop-Location
foreach ($v in 'MIGRATION_DATABASE_URL', 'DATABASE_URL', 'SEED_SUPERADMIN_PASSWORD', 'SEED_SUPERADMIN_EMAIL') { Remove-Item "Env:$v" -ErrorAction SilentlyContinue }
$admPlain = $null
Ok 'schéma, contraintes, triggers, droits limités et référentiels en place'

# ---------------------------------------------------------------- 6. Meilisearch + ClamAV
Step 'Meilisearch'
$meiliExe = "$Root\bin\meilisearch.exe"
if (-not (Test-Path $meiliExe)) {
  Invoke-WebRequest "https://github.com/meilisearch/meilisearch/releases/download/$MeiliVersion/meilisearch-windows-amd64.exe" -OutFile $meiliExe -UseBasicParsing
}
Ok "Meilisearch $MeiliVersion"

Step 'Antivirus ClamAV'
$clamdConf = "$ClamAvDir\clamd.conf"
if (-not (Test-Path $clamdConf)) {
  @"
TCPSocket 3310
TCPAddr 127.0.0.1
LogFile "$ClamAvDir\clamd.log"
DatabaseDirectory "$ClamAvDir\database"
StreamMaxLength 25M
"@ | Set-Content -Encoding ASCII $clamdConf
}
$freshConf = "$ClamAvDir\freshclam.conf"
if (-not (Test-Path $freshConf)) {
  @"
DatabaseDirectory "$ClamAvDir\database"
DatabaseMirror database.clamav.net
UpdateLogFile "$ClamAvDir\freshclam.log"
"@ | Set-Content -Encoding ASCII $freshConf
}
New-Item -ItemType Directory -Force -Path "$ClamAvDir\database" | Out-Null
& "$ClamAvDir\freshclam.exe" "--config-file=$freshConf"
if (-not (Get-Service -Name 'ClamD' -ErrorAction SilentlyContinue)) { & "$ClamAvDir\clamd.exe" --install-service }
Start-Service ClamD -ErrorAction SilentlyContinue
# Mise à jour quotidienne des signatures
$taskAction = New-ScheduledTaskAction -Execute "$ClamAvDir\freshclam.exe" -Argument "--config-file=`"$freshConf`""
Register-ScheduledTask -TaskName 'YIANEN-freshclam' -Action $taskAction -Trigger (New-ScheduledTaskTrigger -Daily -At 3am) -User 'SYSTEM' -Force | Out-Null
Ok 'clamd sur 127.0.0.1:3310, signatures mises à jour chaque nuit'

# ---------------------------------------------------------------- 7. Configuration des services
Step 'Configuration'
$appUrl = "mysql://yianen_app:$($s.appPassword)@127.0.0.1:3306/yianen"
$common = @"
NODE_ENV=production
APP_ENV=$AppEnv
DATABASE_URL=$appUrl
REDIS_URL=redis://127.0.0.1:6379
MEILISEARCH_HOST=http://127.0.0.1:$MeiliPort
MEILISEARCH_API_KEY=$($s.meiliKey)
LOG_LEVEL=info
"@
$publicBase = ''
if ($S3Bucket) { $publicBase = "https://$S3Bucket.s3.$S3Region.amazonaws.com" }
$apiEnv = $common + @"

API_PORT=$ApiPort
TRUST_PROXY=true
COOKIE_SECURE=true
JWT_ACCESS_SECRET=$($s.jwt)
OTP_PEPPER=$($s.pepper)
OTP_DELIVERY=disabled
PAYOUT_DATA_KEY=$($s.payoutKey)
CLAMAV_HOST=127.0.0.1
CLAMAV_PORT=3310
S3_REGION=$S3Region
"@
if ($S3Bucket) { $apiEnv += "`nS3_BUCKET_PUBLIC=$S3Bucket" }
if ($S3PrivateBucket) { $apiEnv += "`nS3_BUCKET_PRIVATE=$S3PrivateBucket" }
if ($publicBase) { $apiEnv += "`nPUBLIC_ASSETS_BASE_URL=$publicBase" }
# Clés S3 (utilisateur IAM limité aux deux buckets) : à renseigner dans s3.env, jamais dans le dépôt
$s3File = "$Root\config\s3.env"
if (-not (Test-Path $s3File)) { Set-Content -Encoding ASCII $s3File "# Retirer les # et renseigner la cle IAM limitee aux buckets YIANEN, puis : Restart-Service yianen-api`n# S3_ACCESS_KEY_ID=`n# S3_SECRET_ACCESS_KEY=`n" }
Set-Content -Encoding ASCII "$Root\config\api.env" $apiEnv
Set-Content -Encoding ASCII "$Root\config\worker.env" $common
Ok 'api.env, worker.env (et s3.env à compléter) dans le dossier protégé'

# ---------------------------------------------------------------- 8. Services Windows (WinSW)
Step 'Services Windows'
$winsw = "$Root\bin\WinSW-x64.exe"
if (-not (Test-Path $winsw)) {
  Invoke-WebRequest "https://github.com/winsw/winsw/releases/download/$WinSwVersion/WinSW-x64.exe" -OutFile $winsw -UseBasicParsing
}
$nodeExe = (Get-Command node).Source
function Install-Svc($id, $name, $exe, $arguments, $workdir) {
  $dir = "$Root\services\$id"
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  Copy-Item $winsw "$dir\$id.exe" -Force
  @"
<service>
  <id>$id</id>
  <name>$name</name>
  <description>$name (YIANEN MARKETPLACE)</description>
  <executable>$exe</executable>
  <arguments>$arguments</arguments>
  <workingdirectory>$workdir</workingdirectory>
  <startmode>Automatic</startmode>
  <delayedAutoStart>true</delayedAutoStart>
  <onfailure action="restart" delay="10 sec"/>
  <onfailure action="restart" delay="30 sec"/>
  <resetfailure>1 hour</resetfailure>
  <log mode="roll-by-size"><sizeThreshold>10240</sizeThreshold><keepFiles>8</keepFiles></log>
  <logpath>$Root\logs</logpath>
</service>
"@ | Set-Content -Encoding UTF8 "$dir\$id.xml"
  $existing = Get-Service -Name $id -ErrorAction SilentlyContinue
  if ($existing) { & "$dir\$id.exe" stop | Out-Null; & "$dir\$id.exe" refresh | Out-Null } else { & "$dir\$id.exe" install | Out-Null }
  & "$dir\$id.exe" start | Out-Null
  Ok "$name"
}
Install-Svc 'yianen-meilisearch' 'YIANEN Meilisearch' $meiliExe "--db-path `"$Root\data\meilisearch\data.ms`" --http-addr 127.0.0.1:$MeiliPort --master-key $($s.meiliKey) --env production --no-analytics" "$Root\data\meilisearch"
Start-Sleep -Seconds 3
Install-Svc 'yianen-api' 'YIANEN API' $nodeExe "--env-file=`"$Root\config\api.env`" --env-file=`"$Root\config\s3.env`" dist\main.js" "$Root\app\apps\api"
Install-Svc 'yianen-worker' 'YIANEN Worker' $nodeExe "--env-file=`"$Root\config\worker.env`" dist\main.js" "$Root\app\apps\worker"

# ---------------------------------------------------------------- 9. Vérification
Step 'Vérification'
Start-Sleep -Seconds 8
try {
  $r = Invoke-RestMethod "http://127.0.0.1:$ApiPort/health/ready" -TimeoutSec 15
  Ok "API prête : $($r | ConvertTo-Json -Compress)"
} catch {
  Write-Host "  L’API ne répond pas encore : voir $Root\logs\yianen-api.out.log et .err.log" -ForegroundColor Yellow
}

# ---------------------------------------------------------------- 10. IIS (reverse proxy HTTPS)
if ($ApiDomain) {
  Step "Site IIS $ApiDomain → 127.0.0.1:$ApiPort"
  Import-Module WebAdministration -ErrorAction SilentlyContinue
  if (-not (Get-Module WebAdministration)) {
    Write-Host '  IIS absent : installer IIS, URL Rewrite et ARR puis relancer le script.' -ForegroundColor Yellow
  } else {
    Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name 'enabled' -Value 'True' -ErrorAction SilentlyContinue
    Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name 'preserveHostHeader' -Value 'True' -ErrorAction SilentlyContinue
    # Variable serveur réécrite par la règle (X-Forwarded-Proto) : à autoriser au niveau du serveur
    $allowed = Get-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/rewrite/allowedServerVariables' -Name '.' -ErrorAction SilentlyContinue
    if (-not ($allowed.Collection | Where-Object { $_.name -eq 'HTTP_X_FORWARDED_PROTO' })) {
      Add-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/rewrite/allowedServerVariables' -Name '.' -Value @{ name = 'HTTP_X_FORWARDED_PROTO' }
    }
    $site = "$Root\iis\$ApiDomain"
    New-Item -ItemType Directory -Force -Path $site | Out-Null
    Copy-Item "$Root\app\infrastructure\windows\web.config" "$site\web.config" -Force
    (Get-Content "$site\web.config" -Raw).Replace('__API_PORT__', "$ApiPort") | Set-Content -Encoding UTF8 "$site\web.config"
    if (-not (Get-Website -Name "YIANEN-API" -ErrorAction SilentlyContinue)) {
      New-Website -Name 'YIANEN-API' -PhysicalPath $site -HostHeader $ApiDomain -Port 80 | Out-Null
    }
    Ok "site IIS créé (HTTP). Certificat HTTPS : lancer win-acme (wacs.exe) et choisir le site YIANEN-API."
  }
}

Write-Host "`nInstallation terminée." -ForegroundColor Green
Write-Host "Prochaine étape : donner l'URL HTTPS de l'API (https://$ApiDomain) à Claude pour brancher les sites Vercel."
