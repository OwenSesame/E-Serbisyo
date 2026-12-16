# Windows XAMPP local installation. Run under the database operator's profile.
$ErrorActionPreference = 'Stop'
$b = 'C:\xampp\mysql\bin'
$root = Join-Path $env:LOCALAPPDATA 'E-Serbisyo\Backups'
$d = Join-Path $root (Get-Date -Format 'yyyyMMdd-HHmmss-fff')
New-Item -ItemType Directory -Path $d | Out-Null
$flags = @('--single-transaction','--quick','--hex-blob','--routines','--events','--triggers','--skip-comments')
$c = @('--no-defaults','--host=127.0.0.1','--port=43332','-uroot')
& "$b\mysqldump.exe" --no-defaults --host=127.0.0.1 --port=3306 -uroot @flags "--result-file=$d\db.sql" barangay_system
if ($LASTEXITCODE) { throw 'Production export failed' }
Copy-Item "$PSScriptRoot\..\server\uploads" $d -Recurse
Copy-Item "$b\my.ini" $d
$work = Join-Path $d 'restore-test'
& "$b\mysql_install_db.exe" "--datadir=$work"
if ($LASTEXITCODE) { throw 'Cannot initialize restore instance' }
$instance = Start-Process "$b\mysqld.exe" -ArgumentList @('--no-defaults','--basedir=C:/xampp/mysql',"--datadir=`"$work`"",'--port=43332','--bind-address=127.0.0.1','--innodb-flush-method=normal','--event-scheduler=OFF','--console') -WindowStyle Hidden -RedirectStandardError "$d\instance.log" -PassThru
$owned = $false
try {
    for ($i=0; $i -lt 30; $i++) {
        Start-Sleep -Seconds 1
        if ($instance.HasExited) { throw 'Restore instance failed to start' }
        $path = & "$b\mysql.exe" @c -N -r -e 'SELECT @@datadir' 2>$null
        if (!$LASTEXITCODE) { break }
    }
    if (!$path -or $path.TrimEnd('\') -ne $work) { throw 'Unexpected restore instance' }
    $owned = $true
    & "$b\mysql.exe" @c -e 'CREATE DATABASE barangay_system'
    if ($LASTEXITCODE) { throw 'Create failed' }
    $load = Start-Process "$b\mysql.exe" -ArgumentList ($c+'--binary-mode'+'barangay_system') -RedirectStandardInput "$d\db.sql" -RedirectStandardError "$d\restore.log" -WindowStyle Hidden -Wait -PassThru
    if ($load.ExitCode) { throw 'Restore failed' }
    & "$b\mysqlcheck.exe" @c barangay_system
    if ($LASTEXITCODE) { throw 'Table check failed' }
    & "$b\mysqldump.exe" @c @flags "--result-file=$work\round.sql" barangay_system
    if ($LASTEXITCODE) { throw 'Re-export failed' }
    $hash = (Get-FileHash "$d\db.sql").Hash
    if ($hash -ne (Get-FileHash "$work\round.sql").Hash) { throw 'Restore mismatch' }
} finally {
    if ($owned) { & "$b\mysqladmin.exe" @c shutdown }
    if (!$instance.WaitForExit(45000)) { $instance.Kill(); throw 'Restore shutdown failed' }
}
if ((Resolve-Path -LiteralPath $work).Path -eq "$d\restore-test" -and !(Get-Item -LiteralPath $work).LinkType) {
    Remove-Item -LiteralPath $work -Recurse -Force
}
$hash | Set-Content "$d\verified.sha256" -Encoding ASCII
Write-Output "Verified $d"
