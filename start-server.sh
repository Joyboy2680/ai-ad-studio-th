#!/usr/bin/env bash
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] ไม่พบ Node.js กรุณาติดตั้ง Node.js 22 จาก https://nodejs.org"
  exit 1
fi
exec node "$DIR/server/index.mjs"
