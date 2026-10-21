@echo off
REM DDVS - start backend + frontend (works when .ps1 Start-Process fails)
cd /d "%~dp0.."

echo Opening DDVS backend window...
start "DDVS Backend" "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoExit -ExecutionPolicy Bypass -File "%~dp0start-backend.ps1"

timeout /t 5 /nobreak >nul

echo Opening DDVS frontend window...
start "DDVS Frontend" "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoExit -ExecutionPolicy Bypass -File "%~dp0start-frontend.ps1"

echo.
echo Two windows should appear on the taskbar.
echo Wait ~15 seconds, then open http://localhost:3000
echo.
pause
