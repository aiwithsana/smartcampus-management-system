#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

echo "============================================================"
echo "  SmartCampus - One-Click Update Notification Generator"
echo "============================================================"

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js is required. Install LTS from https://nodejs.org/"
  exit 1
fi

if [ ! -f "package.json" ]; then
  echo "[ERROR] package.json not found. Extract the full ZIP folder first."
  exit 1
fi

node scripts/build-update.mjs "$@"

echo ""
echo "[DONE] Open SmartCampus on your laptop -> Programmer Console"
echo "       to approve with your Programmer Password and broadcast online."
