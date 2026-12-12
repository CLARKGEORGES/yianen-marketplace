<#
  Installe MySQL 8.4 pour YIANEN, à part de tout autre moteur déjà présent sur le serveur (IRESTO/HFSQL, WAMP…).

  Prérequis : l'archive « Windows (x86, 64-bit), ZIP Archive » de MySQL Community Server 8.4 LTS
  (https://dev.mysql.com/downloads/mysql/ , version 8.4.x) décompressée, par exemple dans C:\Program Files\MySQL\mysql-8.4.6-winx64.
  Si MySQL est installé ailleurs par le programme d'installation officiel, indiquer son dossier de la même façon :
  le script crée alors une instance séparée, avec ses propres données et son propre service.

  Exemple (PowerShell administrateur, depuis le dossier deploy\ de la publication) :
    .\install-mysql.ps1 -Root C:\YIANEN -MySqlHome 'C:\Program Files\MySQL\mysql-8.4.6-winx64'

  Ce que fait le script (relançable sans risque : rien n'est recréé ni réinitialisé s'il existe déjà) :
    1. données dans <Root>\mysql-data, configuration <Root>\mysql\my.ini : écoute 127.0.0.1 seulement, utf8mb4, UTC ;
    2. service Windows « yianen-mysql » (démarrage automatique) ;
    3. mots de passe générés sur le serveur, jamais affichés : root, yianen_migrator (structure), yianen_app (application,
       sans UPDATE/DELETE sur les tables comptables — droits posés par install-yianen.ps1) ;
    4. base « yianen » en utf8mb4.
  Le port 3306 est-il déjà pris (WAMP, autre MySQL) ? Le script s'arrête : relancer avec -Port 3307.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $Root,
  [Parameter(Mandatory)] [string] $MySqlHome,
  [int] $Port = 3306,
  [string] $Service = 'yianen-mysql',
  [string] $Database = 'yianen',
  [int] $BufferPoolMB = 1024
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
Assert-Admin

$mysqld = Join-Path $MySqlHome 'bin\mysqld.exe'
$mysql = Join-Path $MySqlHome 'bin\mysql.exe'
foreach ($p in @($mysqld, $mysql)) { if (-not (Test-Path $p)) { throw "$p introuvable (-MySqlHome)." } }
$version = (& $mysqld --version) -join ' '
if ($version -notmatch 'Ver 8\.4\.') { throw "MySQL 8.4 attendu, trouvé : $version" }

New-Item -ItemType Directory -Force -Path $Root | Out-Null
Protect-Dir (Join-Path $Root 'secrets')
$conf = Join-Path $Root 'mysql'
$data = Join-Path $Root 'mysql-data'
New-Item -ItemType Directory -Force -Path $conf | Out-Null
$ini = Join-Path $conf 'my.ini'
$svc = Get-Service $Service -ErrorAction SilentlyContinue

if (-not $svc -and -not (Test-PortFree $Port)) { throw "Le port $Port est déjà utilisé (autre MySQL, WAMP ?) : relancer avec -Port 3307." }

# 1. Configuration (chemins avec des / : MySQL les accepte et évite les problèmes d'échappement)
$fwd = { param($p) $p -replace '\\', '/' }
Write-Utf8 $ini @"
[mysqld]
basedir=$(& $fwd $MySqlHome)
datadir=$(& $fwd $data)
port=$Port
bind-address=127.0.0.1
mysqlx=OFF
character-set-server=utf8mb4
collation-server=utf8mb4_unicode_ci
default-time-zone=+00:00
sql-mode=STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION
innodb_buffer_pool_size=${BufferPoolMB}M
max_connections=200
log_bin_trust_function_creators=1
log-error=$(& $fwd (Join-Path $conf 'mysql-error.log'))
local_infile=0

[client]
port=$Port
default-character-set=utf8mb4
"@

# 2. Initialisation des données (une seule fois)
$fresh = -not (Test-Path (Join-Path $data 'mysql'))
if ($fresh) {
  if (Test-Path $data) { if (Get-ChildItem $data -Force) { throw "$data existe et n'est pas vide : à vérifier à la main." } }
  # --initialize-insecure : root sans mot de passe le temps de l'étape 3 ; le serveur n'écoute que sur 127.0.0.1.
  & $mysqld "--defaults-file=$ini" --initialize-insecure --console 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Initialisation MySQL en échec : voir $conf\mysql-error.log" }
}
Protect-Dir $data
if (-not $svc) {
  & $mysqld --install $Service "--defaults-file=$ini" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Création du service $Service en échec." }
  Set-Service $Service -StartupType Automatic
}
Start-Service $Service
Start-Sleep -Seconds 3
Assert-LoopbackOnly $Port

# 3. Comptes (mots de passe générés une fois, jamais affichés)
$rootPass = Get-OrCreateSecret $Root 'mysql-root'
$migPass = Get-OrCreateSecret $Root 'mysql-yianen-migrator'
$appPass = Get-OrCreateSecret $Root 'mysql-yianen-app'
$rootCnf = Join-Path (Join-Path $Root 'secrets') 'client-root.cnf'
if ($fresh) {
  $tmp = New-MySqlOptionFile $Root 'root' '' $Port
  try {
    "ALTER USER 'root'@'localhost' IDENTIFIED BY '$rootPass';" | & $mysql "--defaults-extra-file=$tmp" --protocol=TCP
    if ($LASTEXITCODE -ne 0) { throw 'Mot de passe root non posé.' }
  } finally { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
}
New-MySqlOptionFile $Root 'root' $rootPass $Port | Out-Null   # gardé dans secrets\ pour les sauvegardes (administrateurs et SYSTEM seulement)

$sql = @"
CREATE DATABASE IF NOT EXISTS ``$Database`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'yianen_migrator'@'127.0.0.1' IDENTIFIED BY '$migPass';
ALTER USER 'yianen_migrator'@'127.0.0.1' IDENTIFIED BY '$migPass';
GRANT ALL PRIVILEGES ON ``$Database``.* TO 'yianen_migrator'@'127.0.0.1' WITH GRANT OPTION;
CREATE USER IF NOT EXISTS 'yianen_app'@'127.0.0.1' IDENTIFIED BY '$appPass';
ALTER USER 'yianen_app'@'127.0.0.1' IDENTIFIED BY '$appPass';
FLUSH PRIVILEGES;
"@
$sql | & $mysql "--defaults-extra-file=$rootCnf" --protocol=TCP
if ($LASTEXITCODE -ne 0) { throw 'Création de la base ou des comptes en échec.' }
$sql = $null

# Contrôle : le compte applicatif se connecte, la base est en utf8mb4
$appCnf = New-MySqlOptionFile $Root 'yianen_app' $appPass $Port
try {
  $charset = ("SELECT DEFAULT_CHARACTER_SET_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='$Database';" | & $mysql "--defaults-extra-file=$appCnf" --protocol=TCP -N) -join ''
} finally { Remove-Item $appCnf -Force -ErrorAction SilentlyContinue }
if ($charset -ne 'utf8mb4') { throw "Contrôle en échec (jeu de caractères lu : '$charset')." }
Write-Host "MySQL prêt : service $Service, 127.0.0.1:$Port, base $Database. Mots de passe dans $Root\secrets (jamais affichés)."
