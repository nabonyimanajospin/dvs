# DDVS — start backend (clean output for Windows PowerShell)
$ErrorActionPreference = "Stop"

$Backend = Join-Path $PSScriptRoot "..\dvs-backend"
Push-Location $Backend

# Plain text in PowerShell — no ANSI escape codes like ←[32m
$env:NO_COLOR = "1"
$env:PYTHONUTF8 = "1"

Write-Host "Starting DDVS backend on http://127.0.0.1:8000" -ForegroundColor Cyan
Write-Host "Press Ctrl+C to stop." -ForegroundColor DarkGray

uvicorn app.main:app --reload --port 8000 --no-use-colors --log-level info

Pop-Location
