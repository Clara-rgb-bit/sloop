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

interface MinimalNodeFs {
  existsSync(path: string): boolean;
  readdirSync(path: string, options: { withFileTypes: true }): Array<{
    name: string;
    isDirectory(): boolean;
    isFile(): boolean;
  }>;
  readFileSync(path: string): Uint8Array;
  renameSync(oldPath: string, newPath: string): void;
}

interface MinimalNodePath {
  join(...paths: string[]): string;
  resolve(...paths: string[]): string;
  relative(from: string, to: string): string;
}

interface MinimalNodeCrypto {
  createHash(algorithm: string): {
    update(data: Uint8Array): { digest(encoding: 'hex'): string };
  };
}

async function loadNodeBuildModules(): Promise<{
  fs: MinimalNodeFs;
  path: MinimalNodePath;
  crypto: MinimalNodeCrypto;
}> {
  const fsSpecifier = 'node:fs';
  const pathSpecifier = 'node:path';
  const cryptoSpecifier = 'node:crypto';
  const [fs, path, crypto] = (await Promise.all([
    import(/* @vite-ignore */ fsSpecifier),
    import(/* @vite-ignore */ pathSpecifier),
    import(/* @vite-ignore */ cryptoSpecifier),
  ])) as [MinimalNodeFs, MinimalNodePath, MinimalNodeCrypto];
  return { fs, path, crypto };
}

function getProcessCwd(): string {
  return (
    (globalThis as { process?: { cwd?: () => string } }).process?.cwd?.() ?? '.'
  );
}

/**
 * Emits content-hashed `.glb` filenames under `dist/models/` during `vite build` and injects
 * `__PUBLIC_MODEL_MANIFEST__` so `resolvePublicAssetUrl` maps logical model paths to immutable
 * hashed URLs in production while keeping unhashed paths in dev/test mode.
 */
function contentHashPublicModelsPlugin(): Plugin {
  let manifest: Record<string, string> = {};
  let outDir = 'dist';
  let isBuild = false;

  return {
    name: 'content-hash-public-models',
    async config(userConfig, { command }) {
      isBuild = command === 'build';
      manifest = {};
      if (!isBuild) {
        return {
          define: {
            __PUBLIC_MODEL_MANIFEST__: JSON.stringify(manifest),
          },
        };
      }

      const { fs, path, crypto } = await loadNodeBuildModules();
      const rootDir = userConfig.root ? path.resolve(userConfig.root) : getProcessCwd();
      const publicDir = path.resolve(rootDir, userConfig.publicDir || 'public');
      const modelsDir = path.join(publicDir, 'models');
      outDir = path.resolve(rootDir, userConfig.build?.outDir || 'dist');

      const walkGlbs = (dir: string): void => {
        if (!fs.existsSync(dir)) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walkGlbs(fullPath);
          } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.glb')) {
            const bytes = fs.readFileSync(fullPath);
            const hash = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 8);
            const logicalRel = path.relative(publicDir, fullPath).replace(/\\/g, '/');
            const hashedRel = logicalRel.replace(/\.glb$/i, `-${hash}.glb`);
            manifest[logicalRel] = hashedRel;
          }
        }
      };

      walkGlbs(modelsDir);

      return {
        define: {
          __PUBLIC_MODEL_MANIFEST__: JSON.stringify(manifest),
        },
      };
    },
    async closeBundle() {
      if (!isBuild) return;
      const entries = Object.entries(manifest);
      if (entries.length === 0) return;

      const { fs, path } = await loadNodeBuildModules();
      for (const [logicalRel, hashedRel] of entries) {
        const srcPath = path.join(outDir, logicalRel);
        const destPath = path.join(outDir, hashedRel);
        if (fs.existsSync(srcPath) && srcPath !== destPath) {
          fs.renameSync(srcPath, destPath);
        }
      }
    },
  };
}

export default defineConfig({
  base: resolveBasePath(),
  plugins: [stripStandaloneDracoUrlsPlugin(), contentHashPublicModelsPlugin(), react()],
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
      include: ['src/**/*.{ts,tsx}', 'functions/**/*.ts', 'shared/**/*.ts'],
      exclude: [
        'src/__tests__/**',
        'src/test/**',
        'src/types/**',
        'src/**/*.d.ts',
        'functions/**/*.d.ts',
        'shared/**/*.d.ts',
        'src/main.tsx',
      ],
      thresholds: {
        statements: 90,
        branches: 80,
        functions: 89,
        lines: 90,
        'functions/**/*.ts': {
          statements: 85,
          branches: 77,
          functions: 94,
          lines: 85,
        },
        'shared/**/*.ts': {
          statements: 91,
          branches: 83,
          functions: 97,
          lines: 91,
        },
        'shared/ciFailureSummary.ts': {
          statements: 91,
          branches: 86,
          functions: 96,
          lines: 91,
        },
        'src/hooks/useIsMobileViewport.ts': {
          statements: 96,
          branches: 96,
          functions: 96,
          lines: 96,
        },
        'src/services/**/*.ts': {
          statements: 88,
          branches: 70,
          functions: 97,
          lines: 88,
        },
        'src/services/claraChatStore.ts': {
          statements: 94,
          branches: 80,
          functions: 96,
          lines: 94,
        },
        'src/services/claraLlm.ts': {
          statements: 91,
          branches: 70,
          functions: 96,
          lines: 91,
        },
        'src/three/screenTextures.ts': {
          statements: 90,
          branches: 85,
          functions: 95,
          lines: 90,
        },
        'src/three/scene/furnitureUpgrades.ts': {
          statements: 90,
          branches: 85,
          functions: 95,
          lines: 90,
        },
        'src/components/Office3DCanvas.tsx': {
          statements: 73,
          branches: 55,
          functions: 56,
          lines: 73,
        },
        'src/components/VirtualOfficeStageLoader.ts': {
          statements: 65,
          branches: 70,
          functions: 65,
          lines: 65,
        },
      },
    },
  },
});
