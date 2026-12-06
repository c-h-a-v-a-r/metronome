import fs from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const enableHttps = process.env.VITE_HTTPS === 'true';
const certPath = process.env.VITE_SSL_CERT;
const keyPath = process.env.VITE_SSL_KEY;
const httpsConfig =
  enableHttps && certPath && keyPath && fs.existsSync(certPath) && fs.existsSync(keyPath)
    ? { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) }
    : undefined;

if (enableHttps && !httpsConfig) {
  throw new Error(
    'VITE_HTTPS=true requires VITE_SSL_CERT and VITE_SSL_KEY to point to existing certificate files.',
  );
}

const rawBasePath = process.env.VITE_BASE_PATH || '/';
const basePath = rawBasePath.endsWith('/') ? rawBasePath : `${rawBasePath}/`;

export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'],
      manifest: {
        name: 'PulseCheck — Guitar Metronome & Timing Evaluator',
        short_name: 'PulseCheck',
        description:
          'Sample-accurate guitar practice metronome with speaker-mode mic timing evaluation and silent drop-out bars.',
        theme_color: '#09090b',
        background_color: '#09090b',
        display: 'standalone',
        orientation: 'portrait',
        start_url: basePath,
        scope: basePath,
        icons: [
          {
            src: 'icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: 'icons/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
      },
    }),
  ],
  worker: {
    format: 'es',
  },
  server: {
    host: true,
    port: 5174,
    ...(httpsConfig ? { https: httpsConfig } : {}),
  },
  preview: {
    host: true,
    port: 5174,
    ...(httpsConfig ? { https: httpsConfig } : {}),
  },
});
