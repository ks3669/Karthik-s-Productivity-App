import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Productivity Hub',
        short_name: 'Productivity',
        description: 'Focus timer, smart reminders, notes, and Gmail task extraction.',
        theme_color: '#073a53',
        background_color: '#052b3f',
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
        globIgnores: ['guides/**', 'karthik-creator.*'],
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // Cache only these public images when viewed. Bump the cache version
        // when replacing an image at the same URL.
        runtimeCaching: [
          {
            urlPattern: ({ sameOrigin, url }) =>
              sameOrigin && /^\/(?:guides\/gmail-step-[123]|karthik-creator)\.webp$/.test(url.pathname) && !url.search,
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
          react: ['react', 'react-dom'],
          icons: ['lucide-react']
        }
      }
    }
  }
});
