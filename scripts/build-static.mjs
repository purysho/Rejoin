#!/usr/bin/env node
/** Builds dist/ (web) + dist-student template, then zips Rejoin-Web.zip with SHA256SUMS.txt. */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
execSync('npm run build:student', { cwd: root, stdio: 'inherit' }); // builds web, then writes the student template into dist/

const dist = join(root, 'dist');
const stage = join(root, 'dist-web-stage');
execSync(`rm -rf "${stage}" && mkdir -p "${stage}"`, { stdio: 'inherit' });
execSync(`cp -R "${dist}/." "${stage}/"`, { stdio: 'inherit' });

const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p); else files.push(p);
  }
};
walk(stage);
files.sort();
const sums = files.map((f) => {
  const h = createHash('sha256').update(readFileSync(f)).digest('hex');
  return `${h}  ${relative(stage, f).replaceAll('\\', '/')}`;
}).join('\n') + '\n';
writeFileSync(join(stage, 'SHA256SUMS.txt'), sums, 'utf8');

const zip = join(root, 'Rejoin-Web.zip');
execSync(`rm -f "${zip}"`, { stdio: 'inherit' });
// Python zipfile fallback: `zip` is not present on every build host.
try {
  execSync(`(cd "${stage}" && zip -qr "${zip}" .)`, { stdio: 'inherit' });
} catch {
  execSync(`python3 -c "import shutil; shutil.make_archive('${join(root, 'Rejoin-Web')}', 'zip', root_dir='${stage}', base_dir='.')"`, { stdio: 'inherit' });
}
console.log(`build-static: wrote ${zip} (${statSync(zip).size} bytes, ${files.length + 1} entries incl. SHA256SUMS.txt)`);
