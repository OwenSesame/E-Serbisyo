# The input is a newly verified local backup created by backup.ps1.
param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference = 'Stop'
$homeDir = Join-Path $env:LOCALAPPDATA 'E-Serbisyo'
$config = Join-Path $homeDir 'archive.json'
if (!(Test-Path -LiteralPath $config)) { return }
$destination = (Get-Content $config -Raw | ConvertFrom-Json).destination
$key = Join-Path $homeDir 'recovery.key'
$name = Split-Path $Directory -Leaf
if ($name -notmatch '^\d{8}-\d{6}-\d{3}$' -or !(Test-Path "$Directory\verified.sha256")) { throw 'Unverified directory' }
if (!(Test-Path -LiteralPath $key) -or !(Test-Path -LiteralPath $destination)) { throw 'Backup key or destination unavailable' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = Join-Path $homeDir ("snapshot-" + [guid]::NewGuid().ToString('N') + ".zip")
$out = Join-Path $destination "$name.fortune"
try {
    [IO.Compression.ZipFile]::CreateFromDirectory($Directory,$zip,[IO.Compression.CompressionLevel]::Fastest,$false)
    & node.exe "$PSScriptRoot\archive.mjs" seal $zip $out $key
    if ($LASTEXITCODE) { throw 'Archive verification failed' }
} finally {
    if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
}
Write-Output "Verified encrypted copy $out"
