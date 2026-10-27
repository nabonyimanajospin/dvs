@echo off
setlocal
title DDVS Dev Launcher
cd /d "%~dp0"

echo ===================================================
echo   Digital Document Verification System (DDVS)
echo ===================================================
echo.
echo Starting the local backend and frontend. If port 8000 or 3000 is
echo already used by another program, DDVS uses a free port instead and
echo tells you. It never stops a program it did not start.
echo.

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-all.ps1"
if errorlevel 1 (
    echo.
    echo [ERROR] DDVS could not start. Read the message above, then check
    echo         the Backend and Frontend windows for the underlying error.
    echo         To stop DDVS later, run scripts\stop-all.ps1 - it only
    echo         stops DDVS, never your other programs.
    pause
    exit /b 1
)

endlocal
