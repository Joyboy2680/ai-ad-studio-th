/* ==========================================================================
   AI Ad Studio TH — Desktop Automation Bridge
   Connects the UI to desktop-app/main.js when running inside the .exe:
   - 1-minute Auto-CSV Sync & Watch Folder
   - Persistent Local Database (studio-db.json)
   - Persistent Activity Log (activity.log.jsonl)
   - Gemini Auto-Paste & Auto-Click Generate (Image & Video)
   ========================================================================== */

const STORAGE_WEB_LOGS = 'ai_ad_studio_th_activity_logs_v1';

let desktopStatusCache = null;

export function isLocalDesktopHost() {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname || '';
  if (!host || host.endsWith('.github.io')) return false;
  return window.location.protocol === 'http:' || window.location.protocol === 'https:';
}

export async function getDesktopStatus(force = false) {
  if (!isLocalDesktopHost()) return null;
  if (desktopStatusCache && !force) return desktopStatusCache;
  try {
    const resp = await fetch('/api/status');
    if (!resp.ok) return null;
    const data = await resp.json();
    if (data?.desktopEngine) {
      desktopStatusCache = data;
      return data;
    }
  } catch {
    /* not running inside Electron */
  }
  return null;
}

export function isDesktopEngineActive() {
  return Boolean(desktopStatusCache?.desktopEngine);
}

export async function logStudioActivity(action, summary, meta = {}) {
  const entry = {
    ts: new Date().toISOString(),
    action: String(action || 'EVENT'),
    summary: String(summary || ''),
    meta
  };

  // Always keep a lightweight browser log mirror so Log Viewer works on web too
  try {
    const raw = localStorage.getItem(STORAGE_WEB_LOGS);
    const list = raw ? JSON.parse(raw) : [];
    const next = [entry, ...(Array.isArray(list) ? list : [])].slice(0, 80);
    localStorage.setItem(STORAGE_WEB_LOGS, JSON.stringify(next));
  } catch {
    /* ignore */
  }

  if (isDesktopEngineActive()) {
    fetch('/api/logs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, summary, meta })
    }).catch(() => {});
  }
  return entry;
}

export async function fetchStudioLogs() {
  if (isDesktopEngineActive()) {
    try {
      const resp = await fetch('/api/logs');
      if (resp.ok) {
        const data = await resp.json();
        return { logs: data.logs || [], logFile: data.logFile || '' };
      }
    } catch {
      /* fallback */
    }
  }
  try {
    const raw = localStorage.getItem(STORAGE_WEB_LOGS);
    return { logs: raw ? JSON.parse(raw) : [], logFile: 'localStorage (Web Mode)' };
  } catch {
    return { logs: [], logFile: '' };
  }
}

export async function persistCampaignToDesktopDb(campaign) {
  if (!isDesktopEngineActive()) return;
  fetch('/api/db/record', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'campaign', data: campaign })
  }).catch(() => {});
}

export async function persistProductsToDesktopDb(products) {
  if (!isDesktopEngineActive() || !Array.isArray(products) || !products.length) return;
  fetch('/api/db/record', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'products', data: products })
  }).catch(() => {});
}

export async function fetchDesktopDbProducts() {
  if (!isDesktopEngineActive()) return [];
  try {
    const resp = await fetch('/api/db');
    if (!resp.ok) return [];
    const db = await resp.json();
    return Array.isArray(db?.products) ? db.products : [];
  } catch {
    return [];
  }
}

export async function triggerDesktopSyncNow() {
  if (!isDesktopEngineActive()) return null;
  const resp = await fetch('/api/sync/run', { method: 'POST' });
  if (!resp.ok) return null;
  const data = await resp.json();
  await getDesktopStatus(true);
  return data;
}

export async function updateDesktopAutomationConfig(partial) {
  if (!isDesktopEngineActive()) return null;
  const resp = await fetch('/api/sync/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(partial)
  });
  if (!resp.ok) return null;
  const data = await resp.json();
  await getDesktopStatus(true);
  return data;
}

export async function openDesktopDataFolder(sub = 'root') {
  if (!isDesktopEngineActive()) return false;
  try {
    const resp = await fetch('/api/open-data-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sub })
    });
    return resp.ok;
  } catch {
    return false;
  }
}

/**
 * Launches Gemini inside Electron's persistent Automation Window,
 * auto-pastes the prompt, auto-clicks Send/Generate, and logs to DB + activity.log.jsonl.
 * Returns null if not running in Desktop Engine (so caller falls back to window.open).
 */
export async function launchGeminiAutoInDesktop({ prompt, mode = 'image', productName = '' }) {
  if (!isDesktopEngineActive()) return null;
  try {
    const resp = await fetch('/api/gemini/launch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, mode, productName })
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  }
}
