import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // Registered from src/pwa/registerUpdates.ts, which also checks for new
      // versions when the app returns to the foreground.
      injectRegister: false,
      includeAssets: ['icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png'],
      manifest: false, // we ship our own /manifest.webmanifest
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        // Never precache or cache API responses — digests/transcripts are dynamic.
        navigateFallbackDenylist: [/^\/private\//, /^\/api\//],
        runtimeCaching: [
          {
            urlPattern: /\/api\//,
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  server: {
    host: true,
    port: 5175,
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
