const { app, BrowserWindow, shell, Menu, clipboard } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp'
};

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/* ==========================================================================
   Persistent Local Database (studio-db.json), Activity Log (activity.log.jsonl)
   & Auto-CSV Sync Folder (%USERPROFILE%/Documents/AI-Ad-Studio-TH/)
   ========================================================================== */

let DATA_DIR = '';
let EXPORTS_DIR = '';
let WATCH_CSV_DIR = '';
let DB_FILE = '';
let LOG_FILE = '';

function initDataDirectories() {
  const baseDocs = app.isReady() ? app.getPath('documents') : path.join(require('node:os').homedir(), 'Documents');
  DATA_DIR = path.join(baseDocs, 'AI-Ad-Studio-TH');
  EXPORTS_DIR = path.join(DATA_DIR, 'exports');
  WATCH_CSV_DIR = path.join(DATA_DIR, 'watch-csv');
  DB_FILE = path.join(DATA_DIR, 'studio-db.json');
  LOG_FILE = path.join(DATA_DIR, 'activity.log.jsonl');

  for (const dir of [DATA_DIR, EXPORTS_DIR, WATCH_CSV_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  if (!fs.existsSync(DB_FILE)) {
    writeDatabase({
      version: '1.2.0',
      updatedAt: new Date().toISOString(),
      settings: {
        autoSyncEnabled: true,
        syncIntervalMs: 60000,
        syncSourceUrl: '',
        geminiAutoSubmit: true
      },
      lastSyncAt: null,
      lastCsvPath: '',
      products: [],
      campaigns: [],
      generations: []
    });
  }
}

function readDatabase() {
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      version: '1.2.0',
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      settings: {
        autoSyncEnabled: true,
        syncIntervalMs: 60000,
        syncSourceUrl: '',
        geminiAutoSubmit: true,
        ...(parsed.settings || {})
      },
      lastSyncAt: parsed.lastSyncAt || null,
      lastCsvPath: parsed.lastCsvPath || '',
      products: Array.isArray(parsed.products) ? parsed.products : [],
      campaigns: Array.isArray(parsed.campaigns) ? parsed.campaigns : [],
      generations: Array.isArray(parsed.generations) ? parsed.generations : []
    };
  } catch {
    return {
      version: '1.2.0',
      updatedAt: new Date().toISOString(),
      settings: {
        autoSyncEnabled: true,
        syncIntervalMs: 60000,
        syncSourceUrl: '',
        geminiAutoSubmit: true
      },
      lastSyncAt: null,
      lastCsvPath: '',
      products: [],
      campaigns: [],
      generations: []
    };
  }
}

function writeDatabase(db) {
  db.updatedAt = new Date().toISOString();
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

function appendActivityLog(action, summary, meta = {}) {
  const entry = {
    ts: new Date().toISOString(),
    action: String(action || 'EVENT'),
    summary: String(summary || ''),
    meta
  };
  try {
    fs.appendFileSync(LOG_FILE, `${JSON.stringify(entry)}\n`, 'utf8');
  } catch {
    /* ignore */
  }
  return entry;
}

function readRecentLogs(limit = 50) {
  try {
    if (!fs.existsSync(LOG_FILE)) return [];
    const lines = fs.readFileSync(LOG_FILE, 'utf8').trim().split(/\r?\n/).filter(Boolean);
    return lines
      .slice(-limit)
      .reverse()
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return { ts: '', action: 'RAW', summary: l, meta: {} };
        }
      });
  } catch {
    return [];
  }
}

