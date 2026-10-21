@echo off
set VENV_PY=C:\Users\nshim\OneDrive\Desktop\DVS\dvs-project\dvs-backend\venv\Scripts\python.exe
set PROJ=C:\Users\nshim\OneDrive\Desktop\DVS\dvs-project\dvs-backend

echo === Installing dependencies ===
"%VENV_PY%" -m pip install -r "%PROJ%\requirements-dev.txt" --quiet

echo.
echo === Running all tests ===
"%VENV_PY%" -m pytest "%PROJ%\tests" -v --tb=short 2>&1

echo.
echo === Done ===
