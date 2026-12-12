import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': { target: process.env.VITE_WORKER_PROXY_TARGET ?? 'http://127.0.0.1:8787', changeOrigin: true, secure: false } } },
  preview: { port: 4173 },
  build: { target: 'es2022' },
});