function escapeCsvField(val) {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function exportProductsToCsvFile(products) {
  const header = ['name', 'platform', 'categoryLabel', 'price', 'commissionPct', 'sales', 'growth7d', 'viralScore', 'url', 'hookIdea', 'updatedAt'];
  const rows = [header.join(',')];
  const nowIso = new Date().toISOString();
  for (const p of products || []) {
    rows.push(
      [
        p.name,
        p.platform || 'TikTok Shop',
        p.categoryLabel || '',
        p.price || 0,
        p.commissionPct || 15,
        p.sales || 0,
        p.growth7d || 0,
        p.viralScore || 90,
        p.url || '',
        p.hookIdea || '',
        p.updatedAt || nowIso
      ]
        .map(escapeCsvField)
        .join(',')
    );
  }
  const csvContent = `\uFEFF${rows.join('\n')}\n`;
  const latestPath = path.join(EXPORTS_DIR, 'trending-products-latest.csv');
  const dayTag = nowIso.slice(0, 10);
  const dailyPath = path.join(EXPORTS_DIR, `trending-products-${dayTag}.csv`);
  fs.writeFileSync(latestPath, csvContent, 'utf8');
  fs.writeFileSync(dailyPath, csvContent, 'utf8');
  return latestPath;
}

function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseCsvItems(csvText) {
  const lines = String(csvText || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const findCol = (patterns) => headers.findIndex((h) => patterns.some((p) => h.includes(p)));
  const nameIdx = findCol(['name', 'title', 'product', 'สินค้า', 'ชื่อ']);
  if (nameIdx === -1) return [];
  const priceIdx = findCol(['price', 'ราคา']);
  const salesIdx = findCol(['sales', 'sold', 'order', 'ยอดขาย', 'ขายแล้ว']);
  const commIdx = findCol(['comm', 'rate', 'คอม']);
  const urlIdx = findCol(['url', 'link', 'ลิงก์']);
  const platIdx = findCol(['platform', 'shop', 'แพลตฟอร์ม']);

  const parseNum = (v, fb) => {
    const s = String(v || '').replace(/[,฿%\s]/g, '').toLowerCase();
    if (!s) return fb;
    if (s.endsWith('k')) return Math.round(parseFloat(s) * 1000) || fb;
    const n = parseFloat(s.replace(/[^\d.]/g, ''));
    return Number.isFinite(n) ? Math.round(n) : fb;
  };

  const out = [];
  for (let r = 1; r < lines.length && out.length < 60; r += 1) {
    const cols = splitCsvLine(lines[r]);
    const name = (cols[nameIdx] || '').trim();
    if (!name) continue;
    const price = priceIdx >= 0 ? parseNum(cols[priceIdx], 199) : 199;
    const sales = salesIdx >= 0 ? parseNum(cols[salesIdx], 600) : 600;
    const commissionPct = commIdx >= 0 ? parseNum(cols[commIdx], 15) : 15;
    const url = urlIdx >= 0 ? (cols[urlIdx] || '').trim() : '';
    const rawPlat = platIdx >= 0 ? (cols[platIdx] || '').toLowerCase() : url.toLowerCase();
    const platform = rawPlat.includes('shopee') ? 'Shopee' : rawPlat.includes('lazada') ? 'Lazada' : 'TikTok Shop';
    out.push({
      id: `csv_${Buffer.from(name).toString('base64').slice(0, 12)}`,
      isCustom: true,
      isImported: true,
      name,
      category: 'beauty',
      categoryLabel: 'Auto-CSV Sync',
      platform,
      price,
      priceText: `ราคา ฿${price.toLocaleString('th-TH')}`,
      commissionPct,
      sales,
      growth7d: 115,
      viralScore: sales >= 5000 ? 96 : 91,
      emoji: '📄',
      benefits: `${name} (ซิงก์อัตโนมัติจาก CSV • ยอดขาย ${sales.toLocaleString('th-TH')} ชิ้น)`,
      audience: 'กลุ่มลูกค้าออนไลน์สายช้อปในไทย',
      appearance: name,
      hookIdea: `ตัวนี้กำลังขายดีมาก ยอดขาย ${sales.toLocaleString('th-TH')} ชิ้นแล้ว!`,
      recommendedStyle: 'fast-hands-on',
      url,
      updatedAt: new Date().toISOString()
    });
  }
  return out;
}

async function runAutoCsvSync(reason = 'auto-1min') {
  const db = readDatabase();
  const importedFromWatch = [];

  // 1) Scan local watch-csv folder for any .csv files dropped by the user
  try {
    const files = fs.readdirSync(WATCH_CSV_DIR).filter((f) => f.toLowerCase().endsWith('.csv'));
    for (const f of files) {
      const text = fs.readFileSync(path.join(WATCH_CSV_DIR, f), 'utf8');
      const items = parseCsvItems(text);
      importedFromWatch.push(...items);
    }
  } catch {
    /* ignore */
  }

  // 2) If user configured a syncSourceUrl (CSV or product page URL), fetch it cleanly
  const sourceUrl = (db.settings?.syncSourceUrl || '').trim();
  const fetchedRemote = [];
  if (sourceUrl && /^https?:\/\//i.test(sourceUrl)) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const resp = await fetch(sourceUrl, {
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8' }
      });
      clearTimeout(timer);
      if (resp.ok) {
        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        const text = await resp.text();
        if (ct.includes('csv') || sourceUrl.toLowerCase().includes('.csv') || (!text.trim().startsWith('<') && text.includes(','))) {
          fetchedRemote.push(...parseCsvItems(text));
        } else {
          const parsed = parseProductHtml(text, resp.url || sourceUrl);
          if (parsed.title && !parsed.blockedReason) {
            fetchedRemote.push({
              id: `sync_${Date.now()}`,
              isLive: true,
              name: parsed.title,
              category: 'beauty',
              categoryLabel: 'Auto-Sync Web',
              platform: sourceUrl.includes('shopee') ? 'Shopee' : sourceUrl.includes('lazada') ? 'Lazada' : 'TikTok Shop',
              price: parseInt(String(parsed.price || '299').replace(/[^\d]/g, ''), 10) || 299,
              priceText: parsed.price || 'ราคาตามหน้าเว็บ',
              commissionPct: 15,
              sales: 1000,
              growth7d: 120,
              viralScore: 93,
              emoji: '🌐',
              imageUrl: parsed.imageUrls?.[0] || '',
              benefits: parsed.description || parsed.title,
              audience: 'ลูกค้าออนไลน์ในไทย',
              appearance: parsed.title,
              hookIdea: `อัปเดตสดจากหน้าสินค้าขายดี: ${parsed.title}`,
              recommendedStyle: 'fast-hands-on',
              url: sourceUrl,
              updatedAt: new Date().toISOString()
            });
          }
        }
      }
    } catch {
      /* ignore network errors during background sync */
    }
  }

  // Merge newly synced items into db.products (deduped by normalized name)
  const mergedMap = new Map();
  for (const item of [...fetchedRemote, ...importedFromWatch, ...(db.products || [])]) {
    if (!item?.name) continue;
    const key = item.name.trim().toLowerCase();
    if (!mergedMap.has(key)) mergedMap.set(key, item);
  }
  const mergedProducts = Array.from(mergedMap.values()).slice(0, 100);
  db.products = mergedProducts;
  db.lastSyncAt = new Date().toISOString();
  db.lastCsvPath = exportProductsToCsvFile(mergedProducts);
  writeDatabase(db);

  appendActivityLog(
    'AUTO_SYNC_CSV',
    `ซิงก์ & เซฟไฟล์ .CSV อัตโนมัติ (${reason}) — ทั้งหมด ${mergedProducts.length} รายการ`,
    {
      reason,
      watchImported: importedFromWatch.length,
      remoteFetched: fetchedRemote.length,
      csvPath: db.lastCsvPath
    }
  );

  return {
    ok: true,
    totalProducts: mergedProducts.length,
    watchImported: importedFromWatch.length,
    remoteFetched: fetchedRemote.length,
    lastSyncAt: db.lastSyncAt,
    lastCsvPath: db.lastCsvPath
  };
}

