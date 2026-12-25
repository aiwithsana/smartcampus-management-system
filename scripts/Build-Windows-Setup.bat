@echo off
setlocal enabledelayedexpansion
title SmartCampus - Full PC Setup Installer Builder
cd /d "%~dp0.."

set "CSC_IDENTITY_AUTO_DISCOVERY=false"
set "ELECTRON_BUILDER_ALLOW_UNRESOLVED_DEPENDENCIES=true"

echo ============================================================
echo   SmartCampus Management System - Full PC Setup Builder
echo ============================================================
echo Working folder: "!CD!"
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not in PATH.
  echo         Install Node.js LTS from https://nodejs.org/ and re-run.
  goto :fail
)

for /f "delims=" %%v in ('node -v') do echo Node.js version: %%v
for /f "delims=" %%v in ('npm -v') do echo npm version:     %%v
echo.

if not exist "package.json" (
  echo [ERROR] package.json was not found in "!CD!".
  echo         Make sure you extracted the FULL ZIP folder before running this script.
  goto :fail
)

set "NEED_NPM_INSTALL=0"
if /I "%~1"=="--reinstall" set "NEED_NPM_INSTALL=1"
if not exist "node_modules\vite\package.json" set "NEED_NPM_INSTALL=1"
if not exist "node_modules\react\package.json" set "NEED_NPM_INSTALL=1"
if not exist "node_modules\lucide-react\package.json" set "NEED_NPM_INSTALL=1"
if not exist "node_modules\three\package.json" set "NEED_NPM_INSTALL=1"
if not exist "node_modules\firebase\package.json" set "NEED_NPM_INSTALL=1"

if "!NEED_NPM_INSTALL!"=="1" (
  echo [1/4] Installing project packages ^(--legacy-peer-deps^)...
  call npm install --legacy-peer-deps
  if errorlevel 1 (
    echo [ERROR] Step 1 failed while installing npm packages.
    goto :fail
  )
) else (
  echo [1/4] Project packages already installed ^(keeping local Electron cache intact^).
)

echo.
echo [2/4] Building full production app bundle...
call npm run build
if errorlevel 1 (
  echo [ERROR] Step 2 failed during Vite production build.
  goto :fail
)

echo.
echo [3/4] Checking Electron desktop runtime and Setup Packager...
set "NEED_ELECTRON_STEP=0"
if not exist "node_modules\electron\package.json" set "NEED_ELECTRON_STEP=1"
if not exist "node_modules\electron\dist\electron.exe" set "NEED_ELECTRON_STEP=1"
if not exist "node_modules\electron-builder\package.json" set "NEED_ELECTRON_STEP=1"

if "!NEED_ELECTRON_STEP!"=="1" (
  echo Installing Electron and electron-builder ^(--no-save^)...
  call npm install --no-save --legacy-peer-deps electron electron-builder
  if errorlevel 1 (
    echo [WARN] Primary Electron download timed out or failed; retrying via fast mirror...
    set "ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/"
    set "npm_config_electron_mirror=https://npmmirror.com/mirrors/electron/"
    call npm install --no-save --legacy-peer-deps electron electron-builder
    if errorlevel 1 (
      echo [ERROR] Step 3 failed while downloading Electron / electron-builder.
      echo         Check your internet connection or antivirus and try again.
      goto :fail
    )
  )
) else (
  echo Local Electron runtime already ready in "node_modules\electron\dist".
)

echo.
echo [4/4] Packaging Windows Setup ^(.exe^) using local Electron runtime...
call node scripts\build-desktop.mjs --win --skip-build
if errorlevel 1 (
  echo [ERROR] Step 4 failed while building the Windows .exe installer.
  goto :fail
)

echo.
if exist "release\SmartCampus-Setup-1.0.0.exe" (
  echo Opening "release" folder - double-click "SmartCampus-Setup-1.0.0.exe" to install.
  explorer "release"
) else if exist "release\win-unpacked\SmartCampus.exe" (
  echo Opening "release\win-unpacked" - double-click "SmartCampus.exe" to run directly.
  explorer "release\win-unpacked"
) else if exist "release" (
  explorer "release"
)
echo.
pause
exit /b 0

:fail
echo.
echo ============================================================
echo   BUILD STOPPED WITH ERRORS ^(Window kept open so you can read^)
echo ============================================================
echo Tip: Take a screenshot or copy the error text above.
echo      Or use "scripts\Launch-BFA-Academy-PC.bat" to run directly!
echo.
pause
exit /b 1
