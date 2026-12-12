<#
  Contrôle de restauration : charge une sauvegarde dans une base de CONTRÔLE (yianen_restore_check), compare les effectifs
  de chaque table avec ceux notés au moment de la sauvegarde, puis supprime la base de contrôle. La production n'est pas touchée.

    .\restore-check.ps1 -Root C:\YIANEN -MySqlHome 'C:\Program Files\MySQL\mysql-8.4.6-winx64' -Backup C:\YIANEN\backups\yianen-AAAAMMJJ-HHMMSS.sql.zip

  -Apply : restaure RÉELLEMENT la sauvegarde dans la base de production (après le contrôle), services YIANEN arrêtés
  pendant l'opération. À réserver à une reprise après incident ; demande une confirmation tapée au clavier.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $Root,
  [Parameter(Mandatory)] [string] $MySqlHome,
  [Parameter(Mandatory)] [string] $Backup,
  [string] $Database = 'yianen',
  [switch] $Apply
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
Assert-Admin
$cnf = Join-Path $Root 'secrets\client-root.cnf'
$mysql = Join-Path $MySqlHome 'bin\mysql.exe'
$expectedFile = "$Backup.counts.json"
foreach ($p in @($cnf, $mysql, $Backup, $expectedFile)) { if (-not (Test-Path $p)) { throw "$p introuvable." } }
$check = 'yianen_restore_check'
$work = Join-Path $Root "backups\restore-$(Get-Date -Format 'yyyyMMddHHmmss')"
New-Item -ItemType Directory -Force -Path $work | Out-Null

function Import-Dump([string] $Target) {
  $sqlFile = Get-ChildItem $work -Filter '*.sql' | Select-Object -First 1
  # La sauvegarde vise la base « yianen » (USE `yianen`) : on la redirige vers la base cible.
  $redirected = Join-Path $work 'target.sql'
  $reader = New-Object IO.StreamReader($sqlFile.FullName, (New-Object Text.UTF8Encoding($false)))
  $writer = New-Object IO.StreamWriter($redirected, $false, (New-Object Text.UTF8Encoding($false)))
  try {
    while ($null -ne ($line = $reader.ReadLine())) {
      if ($line -match '^(CREATE DATABASE|USE) ') { $line = $line -replace "``$Database``", "``$Target``" }
      $writer.WriteLine($line)
    }
  } finally { $reader.Close(); $writer.Close() }
  "CREATE DATABASE IF NOT EXISTS ``$Target`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;" | & $mysql "--defaults-extra-file=$cnf" --protocol=TCP
  cmd.exe /c "`"$mysql`" --defaults-extra-file=`"$cnf`" --protocol=TCP --default-character-set=utf8mb4 $Target < `"$redirected`""
  if ($LASTEXITCODE -ne 0) { throw "Chargement dans $Target en échec." }
}

try {
  Expand-Archive -Path $Backup -DestinationPath $work -Force
  "DROP DATABASE IF EXISTS ``$check``;" | & $mysql "--defaults-extra-file=$cnf" --protocol=TCP
  Import-Dump $check
  $actual = (& node (Join-Path $PSScriptRoot 'db-tool.mjs') counts --app (Join-Path $Root 'app\api') --cnf $cnf --db $check) -join '' | ConvertFrom-Json
  $expected = Get-Content -Raw $expectedFile | ConvertFrom-Json
  $diff = @()
  foreach ($p in $expected.PSObject.Properties) {
    $a = $actual.($p.Name)
    if ($a -ne $p.Value) { $diff += "$($p.Name) : attendu $($p.Value), trouvé $a" }
  }
  if ($diff.Count) { throw "Restauration NON conforme :`n$($diff -join "`n")" }
  Write-Host "Restauration conforme : $(@($expected.PSObject.Properties).Count) tables, effectifs identiques à la sauvegarde."

  if ($Apply) {
    $answer = Read-Host "Remplacer la base de production « $Database » par cette sauvegarde ? Taper RESTAURER pour confirmer"
    if ($answer -ne 'RESTAURER') { Write-Host 'Abandon : production inchangée.'; return }
    $order = @('yianen-storefront', 'yianen-seller', 'yianen-admin', 'yianen-worker', 'yianen-api')
    foreach ($s in $order) { if ((Get-Service $s -ErrorAction SilentlyContinue).Status -eq 'Running') { Stop-Service $s -Force } }
    "DROP DATABASE IF EXISTS ``$Database``;" | & $mysql "--defaults-extra-file=$cnf" --protocol=TCP
    Import-Dump $Database
    [array]::Reverse($order)
    foreach ($s in $order) { Start-Service $s }
    Write-Host "Base de production restaurée. Relancer install-yianen.ps1 avec la publication en place pour reposer les droits du compte applicatif."
  }
} finally {
  "DROP DATABASE IF EXISTS ``$check``;" | & $mysql "--defaults-extra-file=$cnf" --protocol=TCP
  Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
}
