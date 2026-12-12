<#
  Retour à la version précédente de YIANEN (gardée par install-yianen.ps1 dans <Root>\app.previous).

    .\rollback-yianen.ps1 -Root C:\YIANEN

  Les fichiers de l'application sont échangés ; la configuration, les secrets, les fichiers déposés et la base
  ne sont pas touchés. Une migration de base déjà appliquée n'est PAS défaite : si la mise à jour en contenait
  une qui pose problème, restaurer la sauvegarde faite juste avant la mise à jour (restore-check.ps1 -Apply).
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $Root,
  [int] $ApiPort = 4000,
  [int] $StorefrontPort = 3000
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
Assert-Admin
$app = Join-Path $Root 'app'
$prev = "$app.previous"
if (-not (Test-Path (Join-Path $prev 'api\dist\main.js'))) { throw "Aucune version précédente dans $prev." }
$order = @('yianen-storefront', 'yianen-seller', 'yianen-admin', 'yianen-worker', 'yianen-api')
foreach ($s in $order) { $svc = Get-Service $s -ErrorAction SilentlyContinue; if ($svc -and $svc.Status -ne 'Stopped') { Stop-Service $s -Force; $svc.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(60)) } }
$swap = "$app.swap"
if (Test-Path $swap) { Remove-Item $swap -Recurse -Force }
Rename-Item $app $swap
Rename-Item $prev $app
Rename-Item $swap $prev
[array]::Reverse($order)
foreach ($s in $order) { Start-Service $s }
$r = Wait-Http "http://127.0.0.1:$ApiPort/health/ready" 90
if (-not $r) { throw "L'API ne répond pas après le retour arrière : voir $Root\logs\yianen-api." }
if (-not (Wait-Http "http://127.0.0.1:$StorefrontPort/etat" 90)) { throw "La boutique ne répond pas après le retour arrière : voir $Root\logs\yianen-storefront." }
Write-Host "Version précédente remise en service : $((Get-Content (Join-Path $app 'VERSION'))[1]). (La version retirée est dans $prev.)"
