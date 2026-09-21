@echo off
title DDVS Launcher - Diagnostic Self-Check
echo ===================================================
echo   Digital Document Verification System (DDVS) Launcher
echo ===================================================
echo.

echo [0/3] Clearing any previous server instances on ports 8000 and 3000...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :8000 ^| findstr LISTENING') do taskkill /f /pid %%a >nul 2>&1
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :3000 ^| findstr LISTENING') do taskkill /f /pid %%a >nul 2>&1

echo [1/3] Checking Backend Virtual Environment...
if not exist "dvs-backend\venv" ( goto no_venv ) else ( goto check_db )

:no_venv
echo [INFO] Virtual environment not found in dvs-backend\venv. Creating it...
cd dvs-backend
py -3.12 -m venv venv
if %ERRORLEVEL% NEQ 0 ( goto python_error )
call .\venv\Scripts\activate.bat
python -m pip install --upgrade pip
pip install -r requirements.txt
cd ..
echo [OK] Virtual environment created successfully.
goto check_db

:python_error
echo [ERROR] Python 3.12 is not installed or not in PATH. Please install it first.
pause
exit /b

:check_db
echo.
echo [2/3] Checking Database Status...
echo [INFO] Checking connection to PostgreSQL...
cd dvs-backend
call .\venv\Scripts\activate.bat

python test_connection.py
if %ERRORLEVEL% NEQ 0 ( goto db_fallback )

echo [OK] PostgreSQL is online. Running database migrations...
alembic upgrade head
echo [OK] Database is up-to-date.
goto launch_services

:db_fallback
echo [WARNING] PostgreSQL connection failed (timeout).
echo [INFO] DVS will automatically fall back to SQLite (dvs_fallback.db).
echo [INFO] Generating SQLite database tables...
python -c "from app.core.database import Base, engine; Base.metadata.create_all(bind=engine)"
echo [OK] SQLite database initialized.

:launch_services
cd ..

echo.
echo [3/3] Launching Services...
echo [INFO] Spawning FastAPI Backend on http://localhost:8000
start "DDVS Backend (FastAPI)" cmd /k "cd /d "%~dp0dvs-backend" && call .\venv\Scripts\activate.bat && python -m uvicorn app.main:app --reload --port 8000"

echo [INFO] Spawning Next.js Frontend on http://localhost:3000
start "DDVS Frontend (Next.js)" cmd /k "cd /d "%~dp0dvs-frontend" && npm run dev"

echo.
echo [INFO] Waiting for servers to become ready (this may take up to 60 seconds)...
echo [INFO] Next.js needs time to compile — please wait...
echo.

REM --- Poll backend (port 8000) until it responds ---
set /a backend_tries=0
:wait_backend
set /a backend_tries+=1
if %backend_tries% GTR 60 (
    echo [WARNING] Backend did not start within 60s. Continuing anyway...
    goto wait_frontend
)
powershell -Command "try { $r=(Invoke-WebRequest -Uri 'http://localhost:8000/api/v1' -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop).StatusCode } catch { $r=$_.Exception.Response.StatusCode.value__ }; if($r -ge 100 -and $r -lt 600){ exit 0 } else { exit 1 }" >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo [OK] Backend is ready!
    goto wait_frontend
)
echo     [%backend_tries%/60] Backend starting...
ping 127.0.0.1 -n 2 >nul
goto wait_backend

REM --- Poll frontend (port 3000) until it responds ---
:wait_frontend
set /a frontend_tries=0
:wait_frontend_loop
set /a frontend_tries+=1
if %frontend_tries% GTR 90 (
    echo [WARNING] Frontend did not start within 90s. Opening browser anyway...
    goto open_browser
)
powershell -Command "try { $r=(Invoke-WebRequest -Uri 'http://localhost:3000' -UseBasicParsing -TimeoutSec 3 -ErrorAction Stop).StatusCode } catch { $r=$_.Exception.Response.StatusCode.value__ }; if($r -ge 100 -and $r -lt 600){ exit 0 } else { exit 1 }" >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo [OK] Frontend is ready!
    goto open_browser
)
echo     [%frontend_tries%/90] Next.js compiling... please wait...
ping 127.0.0.1 -n 2 >nul
goto wait_frontend_loop

:open_browser
echo.
echo [INFO] Opening browser now...
start http://localhost:3000

echo.
echo ===================================================
echo   DDVS is UP and running!
echo   - Main Landing Page:   http://localhost:3000
echo   - Backend API Docs:    http://localhost:8000/docs
echo   - Demo Verify Link:    http://localhost:3000/verify/RTB-DIP-2026-000001
echo   - Fallback DB (if Postgres offline): dvs-backend/dvs_fallback.db
echo ===================================================
pause
