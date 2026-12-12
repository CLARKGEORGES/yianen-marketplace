<#
  Fonctions communes aux scripts d'installation YIANEN (chargées par « . $PSScriptRoot\common.ps1 »).
  Compatibles Windows PowerShell 5.1 (Windows Server 2022).
#>

function Assert-Admin {
  $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Lancer ce script en administrateur.' }
}

# Groupe des administrateurs par son SID (le nom change selon la langue de Windows : Administrateurs / Administrators).
$script:AdminsGroup = (New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')).Translate([Security.Principal.NTAccount]).Value
$script:SystemAccount = (New-Object Security.Principal.SecurityIdentifier('S-1-5-18')).Translate([Security.Principal.NTAccount]).Value
$script:LocalServiceAccount = (New-Object Security.Principal.SecurityIdentifier('S-1-5-19')).Translate([Security.Principal.NTAccount]).Value
$script:IisUsers = (New-Object Security.Principal.SecurityIdentifier('S-1-5-32-568')).Translate([Security.Principal.NTAccount]).Value

# Secret aléatoire (alphabet sans caractères spéciaux XML, URL, PowerShell ou MySQL).
function New-Secret([int] $Length = 48) {
  $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'.ToCharArray()
  $bytes = New-Object byte[] ($Length)
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes)
  $rng.Dispose()
  -join ($bytes | ForEach-Object { $alphabet[$_ % $alphabet.Length] })
}

# Clé de 32 octets encodée en base64 (chiffrement AES-256-GCM des coordonnées de reversement).
function New-Base64Key {
  $bytes = New-Object byte[] 32
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes)
  $rng.Dispose()
  [Convert]::ToBase64String($bytes)
}

# Fichier texte UTF-8 SANS BOM (MySQL et Node lisent mal un BOM en tête).
function Write-Utf8([string] $Path, [string] $Content) {
  [IO.File]::WriteAllText($Path, $Content, (New-Object Text.UTF8Encoding($false)))
}

# Dossier lisible seulement par les administrateurs et SYSTEM (+ comptes supplémentaires en lecture).
function Protect-Dir([string] $Dir, [string[]] $Readers = @()) {
  New-Item -ItemType Directory -Force -Path $Dir | Out-Null
  $grants = @("${script:AdminsGroup}:(OI)(CI)F", "${script:SystemAccount}:(OI)(CI)F") + ($Readers | ForEach-Object { "${_}:(OI)(CI)RX" })
  & icacls $Dir /inheritance:r /grant:r @grants | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Droits impossibles à poser sur $Dir." }
}

function Get-StoredSecret([string] $Root, [string] $Name) {
  $p = Join-Path (Join-Path $Root 'secrets') "$Name.txt"
  if (Test-Path $p) { return (Get-Content -Raw -Encoding UTF8 $p).Trim() }
  return $null
}
# Renvoie le secret existant, ou en crée un. Jamais remplacé : changer JWT/OTP déconnecte tout le monde,
# changer PAYOUT_DATA_KEY rend illisibles les coordonnées de reversement déjà enregistrées.
function Get-OrCreateSecret([string] $Root, [string] $Name, [scriptblock] $Generator = { New-Secret 48 }) {
  $existing = Get-StoredSecret $Root $Name
  if ($existing) { return $existing }
  $value = & $Generator
  Write-Utf8 (Join-Path (Join-Path $Root 'secrets') "$Name.txt") $value
  return $value
}

function Wait-Http([string] $Url, [int] $Seconds = 60) {
  $deadline = (Get-Date).AddSeconds($Seconds)
  do {
    try { return Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5 } catch { Start-Sleep -Seconds 2 }
  } until ((Get-Date) -gt $deadline)
  return $null
}

function Test-PortFree([int] $Port) {
  -not (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

function Assert-LoopbackOnly([int] $Port) {
  $listen = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  if (-not $listen) { throw "Rien n'écoute sur le port $Port." }
  $outside = $listen.LocalAddress | Where-Object { $_ -notin @('127.0.0.1', '::1') }
  if ($outside) { throw "Le port $Port écoute sur $($outside -join ', ') : il doit rester limité à la boucle locale." }
}

# Fichier d'options MySQL temporaire (mot de passe jamais sur la ligne de commande), lisible par les seuls administrateurs.
function New-MySqlOptionFile([string] $Root, [string] $User, [string] $Password, [int] $Port) {
  $file = Join-Path (Join-Path $Root 'secrets') "client-$User.cnf"
  Write-Utf8 $file "[client]`r`nuser=$User`r`npassword=$Password`r`nhost=127.0.0.1`r`nport=$Port`r`n"
  return $file
}

# Service Windows piloté par WinSW : <Root>\services\<id>\<id>.exe + <id>.xml
function Install-WinSWService([string] $Root, [string] $WinSW, [string] $Id, [string] $Xml) {
  $dir = Join-Path $Root "services\$Id"
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $exe = Join-Path $dir "$Id.exe"
  $existing = Get-Service $Id -ErrorAction SilentlyContinue
  if ($existing -and $existing.Status -ne 'Stopped') { Stop-Service $Id -Force; (Get-Service $Id).WaitForStatus('Stopped', [TimeSpan]::FromSeconds(60)) }
  Copy-Item $WinSW $exe -Force
  Write-Utf8 (Join-Path $dir "$Id.xml") $Xml
  if (-not $existing) {
    & $exe install | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Installation du service $Id en échec." }
  } else {
    & $exe refresh | Out-Null
  }
  & sc.exe failure $Id reset= 86400 actions= restart/5000/restart/15000/restart/60000 | Out-Null
}

function Escape-Xml([string] $s) { [Security.SecurityElement]::Escape($s) }
