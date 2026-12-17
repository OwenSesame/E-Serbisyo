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

pushd "%~dp0client-vue"
call npm.cmd run build
if errorlevel 1 (
    popd
    pause
    exit /b 1
)
popd
cd /d "%~dp0server"
node server.js
pause
