import path from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

// VITE_MOCK=1 (solo para la vista previa de capturas, ver preview/): sustituye Privy por un simulado.
// El build normal (`npm run build`) NO incluye nada de esto.
const mock = process.env.VITE_MOCK === '1';
const mockAliases = mock
  ? [
      { find: /^@privy-io\/react-auth\/solana$/, replacement: path.resolve(import.meta.dirname, 'preview/mock-privy-solana.ts') },
      { find: /^@privy-io\/react-auth$/, replacement: path.resolve(import.meta.dirname, 'preview/mock-privy.tsx') },
    ]
  : [];

// SITE_URL (opcional, p. ej. https://cleopad.pages.dev): hace absolutas las URLs de og:image. Sin él quedan relativas.
const siteUrl = (process.env.SITE_URL ?? '').replace(/\/$/, '');
const siteUrlPlugin = { name: 'site-url', transformIndexHtml: (html: string) => html.replaceAll('%SITE_URL%', siteUrl) };

export default defineConfig({
  plugins: [react(), tailwindcss(), siteUrlPlugin],
  resolve: { alias: [...mockAliases, { find: '@', replacement: path.resolve(import.meta.dirname, 'src') }] },
  server: {
    host: '0.0.0.0',
    port: 5173,
    // `npm run pages:dev` (wrangler) serves /api on 8788; proxy to it while using `npm run dev`.
    proxy: { '/api': 'http://127.0.0.1:8788' },
  },
  build: { outDir: process.env.OUT_DIR ?? 'dist', emptyOutDir: true },
});