let syncTimer = null;
function restartAutoSyncScheduler() {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
  const db = readDatabase();
  if (db.settings?.autoSyncEnabled !== false) {
    const intervalMs = Math.max(30000, Number(db.settings?.syncIntervalMs) || 60000);
    syncTimer = setInterval(() => {
      runAutoCsvSync('auto-1min').catch(() => {});
    }, intervalMs);
  }
}

/* ==========================================================================
   Persistent Gemini Automation Window (Auto-Paste & Auto-Click Generate)
   ========================================================================== */

let geminiWin = null;

async function launchGeminiAutomation({ prompt, mode = 'image', productName = '', autoSubmit = true }) {
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) {
    return { ok: false, error: 'Prompt ว่างเปล่า' };
  }

  clipboard.writeText(cleanPrompt);

  if (!geminiWin || geminiWin.isDestroyed()) {
    geminiWin = new BrowserWindow({
      width: 1200,
      height: 820,
      title: 'Gemini Studio — AI Ad Studio TH Automation',
      backgroundColor: '#0b0e16',
      webPreferences: {
        partition: 'persist:gemini',
        contextIsolation: true,
        nodeIntegration: false
      }
    });
    geminiWin.on('closed', () => {
      geminiWin = null;
    });
  }

  geminiWin.show();
  geminiWin.focus();

  const currentUrl = geminiWin.webContents.getURL() || '';
  if (!currentUrl.startsWith('https://gemini.google.com')) {
    await geminiWin.loadURL('https://gemini.google.com/app');
    await new Promise((r) => setTimeout(r, 2200));
  } else {
    await new Promise((r) => setTimeout(r, 450));
  }

  // Safely inject prompt into Gemini's rich input editor & optionally click Send
  const escapedPrompt = JSON.stringify(cleanPrompt);
  const shouldSubmit = Boolean(autoSubmit);
  let injectResult = { pasted: false, submitted: false, needsLogin: false };

  try {
    injectResult = await geminiWin.webContents.executeJavaScript(`(async () => {
      const promptText = ${escapedPrompt};
      const shouldSubmit = ${shouldSubmit};
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));

      const findEditor = () =>
        document.querySelector('rich-textarea .ql-editor[contenteditable="true"]') ||
        document.querySelector('.ql-editor[contenteditable="true"]') ||
        document.querySelector('div[contenteditable="true"][role="textbox"]') ||
        document.querySelector('textarea');

      let editor = null;
      for (let i = 0; i < 16; i++) {
        editor = findEditor();
        if (editor) break;
        await wait(350);
      }

      if (!editor) {
        return { pasted: false, submitted: false, needsLogin: true };
      }

      editor.focus();
      if (editor.tagName === 'TEXTAREA') {
        editor.value = promptText;
        editor.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        editor.textContent = '';
        const inserted = document.execCommand('insertText', false, promptText);
        if (!inserted) {
          editor.textContent = promptText;
          editor.dispatchEvent(new InputEvent('input', { bubbles: true, data: promptText }));
        }
      }

      await wait(450);

      let submitted = false;
      if (shouldSubmit) {
        const sendBtn =
          document.querySelector('button.send-button:not([disabled])') ||
          document.querySelector('button[aria-label*="Send"]:not([disabled])') ||
          document.querySelector('button[aria-label*="ส่ง"]:not([disabled])') ||
          document.querySelector('button[mattooltip*="Send"]:not([disabled])');
        if (sendBtn) {
          sendBtn.click();
          submitted = true;
        }
      }
      return { pasted: true, submitted, needsLogin: false };
    })()`);
  } catch {
    injectResult = { pasted: false, submitted: false, needsLogin: true };
  }

  // Record generation inside local database + activity log
  const db = readDatabase();
  db.generations.unshift({
    id: `gen_${Date.now()}`,
    ts: new Date().toISOString(),
    mode,
    productName,
    promptPreview: cleanPrompt.slice(0, 180),
    pasted: injectResult.pasted,
    submitted: injectResult.submitted,
    needsLogin: injectResult.needsLogin
  });
  db.generations = db.generations.slice(0, 200);
  writeDatabase(db);

  appendActivityLog(
    mode === 'video' ? 'GEMINI_VIDEO_AUTO' : 'GEMINI_IMAGE_AUTO',
    injectResult.submitted
      ? `เปิด Gemini วาง Prompt และกดสร้าง (${mode === 'video' ? 'วิดีโอ' : 'รูปภาพ'}) อัตโนมัติสำเร็จ`
      : injectResult.pasted
      ? `เปิด Gemini และวาง Prompt (${mode}) ให้แล้ว`
      : `เปิดหน้าต่าง Gemini แล้ว (รอผู้ใช้ล็อกอิน Google ครั้งแรก • คัดลอก Prompt ไว้ในคลิปบอร์ดแล้ว)`,
    { productName, mode, ...injectResult }
  );

  return { ok: true, ...injectResult };
}

