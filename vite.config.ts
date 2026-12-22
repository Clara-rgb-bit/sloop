import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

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
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 650,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('/node_modules/three/') ||
            id.includes('\\node_modules\\three\\')
          ) {
            return 'three';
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
  },
});
