#!/usr/bin/env node
/* ==========================================================================
   AI Ad Studio TH — Standalone Zero-Dependency Web & Automation Server
   Run locally, over LAN Wi-Fi (for mobile phones), Docker, Render, or Railway:
     node server/index.mjs
   Features:
   - Serves the full Minimalist Web App (index.html, styles.css, minimal-theme.css, js/)
   - Zero-CORS /api/fetch-product, /api/proxy-image, /api/search-trends
   - 1-Minute Auto-CSV Sync + Watch Folder (data/exports/, data/watch-csv/)
   - Persistent Local Database (data/studio-db.json) + Activity Log (data/activity.log.jsonl)
   ========================================================================== */

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_ROOT = path.resolve(__dirname, '..');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(process.env.STUDIO_DATA_DIR || path.join(WEB_ROOT, 'data'));
const EXPORTS_DIR = path.join(DATA_DIR, 'exports');
const WATCH_CSV_DIR = path.join(DATA_DIR, 'watch-csv');
const DB_FILE = path.join(DATA_DIR, 'studio-db.json');
const LOG_FILE = path.join(DATA_DIR, 'activity.log.jsonl');

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.csv': 'text/csv; charset=utf-8'
};

/* ==========================================================================
   Persistent Database & Activity Log
   ========================================================================== */