/* ==========================================================================
   Native Zero-CORS Product Fetcher & Image Proxy
   ========================================================================== */

function resolveWebRoot() {
  const bundled = path.join(__dirname, 'web');
  if (fs.existsSync(path.join(bundled, 'index.html'))) {
    return bundled;
  }
  return path.resolve(__dirname, '..');
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 5_000_000) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function resolveAbsUrl(raw, base) {
  try {
    const u = new URL(raw, base);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
  } catch {
    /* ignore */
  }
  return '';
}

function detectGateOrBlock(title, htmlText) {
  const lower = `${title || ''} ${(htmlText || '').slice(0, 2500)}`.toLowerCase();
  if (
    lower.includes('captcha') ||
    lower.includes('verify you are human') ||
    (lower.includes('cloudflare') && lower.includes('challenge')) ||
    lower.includes('robot check')
  ) {
    return 'หน้าเว็บปลายทางมีระบบยืนยันตัวตน/CAPTCHA จึงไม่สามารถดึงข้อมูลอัตโนมัติได้';
  }
  if (/เข้าสู่ระบบ\s*\|?\s*shopee|login\s*-\s*shopee|เข้าสู่ระบบ.*lazada/i.test(title || '')) {
    return 'หน้าเว็บปลายทางบังคับให้เข้าสู่ระบบก่อนดูสินค้า';
  }
  return '';
}

