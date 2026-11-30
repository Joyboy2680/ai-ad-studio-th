const { app, BrowserWindow, shell, Menu } = require('electron');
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
    lower.includes('cloudflare') && lower.includes('challenge') ||
    lower.includes('robot check')
  ) {
    return 'หน้าเว็บปลายทางมีระบบยืนยันตัวตน/CAPTCHA จึงไม่สามารถดึงข้อมูลอัตโนมัติได้';
  }
  if (
    /เข้าสู่ระบบ\s*\|?\s*shopee|login\s*-\s*shopee|เข้าสู่ระบบ.*lazada/i.test(title || '')
  ) {
    return 'หน้าเว็บปลายทางบังคับให้เข้าสู่ระบบก่อนดูสินค้า';
  }
  return '';
}

function parseProductHtml(html, baseUrl) {
  const result = {
    title: '',
    description: '',
    price: '',
    imageUrls: [],
    blockedReason: ''
  };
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

  // Parse JSON-LD Product schema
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
          if (!result.price && offers?.price) {
            result.price = `฿${offers.price}`;
          }
          const imgs = Array.isArray(node.image) ? node.image : node.image ? [node.image] : [];
          for (const im of imgs) {
            if (typeof im === 'string') addImg(im);
            else if (im?.url) addImg(im.url);
          }
        }
      }
    } catch {
      /* ignore malformed JSON-LD */
    }
  }

  // Extract additional high-res <img> candidates from HTML
  const imgRegex = /<img[^>]+(?:src|data-src|data-original)=["']([^"']+)["'][^>]*>/gi;
  let imMatch;
  while ((imMatch = imgRegex.exec(html)) !== null && result.imageUrls.length < 8) {
    addImg(imMatch[1]);
  }

  // Fallback Thai Baht price extraction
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
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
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
            if (w >= 180 && h >= 180) {
              add(im.currentSrc || im.src);
            }
            if (imgs.length >= 8) break;
          }
          return { title, description, price, imageUrls: imgs, bodySample: bodyText.slice(0, 1000) };
        })()`);

        const blockedReason = detectGateOrBlock(extracted?.title, extracted?.bodySample);
        finish({ ...extracted, blockedReason });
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

  // 1) Fast server-side HTTP fetch (zero CORS)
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
      const html = await resp.text();
      fastRes = parseProductHtml(html, resp.url || normalized);
    }
  } catch {
    /* proceed to hidden window fallback */
  }

  // 2) If fast fetch got blocked cleanly, report immediately (never bypass CAPTCHA/login)
  if (fastRes.blockedReason) {
    return {
      imageUrl: '',
      imageUrls: [],
      title: '',
      description: '',
      price: '',
      blockedReason: fastRes.blockedReason,
      sourcesUsed: ['desktop-http']
    };
  }

  // 3) If JS-rendered store returned < 2 images or missing title, render DOM in hidden Chromium window
  if ((!fastRes.title || fastRes.imageUrls.length < 2) && app.isReady()) {
    const domRes = await fetchProductWithHiddenWindow(normalized);
    if (domRes) {
      if (domRes.blockedReason) {
        return {
          imageUrl: fastRes.imageUrls[0] || '',
          imageUrls: fastRes.imageUrls,
          title: fastRes.title,
          description: fastRes.description,
          price: fastRes.price,
          blockedReason: domRes.blockedReason,
          sourcesUsed: ['desktop-chromium']
        };
      }
      const mergedImgs = [...new Set([...(fastRes.imageUrls || []), ...(domRes.imageUrls || [])])].slice(0, 8);
      return {
        imageUrl: mergedImgs[0] || '',
        imageUrls: mergedImgs,
        title: fastRes.title || domRes.title || '',
        description: fastRes.description || domRes.description || '',
        price: fastRes.price || domRes.price || '',
        blockedReason: '',
        sourcesUsed: ['desktop-chromium']
      };
    }
  }

  return {
    imageUrl: fastRes.imageUrls[0] || '',
    imageUrls: fastRes.imageUrls.slice(0, 8),
    title: fastRes.title,
    description: fastRes.description,
    price: fastRes.price,
    blockedReason: '',
    sourcesUsed: ['desktop-http']
  };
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
    const contentType = resp.headers.get('content-type') || 'image/jpeg';
    const buf = Buffer.from(await resp.arrayBuffer());
    res.writeHead(200, {
      'Content-Type': contentType,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600'
    });
    res.end(buf);
  } catch {
    res.writeHead(502);
    res.end('Image proxy error');
  }
}

function startLocalServer(webRoot) {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = parsedUrl.pathname;

      if (pathname === '/api/status') {
        return sendJson(res, 200, { desktopEngine: true, version: '1.1.0' });
      }

      if (pathname === '/api/fetch-product') {
        const targetUrl = parsedUrl.searchParams.get('url') || '';
        if (!targetUrl) return sendJson(res, 400, { error: 'Missing url parameter' });
        const data = await handleNativeFetchProduct(targetUrl);
        return sendJson(res, 200, data);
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
  const webRoot = resolveWebRoot();
  const started = await startLocalServer(webRoot);
  localServer = started.server;

  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 420,
    minHeight: 640,
    title: 'AI Ad Studio TH (Google Flow Edition — Desktop Engine)',
    backgroundColor: '#0b0e16',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  // Open external links (Gemini, AI Studio, Shopee, TikTok, Drive) in default system browser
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
