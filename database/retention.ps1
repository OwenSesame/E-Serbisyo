# Only manage complete Phase 3A copies. Preserve older/manual backups and encrypted archives.
function Remove-ExpiredLocalCopies([string]$Root, [string]$ArchiveRoot) {
    $rootPath = (Resolve-Path -LiteralPath $Root).Path
    if ((Get-Item -LiteralPath $rootPath).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected backup root' }
    $verified = Get-ChildItem -LiteralPath $rootPath -Directory | Where-Object {
        $_.Name -match '^\d{8}-\d{6}-\d{3}$' -and
        !($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -and
        (Test-Path -LiteralPath (Join-Path $_.FullName 'managed-v1.sha256')) -and
        (Test-Path -LiteralPath (Join-Path $_.FullName 'verified.sha256')) -and
        (Test-Path -LiteralPath (Join-Path $_.FullName 'db.sql'))
    } | Sort-Object Name -Descending
    foreach ($folder in ($verified | Select-Object -Skip 30)) {
        if ($folder.CreationTime -ge (Get-Date).AddDays(-30)) { continue }
        $archive = Join-Path $ArchiveRoot ($folder.Name + '.fortune')
        if (!(Test-Path -LiteralPath $archive -PathType Leaf)) { continue }
        $path = (Resolve-Path -LiteralPath $folder.FullName).Path
        if ($path -ne (Join-Path $rootPath $folder.Name)) { throw 'Unexpected backup path' }
        if ((Get-Content -LiteralPath "$path\managed-v1.sha256" -Raw).Trim() -ne (Get-FileHash -LiteralPath $archive).Hash) { continue }
        if (Get-ChildItem -LiteralPath $path -Recurse -Force -Attributes ReparsePoint) { continue }
        Remove-Item -LiteralPath $path -Recurse -Force
    }
}
