<#
.SYNOPSIS
  Mise à jour du backend YIANEN sur Windows Server : récupère le code, reconstruit, applique les migrations, redémarre.
  Les secrets et la configuration (C:\YIANEN\config) ne sont pas modifiés.
#>
[CmdletBinding()]
param([string]$Root = 'C:\YIANEN', [string]$Branch = 'main')
$ErrorActionPreference = 'Stop'
function Fail($m) { Write-Host "ERREUR  $m" -ForegroundColor Red; exit 1 }

$s = Get-Content "$Root\config\secrets.json" -Raw | ConvertFrom-Json
Push-Location "$Root\app"
git fetch origin $Branch; git checkout $Branch; git pull --ff-only origin $Branch
if ($LASTEXITCODE -ne 0) { Pop-Location; Fail 'git pull' }
$env:COREPACK_ENABLE_DOWNLOAD_PROMPT = '0'
pnpm install --frozen-lockfile; if ($LASTEXITCODE -ne 0) { Pop-Location; Fail 'pnpm install' }
pnpm turbo run build --filter=@yianen/api... --filter=@yianen/worker...; if ($LASTEXITCODE -ne 0) { Pop-Location; Fail 'build' }
Pop-Location

# Migrations avant de redémarrer (l'ancienne version continue de servir pendant la construction)
$env:MIGRATION_DATABASE_URL = "mysql://yianen_migrator:$($s.migratorPassword)@127.0.0.1:3306/yianen"
$env:DATABASE_URL = $env:MIGRATION_DATABASE_URL
$env:APP_DB_USER = 'yianen_app'; $env:APP_DB_HOST = '127.0.0.1'
Push-Location "$Root\app\database"
pnpm exec prisma migrate deploy; if ($LASTEXITCODE -ne 0) { Pop-Location; Fail 'migrate deploy' }
node scripts/apply-sql.mjs; if ($LASTEXITCODE -ne 0) { Pop-Location; Fail 'apply-sql' }
pnpm exec tsx seeds/seed.ts; if ($LASTEXITCODE -ne 0) { Pop-Location; Fail 'seed' }
Pop-Location
Remove-Item Env:MIGRATION_DATABASE_URL, Env:DATABASE_URL -ErrorAction SilentlyContinue

foreach ($svc in 'yianen-api', 'yianen-worker') { Restart-Service $svc }
Start-Sleep -Seconds 8
try { Invoke-RestMethod 'http://127.0.0.1:4000/health/ready' -TimeoutSec 15 | Out-Null; Write-Host 'Mise à jour terminée : API prête.' -ForegroundColor Green }
catch { Write-Host "API pas encore prête : voir $Root\logs" -ForegroundColor Yellow }
