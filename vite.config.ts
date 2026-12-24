import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function inlineBuiltCssPlugin(): Plugin {
  return {
    name: 'inline-built-css',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const htmlAsset = bundle['index.html'];
      if (!htmlAsset || htmlAsset.type !== 'asset' || typeof htmlAsset.source !== 'string') {
        return;
      }

      let html = htmlAsset.source;
      const cssKeysToDelete: string[] = [];

      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type !== 'asset' || !fileName.endsWith('.css')) {
          continue;
        }

        const cssText =
          typeof output.source === 'string'
            ? output.source
            : new TextDecoder().decode(output.source);
        const escapedFile = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const linkRe = new RegExp(
          `<link\\b[^>]*rel=["']stylesheet["'][^>]*href=["'](?:\\.?/)?${escapedFile}["'][^>]*>`,
          'i',
        );

        if (!linkRe.test(html)) {
          continue;
        }

        const safeCss = cssText.replace(/<\/style/gi, '<\\/style');
        html = html.replace(linkRe, () => `<style>${safeCss}</style>`);
        cssKeysToDelete.push(fileName);
      }

      htmlAsset.source = html;
      for (const key of cssKeysToDelete) {
        delete bundle[key];
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      base: './',
      scope: './',
      includeManifestIcons: false,
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,wasm}'],
        globIgnores: ['**/stockfish-*-asm.js'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: /\/engine\/stockfish-.*-asm\.js$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'stockfish-asm-fallback',
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
      manifest: {
        name: 'Ajedrez',
        short_name: 'Ajedrez',
        description: 'Ajedrez local sin distracciones con Stockfish.',
        lang: 'es',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#f6f4ef',
        theme_color: '#2c2a26',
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
          },
          {
            src: 'icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
    inlineBuiltCssPlugin(),
  ],
});
