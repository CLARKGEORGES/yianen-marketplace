<#
  Sauvegarde de YIANEN : base MySQL (mysqldump cohérent, compressé) + fichiers déposés (images, pièces KYC, preuves).
  Effectifs des tables notés à côté de chaque sauvegarde (pour contrôler une restauration), purge au-delà de
  -RetentionDays, copie hors du serveur si -OffsiteDir est donné (partage réseau, stockage OVH monté…).
  Planifiée chaque nuit par install-backup-task.ps1 ; à lancer aussi à la main avant chaque mise à jour :
    Start-ScheduledTask 'YIANEN - sauvegarde'

    .\backup-yianen.ps1 -Root C:\YIANEN -MySqlHome 'C:\Program Files\MySQL\mysql-8.4.6-winx64' [-OffsiteDir \\stockage\yianen]
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $Root,
  [Parameter(Mandatory)] [string] $MySqlHome,
  [string] $Database = 'yianen',
  [int] $RetentionDays = 14,
  [string] $OffsiteDir = ''
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
$backups = Join-Path $Root 'backups'
Protect-Dir $backups
$log = Join-Path $backups 'sauvegardes.log'
function Write-Log([string] $m) { $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m"; Add-Content -Path $log -Value $line -Encoding UTF8; Write-Host $line }

$cnf = Join-Path $Root 'secrets\client-root.cnf'
if (-not (Test-Path $cnf)) { throw "$cnf absent : lancer install-mysql.ps1." }
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$sql = Join-Path $backups "$Database-$stamp.sql"
$zip = "$sql.zip"
try {
  # --single-transaction : image cohérente sans bloquer le site ; triggers et routines inclus.
  & (Join-Path $MySqlHome 'bin\mysqldump.exe') "--defaults-extra-file=$cnf" --protocol=TCP --single-transaction --routines --triggers --events `
    --set-gtid-purged=OFF --default-character-set=utf8mb4 --hex-blob --result-file="$sql" --databases $Database
  if ($LASTEXITCODE -ne 0) { throw "mysqldump en échec ($LASTEXITCODE)." }
  if ((Get-Content $sql -Tail 1) -notmatch 'Dump completed') { throw 'Sauvegarde incomplète (fin du fichier absente).' }
  $counts = & node (Join-Path $PSScriptRoot 'db-tool.mjs') counts --app (Join-Path $Root 'app\api') --cnf $cnf --db $Database
  if ($LASTEXITCODE -ne 0) { throw 'Lecture des effectifs en échec.' }
  Write-Utf8 "$zip.counts.json" ($counts -join '')
  Compress-Archive -Path $sql -DestinationPath $zip -CompressionLevel Optimal -Force
  Remove-Item $sql -Force
} catch {
  Write-Log "ÉCHEC : $($_.Exception.Message)"
  Remove-Item $sql, $zip, "$zip.counts.json" -ErrorAction SilentlyContinue
  throw
}

# Fichiers déposés : miroir quotidien (les clés sont uniques : jamais réécrites, seulement ajoutées ou supprimées)
$storage = Join-Path $Root 'data\storage'
if (Test-Path $storage) {
  robocopy $storage (Join-Path $backups 'storage') /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { Write-Log "ATTENTION : copie des fichiers déposés en échec (robocopy $LASTEXITCODE)." }
}

$limit = (Get-Date).AddDays(-$RetentionDays)
Get-ChildItem $backups -Filter "$Database-*.sql.zip*" | Where-Object LastWriteTime -lt $limit | Remove-Item -Force

if ($OffsiteDir) {
  try {
    New-Item -ItemType Directory -Force -Path $OffsiteDir | Out-Null
    Copy-Item $zip, "$zip.counts.json" $OffsiteDir -Force
    robocopy (Join-Path $backups 'storage') (Join-Path $OffsiteDir 'storage') /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
    Get-ChildItem $OffsiteDir -Filter "$Database-*.sql.zip*" | Where-Object LastWriteTime -lt $limit | Remove-Item -Force
  } catch { Write-Log "ATTENTION : copie hors serveur en échec : $($_.Exception.Message)" }
}
$size = [math]::Round((Get-Item $zip).Length / 1MB, 1)
Write-Log "OK $([IO.Path]::GetFileName($zip)) ($size Mo)"
