import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'PlatePair',
        short_name: 'PlatePair',
        description: 'Offline-capable warranty evidence checking for HVAC technicians.',
        theme_color: '#14695D',
        background_color: '#F6F7F5',
        display: 'standalone',
        start_url: '/setup',
        icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' }],
      },
      workbox: {
        // Only the static app shell and bundled sample photos are cached. Firebase Auth, AI Logic,
        // Firestore and App Check requests are cross-origin and always go to the network.
        globPatterns: ['**/*.{js,css,html,svg,woff2,woff,json,jpg}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/__\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [],
      },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1300,
  },
  worker: { format: 'es' },
});
