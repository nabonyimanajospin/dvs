# DDVS — start frontend
$ErrorActionPreference = "Stop"

$Frontend = Join-Path $PSScriptRoot "..\dvs-frontend"
Push-Location $Frontend

$existing = Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "Port 3000 is already in use. Run scripts/restart-frontend.ps1 to fix Internal Server Error." -ForegroundColor Yellow
    Write-Host "Or stop the other frontend window first (Ctrl+C)." -ForegroundColor DarkGray
    Pop-Location
    exit 1
}

Write-Host "Starting DDVS frontend on http://localhost:3000" -ForegroundColor Cyan
Write-Host "Press Ctrl+C to stop." -ForegroundColor DarkGray

$env:PORT = "3000"
npm run dev

Pop-Location
