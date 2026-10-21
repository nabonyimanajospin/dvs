# Opens a new visible PowerShell window running a .ps1 script (handles paths with spaces).
param(
    [Parameter(Mandatory = $true)]
    [string]$ScriptPath,
    [string]$Title = "DDVS"
)

$psExe = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
if (-not (Test-Path $psExe)) {
    Write-Error "powershell.exe not found at $psExe"
    exit 1
}

if (-not (Test-Path $ScriptPath)) {
    Write-Error "Script not found: $ScriptPath"
    exit 1
}

# Single argument string - required when the script path contains spaces.
$argLine = "-NoExit -ExecutionPolicy Bypass -File `"$ScriptPath`""

Start-Process `
    -FilePath $psExe `
    -ArgumentList $argLine `
    -WindowStyle Normal `
    -WorkingDirectory (Split-Path -Parent $ScriptPath)
