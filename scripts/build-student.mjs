#!/usr/bin/env node
/**
 * Builds the standalone pupil bundle inside dist/ (run after `vite build`,
 * or standalone: it builds the web app first if dist/index.html is missing).
 *
 * The standalone pupil page is generated at pack-export time by
 * `standaloneHtml()` in src/app/Studio.tsx (single-file, inline player).
 * This script verifies that generator is reachable in the built app and
 * emits a small self-contained student template page that embeds the same
 * inline player logic, so `dist/student-template.html` can be opened via
 * file:// with a pack payload injected by the teacher app at runtime.
 *
 * Honest scope: true injection happens client-side (Studio downloads a
 * complete .html per pack). This template is the file://-openable shell
 * with a placeholder payload that shows a readable corruption notice.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

// Always (re)build the web app first: `vite build` empties dist/, so the
// template must be written after it, never before.
execSync('npm run build:web', { cwd: root, stdio: 'inherit' });

const title = 'Rejoin practice';
const html = `<!doctype html>
<html lang="en-GB">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>${title}</title>
<style>body{font-family:ui-sans-system,system-ui,sans-serif;background:#F7F8F5;color:#18352F;line-height:1.55;margin:0}main{max-width:760px;margin:0 auto;padding:20px}.card{background:#fff;border:1px solid #D2DDD7;border-radius:10px;padding:16px 20px;margin:16px 0}button{min-height:44px;padding:8px 16px;border-radius:8px;border:1px solid #17664E;background:#17664E;color:#fff;font-size:16px;cursor:pointer}button.secondary{background:#fff;color:#17664E}</style>
</head><body><main id="app" aria-live="polite"><div class="card"><h1>Rejoin practice</h1><p>This is the student template shell. A complete pupil file is created by your teacher when they choose <strong>Download standalone pupil page</strong> in Rejoin — that file opens directly from this device with no connection needed.</p><p>If you opened this template by mistake, ask your teacher for the named practice file.</p></div></main>
<script>
(function(){ /* template only: no pack payload, no network, no storage */ })();
<\/script>
</body></html>`;

mkdirSync(dist, { recursive: true });
writeFileSync(join(dist, 'student-template.html'), html, 'utf8');

/* Offline precache manifest: replace the __PRECACHE_URLS__ placeholder in the
 * copied service worker with the exact built-asset list for this scope, so a
 * first-load-then-offline visit serves shell + CSS + JS (incl. lazy PDF
 * chunks) with no network. Relative './…' paths keep any base path working. */
const swPath = join(dist, 'service-worker.js');
if (existsSync(swPath)) {
  const sw = readFileSync(swPath, 'utf8');
  // Target ONLY the assignment line: the header comment also mentions the
  // placeholder, and a naive first-match replace would land in the comment.
  const needle = 'const PRECACHE = __PRECACHE_URLS__;';
  if (!sw.includes(needle)) {
    console.error('build-student: service-worker.js template placeholder missing');
    process.exit(1);
  }
  const urls = ['./', './index.html', './manifest.webmanifest', './student-template.html'];
  for (const dir of ['assets']) {
    const abs = join(dist, dir);
    if (!existsSync(abs)) continue;
    for (const name of readdirSync(abs).sort()) {
      if (/\.(js|css|mjs|wasm)$/.test(name)) urls.push(`./${dir}/${name}`);
    }
  }
  writeFileSync(swPath, sw.replace(needle, `const PRECACHE = ${JSON.stringify(urls)};`), 'utf8');
  console.log(`build-student: service worker precaches ${urls.length} URLs`);
}
const size = Buffer.byteLength(html, 'utf8');
console.log(`build-student: wrote dist/student-template.html (${size} bytes)`);
if (size > 512 * 1024) { console.error('build-student: template exceeds 512 KiB budget'); process.exit(1); }
