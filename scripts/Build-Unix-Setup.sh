#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

echo "============================================================"
echo "  SmartCampus Management System - Full PC Setup Builder"
echo "============================================================"

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js is required. Install LTS from https://nodejs.org/"
  exit 1
fi

if [ ! -d node_modules ] || [ ! -d node_modules/vite ]; then
  echo "[1/4] Installing dependencies..."
  npm install --legacy-peer-deps
fi

echo "[2/4] Building production bundle..."
npm run build

echo "[3/4] Ensuring Electron & Electron-Builder..."
if [ ! -f node_modules/electron/package.json ] || [ ! -f node_modules/electron-builder/cli.js ]; then
  npm install --no-save --legacy-peer-deps electron electron-builder
fi

OS="$(uname -s)"
echo "[4/4] Building Setup Package for $OS..."
if [ "$OS" = "Darwin" ]; then
  node scripts/build-desktop.mjs --mac --skip-build
elif [ "$OS" = "Linux" ]; then
  node scripts/build-desktop.mjs --linux --skip-build
else
  node scripts/build-desktop.mjs --win --skip-build
fi

echo "[SUCCESS] Setup package created in ./release/"
ls -lh release/
