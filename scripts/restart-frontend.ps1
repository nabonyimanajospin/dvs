# DDVS - clean restart frontend (fixes "Internal Server Error" / missing error components)
# It stops only DDVS's own website process; any other program on port 3000 is left alone.
param(
    [switch]$SkipClean
)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "_ddvs-ports.ps1")

$Frontend = Join-Path $PSScriptRoot "..\dvs-frontend"
Push-Location $Frontend

$ports = Get-DdvsPorts
$Port = $ports.frontend
$BackendPort = $ports.backend

Write-Host "Stopping the DDVS website..." -ForegroundColor Yellow
foreach ($proc in (Get-DdvsProcesses | Where-Object { $_.Name -eq "node.exe" })) {
    cmd /c "taskkill /F /T /PID $($proc.ProcessId) >nul 2>&1"
}
Start-Sleep -Seconds 1

if (Test-PortListening $Port) {
    Write-Host "Port $Port is still used by another program (not DDVS), so it was left alone." -ForegroundColor Red
    Write-Host "Start everything with run-dev.bat: it picks a free port." -ForegroundColor Yellow
    Pop-Location
    exit 1
}

if (-not $SkipClean -and (Test-Path ".next")) {
    Write-Host "Removing stale .next cache..." -ForegroundColor Yellow
    Remove-Item -Recurse -Force ".next"
}

Write-Host "Starting DDVS frontend on http://localhost:$Port" -ForegroundColor Cyan
$env:PORT = "$Port"
$env:DDVS_BACKEND_ORIGIN = "http://127.0.0.1:$BackendPort"
npm.cmd run dev -- -p $Port

Pop-Location
