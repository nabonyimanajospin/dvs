# DDVS — clean restart frontend (fixes "Internal Server Error" / missing error components)
param(
    [switch]$SkipClean
)

$ErrorActionPreference = "Stop"
$Frontend = Join-Path $PSScriptRoot "..\dvs-frontend"
Push-Location $Frontend

Write-Host "Stopping any process on ports 3000-3002..." -ForegroundColor Yellow
foreach ($port in 3000, 3001, 3002) {
    Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique |
        ForEach-Object {
            cmd /c "taskkill /F /T /PID $_ >nul 2>&1"
            Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue
        }
}
Start-Sleep -Seconds 1

if (-not $SkipClean -and (Test-Path ".next")) {
    Write-Host "Removing stale .next cache..." -ForegroundColor Yellow
    Remove-Item -Recurse -Force ".next"
}

Write-Host "Starting DDVS frontend on http://localhost:3000" -ForegroundColor Cyan
$env:PORT = "3000"
npm.cmd run dev

Pop-Location
