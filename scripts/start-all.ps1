# DDVS - start backend + frontend in two visible PowerShell windows
$ErrorActionPreference = "Stop"

$Root = $PSScriptRoot
$Launcher = Join-Path $Root "_open-ps-window.ps1"
$BackendScript = Join-Path $Root "start-backend.ps1"
$FrontendScript = Join-Path $Root "start-frontend.ps1"

function Test-PortListening([int]$Port) {
    return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

function Test-DdvsBackend() {
    try {
        $res = Invoke-RestMethod -Uri "http://127.0.0.1:8000/health" -TimeoutSec 2 -ErrorAction Stop
        # Must be DDVS JSON - not another app that merely listens on 8000.
        return $res.status -eq "ok" -and ("$($res.app)" -match "DVS|DDVS")
    } catch {
        return $false
    }
}

function Test-DdvsFrontend() {
    try {
        $response = Invoke-WebRequest -Uri "http://127.0.0.1:3000" -TimeoutSec 2 -UseBasicParsing -ErrorAction Stop
        return $response.StatusCode -ge 200 -and $response.StatusCode -lt 500 -and $response.Content -match "DDVS|Digital Document Verification"
    } catch {
        return $false
    }
}

function Open-DdvsWindow([string]$ScriptPath, [string]$Title) {
    & $Launcher -ScriptPath $ScriptPath -Title $Title
}

$backendUp = Test-PortListening 8000
$frontendUp = Test-PortListening 3000
$ddvsBackendUp = if ($backendUp) { Test-DdvsBackend } else { $false }
$ddvsFrontendUp = if ($frontendUp) { Test-DdvsFrontend } else { $false }

if ($backendUp -and -not $ddvsBackendUp) {
    Write-Host "Port 8000 is already used, but it is NOT the DDVS backend." -ForegroundColor Red
    Write-Host "This will break verification because the frontend sends API calls to port 8000." -ForegroundColor Yellow
    Write-Host "Run this, then start again:" -ForegroundColor Cyan
    Write-Host "  .\scripts\stop-all.ps1" -ForegroundColor Gray
    exit 1
}

if ($frontendUp -and -not $ddvsFrontendUp) {
    Write-Host "Port 3000 is already used, but it does not look like the DDVS frontend." -ForegroundColor Red
    Write-Host "Close the other app or configure DDVS to use another port, then start again." -ForegroundColor Yellow
    exit 1
}

if ($ddvsBackendUp -and $ddvsFrontendUp) {
    Write-Host "DDVS is already running." -ForegroundColor Green
    Write-Host "  Website:  http://localhost:3000" -ForegroundColor Gray
    Write-Host "  API docs: http://localhost:8000/docs" -ForegroundColor Gray
    exit 0
}

if ($ddvsBackendUp) {
    Write-Host "Backend already on port 8000 - starting frontend only." -ForegroundColor Yellow
    Open-DdvsWindow $FrontendScript "DDVS Frontend"
} elseif ($frontendUp) {
    Write-Host "Frontend already on port 3000 - starting backend only." -ForegroundColor Yellow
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
Write-Host "  Website:  http://localhost:3000" -ForegroundColor Gray
Write-Host "  API docs: http://localhost:8000/docs" -ForegroundColor Gray
Write-Host ""

Write-Host "Waiting for backend health and frontend compilation (up to 2 minutes)..." -ForegroundColor Yellow
$ready = $false
for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 2
    $backendReady = Test-DdvsBackend
    $frontendReady = Test-DdvsFrontend
    if ($backendReady -and $frontendReady) {
        $ready = $true
        break
    }
}

if ($ready) {
    Write-Host "Both servers are up. Open http://localhost:3000 in your browser." -ForegroundColor Green
} else {
    Write-Host "One or both servers did not become ready. Check the Backend and Frontend windows for the error." -ForegroundColor Red
    exit 1
}
