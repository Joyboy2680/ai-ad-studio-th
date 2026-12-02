# AI Ad Studio TH — Standalone Server Edition (`server/index.mjs`)

รัน **AI Ad Studio TH** เป็นเซิร์ฟเวอร์เต็มรูปแบบ **ไม่ต้องลงแพ็กเกจเพิ่ม (`0 dependencies`)** ใช้ได้ทั้งบนคอมพิวเตอร์, เปิดจากมือถือใน Wi-Fi เดียวกัน, Docker, Render, Railway หรือ VPS

## 1. รันบนเครื่องตัวเอง / แชร์เปิดจากมือถือใน Wi-Fi เดียวกัน
- **Windows:** ดับเบิลคลิกไฟล์ `start-server.bat`
- **Mac / Linux / Terminal:**
  ```bash
  node server/index.mjs
  ```
- เปิดบนคอม: `http://localhost:3000`
- เปิดบนมือถือ: ดูลิงก์ `Mobile: http://192.168.x.x:3000` ที่แสดงในหน้าต่าง Terminal

## 2. รันด้วย Docker (VPS / Cloud)
```bash
docker build -f server/Dockerfile -t ai-ad-studio-th-server .
docker run -d -p 3000:3000 -v $(pwd)/data:/app/data --name ai-ad-studio-th ai-ad-studio-th-server
```

## 3. API ที่พร้อมใช้งานบนเซิร์ฟเวอร์
- `GET /api/health` / `GET /api/status` — สถานะเซิร์ฟเวอร์ & จำนวนข้อมูลในฐานข้อมูล
- `GET /api/fetch-product?url=...` — ดึงข้อมูล & รูปสินค้าจริงแบบไม่ติด CORS
- `GET /api/proxy-image?url=...` — โหลดรูปสินค้าจริงข้ามโดเมนเข้า Canvas
- `GET /api/search-trends?q=...` — ดึงเทรนด์สินค้าจริงฟรี (ไม่ใช้โควตา API)
- `GET /api/exports/latest.csv` — ดาวน์โหลดไฟล์ `.CSV` สินค้าขายดีล่าสุด (อัปเดตอัตโนมัติทุก 1 นาที)
- `GET /api/db` / `POST /api/db/record` — ฐานข้อมูลถาวร `data/studio-db.json`
- `GET /api/logs` / `POST /api/logs` — บันทึกประวัติการทำงาน `data/activity.log.jsonl`
