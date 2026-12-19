import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@viralphy/core': resolve(__dirname, 'packages/core/src/index.ts'),
      '@viralphy/scene-graph': resolve(__dirname, 'packages/scene-graph/src/index.ts'),
      '@viralphy/renderer-canvas': resolve(__dirname, 'packages/renderer-canvas/src/index.ts'),
      '@viralphy/exporter-vector': resolve(__dirname, 'packages/exporter-vector/src/index.ts'),
    },
  },
  test: {
    include: ['packages/**/*.test.ts', 'apps/**/*.test.ts'],
    testTimeout: 30000,
    environment: 'node',
  },
});
