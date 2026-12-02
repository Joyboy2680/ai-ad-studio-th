@echo off
chcp 65001 >nul
title AI Ad Studio TH — หยุดและถอนเซิร์ฟเวอร์อัตโนมัติ
echo ============================================================
echo   AI Ad Studio TH — หยุดเซิร์ฟเวอร์และยกเลิกการรันอัตโนมัติ
echo ============================================================
echo.

set "STARTUP_VBS=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\AI-Ad-Studio-TH-Server.vbs"
if exist "%STARTUP_VBS%" (
  del /f /q "%STARTUP_VBS%"
  echo [OK] ลบสคริปต์เปิดอัตโนมัติออกจาก Windows Startup แล้ว
) else (
  echo [INFO] ไม่พบสคริปต์เปิดอัตโนมัติใน Windows Startup
)

echo กำลังปิดโปรเซสเซิร์ฟเวอร์บนพอร์ต 3000 (ถ้ามี)...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000" ^| findstr "LISTENING"') do (
  taskkill /F /PID %%a >nul 2>nul
)

echo [OK] หยุดการทำงานของเซิร์ฟเวอร์เรียบร้อยแล้ว
pause