function parseProductHtml(html, baseUrl) {
  const result = { title: '', description: '', price: '', imageUrls: [], blockedReason: '' };
  if (!html || typeof html !== 'string') return result;

  const seenImgs = new Set();
  const addImg = (u) => {
    const abs = resolveAbsUrl(u, baseUrl);
    if (!abs || seenImgs.has(abs)) return;
    if (/favicon|logo|sprite|icon|avatar|placeholder|pixel|1x1/i.test(abs)) return;
    seenImgs.add(abs);
    result.imageUrls.push(abs);
  };

  const getMeta = (prop) => {
    const re = new RegExp(
      `<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`,
      'i'
    );
    const m = html.match(re);
    return (m?.[1] || m?.[2] || '').trim();
  };

  result.title = getMeta('og:title') || getMeta('twitter:title');
  if (!result.title) {
    const tMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (tMatch) result.title = tMatch[1].trim();
  }
  result.description = getMeta('og:description') || getMeta('description') || getMeta('twitter:description');

  const ogImg = getMeta('og:image') || getMeta('og:image:secure_url') || getMeta('twitter:image');
  if (ogImg) addImg(ogImg);

  const metaPrice = getMeta('product:price:amount') || getMeta('og:price:amount');
  if (metaPrice) result.price = `฿${metaPrice}`;

  const ldRegex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = ldRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const nodes = Array.isArray(parsed) ? parsed : parsed?.['@graph'] ? parsed['@graph'] : [parsed];
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        const typeStr = Array.isArray(node['@type']) ? node['@type'].join(',') : String(node['@type'] || '');
        if (/product/i.test(typeStr)) {
          if (!result.title && node.name) result.title = String(node.name).trim();
          if (!result.description && node.description) result.description = String(node.description).trim();
          const offers = Array.isArray(node.offers) ? node.offers[0] : node.offers;
          if (!result.price && offers?.price) result.price = `฿${offers.price}`;
          const imgs = Array.isArray(node.image) ? node.image : node.image ? [node.image] : [];
          for (const im of imgs) {
            if (typeof im === 'string') addImg(im);
            else if (im?.url) addImg(im.url);
          }
        }
      }
    } catch {
      /* ignore */
    }
  }

  const imgRegex = /<img[^>]+(?:src|data-src|data-original)=["']([^"']+)["'][^>]*>/gi;
  let imMatch;
  while ((imMatch = imgRegex.exec(html)) !== null && result.imageUrls.length < 8) {
    addImg(imMatch[1]);
  }

  if (!result.price) {
    const priceMatch = html.match(/฿\s?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?)/);
    if (priceMatch) result.price = `฿${priceMatch[1]}`;
  }

  result.blockedReason = detectGateOrBlock(result.title, html);
  return result;
}

