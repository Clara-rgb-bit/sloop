import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

function getProcessEnv(): Record<string, string | undefined> {
  return (
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
      .process?.env ?? {}
  );
}

function resolveBasePath(command: 'build' | 'serve'): string {
  const env = getProcessEnv();
  const explicitBase = env.VITE_BASE_PATH?.trim();
  if (explicitBase) {
    return explicitBase;
  }

  const cfPages = env.CF_PAGES?.trim().toLowerCase();
  if (cfPages && cfPages !== '0' && cfPages !== 'false') {
    return '/';
  }

  return command === 'build' ? '/sloop/' : '/';
}

export default defineConfig(({ command }) => ({
  base: resolveBasePath(command),
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 650,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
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
}));
