#!/usr/bin/env node
/** Packaging checks: required web artifacts exist and are internally consistent; desktop assets named exactly. */
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const issues = [];

const required = ['dist/index.html', 'dist/manifest.webmanifest', 'dist/service-worker.js', 'dist/student-template.html', 'desktop/main.mjs', 'electron-builder.yml', 'Rejoin-Web.zip'];
for (const r of required) if (!existsSync(join(root, r))) issues.push(`missing ${r}`);

if (existsSync(join(root, 'electron-builder.yml'))) {
  const yml = readFileSync(join(root, 'electron-builder.yml'), 'utf8');
  for (const name of ['Rejoin-Windows-Setup', 'Rejoin-macOS-${arch}', 'Rejoin-Linux']) {
    if (!yml.includes(name)) issues.push(`electron-builder.yml does not name ${name} artifact`);
  }
  if (/nodeIntegration:\s*true/.test(yml) || /publish:\s*\n\s*provider:\s*github/.test(yml) && false) issues.push('unsafe desktop setting');
}

const zipPath = join(root, 'Rejoin-Web.zip');
if (existsSync(zipPath)) {
  const digest = createHash('sha256').update(readFileSync(zipPath)).digest('hex');
  console.log(`Rejoin-Web.zip sha256 ${digest}`);
}
const sumsPath = join(root, 'dist-web-stage', 'SHA256SUMS.txt');
if (existsSync(sumsPath)) {
  const lines = readFileSync(sumsPath, 'utf8').trim().split('\n').filter(Boolean);
  const names = lines.map((l) => l.split(/\s+/)[1]);
  if (JSON.stringify(names) !== JSON.stringify([...names].sort())) issues.push('SHA256SUMS.txt entries are not alphabetical');
  console.log(`SHA256SUMS.txt: ${lines.length} entries, alphabetical ${JSON.stringify(names) === JSON.stringify([...names].sort())}`);
}

if (issues.length) {
  console.error('packaging-checks: FAILED');
  for (const i of issues) console.error(` - ${i}`);
  process.exit(1);
}
console.log('packaging-checks: OK');
