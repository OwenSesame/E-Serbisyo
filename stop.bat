@echo off
setlocal
title E-Serbisyo - Stop Website
echo This disconnects all website users. Finish any payments and requests first.
echo The website will start again when Windows starts or when you run start.bat.
"%SystemRoot%\System32\choice.exe" /C YN /N /M "Stop the website now? [Y/N] "
if not "%errorlevel%"=="1" (
  echo Cancelled. No changes made.
  exit /b 0
)
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "%~dp0website-control.ps1" stop
set "result=%errorlevel%"
pause
exit /b %result%
