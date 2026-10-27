# DDVS - start backend + frontend in two visible PowerShell windows.
# If port 8000 or 3000 is used by another program, DDVS uses the next free port. Nothing is ever stopped for it.
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "_ddvs-ports.ps1")

$Root = $PSScriptRoot
$Launcher = Join-Path $Root "_open-ps-window.ps1"
$BackendScript = Join-Path $Root "start-backend.ps1"
$FrontendScript = Join-Path $Root "start-frontend.ps1"

function Open-DdvsWindow([string]$ScriptPath, [string]$Title) {
    & $Launcher -ScriptPath $ScriptPath -Title $Title
}

$backendPort = Resolve-DdvsPort 8000 { param($p) Test-DdvsBackend $p }
$frontendPort = Resolve-DdvsPort 3000 { param($p) Test-DdvsFrontend $p }
Save-DdvsPorts $backendPort $frontendPort

# The two windows inherit these.
$env:DDVS_BACKEND_PORT = "$backendPort"
$env:DDVS_FRONTEND_PORT = "$frontendPort"

if ($backendPort -ne 8000) {
    Write-Host "Port 8000 is used by another program on this PC, so DDVS will use port $backendPort for the backend." -ForegroundColor Yellow
}
if ($frontendPort -ne 3000) {
    Write-Host "Port 3000 is used by another program on this PC, so DDVS will use port $frontendPort for the website." -ForegroundColor Yellow
}
if (($backendPort -ne 8000) -or ($frontendPort -ne 3000)) {
    Write-Host "Nothing was stopped. The other program keeps running." -ForegroundColor Gray
}

$site = "http://localhost:$frontendPort"
$backendUp = Test-DdvsBackend $backendPort
$frontendUp = Test-DdvsFrontend $frontendPort

if ($backendUp -and $frontendUp) {
    Write-Host "DDVS is already running." -ForegroundColor Green
    Write-Host "  Website:  $site" -ForegroundColor Gray
    if (-not $env:DDVS_NO_BROWSER) { Start-Process $site }
    exit 0
}

if ($backendUp) {
    Write-Host "Backend already on port $backendPort - starting frontend only." -ForegroundColor Yellow
    Open-DdvsWindow $FrontendScript "DDVS Frontend"
} elseif ($frontendUp) {
    Write-Host "Frontend already on port $frontendPort - starting backend only." -ForegroundColor Yellow
    Open-DdvsWindow $BackendScript "DDVS Backend"
} else {
    Write-Host "Opening DDVS backend window..." -ForegroundColor Cyan
    Open-DdvsWindow $BackendScript "DDVS Backend"
    Start-Sleep -Seconds 5

    Write-Host "Opening DDVS frontend window..." -ForegroundColor Cyan
    Open-DdvsWindow $FrontendScript "DDVS Frontend"
}

Write-Host ""
Write-Host "Look on the taskbar for TWO new PowerShell windows." -ForegroundColor Green
Write-Host "  Website:  $site" -ForegroundColor Gray
Write-Host "  API:      http://localhost:$backendPort/health" -ForegroundColor Gray
Write-Host ""

Write-Host "Waiting for backend health and frontend compilation (up to 2 minutes)..." -ForegroundColor Yellow
$ready = $false
for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 2
    if ((Test-DdvsBackend $backendPort) -and (Test-DdvsFrontend $frontendPort)) {
        $ready = $true
        break
    }
}

if ($ready) {
    Write-Host "Both servers are up. Opening $site in your browser." -ForegroundColor Green
    if (-not $env:DDVS_NO_BROWSER) { Start-Process $site }
} else {
    Write-Host "One or both servers did not become ready. Check the Backend and Frontend windows for the error." -ForegroundColor Red
    exit 1
}
