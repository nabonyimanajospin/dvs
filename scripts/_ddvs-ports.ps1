# Shared by the DDVS start and stop scripts. Keep this file ASCII only (Windows PowerShell 5.1).
#
# The idea: DDVS never stops a program it did not start. If port 8000 or 3000 is used by something else (another
# project on the same PC), DDVS simply uses the next free port and says so.

$script:DdvsRoot = Split-Path -Parent $PSScriptRoot
$script:DdvsPortsFile = Join-Path $script:DdvsRoot ".ddvs-dev-ports.json"

function Test-PortListening([int]$Port) {
    return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

# Must be DDVS JSON - not another app that merely listens on the port.
function Test-DdvsBackend([int]$Port) {
    try {
        $res = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2 -ErrorAction Stop
        return $res.status -eq "ok" -and ("$($res.app)" -match "DVS|DDVS")
    } catch {
        return $false
    }
}

function Test-DdvsFrontend([int]$Port) {
    try {
        $response = Invoke-WebRequest -Uri "http://127.0.0.1:$Port" -TimeoutSec 2 -UseBasicParsing -ErrorAction Stop
        return $response.StatusCode -ge 200 -and $response.StatusCode -lt 500 -and $response.Content -match "DDVS|Digital Document Verification"
    } catch {
        return $false
    }
}

# The preferred port when it is free or already ours; otherwise the first free one in the next 90.
function Resolve-DdvsPort([int]$Preferred, [scriptblock]$IsDdvs) {
    if (-not (Test-PortListening $Preferred)) { return $Preferred }
    if (& $IsDdvs $Preferred) { return $Preferred }
    for ($port = $Preferred + 10; $port -lt $Preferred + 100; $port++) {
        if (-not (Test-PortListening $port)) { return $port }
        if (& $IsDdvs $port) { return $port }
    }
    throw "No free port was found near $Preferred. Close some programs and try again."
}

function Save-DdvsPorts([int]$Backend, [int]$Frontend) {
    @{ backend = $Backend; frontend = $Frontend } | ConvertTo-Json | Set-Content -Path $script:DdvsPortsFile -Encoding ASCII
}

function Get-DdvsPorts {
    $ports = @{ backend = 8000; frontend = 3000 }
    if (Test-Path $script:DdvsPortsFile) {
        try {
            $saved = Get-Content $script:DdvsPortsFile -Raw | ConvertFrom-Json
            if ($saved.backend) { $ports.backend = [int]$saved.backend }
            if ($saved.frontend) { $ports.frontend = [int]$saved.frontend }
        } catch { }
    }
    return $ports
}

# Only processes that belong to THIS project: the backend's own Python and the frontend's own Next.js.
function Get-DdvsProcesses {
    $backendMarker = (Join-Path $script:DdvsRoot "dvs-backend") + "\*"
    $frontendMarker = "*" + (Join-Path $script:DdvsRoot "dvs-frontend") + "\node_modules\next\*"
    $found = @()
    $found += Get-CimInstance Win32_Process -Filter "Name = 'python.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -like "*uvicorn*" -and $_.CommandLine -like ("*" + $backendMarker) }
    $found += Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -like $frontendMarker }
    return $found
}

function Stop-DdvsProcesses {
    $any = $false
    foreach ($proc in (Get-DdvsProcesses)) {
        $any = $true
        $what = if ($proc.Name -eq "python.exe") { "DDVS backend" } else { "DDVS frontend" }
        Write-Host "Stopping $what (PID $($proc.ProcessId))..." -ForegroundColor Yellow
        cmd /c "taskkill /F /T /PID $($proc.ProcessId) >nul 2>&1"
    }
    return $any
}
