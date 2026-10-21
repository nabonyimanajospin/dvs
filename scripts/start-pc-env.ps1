# DDVS - reset env files for PC development (localhost)
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Project = Split-Path -Parent $Root
$FrontendEnv = Join-Path $Project "dvs-frontend\.env.local"
$BackendEnv = Join-Path $Project "dvs-backend\.env"

Set-Content -Path $FrontendEnv -Value "NEXT_PUBLIC_API_BASE_URL=http://localhost:8000/api/v1`n"

$content = Get-Content $BackendEnv -Raw
$content = $content -replace "VERIFY_BASE_URL=.*", "VERIFY_BASE_URL=http://localhost:3000/verify"
$content = $content -replace 'CORS_ORIGINS=\[.*?\]', 'CORS_ORIGINS=["http://localhost:3000","http://127.0.0.1:3000"]'
Set-Content -Path $BackendEnv -Value ($content.TrimEnd() + "`n")

Write-Host "PC mode env restored." -ForegroundColor Green
Write-Host "  Frontend API: http://localhost:8000/api/v1" -ForegroundColor Gray
Write-Host "  Verify links: http://localhost:3000/verify" -ForegroundColor Gray
Write-Host "Restart backend + frontend, then use http://localhost:3000" -ForegroundColor Yellow
