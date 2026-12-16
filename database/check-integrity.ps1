param([int]$Port = 3306)
$ErrorActionPreference = 'Stop'
$query = Get-Content "$PSScriptRoot\integrity.sql" -Raw
$report = & 'C:\xampp\mysql\bin\mysql.exe' --no-defaults --host=127.0.0.1 "--port=$Port" --connect-timeout=5 -uroot --batch --skip-column-names barangay_system -e $query
if ($LASTEXITCODE -or $report.Count -ne 7) { throw 'Integrity query failed' }
$report
if ($report -match '\s[1-9][0-9]*$') { throw 'Data integrity alerts. Review the counts before making any repairs.' }
