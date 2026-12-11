@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Spotify Migration

where node >nul 2>nul
if errorlevel 1 (
    echo Node.js is not installed.
    where winget >nul 2>nul
    if errorlevel 1 (
        echo Install the LTS version from https://nodejs.org, then run this file again.
        start "" "https://nodejs.org"
        pause
        exit /b 1
    )
    choice /C YN /M "Install Node.js LTS now with winget"
    if errorlevel 2 exit /b 1
    winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
    echo.
    echo Node.js installed. Close this window and run start-windows.bat again.
    pause
    exit /b 0
)

node scripts\launch.mjs
if errorlevel 1 (
    echo.
    echo Something went wrong. See the messages above.
    pause
    exit /b 1
)
