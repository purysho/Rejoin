// Rejoin desktop main process. Security posture (spec §11/§12):
// contextIsolation on, sandbox on, nodeIntegration off, no remote content,
// no new windows, navigation locked to the packaged protocol, permissions
// denied, no updater/phone-home. The renderer is served from the packaged
// static build over a custom protocol where available, else file:// of the
// bundled dist (documented fallback; packaged builds prefer rejoin://app/).
import { app, BrowserWindow, protocol, session, shell } from 'electron';
import { existsSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = join(fileURLToPath(new URL('.', import.meta.url)));
const distDir = join(here, '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.txt': 'text/plain' };

function extOf(p) { const i = p.lastIndexOf('.'); return i < 0 ? '' : p.slice(i).toLowerCase(); }

if (protocol.isPerInstance === undefined) { /* older Electron: registerSchemesAsPrivileged below covers it */ }
try {
  protocol.registerSchemesAsPrivileged([{ scheme: 'rejoin', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
} catch { /* already registered */ }

app.whenReady().then(() => {
  protocol.handle('rejoin', async (request) => {
    const url = new URL(request.url);
    let rel = decodeURIComponent(url.pathname || '/index.html');
    if (rel === '/' || rel === '') rel = '/index.html';
    const target = normalize(join(distDir, rel));
    if (!target.startsWith(normalize(distDir))) return new Response('Forbidden', { status: 403 });
    if (!existsSync(target)) return new Response('Not found', { status: 404 });
    const { readFile } = await import('node:fs/promises');
    const body = await readFile(target);
    return new Response(body, { headers: { 'Content-Type': MIME[extOf(target)] ?? 'application/octet-stream' } });
  });

  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  const win = new BrowserWindow({
    width: 1180, height: 820, minWidth: 720, minHeight: 520,
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('before-input-event', () => { /* no dev shortcuts in packaged build */ });
  win.webContents.on('will-navigate', (event, target) => {
    if (!target.startsWith('rejoin://app/')) {
      event.preventDefault();
      if (/^https:\/\/(github\.com|purysho\.github\.io)\//.test(target)) void shell.openExternal(target);
    }
  });
  win.once('ready-to-show', () => win.show());
  win.loadURL('rejoin://app/index.html').catch(() => {
    win.loadFile(join(distDir, 'index.html')).catch(() => {
      win.loadURL('data:text/html,<title>Rejoin</title><p>Rejoin could not start: packaged app files are missing. Reinstall Rejoin.</p>');
    });
  });

  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) win.show(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
