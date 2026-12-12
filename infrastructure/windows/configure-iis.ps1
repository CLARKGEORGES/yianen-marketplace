<#
  Crée les sites IIS de YIANEN, sans toucher aux sites existants du serveur (IRESTO, WebDev…) :
    yianen-boutique : www.<domaine> (+ <domaine>)     → 127.0.0.1:3000 ; /media → <Root>\data\storage\public
    yianen-vendeur  : vendeur.<domaine>               → 127.0.0.1:3001
    yianen-admin    : admin.<domaine>                 → 127.0.0.1:3002
    yianen-api      : api.<domaine>                   → 127.0.0.1:4000 (envois de fichiers jusqu'à 12 Mo)
  Liaisons HTTP (port 80) seulement : les liaisons HTTPS sont ajoutées par install-certificates.ps1.

  Prérequis : IIS avec URL Rewrite 2.1 et Application Request Routing 3 ; install-yianen.ps1 déjà passé.

    .\configure-iis.ps1 -Root C:\YIANEN -Domain yianen.ci

  Le script s'arrête sans rien modifier si un des noms est déjà lié à un autre site IIS.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $Root,
  [Parameter(Mandatory)] [string] $Domain,
  [string] $StorefrontHost = '',
  [string] $SellerHost = '',
  [string] $AdminHost = '',
  [string] $ApiHost = '',
  [switch] $NoApex,
  [int] $ApiPort = 4000,
  [int] $StorefrontPort = 3000,
  [int] $SellerPort = 3001,
  [int] $AdminPort = 3002
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
Assert-Admin
Import-Module WebAdministration
$appcmd = Join-Path $env:windir 'system32\inetsrv\appcmd.exe'
if (-not $StorefrontHost) { $StorefrontHost = "www.$Domain" }
if (-not $SellerHost) { $SellerHost = "vendeur.$Domain" }
if (-not $AdminHost) { $AdminHost = "admin.$Domain" }
if (-not $ApiHost) { $ApiHost = "api.$Domain" }

$modules = (& $appcmd list modules) -join "`n"
if ($modules -notmatch 'RewriteModule') { throw "Module URL Rewrite absent : l'installer (IIS URL Rewrite 2.1)." }
if ($modules -notmatch 'ApplicationRequestRouting') { throw "Module Application Request Routing absent : l'installer (ARR 3)." }
$public = Join-Path $Root 'data\storage\public'
if (-not (Test-Path $public)) { throw "$public absent : lancer d'abord install-yianen.ps1." }

$sites = @(
  @{ Name = 'yianen-boutique'; Hosts = @($StorefrontHost) + $(if ($NoApex) { @() } else { @($Domain) }); Port = $StorefrontPort; MaxBytes = 2097152 },
  @{ Name = 'yianen-vendeur'; Hosts = @($SellerHost); Port = $SellerPort; MaxBytes = 2097152 },
  @{ Name = 'yianen-admin'; Hosts = @($AdminHost); Port = $AdminPort; MaxBytes = 2097152 },
  @{ Name = 'yianen-api'; Hosts = @($ApiHost); Port = $ApiPort; MaxBytes = 12582912 }
)

# Conflits de noms avec les sites existants
foreach ($existing in Get-Website) {
  if ($sites.Name -contains $existing.Name) { continue }
  foreach ($b in $existing.Bindings.Collection) {
    $h = ($b.bindingInformation -split ':')[-1]
    foreach ($s in $sites) { if ($s.Hosts -contains $h) { throw "Le nom $h est déjà lié au site IIS « $($existing.Name) » : à retirer à la main avant de continuer." } }
  }
}

# Proxy ARR au niveau du serveur : activé s'il ne l'est pas. Les autres réglages globaux ne sont PAS modifiés
# (d'autres applications du serveur peuvent en dépendre).
$proxy = (& $appcmd list config -section:system.webServer/proxy) -join "`n"
if ($proxy -notmatch 'enabled="true"') { & $appcmd set config -section:system.webServer/proxy /enabled:"True" /commit:apphost | Out-Null }
$allowed = (& $appcmd list config -section:system.webServer/rewrite/allowedServerVariables) -join "`n"
if ($allowed -notmatch 'HTTP_X_FORWARDED_PROTO') {
  & $appcmd set config -section:system.webServer/rewrite/allowedServerVariables /+"[name='HTTP_X_FORWARDED_PROTO']" /commit:apphost | Out-Null
}

$template = Get-Content -Raw (Join-Path $PSScriptRoot 'iis\proxy.web.config')
foreach ($s in $sites) {
  $dir = Join-Path $Root "iis\$($s.Name)"
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  Write-Utf8 (Join-Path $dir 'web.config') ($template.Replace('__PORT__', "$($s.Port)").Replace('__MAX_BYTES__', "$($s.MaxBytes)"))
  & icacls $dir /grant "${IisUsers}:(OI)(CI)RX" | Out-Null
  if (-not (Test-Path "IIS:\AppPools\$($s.Name)")) { New-WebAppPool -Name $s.Name | Out-Null }
  Set-ItemProperty "IIS:\AppPools\$($s.Name)" -Name managedRuntimeVersion -Value ''
  if (-not (Get-Website -Name $s.Name)) {
    New-Website -Name $s.Name -PhysicalPath $dir -ApplicationPool $s.Name -HostHeader $s.Hosts[0] -Port 80 | Out-Null
  }
  foreach ($h in $s.Hosts) {
    if (-not (Get-WebBinding -Name $s.Name -Protocol http -HostHeader $h)) { New-WebBinding -Name $s.Name -Protocol http -Port 80 -HostHeader $h }
  }
}

# /media de la boutique : fichiers publics déposés par les vendeurs (lecture seule pour IIS)
Copy-Item (Join-Path $PSScriptRoot 'iis\media.web.config') (Join-Path $public 'web.config') -Force
if (-not (Get-WebVirtualDirectory -Site 'yianen-boutique' -Name 'media')) {
  New-WebVirtualDirectory -Site 'yianen-boutique' -Name 'media' -PhysicalPath $public | Out-Null
}
foreach ($s in $sites) { Start-Website $s.Name }

# Contrôles locaux (nom d'hôte forcé : fonctionne avant le DNS) — redirection vers HTTPS attendue tant qu'il n'y a pas de certificat
function Test-Local([string] $HostName, [string] $Path, [int[]] $Expected) {
  $status = [int](curl.exe -s -o NUL -w '%{http_code}' -H "Host: $HostName" "http://127.0.0.1$Path")
  Write-Host ("{0} http://{1}{2} -> {3}" -f $(if ($Expected -contains $status) { 'OK ' } else { 'KO ' }), $HostName, $Path, $status)
}
foreach ($s in $sites) { Test-Local $s.Hosts[0] '/' @(301) }
Write-Host "Sites IIS prêts en HTTP. Étapes suivantes : DNS de $($sites.Hosts -join ', ') vers ce serveur, puis install-certificates.ps1."
