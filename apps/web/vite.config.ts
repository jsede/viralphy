import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'none'",
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ');

function strictCspPlugin(): Plugin {
  return {
    name: 'viralphy-strict-csp',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        // Inject strict connect-src 'none' CSP in production builds (dev HMR uses websocket)
        if (ctx.server) {
          return html;
        }
        const metaTag = `<meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />`;
        return html.replace('<head>', `<head>\n    ${metaTag}`);
      },
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), strictCspPlugin()],
  resolve: {
    alias: {
      '@viralphy/core': resolve(__dirname, '../../packages/core/src/index.ts'),
      '@viralphy/scene-graph': resolve(__dirname, '../../packages/scene-graph/src/index.ts'),
      '@viralphy/renderer-canvas': resolve(__dirname, '../../packages/renderer-canvas/src/index.ts'),
      '@viralphy/exporter-vector': resolve(__dirname, '../../packages/exporter-vector/src/index.ts'),
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 2500,
  },
});
