#Requires -RunAsAdministrator
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Account,
    [switch]$InstallXamppBoot
)
$ErrorActionPreference = 'Stop'
$server = Join-Path $PSScriptRoot 'server'
$node = (Get-Command node.exe -CommandType Application).Source
$site = 'Fortune-Website'
$database = 'Fortune-MariaDBBoot'
foreach ($path in @('server\.env','server\boot.mjs','server\server.js','server\node_modules\mysql2\package.json','client-vue\dist\index.html')) {
    if (!(Test-Path -LiteralPath (Join-Path $PSScriptRoot $path))) { throw "Missing $path. Complete setup and build first." }
}
if (Get-ScheduledTask -TaskName $site -ErrorAction SilentlyContinue) {
    throw "Task $site already exists. Check its path before replacing it."
}
$principal = New-ScheduledTaskPrincipal -UserId $Account -LogonType S4U -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1)
$trigger = New-ScheduledTaskTrigger -AtStartup
function Register-FortuneBootTask($Name, $Action) {
    Register-ScheduledTask -TaskName $Name -Action $Action -Settings $settings -Trigger $trigger -Principal $principal | Out-Null
    Start-ScheduledTask -TaskName $Name
}
if ($InstallXamppBoot) {
    $mysql = 'C:\xampp\mysql\bin'
    if ((Get-ScheduledTask -TaskName $database -ErrorAction SilentlyContinue) -or
        (Get-CimInstance Win32_Service | Where-Object { $_.PathName -match 'mysqld\.exe|mariadbd\.exe' }) -or
        (Get-Process mysqld,mariadbd -ErrorAction SilentlyContinue)) {
        throw 'A database launcher or instance already exists. Avoid duplicate startup.'
    }
    foreach ($name in 'mysqld.exe','my.ini') {
        if (!(Test-Path -LiteralPath (Join-Path $mysql $name))) { throw "Missing XAMPP file $name" }
    }
    $dbAction = New-ScheduledTaskAction -Execute "$mysql\mysqld.exe" -WorkingDirectory $mysql -Argument '--defaults-file=C:\xampp\mysql\bin\my.ini --standalone --bind-address=127.0.0.1 --port=3306'
    Register-FortuneBootTask $database $dbAction
}
$action = New-ScheduledTaskAction -Execute $node -WorkingDirectory $server -Argument 'boot.mjs'
Register-FortuneBootTask $site $action
& "$PSScriptRoot\grant-website-control.ps1"
