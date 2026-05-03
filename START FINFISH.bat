@echo off
title FinFish Launcher
cd /d "%~dp0"

:: Generate icon on first run
if not exist "%~dp0finfish.ico" (
    echo Generating FinFish icon...
    python make_icon.py
)

:: Fix PowerShell execution policy if needed
powershell -Command "if ((Get-ExecutionPolicy -Scope CurrentUser) -eq 'Restricted') { Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned -Force }"

:: Launch FinFish — keep window open if it crashes
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Launch-FinFish.ps1"

:: If we get here, something went wrong — keep window open
echo.
echo FinFish exited. See any errors above.
pause
