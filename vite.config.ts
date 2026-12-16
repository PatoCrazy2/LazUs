import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  server: {
    allowedHosts: ['.trycloudflare.com', '.ngrok-free.app', '.ngrok-free.dev', '.ngrok.io'],
  },
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                {
                  name: 'vendor-react',
                  test: /[\\/]node_modules[\\/](react|react-dom|scheduler|@tanstack[\\/]react-router|@tanstack[\\/]react-query|@tanstack[\\/]router-core|@tanstack[\\/]query-core|@tanstack[\\/]history|@tanstack[\\/]react-store|@tanstack[\\/]store)[\\/]/,
                  priority: 30,
                },
                {
                  name: 'vendor-motion',
                  test: /[\\/]node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/,
                  priority: 20,
                },
                {
                  name: 'vendor-offline',
                  test: /[\\/]node_modules[\\/](dexie|dexie-react-hooks|zod)[\\/]/,
                  priority: 10,
                },
              ],
            },
          },
        },
      },
    },
  },
  plugins: [
    cloudflare(),
    react(),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      devOptions: {
        enabled: true,
        type: 'module',
      },
      includeAssets: [
        'favicon-32x32.png',
        'favicon-16x16.png',
        'apple-touch-icon.png',
        'badge-96x96.png',
        'og-image.jpg',
      ],
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff2}'],
        // No precachear runtimes ONNX/WASM ni el Worker de recorte al instalar la PWA; se cargan bajo demanda
        globIgnores: ['**/ort*', '**/cutout.worker*'],
      },
      manifest: {
        id: '/',
        start_url: '/',
        scope: '/',
        lang: 'es',
        name: 'LazUs — Para Parejas',
        short_name: 'LazUs',
        description: 'Espacio íntimo y privado para dos. Conexión diaria para parejas.',
        theme_color: '#F45EB3',
        background_color: '#F45EB3',
        display: 'standalone',
        orientation: 'portrait',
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
    }),
  ],
})
