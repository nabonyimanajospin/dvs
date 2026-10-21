# DDVS - stop backend (8000) and frontend (3000) on Windows
$ErrorActionPreference = "SilentlyContinue"

function Stop-DdvsProcesses {
    Get-CimInstance Win32_Process -Filter "Name = 'python.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -like "*uvicorn*" -or $_.CommandLine -like "*dvs-backend*" } |
        ForEach-Object {
            Write-Host "Stopping Python backend (PID $($_.ProcessId))..." -ForegroundColor Yellow
            cmd /c "taskkill /F /T /PID $($_.ProcessId) >nul 2>&1"
        }
    Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -like "*next*" -or $_.CommandLine -like "*dvs-frontend*" } |
        ForEach-Object {
            Write-Host "Stopping Node frontend (PID $($_.ProcessId))..." -ForegroundColor Yellow
            cmd /c "taskkill /F /T /PID $($_.ProcessId) >nul 2>&1"
        }
}

function Stop-Port($port) {
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        $pids = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
            Select-Object -ExpandProperty OwningProcess -Unique
        
        if (-not $pids) { break }

        foreach ($procId in $pids) {
            if ($procId -gt 0) {
                $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
                $name = if ($proc) { $proc.ProcessName } else { "Unknown/Parent" }
                Write-Host "Stopping port $port (PID $procId, $name)..." -ForegroundColor Yellow
                
                # First try taskkill /F /T to forcefully terminate process tree
                cmd /c "taskkill /F /T /PID $procId >nul 2>&1"
                
                # Fallback to Stop-Process
                Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
            }
        }
        Start-Sleep -Milliseconds 800
    }
}

Write-Host "Stopping DDVS servers..." -ForegroundColor Cyan
Stop-Port 3000
Stop-Port 8000
Stop-DdvsProcesses
Start-Sleep -Seconds 1

$b = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue
$f = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue

if (-not $b -and -not $f) {
    Write-Host "Done. Ports 8000 and 3000 are free." -ForegroundColor Green
    Write-Host "Start again with: .\scripts\start-all.ps1" -ForegroundColor Gray
} else {
    if ($b) { Write-Host "Warning: port 8000 still in use." -ForegroundColor Red }
    if ($f) { Write-Host "Warning: port 3000 still in use." -ForegroundColor Red }
    Write-Host "Close any open DDVS PowerShell windows manually." -ForegroundColor Yellow
    Write-Host "Or right-click PowerShell -> 'Run as Administrator' and run: .\scripts\stop-all.ps1" -ForegroundColor Yellow
}
