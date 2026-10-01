# DDVS — frontend for LAN / phone testing
$ErrorActionPreference = "Stop"
$Frontend = Join-Path $PSScriptRoot "..\dvs-frontend"
Push-Location $Frontend
Write-Host "Frontend (LAN) on http://0.0.0.0:3000" -ForegroundColor Cyan
npm.cmd run dev -- -H 0.0.0.0 -p 3000
Pop-Location
