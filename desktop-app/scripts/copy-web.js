const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..', '..');
const webDest = path.resolve(__dirname, '..', 'web');

fs.rmSync(webDest, { recursive: true, force: true });
fs.mkdirSync(webDest, { recursive: true });

for (const file of ['index.html', 'styles.css', 'minimal-theme.css', 'manifest.webmanifest', 'sw.js']) {
  const src = path.join(repoRoot, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(webDest, file));
  }
}

const jsSrc = path.join(repoRoot, 'js');
const jsDest = path.join(webDest, 'js');
fs.cpSync(jsSrc, jsDest, { recursive: true });

console.log('[copy-web] Bundled web assets into desktop-app/web');
