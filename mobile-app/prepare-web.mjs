#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WWW = path.join(__dirname, 'www');

fs.rmSync(WWW, { recursive: true, force: true });
fs.mkdirSync(WWW, { recursive: true });

const FILES = [
  'index.html',
  'styles.css',
  'minimal-theme.css',
  'mobile-app.css',
  'manifest.webmanifest',
  'sw.js'
];

for (const file of FILES) {
  const src = path.join(ROOT, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(WWW, file));
  }
}

for (const dir of ['js', 'icons', 'pipeline']) {
  const srcDir = path.join(ROOT, dir);
  if (fs.existsSync(srcDir)) {
    fs.cpSync(srcDir, path.join(WWW, dir), { recursive: true });
  }
}

console.log('[mobile-app] Prepared www/ bundle from root web app.');
