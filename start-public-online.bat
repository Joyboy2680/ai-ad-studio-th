@echo off
chcp 65001 >nul
title AI Ad Studio TH — เปิดออนไลน์ออกเน็ต (HTTPS ผ่าน Cloudflare Tunnel)
echo ============================================================
echo   AI Ad Studio TH — แชร์เว็บจากคอมเครื่องนี้ออกอินเทอร์เน็ต (ฟรี HTTPS)
echo ============================================================
echo.
echo [INFO] ตรวจสอบว่าเซิร์ฟเวอร์บนพอร์ต 3000 กำลังทำงานอยู่หรือไม่...
netstat -ano | findstr ":3000" | findstr "LISTENING" >nul 2>nul
if %errorlevel% neq 0 (
  echo [INFO] ยังไม่ได้เปิดเซิร์ฟเวอร์ — กำลังเปิดเซิร์ฟเวอร์พอร์ต 3000 ให้ก่อน...
  start "AI Ad Studio TH Server" /MIN cmd /c "node ""%~dp0server\index.mjs"""
  timeout /t 2 /nobreak >nul
)

where cloudflared >nul 2>nul
if %errorlevel% neq 0 (
  echo [INFO] ยังไม่ได้ติดตั้ง cloudflared — กำลังติดตั้งผ่าน winget ให้ฟรี...
  winget install --id Cloudflare.cloudflared -e --accept-package-agreements --accept-source-agreements
  if %errorlevel% neq 0 (
    echo [ERROR] ติดตั้งอัตโนมัติไม่สำเร็จ กรุณาดาวน์โหลด cloudflared จาก:
    echo https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
    pause
    exit /b 1
  )
)

echo.
echo [OK] กำลังสร้างลิงก์ HTTPS สาธารณะ (https://xxxx.trycloudflare.com)...
echo      นำลิงก์ที่ได้ไปเปิดบนมือถือ 4G/5G จากที่ไหนก็ได้ทั่วโลก!
echo      (ไม่ต้องตั้งค่า Router / ไม่ต้อง Forward Port)
echo.
cloudflared tunnel --url http://localhost:3000
pause
