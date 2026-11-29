# AI Ad Studio TH — Standalone Desktop Program

สร้างและรัน **AI Ad Studio TH (Google Flow Edition)** เป็นโปรแกรมแยกบนคอมพิวเตอร์ (Windows `.exe` / macOS `.dmg`)

## 1. ดาวน์โหลดไฟล์โปรแกรม `.exe` สำเร็จรูป (แนะนำ)
ไปที่หน้า **Releases** ของ GitHub Repository:
- https://github.com/Joyboy2680/ai-ad-studio-th/releases/latest
- ดาวน์โหลดไฟล์ **`AI-Ad-Studio-TH-Portable.exe`** แล้วดับเบิลคลิกเปิดใช้งานได้ทันที (ไม่ต้องติดตั้ง)

## 2. สั่ง Build เองในเครื่อง (Windows / Mac)
```bash
cd desktop-app
npm install

# เปิดรันทดสอบทันที
npm start

# สร้างไฟล์โปรแกรม Windows (.exe Portable)
npm run build:win

# สร้างไฟล์โปรแกรม macOS (.dmg)
npm run build:mac
```
ไฟล์โปรแกรมที่สร้างเสร็จจะอยู่ใน `desktop-app/dist/`
