# DDVS - backend for LAN / phone testing
$ErrorActionPreference = "Stop"
$Backend = Join-Path $PSScriptRoot "..\dvs-backend"
$VenvPython = Join-Path $Backend "venv\Scripts\python.exe"

if (-not (Test-Path $VenvPython)) {
    Write-Host "ERROR: venv not found. See Running.txt for setup." -ForegroundColor Red
    Read-Host "Press Enter to close"
    exit 1
}

Push-Location $Backend
$env:NO_COLOR = "1"
$env:PYTHONUTF8 = "1"
Write-Host "Backend (LAN) on http://0.0.0.0:8000" -ForegroundColor Cyan
$reload = if ($env:DDVS_LAN_PRODUCTION -eq "1") { @() } else { @("--reload") }
& $VenvPython -m uvicorn app.main:app @reload --host 0.0.0.0 --port 8000 --no-use-colors --log-level info
Pop-Location
