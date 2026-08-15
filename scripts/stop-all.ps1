# DDVS — stop backend (8000) and frontend (3000) on Windows
$ErrorActionPreference = "SilentlyContinue"

function Stop-Port($port) {
    $pids = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($procId in $pids) {
        $name = (Get-Process -Id $procId -ErrorAction SilentlyContinue).ProcessName
        Write-Host "Stopping port $port (PID $procId, $name)..." -ForegroundColor Yellow
        Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
    }
}

Write-Host "Stopping DDVS servers..." -ForegroundColor Cyan
Stop-Port 3000
Stop-Port 8000
Start-Sleep -Seconds 1

$b = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue
$f = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue

if (-not $b -and -not $f) {
    Write-Host "Done. Ports 8000 and 3000 are free." -ForegroundColor Green
    Write-Host "Start again with: .\scripts\start-all.ps1" -ForegroundColor Gray
} else {
    if ($b) { Write-Host "Warning: port 8000 still in use." -ForegroundColor Red }
    if ($f) { Write-Host "Warning: port 3000 still in use." -ForegroundColor Red }
    Write-Host "Close any DDVS PowerShell windows manually, then run this again." -ForegroundColor Yellow
}
