import { defineConfig, type Plugin, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export function isTauriBuildEnv(env: Record<string, string | undefined> = process.env): boolean {
  const platform = env.TAURI_ENV_PLATFORM?.trim();
  if (platform && platform.length > 0) {
    return true;
  }
  const flag = env.TAURI_BUILD?.trim().toLowerCase();
  return flag === '1' || flag === 'true';
}

export const TAURI_SW_KILL_SWITCH_SOURCE = [
  '// Self-destructing Service Worker for Tauri desktop builds.',
  '// Clears legacy CacheStorage and unregisters itself without touching IndexedDB or localStorage.',
  "self.addEventListener('install', () => {",
  '  self.skipWaiting();',
  '});',
  "self.addEventListener('activate', (event) => {",
  '  event.waitUntil(',
  '    (async () => {',
  '      try {',
  '        const keys = await caches.keys();',
  '        await Promise.all(keys.map((key) => caches.delete(key)));',
  '      } catch {',
  '        // Ignore cache cleanup errors',
  '      }',
  '      try {',
  '        await self.registration.unregister();',
  '      } catch {',
  '        // Ignore unregister errors',
  '      }',
  '      try {',
  "        const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });",
  '        for (const client of windowClients) {',
  "          if ('navigate' in client && typeof client.navigate === 'function') {",
  '            client.navigate(client.url).catch(() => {});',
  '          }',
  '        }',
  '      } catch {',
  '        // Ignore client navigation errors',
  '      }',
  '    })(),',
  '  );',
  '});',
  '',
].join('\n');

export const TAURI_REGISTER_SW_NOOP_SOURCE =
  '/* Service Worker registration is disabled in Tauri desktop builds. */\n';

export function createTauriSwKillSwitchPlugin(): Plugin {
  return {
    name: 'tauri-sw-kill-switch',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: TAURI_SW_KILL_SWITCH_SOURCE,
      });
      this.emitFile({
        type: 'asset',
        fileName: 'registerSW.js',
        source: TAURI_REGISTER_SW_NOOP_SOURCE,
      });
    },
  };
}

export function createViteConfig(env: Record<string, string | undefined> = process.env): UserConfig {
  const isTauriBuild = isTauriBuildEnv(env);

  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      isTauriBuild
        ? createTauriSwKillSwitchPlugin()
        : VitePWA({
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
              globPatterns: [
                '**/*.{js,css,html,svg,png,pdf,md,mjs,bcmap,properties,wasm,pfb,ttf,icc}',
              ],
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
  };
}

export default defineConfig(() => createViteConfig(process.env));
