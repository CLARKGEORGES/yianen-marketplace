<#
  Planifie la sauvegarde nocturne de YIANEN (tâche « YIANEN - sauvegarde », 02:30, compte SYSTEM).

    .\install-backup-task.ps1 -Root C:\YIANEN -MySqlHome 'C:\Program Files\MySQL\mysql-8.4.6-winx64' [-OffsiteDir \\stockage\yianen]
    Start-ScheduledTask 'YIANEN - sauvegarde'      (première sauvegarde tout de suite, puis lire <Root>\backups\sauvegardes.log)
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $Root,
  [Parameter(Mandatory)] [string] $MySqlHome,
  [string] $OffsiteDir = '',
  [string] $At = '02:30'
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
Assert-Admin
$script = Join-Path $Root 'deploy\backup-yianen.ps1'
if (-not (Test-Path $script)) { throw "$script absent : lancer d'abord install-yianen.ps1 (il copie les scripts dans $Root\deploy)." }
$arg = "-NoProfile -ExecutionPolicy Bypass -File `"$script`" -Root `"$Root`" -MySqlHome `"$MySqlHome`""
if ($OffsiteDir) { $arg += " -OffsiteDir `"$OffsiteDir`"" }
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arg
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2)
Register-ScheduledTask -TaskName 'YIANEN - sauvegarde' -Action $action -Trigger $trigger -Settings $settings -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
Write-Host "Tâche « YIANEN - sauvegarde » planifiée chaque jour à $At. Lancer une première sauvegarde : Start-ScheduledTask 'YIANEN - sauvegarde'"
