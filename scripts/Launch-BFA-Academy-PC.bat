@echo off
title SmartCampus - Instant PC Desktop ^& LAN Server Launcher
cd /d "%~dp0.."

echo ============================================================
echo   SmartCampus Management System - Instant PC + LAN Launcher
echo ============================================================
echo Working folder: "%CD%"
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed. Download LTS from https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [1/3] Installing packages...
  call npm install --legacy-peer-deps
  if errorlevel 1 (
    echo [ERROR] Package install failed.
    pause
    exit /b 1
  )
)

echo [2/3] Checking production build...
if not exist "dist\index.html" (
  call npm run build
  if errorlevel 1 (
    echo [ERROR] Build failed.
    pause
    exit /b 1
  )
)

echo [3/3] Starting SmartCampus Server on port 3000 (LAN + Live Excel)...
echo Other Wi-Fi/LAN devices can open: http://YOUR-PC-IP:3000
echo Keep this black window minimized while using the software.
echo.

start "" cmd /c "timeout /t 3 >nul && (msedge --app=http://localhost:3000 2>nul || chrome --app=http://localhost:3000 2>nul || start http://localhost:3000)"
call npm run dev
pause
