param([Parameter(Mandatory)][ValidateSet('start','stop')][string]$Action)
$ErrorActionPreference = 'Stop'
function Test-WebsitePort {
    $socket = New-Object System.Net.Sockets.TcpClient
    try { $socket.Connect('127.0.0.1',5000); return $true }
    catch { return $false }
    finally { $socket.Dispose() }
}
try {
    $scheduler = New-Object -ComObject Schedule.Service
    $scheduler.Connect()
    $task = $scheduler.GetFolder('\').GetTask('Fortune-Website')
    if ($Action -eq 'stop') {
        if ($task.State -in 2,4) { $task.Stop(0) }
        for ($i=0; $i -lt 20; $i++) {
            Start-Sleep -Milliseconds 500
            if ($task.State -notin 2,4 -and !(Test-WebsitePort)) {
                Write-Host 'Website stopped. Database, backups and Cloudflare are unchanged.'
                exit 0
            }
        }
        throw 'Could not confirm shutdown. Check for a separate manual server.'
    }
    if (!$task.Enabled) { throw 'Automatic startup is disabled. Contact the server administrator.' }
    if ($task.State -notin 2,4) {
        if (Test-WebsitePort) { throw 'Another program is using port 5000. Contact the server administrator.' }
        $null = $task.Run($null)
    }
    $deadline = (Get-Date).AddSeconds(145)
    do {
        Start-Sleep -Seconds 1
        if ($task.State -eq 4 -and (Test-WebsitePort)) {
            try {
                $docs = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:5000/api/requests/documents' -TimeoutSec 5
                if ($docs.StatusCode -eq 200 -and $docs.Content.TrimStart().StartsWith('[')) {
                    Write-Host 'Website running locally. Open https://fortune-eserbisyo.ragetech.dev'
                    exit 0
                }
            } catch { continue }
        }
    } while ((Get-Date) -lt $deadline)
    throw 'Website readiness timed out. Check the database and website-startup.log.'
} catch {
    Write-Host "Website control failed. $($_.Exception.Message)"
    Write-Host 'Ask the administrator to check the Fortune-Website installation and operator permissions.'
    exit 1
}
