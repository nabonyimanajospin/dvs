# DDVS - start frontend
# The ports come from run-dev.bat (DDVS_FRONTEND_PORT, DDVS_BACKEND_PORT); run by hand they are 3000 and 8000.
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "_ddvs-ports.ps1")

$Frontend = Join-Path $PSScriptRoot "..\dvs-frontend"
Push-Location $Frontend

$Port = if ($env:DDVS_FRONTEND_PORT) { [int]$env:DDVS_FRONTEND_PORT } else { 3000 }
$BackendPort = if ($env:DDVS_BACKEND_PORT) { [int]$env:DDVS_BACKEND_PORT } else { 8000 }

if (-not (Test-Path "node_modules")) {
    Write-Host "ERROR: node_modules not found. Run: .\scripts\setup.ps1  (or npm install in dvs-frontend)" -ForegroundColor Red
    Read-Host "Press Enter to close"
    Pop-Location
    exit 1
}

if (Test-PortListening $Port) {
    if (Test-DdvsFrontend $Port) {
        Write-Host "The DDVS website is already running on port $Port." -ForegroundColor Green
    } else {
        Write-Host "Port $Port is in use by another program (not DDVS). Start DDVS with run-dev.bat: it picks a free port." -ForegroundColor Red
    }
    Read-Host "Press Enter to close"
    Pop-Location
    exit 1
}

Write-Host "Starting DDVS frontend on http://localhost:$Port (talking to the backend on port $BackendPort)" -ForegroundColor Cyan
Write-Host "Press Ctrl+C to stop." -ForegroundColor DarkGray
Write-Host ""

$env:PORT = "$Port"
$env:DDVS_BACKEND_ORIGIN = "http://127.0.0.1:$BackendPort"
npm.cmd run dev -- -p $Port

Pop-Location
