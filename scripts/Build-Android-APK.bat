@echo off
setlocal EnableExtensions
title SmartCampus - Build Android APK (Free Stores)
cd /d "%~dp0\.."

echo ============================================================
echo   SmartCampus Android APK Builder ($0 Free Store Upload)
echo   For: Samsung Galaxy Store, Uptodown, Huawei AppGallery,
echo        Aptoide, and Softonic
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed. Download LTS from https://nodejs.org
  pause
  exit /b 1
)

echo [1/4] Building latest SmartCampus web bundle (dist/)...
call npm run build
if errorlevel 1 (
  echo [ERROR] Web build failed. Fix any build errors and retry.
  pause
  exit /b 1
)

if not exist "node_modules\@capacitor\android" (
  echo [2/4] Installing Capacitor Android tools (one-time setup)...
  call npm install --no-save --legacy-peer-deps @capacitor/core@7 @capacitor/cli@7 @capacitor/android@7
  if errorlevel 1 (
    echo [ERROR] Failed to install Capacitor packages. Check your internet connection.
    pause
    exit /b 1
  )
) else (
  echo [2/4] Capacitor Android tools already installed.
)

if not exist "android" (
  echo [3/4] Creating Android project folder (one-time setup)...
  call npx cap add android
  if errorlevel 1 (
    echo [ERROR] Failed to initialize Android project.
    pause
    exit /b 1
  )
) else (
  echo [3/4] Syncing latest dist/ bundle into Android project...
  call npx cap sync android
  if errorlevel 1 (
    echo [ERROR] Failed to sync Android project.
    pause
    exit /b 1
  )
)

echo.
echo [4/4] Next steps to get your signed APK:
echo   - If Android Studio is installed, opening it now...
echo   - In Android Studio click: Build ^> Generate Signed Bundle / APK ^> APK
echo   - Save your keystore password safely so you can upload future updates!
echo   - Upload the generated app-release.apk to:
echo       * Samsung Galaxy Store (free): https://seller.samsungapps.com
echo       * Uptodown (free):             https://developers.uptodown.com
echo       * Huawei AppGallery (free):    https://developer.huawei.com
echo       * Aptoide (free):              https://www.aptoide.com/developers
echo       * Softonic (free):             https://publish.softonic.com
echo.
call npx cap open android 2>nul
if errorlevel 1 (
  echo [INFO] Android Studio was not found automatically.
  echo Install Android Studio (free) from https://developer.android.com/studio
  echo then open the "android" folder in this project and build your APK.
)
pause
