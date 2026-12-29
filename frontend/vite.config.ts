/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * App-shell colours mirrored from src/styles/theme.css for the manifest and
 * the iOS meta tags. theme.css stays the source of truth for in-app colours;
 * theme.ts keeps the browser theme-color meta tag in step at runtime.
 */
const THEME_COLOR = '#ffffff';
const BACKGROUND_COLOR = '#ffffff';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      // We call registerSW() ourselves in src/lib/pwa.ts so updates can be
      // applied only when the user is not mid-way through typing.
      injectRegister: null,
      // public/ files are globbed into the precache; no includeAssets needed.
      manifest: {
        id: '/',
        name: 'MG Fit Book',
        short_name: 'MG Fit Book',
        description:
          'Offline customer measurements for Mode Glamour, a fashion design business in Nigeria.',
        lang: 'en',
        dir: 'ltr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: THEME_COLOR,
        background_color: BACKGROUND_COLOR,
        categories: ['business', 'productivity', 'utilities'],
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Everything the app shell needs is precached, so the first offline
        // launch after one online visit works in full.
        globPatterns: ['**/*.{html,js,css,svg,png,webmanifest}'],
        // Skip manifest icons: the plugin adds them once from the manifest.
        globIgnores: ['pwa-*.png', 'apple-touch-icon.png'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        // No skipWaiting here: with registerType 'prompt' the waiting worker
        // stays inactive until the app calls updateSW(true) at a safe moment.
        clientsClaim: true,
      },
    }),
  ],
  server: {
    // Same-origin API during development: the sync client always calls /api.
    proxy: {
      '/api': 'http://127.0.0.1:8000',
    },
  },
  preview: {
    // Same for `npm run preview` (the production build).
    proxy: {
      '/api': 'http://127.0.0.1:8000',
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['./src/test/setup.ts'],
  },
});
