# DDVS - stop the DDVS backend and frontend on Windows.
# It stops only DDVS's own processes. Anything else on the same ports (another project) is left alone.
$ErrorActionPreference = "SilentlyContinue"
. (Join-Path $PSScriptRoot "_ddvs-ports.ps1")

Write-Host "Stopping DDVS servers..." -ForegroundColor Cyan
$stopped = Stop-DdvsProcesses
Start-Sleep -Seconds 1

$ports = Get-DdvsPorts
$leftOver = @()
foreach ($port in @($ports.backend, $ports.frontend)) {
    if (Test-PortListening $port) { $leftOver += $port }
}

if (-not $stopped) {
    Write-Host "No DDVS server was running." -ForegroundColor Gray
}
if ($leftOver.Count -eq 0) {
    Write-Host "Done. DDVS is stopped." -ForegroundColor Green
} else {
    Write-Host "Port(s) $($leftOver -join ', ') are still in use, by a program that is not DDVS, so they were left alone." -ForegroundColor Yellow
}
if (Test-Path $script:DdvsPortsFile) { Remove-Item $script:DdvsPortsFile -Force }
Write-Host "Start again with run-dev.bat" -ForegroundColor Gray
