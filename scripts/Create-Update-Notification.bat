@echo off
setlocal enabledelayedexpansion
title SmartCampus - Real Software Update ^& Notification Builder
cd /d "%~dp0.."

echo ============================================================
echo   SmartCampus - One-Click Software Update Generator
echo ============================================================
echo Working folder: "!CD!"
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not in PATH.
  echo         Install Node.js LTS from https://nodejs.org/ and re-run.
  goto :fail
)

if not exist "package.json" (
  echo [ERROR] package.json was not found in "!CD!".
  echo         Extract the FULL downloaded ZIP folder before running this script.
  goto :fail
)

echo Step 1/2: Creating instant update notification in AppData\Local (~1 second)...
echo.
call node scripts\build-update.mjs --no-build --yes --out-dir "%LOCALAPPDATA%\BFA Academy"
if errorlevel 1 goto :fail

if exist "%LOCALAPPDATA%\BFA Academy\latest-update.json" (
  if not exist "updates" mkdir "updates" >nul 2>nul
  copy /y "%LOCALAPPDATA%\BFA Academy\latest-update.json" "updates\latest-update.json" >nul 2>nul
)

echo.
echo Step 2/2: How would you like to continue?
echo   [1] Notification only - open Programmer Console to review ^(default^)
echo   [2] Full Code Rebuild ^& Stage Bundle ^(adds new buttons/UI to installed app^)
echo   [3] Rebuild full Windows Setup installer ^(.exe^)
echo.
set "CHOICE=1"
set /p "CHOICE=Enter 1, 2, or 3 [1]: "

if "!CHOICE!"=="2" (
  echo.
  echo Running full software code build and staging into AppData\Local...
  call node scripts\build-update.mjs --yes --out-dir "%LOCALAPPDATA%\BFA Academy"
  if errorlevel 1 goto :fail
  pause
  exit /b 0
)

if "!CHOICE!"=="3" (
  echo.
  echo Launching full Windows Setup Builder...
  call scripts\Build-Windows-Setup.bat
  exit /b !errorlevel!
)

echo.
echo ============================================================
echo   DONE! Open SmartCampus -^> Programmer Console -^>
echo   "One-Click Update Package & Online Broadcast"
echo   Use "Send Update Notification to All Directors" to notify.
echo   (Re-run and pick [2] if you want to copy new UI/buttons
echo    into an already-installed Windows desktop app.)
echo ============================================================
echo.
pause
exit /b 0

:fail
echo.
echo ============================================================
echo   STOPPED WITH ERRORS ^(Window kept open so you can read^)
echo ============================================================
echo.
pause
exit /b 1