async function fetchProductWithHiddenWindow(targetUrl) {
  return new Promise((resolve) => {
    let settled = false;
    const win = new BrowserWindow({
      width: 1280,
      height: 840,
      show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    });

    const finish = (data) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        if (!win.isDestroyed()) win.destroy();
      } catch {
        /* ignore */
      }
      resolve(data);
    };

    const timer = setTimeout(() => finish(null), 8500);
    win.webContents.setUserAgent(BROWSER_UA);
    win.webContents.on('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 1400));
      try {
        const extracted = await win.webContents.executeJavaScript(`(() => {
          const getMeta = (sel) => document.querySelector(sel)?.getAttribute('content')?.trim() || '';
          const title = getMeta('meta[property="og:title"]') || document.querySelector('h1')?.textContent?.trim() || document.title || '';
          const description = getMeta('meta[property="og:description"]') || getMeta('meta[name="description"]') || '';
          const bodyText = (document.body?.innerText || '').slice(0, 3000);
          const priceMatch = bodyText.match(/฿\\s?(\\d{1,3}(?:,\\d{3})*(?:\\.\\d{1,2})?)/);
          const price = getMeta('meta[property="product:price:amount"]') ? '฿' + getMeta('meta[property="product:price:amount"]') : (priceMatch ? '฿' + priceMatch[1] : '');
          const imgs = [];
          const seen = new Set();
          const add = (u) => {
            if (!u || !/^https?:\\/\\//i.test(u) || seen.has(u)) return;
            if (/favicon|logo|sprite|icon|avatar|placeholder|pixel/i.test(u)) return;
            seen.add(u);
            imgs.push(u);
          };
          add(getMeta('meta[property="og:image"]'));
          for (const im of Array.from(document.querySelectorAll('img'))) {
            const w = im.naturalWidth || im.width || 0;
            const h = im.naturalHeight || im.height || 0;
            if (w >= 180 && h >= 180) add(im.currentSrc || im.src);
            if (imgs.length >= 8) break;
          }
          return { title, description, price, imageUrls: imgs, bodySample: bodyText.slice(0, 1000) };
        })()`);
        finish({ ...extracted, blockedReason: detectGateOrBlock(extracted?.title, extracted?.bodySample) });
      } catch {
        finish(null);
      }
    });
    win.webContents.on('did-fail-load', () => finish(null));
    win.loadURL(targetUrl).catch(() => finish(null));
  });
}

async function handleNativeFetchProduct(targetUrl) {
  let normalized = targetUrl.trim();
  if (!/^https?:\/\//i.test(normalized)) normalized = `https://${normalized}`;

  let fastRes = { title: '', description: '', price: '', imageUrls: [], blockedReason: '' };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const resp = await fetch(normalized, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8'
      }
    });
    clearTimeout(timer);
    if (resp.ok) {
      fastRes = parseProductHtml(await resp.text(), resp.url || normalized);
    }
  } catch {
    /* fallback below */
  }

  if (fastRes.blockedReason) {
    appendActivityLog('FETCH_PRODUCT', `ลิงก์ติดหน้าล็อกอิน/CAPTCHA: ${normalized}`, { blockedReason: fastRes.blockedReason });
    return { imageUrl: '', imageUrls: [], title: '', description: '', price: '', blockedReason: fastRes.blockedReason, sourcesUsed: ['desktop-http'] };
  }

  let finalRes = {
    imageUrl: fastRes.imageUrls[0] || '',
    imageUrls: fastRes.imageUrls.slice(0, 8),
    title: fastRes.title,
    description: fastRes.description,
    price: fastRes.price,
    blockedReason: '',
    sourcesUsed: ['desktop-http']
  };

  if ((!fastRes.title || fastRes.imageUrls.length < 2) && app.isReady()) {
    const domRes = await fetchProductWithHiddenWindow(normalized);
    if (domRes) {
      const mergedImgs = [...new Set([...(fastRes.imageUrls || []), ...(domRes.imageUrls || [])])].slice(0, 8);
      finalRes = {
        imageUrl: mergedImgs[0] || '',
        imageUrls: mergedImgs,
        title: fastRes.title || domRes.title || '',
        description: fastRes.description || domRes.description || '',
        price: fastRes.price || domRes.price || '',
        blockedReason: domRes.blockedReason || '',
        sourcesUsed: ['desktop-chromium']
      };
    }
  }

  appendActivityLog('FETCH_PRODUCT', `ดึงข้อมูลสินค้า: ${finalRes.title || normalized} (${finalRes.imageUrls.length} รูป)`, {
    url: normalized,
    price: finalRes.price,
    images: finalRes.imageUrls.length
  });
  return finalRes;
}

