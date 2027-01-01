#!/usr/bin/env node
/** Verifies built web + student artifacts: base path, no remote refs, manifest present, template bounded. */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const issues = [];

const indexPath = join(dist, 'index.html');
if (!existsSync(indexPath)) issues.push('dist/index.html missing — run npm run build:web first');
else {
  const html = readFileSync(indexPath, 'utf8');
  if (!html.includes('/Rejoin/')) issues.push('dist/index.html does not reference the /Rejoin/ base path');
  if (/https?:\/\//.test(html.replace(/https?:\/\/www\.w3\.org[^"'\s]*/g, ''))) issues.push('dist/index.html contains a remote URL (possible CDN dependency)');
  if (!/Content-Security-Policy/.test(html)) issues.push('dist/index.html missing CSP meta');
}

const manifestPath = join(dist, 'manifest.webmanifest');
if (!existsSync(manifestPath)) issues.push('dist/manifest.webmanifest missing (PWA shell)');
else {
  try {
    const m = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (m.start_url !== './#/home') issues.push(`manifest start_url should be ./\/home, got ${m.start_url}`);
    if (m.scope !== './') issues.push(`manifest scope should be ./, got ${m.scope}`);
  } catch { issues.push('manifest.webmanifest is not valid JSON'); }
}

const swPath = join(dist, 'service-worker.js');
if (!existsSync(swPath)) issues.push('dist/service-worker.js missing (offline PWA shell)');

const studentPath = join(dist, 'student-template.html');
if (!existsSync(studentPath)) issues.push('dist/student-template.html missing — run npm run build:student');
else {
  const s = readFileSync(studentPath, 'utf8');
  if (statSync(studentPath).size > 512 * 1024) issues.push('student-template.html exceeds 512 KiB');
  if (/src\s*=\s*"https?:/.test(s) || /href\s*=\s*"https?:/.test(s)) issues.push('student-template.html references a remote resource');
  if (!s.includes("default-src 'none'")) issues.push('student-template.html missing strict CSP');
}

// Bundled JS must not phone home.
const assetsDir = join(dist, 'assets');
if (existsSync(assetsDir)) {
  for (const name of readdirSync(assetsDir)) {
    if (!name.endsWith('.js')) continue;
    const js = readFileSync(join(assetsDir, name), 'utf8');
    if (/fetch\(\s*['"`]https?:/.test(js)) issues.push(`assets/${name} fetches a remote URL`);
  }
}

if (issues.length) {
  console.error('verify-build: FAILED');
  for (const i of issues) console.error(` - ${i}`);
  process.exit(1);
}
console.log('verify-build: dist/index.html, manifest, service worker and student template OK');
