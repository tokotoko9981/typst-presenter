import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'favicon.svg',
        'theme-init.js',
        'icon.svg',
        'icon-192.png',
        'icon-512.png',
        'sample-deck.pdf',
        'sample-notes.md',
        'pdfjs/**',
      ],
      manifest: {
        name: 'Typst Presenter',
        short_name: 'TypstPresenter',
        description:
          'Dual-window presentation console with speaker notes and pacing timers for Typst and arbitrary PDFs.',
        theme_color: '#0B0C0E',
        background_color: '#0B0C0E',
        display: 'standalone',
        orientation: 'landscape',
        start_url: './',
        scope: './',
        icons: [
          {
            src: 'icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,pdf,md,mjs,bcmap,properties,wasm,pfb,ttf,icc}'],
        maximumFileSizeToCacheInBytes: 60 * 1024 * 1024,
      },
    }),
  ],
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('/pdfjs-dist/') || id.includes('\\pdfjs-dist\\')) {
            return 'vendor-pdfjs';
          }
          if (
            id.includes('/react/') ||
            id.includes('/react-dom/') ||
            id.includes('/scheduler/') ||
            id.includes('\\react\\') ||
            id.includes('\\react-dom\\') ||
            id.includes('\\scheduler\\')
          ) {
            return 'vendor-react';
          }
          if (id.includes('/lucide-react/') || id.includes('\\lucide-react\\')) {
            return 'vendor-icons';
          }
          if (
            id.includes('react-markdown') ||
            id.includes('remark-') ||
            id.includes('rehype-') ||
            id.includes('unified') ||
            id.includes('micromark') ||
            id.includes('mdast-') ||
            id.includes('hast-') ||
            id.includes('unist-') ||
            id.includes('vfile') ||
            id.includes('property-information') ||
            id.includes('comma-separated-tokens') ||
            id.includes('space-separated-tokens') ||
            id.includes('character-entities') ||
            id.includes('decode-named-character-reference')
          ) {
            return 'vendor-markdown';
          }
          return undefined;
        },
      },
    },
  },
  optimizeDeps: {
    esbuildOptions: {
      target: 'es2022',
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
});
