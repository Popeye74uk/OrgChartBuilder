@echo off
title Org Chart Builder - Starting...
cd /d "%~dp0"
echo Starting Local-First Org Chart Builder...
npm start
if %ERRORLEVEL% neq 0 (
    echo.
    echo Application failed to start. Ensure Node.js and dependencies are installed.
    pause
)
