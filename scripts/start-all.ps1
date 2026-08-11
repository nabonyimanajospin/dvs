# DDVS — start backend + frontend in two windows
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

Start-Process powershell -ArgumentList "-NoExit", "-File", (Join-Path $Root "start-backend.ps1")
Start-Sleep -Seconds 2
Start-Process powershell -ArgumentList "-NoExit", "-File", (Join-Path $Root "start-frontend.ps1")

Write-Host "Opened two windows: backend (8000) and frontend (3000)." -ForegroundColor Green
