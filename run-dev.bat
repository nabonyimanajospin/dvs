@echo off
setlocal
title DDVS Dev Launcher
cd /d "%~dp0"

echo ===================================================
echo   Digital Document Verification System (DDVS)
echo ===================================================
echo.
echo Starting the local backend and frontend without stopping
echo unrelated processes that may be using their ports.
echo.

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-all.ps1"
if errorlevel 1 (
    echo.
    echo [ERROR] DDVS could not start. Read the message above, then check
    echo         the Backend and Frontend windows for the underlying error.
    pause
    exit /b 1
)

start "" "http://localhost:3000"

endlocal
