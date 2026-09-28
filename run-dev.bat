@echo off
title DDVS Dev Launcher
echo ===================================================
echo   Digital Document Verification System (DDVS)
echo ===================================================
echo.

echo [0/3] Clearing any previous server instances on ports 8000 and 3000...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :8000 ^| findstr LISTENING') do taskkill /f /pid %%a >nul 2>&1
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :3000 ^| findstr LISTENING') do taskkill /f /pid %%a >nul 2>&1
timeout /t 1 /nobreak >nul

echo [1/3] Checking Backend Virtual Environment...
if not exist "dvs-backend\venv" goto no_venv
goto check_db

:no_venv
echo [INFO] Virtual environment not found. Creating it now...
cd dvs-backend
py -3.12 -m venv venv
if %ERRORLEVEL% NEQ 0 goto python_error
call .\venv\Scripts\activate.bat
python -m pip install --upgrade pip
pip install -r requirements.txt
cd ..
echo [OK] Virtual environment created.
goto check_db

:python_error
echo [ERROR] Python 3.12 is not installed or not in PATH.
pause
exit /b 1

:check_db
echo.
echo [2/3] Checking Database...
cd dvs-backend
call .\venv\Scripts\activate.bat

python test_connection.py
if %ERRORLEVEL% NEQ 0 goto db_error

echo [OK] PostgreSQL is online. Running migrations...
alembic upgrade head
if %ERRORLEVEL% NEQ 0 (
    echo [WARNING] Alembic migration had issues - continuing anyway.
)
echo [OK] Database is up-to-date.
cd ..
goto launch_services

:db_error
echo.
echo [ERROR] Cannot connect to PostgreSQL.
echo.
echo   Make sure PostgreSQL is running and your DATABASE_URL in
echo   dvs-backend\.env is correct, then run this launcher again.
echo.
echo   Quick check: open pgAdmin or run:
echo     psql -U postgres -c "SELECT 1"
echo.
cd ..
pause
exit /b 1

:launch_services
echo.
echo [3/3] Launching Services...

echo [INFO] Starting FastAPI Backend on http://localhost:8000
start "DDVS Backend (FastAPI)" cmd /k "cd /d "%~dp0dvs-backend" && call .\venv\Scripts\activate.bat && python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000"

echo [INFO] Starting Next.js Frontend on http://localhost:3000
start "DDVS Frontend (Next.js)" cmd /k "cd /d "%~dp0dvs-frontend" && npm run dev"

echo.
echo [INFO] Waiting for backend to be ready (up to 60 seconds)...
set /a backend_tries=0
:wait_backend
set /a backend_tries+=1
if %backend_tries% GTR 60 (
    echo [WARNING] Backend did not respond within 60s. Check the Backend window for errors.
    goto wait_frontend
)
powershell -Command "try { $r = Invoke-WebRequest -Uri 'http://localhost:8000/health' -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo [OK] Backend is ready!
    goto wait_frontend
)
if %backend_tries% EQU 1 echo     Waiting for backend...
ping 127.0.0.1 -n 2 >nul
goto wait_backend

:wait_frontend
echo [INFO] Waiting for Next.js to compile (up to 120 seconds)...
set /a frontend_tries=0
:wait_frontend_loop
set /a frontend_tries+=1
if %frontend_tries% GTR 120 (
    echo [WARNING] Frontend did not respond within 120s. Check the Frontend window for errors.
    goto open_browser
)
powershell -Command "try { $r = Invoke-WebRequest -Uri 'http://localhost:3000' -UseBasicParsing -TimeoutSec 3 -ErrorAction Stop; if ($r.StatusCode -ge 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo [OK] Frontend is ready!
    goto open_browser
)
if %frontend_tries% EQU 1 echo     Next.js compiling — this takes 20-40 seconds on first run...
ping 127.0.0.1 -n 2 >nul
goto wait_frontend_loop

:open_browser
echo.
echo [INFO] Opening browser...
start http://localhost:3000
echo.
echo ===================================================
echo   DDVS is running!
echo.
echo   Website:       http://localhost:3000
echo   API Docs:      http://localhost:8000/docs
echo   Admin portal:  http://localhost:3000/dvs-admin
echo ===================================================
echo.
echo   Both server windows are open in the taskbar.
echo   Close those windows (or press Ctrl+C in them) to stop.
echo.
pause
