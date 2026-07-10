@echo off
cd /d "C:\Users\nshim\OneDrive\Desktop\DVS\dvs-project\dvs-backend"
C:\Users\nshim\AppData\Local\Programs\Python\Python312\python.exe -m pip install --upgrade pip
C:\Users\nshim\AppData\Local\Programs\Python\Python312\python.exe -m pip install -r requirements.txt
echo.
echo === Dependencies installed. Running tests ===
C:\Users\nshim\AppData\Local\Programs\Python\Python312\python.exe -m pytest tests/ -v --tb=short 2>&1
