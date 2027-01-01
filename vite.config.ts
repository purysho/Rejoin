import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const base = process.env.VITE_BASE ?? '/Rejoin/';

export default defineConfig({
  plugins: [react()],
  base,
  server: {
    allowedHosts: process.env.FREECODE_PREVIEW_HOST ? [process.env.FREECODE_PREVIEW_HOST] : [],
  },
  build: { outDir: 'dist', sourcemap: false, target: 'es2023' },
  worker: { format: 'es' },
});
