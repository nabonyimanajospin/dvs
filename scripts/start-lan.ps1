# DDVS - start for phone testing on same Wi-Fi (optional; PC dev uses start-all.ps1)
# Add -Production on a PC that is short of memory: it builds the site once and serves the
# finished version, which is lighter and faster than the development server.
param([switch]$Production)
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

# The frontend refuses to serve its scripts to an address it does not know, so the phone's
# page would load but no button would work. The new windows inherit this variable.
$env:DDVS_DEV_ORIGINS = $ip
$env:DDVS_LAN_PRODUCTION = $(if ($Production) { "1" } else { "" })

Start-Process powershell -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-File", (Join-Path $Root "start-backend-lan.ps1")
Start-Sleep -Seconds 2
Start-Process powershell -ArgumentList "-NoExit", "-ExecutionPolicy", "Bypass", "-File", (Join-Path $Root "start-frontend-lan.ps1")

Write-Host "To switch back to PC-only mode, run: .\scripts\start-pc-env.ps1" -ForegroundColor DarkGray
