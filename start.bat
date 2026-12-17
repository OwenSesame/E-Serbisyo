@echo off
setlocal
title E-Serbisyo - Start Website
echo Checking the barangay website. Please wait...
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "%~dp0website-control.ps1" start
set "result=%errorlevel%"
pause
exit /b %result%
