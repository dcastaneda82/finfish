@echo off
REM FinFish Launcher - Simple Batch Version
REM This script enables mock mode and starts all services

setlocal enabledelayedexpansion

title FinFish Launcher
cd /d "%~dp0"

echo.
echo   =====================================
echo          FINFISH LAUNCHER
echo   Swarm Intelligence Market Engine
echo   =====================================
echo.

REM Find Python
set PYTHON=
if exist "C:\Python314\python.exe" set PYTHON=C:\Python314\python.exe
if exist "C:\Python312\python.exe" set PYTHON=C:\Python312\python.exe
if exist "C:\Python311\python.exe" set PYTHON=C:\Python311\python.exe

if not defined PYTHON (
    echo   [FAIL] Python not found
    echo   Install Python 3.12+ from python.org
    pause
    exit /b 1
)

echo   [OK] Found Python: %PYTHON%
echo.

REM Kill old processes on ports
echo   [1/5] Cleaning up old processes...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :8765') do taskkill /PID %%a /F 2>nul
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3001') do taskkill /PID %%a /F 2>nul
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3000') do taskkill /PID %%a /F 2>nul
timeout /t 1 /nobreak >nul
echo   [OK] Ports cleared
echo.

REM Start backend with mock mode
echo   [2/5] Starting FinFish Backend (Mock Mode)...
set USE_MOCK_DATA=true
start "FinFish Backend" /min cmd /c "cd /d "%cd%\backend" && "%PYTHON%" server.py"
timeout /t 10 /nobreak >nul
echo   [OK] Backend started
echo.

REM Start frontend (if node_modules exists)
if not exist "frontend\node_modules" (
    echo   [3/5] Installing frontend dependencies...
    cd frontend
    call npm install >nul 2>&1
    cd ..
)

echo   [4/5] Starting FinFish Frontend...
start "FinFish Frontend" /min cmd /c "cd /d "%cd%\frontend" && npm run dev"
timeout /t 15 /nobreak >nul
echo   [OK] Frontend started
echo.

REM Open browser
echo   [5/5] Opening browser...
start http://localhost:3001
echo   [OK] Browser opened
echo.

echo   =====================================
echo   FinFish is running!
echo   Dashboard: http://localhost:3001
echo   Close the backend/frontend windows to stop
echo   =====================================
echo.
pause
