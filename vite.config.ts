import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { zippedModel } from './build/zippedModel';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    zippedModel(),
    VitePWA({
      // A new version waits until nobody would lose anything: src/app/newVersion.ts and public/sw-wait.js.
      registerType: 'prompt',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Productivity Hub',
        short_name: 'Productivity',
        description: 'Focus timer, smart reminders and structured notes.',
        theme_color: '#f4f2f9',
        background_color: '#f4f2f9',
        display: 'standalone',
        icons: [
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable'
          }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,woff2}'],
        navigateFallbackDenylist: [
          /^\/api\//,
          /^\/auth\/callback/,
          /^\/privacy(?:\.html)?$/,
          /^\/why-local-ai(?:\.html)?$/,
          /^\/google1911293dd4534264\.html$/
        ],
        globIgnores: [
          'google1911293dd4534264.html',
          'karthik-creator.*',
          'sw-wait.js',
          'assets/pdf-*.js',
          'assets/bgeWebWorker-*.js',
          'assets/bge-small-heads-*.js',
          'assets/exportPdf-*.js',
          'assets/exportDocx-*.js',
          'assets/html2canvas.esm-*.js',
          'assets/index.es-*.js'
        ],
        importScripts: ['sw-wait.js'],
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // Only public assets. Never cache uploaded content, session data or API calls.
        runtimeCaching: [
          {
            // Reuse the opt-in runtime offline. No models or private data in precache.
            urlPattern: ({ sameOrigin, url }) =>
              sameOrigin && !url.search &&
              /^\/assets\/(bgeWebWorker-[\w-]+\.js|ort-wasm-simd-threaded-[\w-]+\.wasm)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'local-inference-v2', expiration: { maxEntries: 2 } }
          },
          {
            // The PDF worker already loads on demand. Keep both files for offline reuse.
            urlPattern: ({ sameOrigin, url }) =>
              sameOrigin && !url.search && /^\/assets\/(pdf-[\w-]+\.js|pdf\.worker\.min-[\w-]+\.mjs)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'pdf-import-v1' }
          },
          {
            // Keep heavy PDF/DOCX export libraries off the upfront precache; cache on first use.
            urlPattern: ({ sameOrigin, url }) =>
              sameOrigin &&
              !url.search &&
              /^\/assets\/(?:exportPdf|exportDocx|html2canvas\.esm|index\.es)-[\w-]+\.js$/.test(
                url.pathname
              ),
            handler: 'CacheFirst',
            options: { cacheName: 'export-libs-v1' }
          },
          {
            urlPattern: ({ sameOrigin, url }) =>
              sameOrigin && /^\/karthik-creator\.webp$/.test(url.pathname) && !url.search,
            handler: 'CacheFirst',
            options: { cacheName: 'public-illustrations-v1' }
          }
        ]
      }
    })
  ],
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-dom/client'],
          icons: ['lucide-react']
        }
      }
    }
  }
});
