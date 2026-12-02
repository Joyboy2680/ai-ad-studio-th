@echo off
chcp 65001 >nul
title AI Ad Studio TH — ติดตั้งให้คอมเป็นเซิร์ฟเวอร์อัตโนมัติ 24 ชม.
echo ============================================================
echo   AI Ad Studio TH — ติดตั้งเซิร์ฟเวอร์รันเบื้องหลังอัตโนมัติ (Windows)
echo ============================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] ไม่พบ Node.js ในเครื่องนี้
  echo กรุณาติดตั้ง Node.js LTS จาก https://nodejs.org ก่อน แล้วรันไฟล์นี้อีกครั้ง
  pause
  exit /b 1
)

set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\" set "APP_DIR=%APP_DIR:~0,-1%"
set "STARTUP_VBS=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\AI-Ad-Studio-TH-Server.vbs"

echo [1/3] กำลังสร้างสคริปต์รันเซิร์ฟเวอร์แบบเงียบ (เปิดอัตโนมัติทุกครั้งที่เปิดคอม)...
(
  echo Set WshShell = CreateObject("WScript.Shell"^)
  echo WshShell.CurrentDirectory = "%APP_DIR%"
  echo WshShell.Run "node ""%APP_DIR%\server\index.mjs""", 0, False
) > "%STARTUP_VBS%"

echo [2/3] กำลังเปิดพอร์ต 3000 ใน Windows Firewall (เพื่อให้มือถือใน Wi-Fi เดียวกันเข้าได้)...
netsh advfirewall firewall show rule name="AI Ad Studio TH Server (Port 3000)" >nul 2>nul
if %errorlevel% neq 0 (
  netsh advfirewall firewall add rule name="AI Ad Studio TH Server (Port 3000)" dir=in action=allow protocol=TCP localport=3000 >nul 2>nul
  if %errorlevel% neq 0 (
    echo [NOTE] ถ้ามือถือใน Wi-Fi เดียวกันเข้าไม่ได้ ให้คลิกขวาไฟล์นี้แล้วเลือก "Run as administrator" เพื่อเปิด Firewall พอร์ต 3000
  ) else (
    echo [OK] เปิด Windows Firewall พอร์ต 3000 เรียบร้อยแล้ว
  )
) else (
  echo [OK] มีกฎ Firewall พอร์ต 3000 อยู่แล้ว
)

echo [3/3] กำลังเริ่มรันเซิร์ฟเวอร์เบื้องหลังทันที...
wscript.exe "%STARTUP_VBS%"
timeout /t 2 /nobreak >nul
start "" http://localhost:3000

echo.
echo ============================================================
echo   ติดตั้งเสร็จสมบูรณ์! คอมเครื่องนี้เป็นเซิร์ฟเวอร์พร้อมใช้งานแล้ว
echo   - เปิดบนคอม: http://localhost:3000
echo   - เปิดบนมือถือ (Wi-Fi เดียวกัน): ดูลิงก์ IP ได้ในหน้า "ตั้งค่า" ของเว็บ
echo   - ครั้งหน้าเปิดคอม เซิร์ฟเวอร์จะทำงานอัตโนมัติทันทีโดยไม่มีหน้าต่างดำ
echo   - หากต้องการหยุด/ถอนการติดตั้ง ให้รันไฟล์ uninstall-windows-server.bat
echo ============================================================
pause
