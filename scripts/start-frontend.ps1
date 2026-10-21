# DDVS - start frontend
$ErrorActionPreference = "Stop"

$Frontend = Join-Path $PSScriptRoot "..\dvs-frontend"
Push-Location $Frontend

if (-not (Test-Path "node_modules")) {
    Write-Host "ERROR: node_modules not found. Run: npm install" -ForegroundColor Red
    Read-Host "Press Enter to close"
    Pop-Location
    exit 1
}

$existing = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "Port 3000 is already in use." -ForegroundColor Yellow
    Write-Host "Stop the other frontend window (Ctrl+C), or run: .\scripts\restart-frontend.ps1" -ForegroundColor DarkGray
    Read-Host "Press Enter to close"
    Pop-Location
    exit 1
}

Write-Host "Starting DDVS frontend on http://localhost:3000" -ForegroundColor Cyan
Write-Host "Press Ctrl+C to stop." -ForegroundColor DarkGray
Write-Host ""

$env:PORT = "3000"
npm.cmd run dev

Pop-Location