async function handleProxyImage(imgUrl, res) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const resp = await fetch(imgUrl, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': BROWSER_UA, Accept: 'image/*,*/*;q=0.8' }
    });
    clearTimeout(timer);
    if (!resp.ok) {
      res.writeHead(resp.status);
      res.end('Image fetch failed');
      return;
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    res.writeHead(200, {
      'Content-Type': resp.headers.get('content-type') || 'image/jpeg',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600'
    });
    res.end(buf);
  } catch {
    res.writeHead(502);
    res.end('Image proxy error');
  }
}

/* ==========================================================================
   Local HTTP API Server
   ========================================================================== */

function startLocalServer(webRoot) {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type'
        });
        res.end();
        return;
      }

      const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = parsedUrl.pathname;

      if (pathname === '/api/status') {
        const db = readDatabase();
        return sendJson(res, 200, {
          desktopEngine: true,
          version: '1.2.0',
          dataDir: DATA_DIR,
          exportsDir: EXPORTS_DIR,
          watchCsvDir: WATCH_CSV_DIR,
          dbFile: DB_FILE,
          logFile: LOG_FILE,
          settings: db.settings,
          lastSyncAt: db.lastSyncAt,
          lastCsvPath: db.lastCsvPath,
          counts: {
            products: db.products.length,
            campaigns: db.campaigns.length,
            generations: db.generations.length
          }
        });
      }

      if (pathname === '/api/db' && req.method === 'GET') {
        return sendJson(res, 200, readDatabase());
      }

      if (pathname === '/api/db/record' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const db = readDatabase();
        const type = body.type || 'campaign';
        if (type === 'campaign' && body.data) {
          db.campaigns.unshift({ id: `cmp_${Date.now()}`, ts: new Date().toISOString(), ...body.data });
          db.campaigns = db.campaigns.slice(0, 200);
          appendActivityLog('SAVE_CAMPAIGN', `บันทึกแคมเปญ “${body.data.productName || 'สินค้า'}” ลงฐานข้อมูลแล้ว`, {
            flowMode: body.data.flowMode
          });
        } else if (type === 'products' && Array.isArray(body.data)) {
          const map = new Map();
          for (const p of [...body.data, ...db.products]) {
            if (p?.name && !map.has(p.name.trim().toLowerCase())) {
              map.set(p.name.trim().toLowerCase(), p);
            }
          }
          db.products = Array.from(map.values()).slice(0, 100);
          db.lastCsvPath = exportProductsToCsvFile(db.products);
          appendActivityLog('DB_PRODUCTS_SYNC', `อัปเดตสินค้าลงฐานข้อมูล + ไฟล์ .CSV (${db.products.length} รายการ)`);
        }
        writeDatabase(db);
        return sendJson(res, 200, { ok: true, counts: { products: db.products.length, campaigns: db.campaigns.length, generations: db.generations.length } });
      }

      if (pathname === '/api/sync/config' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const db = readDatabase();
        db.settings = {
          ...db.settings,
          ...(typeof body.autoSyncEnabled === 'boolean' ? { autoSyncEnabled: body.autoSyncEnabled } : {}),
          ...(body.syncSourceUrl !== undefined ? { syncSourceUrl: String(body.syncSourceUrl).trim() } : {}),
          ...(typeof body.geminiAutoSubmit === 'boolean' ? { geminiAutoSubmit: body.geminiAutoSubmit } : {})
        };
        writeDatabase(db);
        restartAutoSyncScheduler();
        appendActivityLog('UPDATE_AUTOMATION', 'อัปเดตการตั้งค่าระบบอัตโนมัติ & ซิงก์ทุก 1 นาที', db.settings);
        return sendJson(res, 200, { ok: true, settings: db.settings });
      }

      if (pathname === '/api/sync/run' && req.method === 'POST') {
        const result = await runAutoCsvSync('manual');
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/gemini/launch' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const db = readDatabase();
        const autoSubmit = body.autoSubmit !== undefined ? Boolean(body.autoSubmit) : db.settings?.geminiAutoSubmit !== false;
        const result = await launchGeminiAutomation({
          prompt: body.prompt,
          mode: body.mode || 'image',
          productName: body.productName || '',
          autoSubmit
        });
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/logs' && req.method === 'GET') {
        return sendJson(res, 200, { logs: readRecentLogs(60), logFile: LOG_FILE });
      }

      if (pathname === '/api/logs' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const entry = appendActivityLog(body.action || 'USER_ACTION', body.summary || '', body.meta || {});
        return sendJson(res, 200, { ok: true, entry });
      }

      if (pathname === '/api/open-data-folder' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const targetDir = body.sub === 'watch' ? WATCH_CSV_DIR : body.sub === 'exports' ? EXPORTS_DIR : DATA_DIR;
        shell.openPath(targetDir);
        return sendJson(res, 200, { ok: true, opened: targetDir });
      }

      if (pathname === '/api/search-trends') {
        const q = parsedUrl.searchParams.get('q') || 'สินค้าขายดี TikTok Shop Shopee';
        const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=th&gl=TH&ceid=TH:th`;
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 7000);
          const resp = await fetch(rssUrl, {
            signal: controller.signal,
            headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'th-TH,th;q=0.9' }
          });
          clearTimeout(timer);
          const xml = resp.ok ? await resp.text() : '';
          res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
          res.end(xml);
          return;
        } catch {
          res.writeHead(502);
          res.end('');
          return;
        }
      }

      if (pathname === '/api/fetch-product') {
        const targetUrl = parsedUrl.searchParams.get('url') || '';
        if (!targetUrl) return sendJson(res, 400, { error: 'Missing url parameter' });
        return sendJson(res, 200, await handleNativeFetchProduct(targetUrl));
      }

      if (pathname === '/api/proxy-image') {
        const imgUrl = parsedUrl.searchParams.get('url') || '';
        if (!/^https?:\/\//i.test(imgUrl)) {
          res.writeHead(400);
          res.end('Invalid image url');
          return;
        }
        return handleProxyImage(imgUrl, res);
      }

      let target = path.join(webRoot, pathname === '/' ? 'index.html' : pathname);
      if (!target.startsWith(webRoot) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        target = path.join(webRoot, 'index.html');
      }
      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(target).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

let mainWindow = null;
let localServer = null;

async function createWindow() {
  initDataDirectories();
  appendActivityLog('APP_START', 'เปิดโปรแกรม AI Ad Studio TH Desktop Engine v1.2.0', { dataDir: DATA_DIR });

  // Run initial CSV sync on startup & start 1-minute scheduler
  runAutoCsvSync('startup').catch(() => {});
  restartAutoSyncScheduler();

  const webRoot = resolveWebRoot();
  const started = await startLocalServer(webRoot);
  localServer = started.server;

  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 420,
    minHeight: 640,
    title: 'AI Ad Studio TH — Desktop Automation Edition',
    backgroundColor: '#0b0e16',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !url.startsWith(`http://127.0.0.1:${started.port}`)) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.loadURL(`http://127.0.0.1:${started.port}/`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (syncTimer) clearInterval(syncTimer);
  appendActivityLog('APP_CLOSE', 'ปิดโปรแกรม AI Ad Studio TH');
  if (localServer) {
    try {
      localServer.close();
    } catch {
      /* ignore */
    }
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
