# DDVS — start backend + frontend in two visible PowerShell windows
$ErrorActionPreference = "Stop"

$Root = $PSScriptRoot
$Launcher = Join-Path $Root "_open-ps-window.ps1"
$BackendScript = Join-Path $Root "start-backend.ps1"
$FrontendScript = Join-Path $Root "start-frontend.ps1"

function Test-PortListening([int]$Port) {
    return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

function Open-DdvsWindow([string]$ScriptPath, [string]$Title) {
    & $Launcher -ScriptPath $ScriptPath -Title $Title
}

$backendUp = Test-PortListening 8000
$frontendUp = Test-PortListening 3000

if ($backendUp -and $frontendUp) {
    Write-Host "DDVS is already running." -ForegroundColor Green
    Write-Host "  Website:  http://localhost:3000" -ForegroundColor Gray
    Write-Host "  API docs: http://localhost:8000/docs" -ForegroundColor Gray
    exit 0
}

if ($backendUp) {
    Write-Host "Backend already on port 8000 - starting frontend only." -ForegroundColor Yellow
    Open-DdvsWindow $FrontendScript "DDVS Frontend"
    exit 0
}

if ($frontendUp) {
    Write-Host "Frontend already on port 3000 - starting backend only." -ForegroundColor Yellow
    Open-DdvsWindow $BackendScript "DDVS Backend"
    exit 0
}

Write-Host "Opening DDVS backend window..." -ForegroundColor Cyan
Open-DdvsWindow $BackendScript "DDVS Backend"
Start-Sleep -Seconds 5

Write-Host "Opening DDVS frontend window..." -ForegroundColor Cyan
Open-DdvsWindow $FrontendScript "DDVS Frontend"

Write-Host ""
Write-Host "Look on the taskbar for TWO new PowerShell windows." -ForegroundColor Green
Write-Host "  Website:  http://localhost:3000" -ForegroundColor Gray
Write-Host "  API docs: http://localhost:8000/docs" -ForegroundColor Gray
Write-Host ""

Write-Host "Waiting for servers (up to 30 seconds)..." -ForegroundColor Yellow
$ready = $false
for ($i = 0; $i -lt 15; $i++) {
    Start-Sleep -Seconds 2
    if ((Test-PortListening 8000) -and (Test-PortListening 3000)) {
        $ready = $true
        break
    }
}

if ($ready) {
    Write-Host "Both servers are up. Open http://localhost:3000 in your browser." -ForegroundColor Green
} else {
    Write-Host "Servers not detected yet." -ForegroundColor Red
    Write-Host "If no windows appeared, try instead:" -ForegroundColor Yellow
    Write-Host "  Double-click: scripts\start-all.bat" -ForegroundColor Cyan
    Write-Host "  Or run backend and frontend in two terminals manually (see Running.txt)." -ForegroundColor Cyan
}
