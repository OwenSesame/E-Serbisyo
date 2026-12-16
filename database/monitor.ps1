$ErrorActionPreference = 'Stop'
$folder = Join-Path $env:LOCALAPPDATA 'E-Serbisyo'
$report = Join-Path $folder 'integrity-status.txt'
(Get-Date -Format o) | Set-Content $report -Encoding UTF8
try {
    & "$PSScriptRoot\check-integrity.ps1" | Out-File $report -Append -Encoding UTF8
    $latest = Get-ChildItem -LiteralPath "$folder\Backups" -Directory |
        Where-Object { $_.Name -match '^\d{8}-\d{6}-\d{3}$' -and (Test-Path "$($_.FullName)\verified.sha256") } |
        Sort-Object Name -Descending | Select-Object -First 1
    if (!$latest -or $latest.CreationTime -lt (Get-Date).AddHours(-26)) { throw 'Verified backup overdue' }
    $config = Join-Path $folder 'archive.json'
    if (Test-Path -LiteralPath $config) {
        $dir = (Get-Content -LiteralPath $config -Raw | ConvertFrom-Json).destination
        if (!(Test-Path -LiteralPath (Join-Path $dir ($latest.Name + '.fortune')))) { throw 'Second disk archive missing' }
    }
    'OK' | Add-Content $report -Encoding UTF8
} catch {
    ('ALERT ' + $_.Exception.Message) | Add-Content $report -Encoding UTF8
    throw
}
