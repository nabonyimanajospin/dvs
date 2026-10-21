# DDVS - start backend (activates venv automatically)
$ErrorActionPreference = "Stop"

$Backend = Join-Path $PSScriptRoot "..\dvs-backend"
$VenvPython = Join-Path $Backend "venv\Scripts\python.exe"

if (-not (Test-Path $VenvPython)) {
    Write-Host "ERROR: Python venv not found at dvs-backend\venv" -ForegroundColor Red
    Write-Host "Create it first:" -ForegroundColor Yellow
    Write-Host '  cd dvs-backend' -ForegroundColor Gray
    Write-Host '  py -3.12 -m venv venv' -ForegroundColor Gray
    Write-Host '  .\venv\Scripts\Activate.ps1' -ForegroundColor Gray
    Write-Host '  pip install -r requirements.txt' -ForegroundColor Gray
    Read-Host "Press Enter to close"
    exit 1
}

$portInUse = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue
if ($portInUse) {
    $isDdvs = $false
    for ($retry = 1; $retry -le 3; $retry++) {
        try {
            $health = Invoke-RestMethod -Uri "http://127.0.0.1:8000/health" -TimeoutSec 4 -ErrorAction Stop
            if ($health.status -eq "ok" -and ("$($health.app)" -match "DVS|DDVS")) {
                $isDdvs = $true
                break
            }
        } catch {
            if ($retry -lt 3) { Start-Sleep -Milliseconds 1200 }
        }
    }
    if ($isDdvs) {
        Write-Host "Backend is ALREADY RUNNING on port 8000." -ForegroundColor Green
        Write-Host "  API docs: http://localhost:8000/docs" -ForegroundColor Gray
        Write-Host "No need to start backend again. Run frontend only:" -ForegroundColor Yellow
        Write-Host '  .\scripts\start-frontend.ps1' -ForegroundColor Cyan
        Read-Host "Press Enter to close"
        exit 0
    } else {
        Write-Host "Port 8000 is in use, but it is NOT the DDVS backend." -ForegroundColor Red
        Write-Host "Run: .\scripts\stop-all.ps1   then start again." -ForegroundColor Yellow
        Read-Host "Press Enter to close"
        exit 1
    }
}

Push-Location $Backend
$env:NO_COLOR = "1"
$env:PYTHONUTF8 = "1"

Write-Host "Starting DDVS backend on http://127.0.0.1:8000" -ForegroundColor Cyan
Write-Host "API docs: http://127.0.0.1:8000/docs" -ForegroundColor DarkGray
Write-Host "Press Ctrl+C to stop." -ForegroundColor DarkGray
Write-Host ""

# This launcher is for local development. Keep the API off the LAN and watch
# only application source, so database files, uploads, and generated artifacts
# cannot trigger backend reloads.
& $VenvPython -m uvicorn app.main:app --reload --reload-dir app --host 127.0.0.1 --port 8000 --no-use-colors --log-level info

Pop-Location
