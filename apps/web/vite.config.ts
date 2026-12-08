import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// `vite preview` imita o vercel.json (mesma origem para web, API e game) para expor tudo num único túnel (ngrok).
const api = process.env.PREVIEW_API_URL ?? 'http://localhost:3000';
const game = process.env.PREVIEW_GAME_URL ?? 'ws://localhost:4000';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  preview: {
    port: 4173,
    allowedHosts: true,
    proxy: {
      '/api/auth': api,
      '/backend': { target: api, rewrite: (p) => p.replace(/^\/backend/, '') },
      '/ws': { target: game, ws: true },
    },
  },
});
