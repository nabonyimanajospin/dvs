# DDVS — run backend + frontend in THIS terminal (no extra windows).
# Use when start-all.ps1 does not open separate windows on your PC.
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Project = Split-Path -Parent $Root
$Backend = Join-Path $Project "dvs-backend"
$Frontend = Join-Path $Project "dvs-frontend"
$Python = Join-Path $Backend "venv\Scripts\python.exe"

if (-not (Test-Path $Python)) {
    Write-Host "ERROR: Run backend setup first (venv missing)." -ForegroundColor Red
    exit 1
}

Write-Host "Starting backend + frontend in this window (Ctrl+C stops both)..." -ForegroundColor Cyan
Write-Host "  Website: http://localhost:3000" -ForegroundColor Gray
Write-Host ""

$backendJob = Start-Job -ScriptBlock {
    param($Py, $Dir)
    Set-Location $Dir
    $env:NO_COLOR = "1"
    & $Py -m uvicorn app.main:app --reload --port 8000 --no-use-colors 2>&1
} -ArgumentList $Python, $Backend

$frontendJob = Start-Job -ScriptBlock {
    param($Dir)
    Set-Location $Dir
    $env:PORT = "3000"
    npm.cmd run dev 2>&1
} -ArgumentList $Frontend

function Show-Recent([string]$Label, [int]$Id) {
    $lines = Receive-Job -Id $Id -ErrorAction SilentlyContinue
    if ($lines) {
        Write-Host "--- $Label ---" -ForegroundColor DarkGray
        $lines | Select-Object -Last 8 | ForEach-Object { Write-Host $_ }
    }
}

try {
    for ($n = 0; $n -lt 120; $n++) {
        Start-Sleep -Seconds 1
        Show-Recent "backend" $backendJob.Id
        Show-Recent "frontend" $frontendJob.Id

        $b = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue
        $f = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
        if ($b -and $f -and $n -gt 5) {
            Write-Host ""
            Write-Host "Ready: http://localhost:3000" -ForegroundColor Green
            Write-Host "Press Ctrl+C to stop both servers." -ForegroundColor Yellow
            while ($true) { Start-Sleep -Seconds 5; Show-Recent "backend" $backendJob.Id; Show-Recent "frontend" $frontendJob.Id }
        }
    }
    Write-Host "Timed out waiting for servers. Check job output above." -ForegroundColor Red
} finally {
    Stop-Job -Job $backendJob, $frontendJob -ErrorAction SilentlyContinue
    Remove-Job -Job $backendJob, $frontendJob -Force -ErrorAction SilentlyContinue
}
