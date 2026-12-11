@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Spotify Migration Tool

rem --- Find Python 3 -----------------------------------------------------
set "PY="
py -3 --version >nul 2>nul && set "PY=py -3"
if not defined PY (
    python --version >nul 2>nul && set "PY=python"
)

if not defined PY (
    echo Python 3 is not installed.
    where winget >nul 2>nul
    if errorlevel 1 (
        echo Install it from https://www.python.org/downloads/ ^(tick "Add python.exe to PATH"^), then run this file again.
        start "" "https://www.python.org/downloads/"
        pause
        exit /b 1
    )
    choice /C YN /M "Install Python 3.12 now with winget"
    if errorlevel 2 exit /b 1
    winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
    echo.
    echo Python installed. Close this window and run start-windows.bat again.
    pause
    exit /b 0
)

rem --- Virtual environment ------------------------------------------------
if not exist ".venv\Scripts\python.exe" (
    echo First launch: creating the Python environment...
    %PY% -m venv .venv || goto :fail
)

set "VPY=.venv\Scripts\python.exe"

rem Reinstall dependencies only when requirements.txt changed.
fc /b requirements.txt ".venv\requirements.installed" >nul 2>nul
if errorlevel 1 (
    echo Installing dependencies...
    "%VPY%" -m pip install --disable-pip-version-check -q -r requirements.txt || goto :fail
    copy /y requirements.txt ".venv\requirements.installed" >nul
)

rem --- Run ----------------------------------------------------------------
set "HOST=127.0.0.1"
set "OPEN_BROWSER=1"
echo.
echo Keep this window open during the transfer. Close it to stop the app.
echo.
"%VPY%" app.py
if errorlevel 1 goto :fail
exit /b 0

:fail
echo.
echo Something went wrong. See the messages above.
pause
exit /b 1
