# DDVS - frontend for LAN / phone testing
$ErrorActionPreference = "Stop"
$Frontend = Join-Path $PSScriptRoot "..\dvs-frontend"
Push-Location $Frontend
Write-Host "Frontend (LAN) on http://0.0.0.0:3000" -ForegroundColor Cyan
if ($env:DDVS_LAN_PRODUCTION -eq "1") {
    Write-Host "Production mode: building first (takes a minute or two)..." -ForegroundColor Yellow
    npm.cmd run build
    if ($LASTEXITCODE -ne 0) { Write-Host "Build failed - see above." -ForegroundColor Red; Read-Host "Press Enter to close"; exit 1 }
    npm.cmd run start -- -H 0.0.0.0 -p 3000
} else {
    npm.cmd run dev -- -H 0.0.0.0 -p 3000
}
Pop-Location
