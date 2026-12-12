<#
  Certificats HTTPS Let's Encrypt pour les quatre sites IIS de YIANEN, avec win-acme (wacs.exe, https://www.win-acme.com),
  qui crée lui-même sa tâche planifiée de renouvellement.

  Prérequis : configure-iis.ps1 passé ; les noms pointent vers ce serveur (DNS) ; ports 80 et 443 ouverts ; win-acme décompressé.

    .\install-certificates.ps1 -Domain yianen.ci -Wacs C:\outils\win-acme\wacs.exe -Email technique@yianen.ci

  Les conditions d'utilisation de Let's Encrypt sont présentées par win-acme à la première exécution : l'exploitant
  les lit et les accepte lui-même (https://letsencrypt.org/repository/). -AcceptTos transmet cette acceptation pour une
  exécution sans console interactive : ne l'utiliser que si l'exploitant les a lues et acceptées.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $Domain,
  [Parameter(Mandatory)] [string] $Wacs,
  [Parameter(Mandatory)] [string] $Email,
  [string] $StorefrontHost = '',
  [string] $SellerHost = '',
  [string] $AdminHost = '',
  [string] $ApiHost = '',
  [switch] $NoApex,
  [switch] $AcceptTos
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
Assert-Admin
Import-Module WebAdministration
if (-not (Test-Path $Wacs)) { throw "wacs.exe introuvable : $Wacs" }
if (-not $StorefrontHost) { $StorefrontHost = "www.$Domain" }
if (-not $SellerHost) { $SellerHost = "vendeur.$Domain" }
if (-not $AdminHost) { $AdminHost = "admin.$Domain" }
if (-not $ApiHost) { $ApiHost = "api.$Domain" }
$targets = @(
  @{ Name = 'yianen-boutique'; Hosts = @($StorefrontHost) + $(if ($NoApex) { @() } else { @($Domain) }); Check = "https://$StorefrontHost/etat" },
  @{ Name = 'yianen-vendeur'; Hosts = @($SellerHost); Check = "https://$SellerHost/etat" },
  @{ Name = 'yianen-admin'; Hosts = @($AdminHost); Check = "https://$AdminHost/etat" },
  @{ Name = 'yianen-api'; Hosts = @($ApiHost); Check = "https://$ApiHost/health/ready" }
)

# Les noms doivent déjà résoudre vers ce serveur, sinon la validation échoue (et compte dans les limites de Let's Encrypt).
$mine = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' }).IPAddress
foreach ($h in ($targets | ForEach-Object { $_.Hosts })) {
  $ips = (Resolve-DnsName $h -Type A -ErrorAction SilentlyContinue | Where-Object Type -eq 'A').IPAddress
  if (-not $ips) { throw "$h ne résout vers aucune adresse : créer l'enregistrement DNS d'abord." }
  if (-not ($ips | Where-Object { $mine -contains $_ })) { throw "$h résout vers $($ips -join ', '), pas vers ce serveur ($($mine -join ', '))." }
}

foreach ($t in $targets) {
  $id = (Get-Website -Name $t.Name).Id
  if (-not $id) { throw "Site IIS $($t.Name) absent : lancer configure-iis.ps1." }
  Write-Host "Certificat pour $($t.Hosts -join ', ') (site IIS $id)…"
  # Autorité fixée à Let's Encrypt (win-acme récent propose sinon une autre autorité par défaut).
  $wacsArgs = @('--baseuri', 'https://acme-v02.api.letsencrypt.org/', '--source', 'iis', '--siteid', $id, '--host', ($t.Hosts -join ','), '--installation', 'iis', '--emailaddress', $Email)
  if ($AcceptTos) { $wacsArgs += '--accepttos' }
  & $Wacs @wacsArgs
  if ($LASTEXITCODE -ne 0) { throw "win-acme en échec pour $($t.Hosts -join ', ')." }
}

foreach ($t in $targets) {
  try { $r = Invoke-WebRequest -Uri $t.Check -UseBasicParsing -TimeoutSec 20; Write-Host "OK  $($t.Check) -> $($r.StatusCode)" } catch { Write-Warning "$($t.Check) : $($_.Exception.Message)" }
}
Write-Host 'Renouvellement : tâche planifiée « win-acme renew » créée par win-acme (vérifier sa présence dans le Planificateur de tâches).'
