import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';

const STANDALONE_DRACO_URL_RE =
  /new URL\(\s*['"]\.\.\/libs\/draco\/draco_(?:decoder\.wasm|wasm_wrapper\.js|decoder\.js)['"]\s*,\s*import\.meta\.url\s*\)\.toString\(\)/g;

function stripStandaloneDracoUrlsPlugin(): Plugin {
  return {
    name: 'strip-standalone-draco-urls',
    enforce: 'pre',
    transform(code, id) {
      const normalizedId = id.split('?')[0].replace(/\\/g, '/');
      if (!normalizedId.endsWith('three/examples/jsm/loaders/DRACOLoader.js')) {
        return null;
      }
      const transformed = code.replace(STANDALONE_DRACO_URL_RE, "''");
      if (transformed === code) {
        return null;
      }
      return { code: transformed, map: null };
    },
  };
}

function getProcessEnv(): Record<string, string | undefined> {
  return (
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
      .process?.env ?? {}
  );
}

function resolveBasePath(): string {
  const env = getProcessEnv();
  const explicitBase = env.VITE_BASE_PATH?.trim();
  return explicitBase || '/';
}

export default defineConfig({
  base: resolveBasePath(),
  plugins: [stripStandaloneDracoUrlsPlugin(), react()],
  optimizeDeps: {
    exclude: ['three/examples/jsm/loaders/DRACOLoader.js'],
  },
  build: {
    chunkSizeWarningLimit: 750,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replace(/\\/g, '/');
          if (normalizedId.includes('/node_modules/three/')) {
            return 'three';
          }
          if (
            normalizedId.includes('/node_modules/react/') ||
            normalizedId.includes('/node_modules/react-dom/') ||
            normalizedId.includes('/node_modules/scheduler/')
          ) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: true,
    testTimeout: 15000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/__tests__/**',
        'src/test/**',
        'src/types/**',
        'src/**/*.d.ts',
        'src/main.tsx',
      ],
      thresholds: {
        statements: 87,
        branches: 78,
        functions: 83,
        lines: 87,
      },
    },
  },
});
