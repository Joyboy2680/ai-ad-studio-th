@echo off
chcp 65001 >nul
title AI Ad Studio TH — PC Web Server (Port 3000)
echo ============================================================
echo   AI Ad Studio TH — เปิดคอมเครื่องนี้เป็นเว็บเซิร์ฟเวอร์
echo ============================================================
echo.
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] ไม่พบ Node.js ในเครื่องนี้
  echo กรุณาดาวน์โหลดและติดตั้ง Node.js LTS จาก https://nodejs.org
  echo แล้วดับเบิลคลิกไฟล์ start-server.bat นี้อีกครั้ง
  echo.
  pause
  exit /b 1
)

echo [OK] พบ Node.js แล้ว — กำลังเปิดเซิร์ฟเวอร์บนพอร์ต 3000...
echo [TIP] อย่าปิดหน้าต่างนี้ระหว่างใช้งานเว็บ (หากต้องการให้รันเงียบๆ อัตโนมัติตอนเปิดเครื่อง ให้ใช้ไฟล์ install-windows-server.bat)
echo.

start "" /B cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:3000"
node "%~dp0server\index.mjs"
pause
