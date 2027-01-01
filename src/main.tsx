import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.js';
import './shared/tokens.css';

const el = document.getElementById('root');
if (!el) throw new Error('Root element missing');
createRoot(el).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

/* PWA: register the precaching service worker (teacher app only; standalone
 * pupil files never include this). Skipped inside Electron (packaged app
 * serves assets locally and does not need a worker). */
if ('serviceWorker' in navigator && !(window as unknown as { rejoinDesktop?: boolean }).rejoinDesktop) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(/* @vite-ignore */ new URL('service-worker.js', import.meta.url)).catch(() => {
      /* Offline readiness simply stays unavailable; the app still works online. */
    });
  });
}
