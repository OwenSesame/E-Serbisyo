@echo off
setlocal
title E-Serbisyo - Install Dependencies

echo ============================================
echo  E-Serbisyo: Installing Project Dependencies
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not in PATH.
    echo Please install Node.js LTS from https://nodejs.org/ and try again.
    pause
    exit /b 1
)

echo [1/3] Installing backend dependencies (server)...
pushd "%~dp0server"
call npm install
if errorlevel 1 (
    echo [ERROR] Failed to install server dependencies.
    popd
    pause
    exit /b 1
)

if not exist ".env" (
    if exist ".env.example" (
        copy ".env.example" ".env" >nul
        echo [INFO] Created server\.env from .env.example. Please update it with your DB and JWT settings.
    )
)
popd
echo.

echo [2/3] Installing frontend dependencies (client-vue)...
pushd "%~dp0client-vue"
call npm install
if errorlevel 1 (
    echo [ERROR] Failed to install client-vue dependencies.
    popd
    pause
    exit /b 1
)
popd
echo.

echo [3/3] Done!
echo Next steps:
echo   1. Import database\barangay_system.sql into MySQL.
echo   2. Update server\.env with your MySQL credentials and JWT_SECRET.
echo   3. Double-click start.bat to run the application.
echo.
pause