function initStorage() {
  for (const dir of [DATA_DIR, EXPORTS_DIR, WATCH_CSV_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    writeDatabase({
      version: '1.3.0-server',
      updatedAt: new Date().toISOString(),
      settings: {
        autoSyncEnabled: true,
        syncIntervalMs: 60000,
        syncSourceUrl: '',
        geminiAutoSubmit: false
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
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    return {
      version: '1.3.0-server',
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      settings: {
        autoSyncEnabled: true,
        syncIntervalMs: 60000,
        syncSourceUrl: '',
        geminiAutoSubmit: false,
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
      version: '1.3.0-server',
      updatedAt: new Date().toISOString(),
      settings: { autoSyncEnabled: true, syncIntervalMs: 60000, syncSourceUrl: '', geminiAutoSubmit: false },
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
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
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

function readRecentLogs(limit = 60) {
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

/* ==========================================================================
   CSV Export & Watch-Folder Auto-Sync (Every 1 Minute)
   ========================================================================== */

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
  const dailyPath = path.join(EXPORTS_DIR, `trending-products-${nowIso.slice(0, 10)}.csv`);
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
      id: `srv_csv_${Buffer.from(name).toString('base64').slice(0, 12)}`,
      isCustom: true,
      isImported: true,
      name,
      category: 'beauty',
      categoryLabel: 'Server Auto-CSV',
      platform,
      price,
      priceText: `ราคา ฿${price.toLocaleString('th-TH')}`,
      commissionPct,
      sales,
      growth7d: 115,
      viralScore: sales >= 5000 ? 96 : 91,
      emoji: '📄',
      benefits: `${name} (ซิงก์อัตโนมัติจาก Server CSV • ยอดขาย ${sales.toLocaleString('th-TH')} ชิ้น)`,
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

/* ==========================================================================
   Zero-CORS Product Metadata & Image Proxy
   ========================================================================== */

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

  const seen = new Set();
  const addImg = (u) => {
    const abs = resolveAbsUrl(u, baseUrl);
    if (!abs || seen.has(abs)) return;
    if (/favicon|logo|sprite|icon|avatar|placeholder|pixel|1x1/i.test(abs)) return;
    seen.add(abs);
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

  result.title = getMeta('og:title') || getMeta('twitter:title') || (html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '').trim();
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
    const pm = html.match(/฿\s?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?)/);
    if (pm) result.price = `฿${pm[1]}`;
  }
  result.blockedReason = detectGateOrBlock(result.title, html);
  return result;
}

async function handleFetchProduct(targetUrl) {
  let normalized = targetUrl.trim();
  if (!/^https?:\/\//i.test(normalized)) normalized = `https://${normalized}`;

  let parsed = { title: '', description: '', price: '', imageUrls: [], blockedReason: '' };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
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
      parsed = parseProductHtml(await resp.text(), resp.url || normalized);
    }
  } catch {
    /* ignore */
  }

  appendActivityLog('FETCH_PRODUCT', `ดึงข้อมูลสินค้า: ${parsed.title || normalized} (${parsed.imageUrls.length} รูป)`, {
    url: normalized,
    price: parsed.price
  });

  return {
    imageUrl: parsed.imageUrls[0] || '',
    imageUrls: parsed.imageUrls.slice(0, 8),
    title: parsed.title,
    description: parsed.description,
    price: parsed.price,
    blockedReason: parsed.blockedReason,
    sourcesUsed: ['server-http']
  };
}

async function runAutoCsvSync(reason = 'auto-1min') {
  const db = readDatabase();
  const importedFromWatch = [];

  try {
    const files = fs.readdirSync(WATCH_CSV_DIR).filter((f) => f.toLowerCase().endsWith('.csv'));
    for (const f of files) {
      const text = fs.readFileSync(path.join(WATCH_CSV_DIR, f), 'utf8');
      importedFromWatch.push(...parseCsvItems(text));
    }
  } catch {
    /* ignore */
  }

  const sourceUrl = (db.settings?.syncSourceUrl || '').trim();
  const fetchedRemote = [];
  if (sourceUrl && /^https?:\/\//i.test(sourceUrl)) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const resp = await fetch(sourceUrl, {
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'th-TH,th;q=0.9' }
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
              id: `srv_sync_${Date.now()}`,
              isLive: true,
              name: parsed.title,
              category: 'beauty',
              categoryLabel: 'Server Auto-Sync',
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
      /* ignore */
    }
  }

  const map = new Map();
  for (const item of [...fetchedRemote, ...importedFromWatch, ...(db.products || [])]) {
    if (!item?.name) continue;
    const k = item.name.trim().toLowerCase();
    if (!map.has(k)) map.set(k, item);
  }
  const merged = Array.from(map.values()).slice(0, 100);
  db.products = merged;
  db.lastSyncAt = new Date().toISOString();
  db.lastCsvPath = exportProductsToCsvFile(merged);
  writeDatabase(db);

  appendActivityLog('AUTO_SYNC_CSV', `Server ซิงก์ & เซฟ .CSV (${reason}) — ${merged.length} รายการ`, {
    reason,
    csvPath: db.lastCsvPath
  });

  return {
    ok: true,
    totalProducts: merged.length,
    lastSyncAt: db.lastSyncAt,
    lastCsvPath: db.lastCsvPath
  };
}

let syncTimer = null;
function restartAutoSyncScheduler() {
  if (syncTimer) clearInterval(syncTimer);
  const db = readDatabase();
  if (db.settings?.autoSyncEnabled !== false) {
    const intervalMs = Math.max(30000, Number(db.settings?.syncIntervalMs) || 60000);
    syncTimer = setInterval(() => {
      runAutoCsvSync('auto-1min').catch(() => {});
    }, intervalMs);
  }
}

/* ==========================================================================
   HTTP Server & Routes
   ========================================================================== */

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
    req.on('data', (c) => {
      data += c;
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

initStorage();
appendActivityLog('SERVER_START', `เริ่มทำงาน AI Ad Studio TH Server บนพอร์ต ${PORT}`, { dataDir: DATA_DIR });
runAutoCsvSync('startup').catch(() => {});
restartAutoSyncScheduler();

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

  const parsedUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const pathname = parsedUrl.pathname;

  if (pathname === '/api/health' || pathname === '/api/status') {
    const db = readDatabase();
    const lanUrls = getLanIps().map((ip) => `http://${ip}:${PORT}`);
    return sendJson(res, 200, {
      ok: true,
      serverEngine: true,
      desktopEngine: true,
      mode: 'server',
      version: '1.3.1-server',
      port: PORT,
      localUrl: `http://localhost:${PORT}`,
      lanUrls,
      uptimeSec: Math.round(process.uptime()),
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
      appendActivityLog('SAVE_CAMPAIGN', `บันทึกแคมเปญ “${body.data.productName || 'สินค้า'}” ลง Server DB`);
    } else if (type === 'products' && Array.isArray(body.data)) {
      const map = new Map();
      for (const p of [...body.data, ...db.products]) {
        if (p?.name && !map.has(p.name.trim().toLowerCase())) {
          map.set(p.name.trim().toLowerCase(), p);
        }
      }
      db.products = Array.from(map.values()).slice(0, 100);
      db.lastCsvPath = exportProductsToCsvFile(db.products);
      appendActivityLog('DB_PRODUCTS_SYNC', `อัปเดตสินค้าลง Server DB + .CSV (${db.products.length} รายการ)`);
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
      ...(body.syncSourceUrl !== undefined ? { syncSourceUrl: String(body.syncSourceUrl).trim() } : {})
    };
    writeDatabase(db);
    restartAutoSyncScheduler();
    appendActivityLog('UPDATE_AUTOMATION', 'อัปเดตการตั้งค่า Server Auto-Sync', db.settings);
    return sendJson(res, 200, { ok: true, settings: db.settings });
  }

  if (pathname === '/api/sync/run' && req.method === 'POST') {
    return sendJson(res, 200, await runAutoCsvSync('manual'));
  }

  if (pathname === '/api/exports/latest.csv') {
    const csvPath = path.join(EXPORTS_DIR, 'trending-products-latest.csv');
    if (!fs.existsSync(csvPath)) {
      await runAutoCsvSync('download');
    }
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="trending-products-latest.csv"'
    });
    fs.createReadStream(csvPath).pipe(res);
    return;
  }

  if (pathname === '/api/logs' && req.method === 'GET') {
    return sendJson(res, 200, { logs: readRecentLogs(60), logFile: LOG_FILE });
  }

  if (pathname === '/api/logs' && req.method === 'POST') {
    const body = await readJsonBody(req);
    return sendJson(res, 200, { ok: true, entry: appendActivityLog(body.action || 'USER_ACTION', body.summary || '', body.meta || {}) });
  }

  if (pathname === '/api/search-trends') {
    const q = parsedUrl.searchParams.get('q') || 'สินค้าขายดี TikTok Shop Shopee';
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=th&gl=TH&ceid=TH:th`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const resp = await fetch(rssUrl, { signal: controller.signal, headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'th-TH,th;q=0.9' } });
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
    return sendJson(res, 200, await handleFetchProduct(targetUrl));
  }

  if (pathname === '/api/proxy-image') {
    const imgUrl = parsedUrl.searchParams.get('url') || '';
    if (!/^https?:\/\//i.test(imgUrl)) {
      res.writeHead(400);
      res.end('Invalid image url');
      return;
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const resp = await fetch(imgUrl, { redirect: 'follow', signal: controller.signal, headers: { 'User-Agent': BROWSER_UA } });
      clearTimeout(timer);
      if (!resp.ok) {
        res.writeHead(resp.status);
        res.end('Image fetch failed');
        return;
      }
      const buf = Buffer.from(await resp.arrayBuffer());
      res.writeHead(200, { 'Content-Type': resp.headers.get('content-type') || 'image/jpeg', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=3600' });
      res.end(buf);
      return;
    } catch {
      res.writeHead(502);
      res.end('Image proxy error');
      return;
    }
  }

  // Static Web App files (blocks access to /server, /desktop-app, /data, /.git)
  if (/^\/(server|desktop-app|data|\.git|\.github)\b/i.test(pathname)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  let filePath = path.join(WEB_ROOT, pathname === '/' ? 'index.html' : pathname);
  if (!filePath.startsWith(WEB_ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(WEB_ROOT, 'index.html');
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

function getLanIps() {
  const ips = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) ips.push(net.address);
    }
  }
  return ips;
}

server.listen(PORT, HOST, () => {
  const lanIps = getLanIps();
  console.log('\n============================================================');
  console.log('  AI Ad Studio TH — Standalone Server v1.3.0');
  console.log('============================================================');
  console.log(`  Local:    http://localhost:${PORT}`);
  for (const ip of lanIps) {
    console.log(`  Mobile:   http://${ip}:${PORT}  (เปิดจากมือถือใน Wi-Fi เดียวกัน)`);
  }
  console.log(`  CSV API:  http://localhost:${PORT}/api/exports/latest.csv`);
  console.log(`  Data Dir: ${DATA_DIR}`);
  console.log('============================================================\n');
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    if (syncTimer) clearInterval(syncTimer);
    appendActivityLog('SERVER_STOP', `หยุดการทำงาน Server (${sig})`);
    server.close(() => process.exit(0));
  });
}
