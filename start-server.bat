@echo off
chcp 65001 >nul
title AI Ad Studio TH — Standalone Server
echo ============================================================
echo   AI Ad Studio TH — Starting Standalone Server (Port 3000)
echo ============================================================
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] ไม่พบ Node.js ในเครื่อง กรุณาติดตั้ง Node.js 22 จาก https://nodejs.org
  pause
  exit /b 1
)
start "" http://localhost:3000
node "%~dp0server\index.mjs"
pause
