@echo off
setlocal
title E-Serbisyo - Launcher

echo ============================================
echo  E-Serbisyo: Starting Backend and Frontend
echo ============================================
echo.

if not exist "%~dp0server\node_modules" (
    echo [ERROR] server\node_modules not found. Run install_dependencies.bat first.
    pause
    exit /b 1
)

if not exist "%~dp0client-vue\node_modules" (
    echo [ERROR] client-vue\node_modules not found. Run install_dependencies.bat first.
    pause
    exit /b 1
)

if not exist "%~dp0server\.env" (
    echo [WARNING] server\.env not found. Make sure environment variables are configured.
)

echo Starting Express backend on port 5000...
start "E-Serbisyo Server" cmd /k "cd /d "%~dp0server" && node server.js"

echo Starting Vue 3 Vite frontend on port 5173...
start "E-Serbisyo Client" cmd /k "cd /d "%~dp0client-vue" && npm run dev"

echo.
echo Both servers are launching in separate windows.
echo Close those windows to stop the application.
timeout /t 3 >nul
