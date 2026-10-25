# DDVS - first-time setup on a new Windows PC (after cloning the repository).
#   .\scripts\setup.ps1                      asks for your PostgreSQL password
#   .\scripts\setup.ps1 -Demo                also creates demo institutions and one demo document to look at
# Needs: Python 3.12, Node.js 20 or newer, PostgreSQL 15 or newer running on this PC.
param(
    [string]$PgPassword,
    [string]$PgUser = "postgres",
    [string]$PgHost = "localhost",
    [string]$PgPort = "5432",
    [string]$DbName = "dvs",
    [string]$AdminEmail = "admin@dvs.rw",
    [string]$AdminPassword = "",
    [switch]$Demo,
    [switch]$Force
)
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$Backend = Join-Path $Root "dvs-backend"
$Frontend = Join-Path $Root "dvs-frontend"

function Stop-Setup([string]$Message) {
    Write-Host ""
    Write-Host "Setup stopped: $Message" -ForegroundColor Red
    exit 1
}

function Run([string]$What, [scriptblock]$Command) {
    & $Command
    if ($LASTEXITCODE -ne 0) { Stop-Setup "$What failed (see the lines above)." }
}

Write-Host "DDVS setup" -ForegroundColor Cyan
Write-Host "Checking what is installed..." -ForegroundColor Yellow

# Python 3.12 (the py launcher finds it even when "python" is not on the PATH).
$pyArgs = $null
if (Get-Command py -ErrorAction SilentlyContinue) {
    & py -3.12 --version *> $null
    if ($LASTEXITCODE -eq 0) { $pyArgs = @("py", "-3.12") }
}
if (-not $pyArgs -and (Get-Command python -ErrorAction SilentlyContinue)) {
    $v = (& python --version) 2>&1
    if ("$v" -match "Python 3\.12") { $pyArgs = @("python") }
}
if (-not $pyArgs) { Stop-Setup "Python 3.12 was not found. Install it from https://www.python.org/downloads/ (tick 'Add python.exe to PATH'), then run this again." }
Write-Host "  Python 3.12 ok"

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Stop-Setup "Node.js was not found. Install the LTS version from https://nodejs.org/, then run this again." }
$nodeMajor = [int]((node --version).TrimStart("v").Split(".")[0])
if ($nodeMajor -lt 20) { Stop-Setup "Node.js $nodeMajor is too old. Install version 20 or newer from https://nodejs.org/." }
Write-Host "  Node.js $nodeMajor ok"

$listening = $false
try {
    $client = New-Object System.Net.Sockets.TcpClient
    $client.Connect($PgHost, [int]$PgPort)
    $listening = $client.Connected
    $client.Close()
} catch { $listening = $false }
if (-not $listening) { Stop-Setup "PostgreSQL is not answering on ${PgHost}:${PgPort}. Install it from https://www.postgresql.org/download/windows/ (remember the password you choose), start it, then run this again." }
Write-Host "  PostgreSQL ok"

if (-not $PgPassword) {
    $secure = Read-Host "PostgreSQL password for user '$PgUser' (the one chosen when PostgreSQL was installed)" -AsSecureString
    $PgPassword = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto([System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
}

# Python packages in a private environment inside dvs-backend.
$VenvPython = Join-Path $Backend "venv\Scripts\python.exe"
if (-not (Test-Path $VenvPython)) {
    Write-Host "Creating the Python environment (once)..." -ForegroundColor Yellow
    Push-Location $Backend
    Run "creating the Python environment" { & $pyArgs[0] @($pyArgs[1..9] | Where-Object { $_ }) -m venv venv }
    Pop-Location
}
Write-Host "Installing Python packages (a few minutes the first time)..." -ForegroundColor Yellow
Run "installing Python packages" { & $VenvPython -m pip install --quiet --disable-pip-version-check -r (Join-Path $Backend "requirements.txt") }

# Website packages.
Write-Host "Installing website packages (a few minutes the first time)..." -ForegroundColor Yellow
Push-Location $Frontend
Run "installing website packages" { npm.cmd ci --no-audit --no-fund --loglevel=error }
Pop-Location

# Settings file, database, tables.
Write-Host "Preparing settings and the database..." -ForegroundColor Yellow
$env:DDVS_SETUP_PG_PASSWORD = $PgPassword
$setupArgs = @((Join-Path $PSScriptRoot "setup_local.py"), "--pg-host", $PgHost, "--pg-port", $PgPort, "--pg-user", $PgUser, "--db-name", $DbName, "--admin-email", $AdminEmail)
if ($AdminPassword) { $setupArgs += @("--admin-password", $AdminPassword) }
if ($Demo) { $setupArgs += "--demo" }
if ($Force) { $setupArgs += "--force" }
$env:PYTHONUTF8 = "1"
Run "preparing the database" { & $VenvPython @setupArgs }
Remove-Item Env:\DDVS_SETUP_PG_PASSWORD -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "Ready. Start the system with:" -ForegroundColor Green
Write-Host "  .\run-dev.bat" -ForegroundColor Cyan
Write-Host "then open http://localhost:3000   (super admin: http://localhost:3000/dvs-admin)" -ForegroundColor Gray
