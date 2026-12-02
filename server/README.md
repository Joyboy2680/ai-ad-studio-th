# AI Ad Studio TH — เปลี่ยนคอมพิวเตอร์เครื่องนี้เป็นเว็บเซิร์ฟเวอร์ (`server/index.mjs`)

รัน **AI Ad Studio TH** บนคอมพิวเตอร์ของคุณเองเป็นเซิร์ฟเวอร์เต็มรูปแบบ **ไม่ต้องลงแพ็กเกจเพิ่ม (`0 dependencies`)** ใช้งานได้ทั้งบนคอม, มือถือใน Wi-Fi เดียวกัน และเปิดออนไลน์ผ่าน HTTPS ออกนอกบ้านได้ฟรี

## วิธีเริ่มต้น (Windows)
1. ติดตั้ง **Node.js (LTS)** จาก [https://nodejs.org](https://nodejs.org) (ทำครั้งเดียว)
2. ดาวน์โหลดโค้ดโปรเจกต์ลงคอม:
   ```bash
   git clone https://github.com/Joyboy2680/ai-ad-studio-th.git
   ```
   *(หรือกดปุ่ม `Code -> Download ZIP` จาก GitHub แล้วแตกไฟล์)*
3. เลือกโหมดที่ต้องการรันได้เลย:
   - **โหมด 1 — เปิดใช้งานทั่วไป (ดับเบิลคลิก `start-server.bat`):**
     เปิดเซิร์ฟเวอร์บนพอร์ต `3000` และเปิดเว็บ `http://localhost:3000` อัตโนมัติ พร้อมแสดงลิงก์ `http://192.168.x.x:3000` สำหรับเปิดบนมือถือใน Wi-Fi เดียวกัน
   - **โหมด 2 — เปิดคอมเป็นเซิร์ฟเวอร์ 24 ชม. อัตโนมัติ (คลิกขวา `install-windows-server.bat` -> Run as administrator):**
     เปิด Firewall พอร์ต `3000` + รันเซิร์ฟเวอร์เงียบๆ เบื้องหลังอัตโนมัติทุกครั้งที่เปิดคอม (ไม่ต้องเปิดหน้าต่างดำทิ้งไว้) — หากต้องการหยุดใช้ `uninstall-windows-server.bat`
   - **โหมด 3 — เปิดให้เข้าจากนอกบ้านผ่าน 4G/5G (ดับเบิลคลิก `start-public-online.bat`):**
     สร้างลิงก์ **HTTPS ฟรี (`https://xxxx.trycloudflare.com`)** ผ่าน Cloudflare Tunnel โดยไม่ต้องตั้งค่า Router หรือ Forward Port

## วิธีเริ่มต้น (Mac / Linux)
```bash
chmod +x start-server.sh
./start-server.sh
```

## รันด้วย Docker (VPS / Home Lab)
```bash
docker build -f server/Dockerfile -t ai-ad-studio-th-server .
docker run -d -p 3000:3000 -v $(pwd)/data:/app/data --name ai-ad-studio-th ai-ad-studio-th-server
```

## API ที่พร้อมใช้งานบนเซิร์ฟเวอร์
- `GET /api/health` / `GET /api/status` — สถานะเซิร์ฟเวอร์, ลิงก์ LAN สำหรับมือถือ & จำนวนข้อมูลในฐานข้อมูล
- `GET /api/fetch-product?url=...` — ดึงข้อมูล & รูปสินค้าจริงแบบไม่ติด CORS
- `GET /api/proxy-image?url=...` — โหลดรูปสินค้าจริงข้ามโดเมนเข้า Canvas
- `GET /api/search-trends?q=...` — ดึงเทรนด์สินค้าจริงฟรี (ไม่ใช้โควตา API)
- `GET /api/exports/latest.csv` — ดาวน์โหลดไฟล์ `.CSV` สินค้าขายดีล่าสุด (อัปเดตอัตโนมัติทุก 1 นาที)
- `GET /api/db` / `POST /api/db/record` — ฐานข้อมูลถาวร `data/studio-db.json`
- `GET /api/logs` / `POST /api/logs` — บันทึกประวัติการทำงาน `data/activity.log.jsonl`
