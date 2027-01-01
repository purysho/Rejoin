#!/usr/bin/env node
/**
 * Builds the Electron desktop installers for the current platform.
 * Requires electron + electron-builder (devDependencies, installed by CI's
 * `npm ci`). On a host without them this fails loudly rather than faking
 * an artifact — workflows run it on real Windows/macOS/Linux runners.
 */
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
execSync('npm run build:student', { cwd: root, stdio: 'inherit' }); // web dist + student template

const builderBin = join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'electron-builder.cmd' : 'electron-builder');
if (!existsSync(builderBin)) {
  console.error('build-desktop: electron-builder not installed. Run `npm ci` (lockfile includes it) on a desktop-capable host/runner.');
  process.exit(1);
}
execSync(`"${builderBin}" --publish never`, { cwd: root, stdio: 'inherit' });
console.log('build-desktop: installers written to release/');
