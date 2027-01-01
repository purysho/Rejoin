#!/usr/bin/env node
/**
 * Desktop smoke check without fabricating a launch: verifies the packaged
 * web assets the Electron shell will load exist and the main process file
 * carries the required security settings. A real launch on the host OS is
 * reported separately by CI (B09 native-install gate remains owner-run).
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const issues = [];
for (const r of ['dist/index.html', 'desktop/main.mjs']) {
  if (!existsSync(join(root, r))) issues.push(`missing ${r} (run npm run build:desktop first)`);
}
if (existsSync(join(root, 'desktop/main.mjs'))) {
  const main = readFileSync(join(root, 'desktop/main.mjs'), 'utf8');
  for (const needle of ['contextIsolation: true', 'sandbox: true', 'nodeIntegration: false', "setWindowOpenHandler"]) {
    if (!main.includes(needle)) issues.push(`desktop/main.mjs missing: ${needle}`);
  }
  if (/nodeIntegration:\s*true/.test(main)) issues.push('nodeIntegration must be false');
}
const releaseDir = join(root, 'release');
console.log(existsSync(releaseDir) ? 'desktop-smoke: release/ present' : 'desktop-smoke: no release/ artifacts on this host (expected outside CI desktop runners)');
if (issues.length) { console.error('desktop-smoke: FAILED'); issues.forEach((i) => console.error(` - ${i}`)); process.exit(1); }
console.log('desktop-smoke: shell security settings OK (native launch is a separate B09 gate)');
