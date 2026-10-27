# DDVS - start backend (activates venv automatically)
# The port comes from run-dev.bat (DDVS_BACKEND_PORT); run by hand it is 8000.
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "_ddvs-ports.ps1")

$Backend = Join-Path $PSScriptRoot "..\dvs-backend"
$VenvPython = Join-Path $Backend "venv\Scripts\python.exe"
$Port = if ($env:DDVS_BACKEND_PORT) { [int]$env:DDVS_BACKEND_PORT } else { 8000 }

if (-not (Test-Path $VenvPython)) {
    Write-Host "ERROR: Python venv not found at dvs-backend\venv" -ForegroundColor Red
    Write-Host "Set everything up first:  .\scripts\setup.ps1" -ForegroundColor Yellow
    Read-Host "Press Enter to close"
    exit 1
}

if (Test-PortListening $Port) {
    if (Test-DdvsBackend $Port) {
        Write-Host "Backend is ALREADY RUNNING on port $Port." -ForegroundColor Green
        Write-Host "No need to start backend again. Run frontend only:" -ForegroundColor Yellow
        Write-Host '  .\scripts\start-frontend.ps1' -ForegroundColor Cyan
        Read-Host "Press Enter to close"
        exit 0
    }
    Write-Host "Port $Port is in use by another program (not DDVS). Start DDVS with run-dev.bat: it picks a free port." -ForegroundColor Red
    Read-Host "Press Enter to close"
    exit 1
}

# QR codes must point at the website address people actually use.
if ($env:DDVS_FRONTEND_PORT -and $env:DDVS_FRONTEND_PORT -ne "3000") {
    $env:VERIFY_BASE_URL = "http://localhost:$($env:DDVS_FRONTEND_PORT)/verify"
}

Push-Location $Backend
$env:NO_COLOR = "1"
$env:PYTHONUTF8 = "1"

Write-Host "Starting DDVS backend on http://127.0.0.1:$Port" -ForegroundColor Cyan
Write-Host "Health: http://127.0.0.1:$Port/health" -ForegroundColor DarkGray
Write-Host "Press Ctrl+C to stop." -ForegroundColor DarkGray
Write-Host ""

# This launcher is for local development. Keep the API off the LAN and watch
# only application source, so database files, uploads, and generated artifacts
# cannot trigger backend reloads.
& $VenvPython -m uvicorn app.main:app --reload --reload-dir app --host 127.0.0.1 --port $Port --no-use-colors --log-level info

Pop-Location
