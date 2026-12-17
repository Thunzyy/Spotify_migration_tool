@echo off
setlocal
title Spotify Migration
cd /d "%~dp0" || exit /b 1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0src\server\bootstrap.ps1"
if errorlevel 1 (
    echo.
    echo Startup failed. See the messages above.
    pause
    exit /b 1
)
