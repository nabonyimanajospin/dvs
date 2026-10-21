# DDVS - start for phone testing on same Wi-Fi (optional; PC dev uses start-all.ps1)
$ErrorActionPreference = "Stop"

$ip = (
  Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.InterfaceAlias -match "Wi-Fi" -and $_.IPAddress -notmatch "^169\.254\." } |
  Select-Object -ExpandProperty IPAddress -First 1
)

if (-not $ip) {
  Write-Host "Could not detect Wi-Fi IP. Connect to Wi-Fi and try again." -ForegroundColor Red
  exit 1
}

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Project = Split-Path -Parent $Root
$FrontendEnv = Join-Path $Project "dvs-frontend\.env.local"
$BackendEnv = Join-Path $Project "dvs-backend\.env"

Write-Host "LAN mode - phone testing on $ip" -ForegroundColor Cyan
Write-Host "Updating dvs-frontend\.env.local and dvs-backend\.env VERIFY_BASE_URL / CORS..." -ForegroundColor Gray

Set-Content -Path $FrontendEnv -Value "NEXT_PUBLIC_API_BASE_URL=http://${ip}:8000/api/v1`n"
(Get-Content $BackendEnv -Raw) `
  -replace "VERIFY_BASE_URL=.*", "VERIFY_BASE_URL=http://${ip}:3000/verify" `
  -replace 'CORS_ORIGINS=\[.*?\]', "CORS_ORIGINS=[`"http://localhost:3000`",`"http://127.0.0.1:3000`",`"http://${ip}:3000`"]" |
  Set-Content $BackendEnv -NoNewline

Write-Host "Frontend: http://${ip}:3000" -ForegroundColor Green
Write-Host "Backend:  http://${ip}:8000/docs" -ForegroundColor Green
Write-Host ""
Write-Host "Starting backend + frontend (network mode)..." -ForegroundColor Yellow

Start-Process powershell -ArgumentList "-NoExit", "-File", (Join-Path $Root "start-backend-lan.ps1")
Start-Sleep -Seconds 2
Start-Process powershell -ArgumentList "-NoExit", "-File", (Join-Path $Root "start-frontend-lan.ps1")

Write-Host "To switch back to PC-only mode, run: .\scripts\start-pc-env.ps1" -ForegroundColor DarkGray
