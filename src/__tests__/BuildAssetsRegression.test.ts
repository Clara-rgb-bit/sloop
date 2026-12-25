import { describe, expect, it, vi } from 'vitest';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import {
  DRACO_GLTF_DECODER_URLS,
  getSharedGltfLoader,
  resolvePublicAssetUrl,
} from '../three/glbAssetLoader';

interface MinimalFs {
  existsSync(path: string): boolean;
  readdirSync(path: string): string[];
  readFileSync(path: string, encoding: string): string;
  readFileSync(path: string): Uint8Array;
}

interface MinimalPath {
  resolve(...paths: string[]): string;
}

async function loadNodeFsAndPath(): Promise<{
  fs: MinimalFs;
  path: MinimalPath;
  cwd: string;
  isCi: boolean;
}> {
  const fsSpecifier = 'node:fs';
  const pathSpecifier = 'node:path';
  const [fs, path] = (await Promise.all([
    import(/* @vite-ignore */ fsSpecifier),
    import(/* @vite-ignore */ pathSpecifier),
  ])) as [MinimalFs, MinimalPath];
  const proc = (
    globalThis as {
      process?: { cwd?: () => string; env?: Record<string, string | undefined> };
    }
  ).process;
  const cwd = proc?.cwd?.() ?? '.';
  const ciRaw = proc?.env?.CI?.trim().toLowerCase() ?? '';
  const isCi = Boolean(ciRaw) && ciRaw !== 'false' && ciRaw !== '0';
  return { fs, path, cwd, isCi };
}

describe('Build & static asset slimming regression checks', () => {
  it('removes vendored public/draco/ and unreachable public/models/animations/office-anims.glb', async () => {
    const { fs, path, cwd } = await loadNodeFsAndPath();
    expect(fs.existsSync(path.resolve(cwd, 'public/draco'))).toBe(false);
    expect(
      fs.existsSync(path.resolve(cwd, 'public/models/animations/office-anims.glb')),
    ).toBe(false);
  });

  it('configures DRACOLoader with valid glTF decoder URLs instead of node_modules/.vite/libs/ paths', () => {
    expect(typeof DRACO_GLTF_DECODER_URLS.js).toBe('string');
    expect(typeof DRACO_GLTF_DECODER_URLS.wasm).toBe('string');
    expect(DRACO_GLTF_DECODER_URLS.js.length).toBeGreaterThan(0);
    expect(DRACO_GLTF_DECODER_URLS.wasm.length).toBeGreaterThan(0);
    expect(DRACO_GLTF_DECODER_URLS.js).toMatch(/draco_wasm_wrapper/);
    expect(DRACO_GLTF_DECODER_URLS.wasm).toMatch(/draco_decoder/);
    expect(DRACO_GLTF_DECODER_URLS.js).not.toContain('node_modules/.vite/libs/');
    expect(DRACO_GLTF_DECODER_URLS.wasm).not.toContain('node_modules/.vite/libs/');

    const setPathSpy = vi.spyOn(DRACOLoader.prototype, 'setDecoderPath');
    const preloadSpy = vi
      .spyOn(DRACOLoader.prototype, 'preload')
      .mockImplementation(function (this: DRACOLoader) {
        return this;
      });
    try {
      const loader = getSharedGltfLoader();
      expect(loader.dracoLoader).toBeInstanceOf(DRACOLoader);
      expect(setPathSpy).toHaveBeenCalledWith(DRACO_GLTF_DECODER_URLS);
    } finally {
      setPathSpy.mockRestore();
      preloadSpy.mockRestore();
    }
  });

  it('verifies production dist/ output emits only the 2 glTF Draco decoder files and no three-vrm chunk when built', async () => {
    const { fs, path, cwd, isCi } = await loadNodeFsAndPath();
    const distDir = path.resolve(cwd, 'dist');
    const distAssetsDir = path.resolve(distDir, 'assets');
    if (!fs.existsSync(distAssetsDir)) {
      if (isCi) {
        throw new Error(
          `Expected production build output at ${distAssetsDir} in CI. Run \`npm run build\` before executing tests.`,
        );
      }
      return;
    }

    expect(fs.existsSync(path.resolve(distDir, 'draco'))).toBe(false);
    expect(
      fs.existsSync(path.resolve(distDir, 'models/animations/office-anims.glb')),
    ).toBe(false);

    const assets = fs.readdirSync(distAssetsDir);
    const dracoFiles = assets.filter((name) => name.startsWith('draco_')).sort();
    expect(dracoFiles).toHaveLength(2);
    expect(dracoFiles.some((name) => /^draco_decoder-.*\.wasm$/.test(name))).toBe(
      true,
    );
    expect(
      dracoFiles.some((name) => /^draco_wasm_wrapper-.*\.js$/.test(name)),
    ).toBe(true);

    // No unused three-vrm chunk emitted
    expect(assets.some((name) => name.startsWith('three-vrm-'))).toBe(false);

    // Office3DCanvas chunk should not reference standalone libs/draco asset URLs
    const officeChunk = assets.find((name) =>
      /^Office3DCanvas-.*\.js$/.test(name),
    );
    if (officeChunk) {
      const content = fs.readFileSync(
        path.resolve(distAssetsDir, officeChunk),
        'utf8',
      );
      expect(content).not.toMatch(/new URL\([^)]*libs\/draco\/draco_/);
      expect(content).not.toMatch(/draco_decoder-[^"']*\.js/);
    }
  });

  it('keeps index-*.js under 100 KiB gzip, splits react-vendor and async stage/overlay chunks, and routes three/examples/jsm into three-*.js', async () => {
    const { fs, path, cwd, isCi } = await loadNodeFsAndPath();
    const distAssetsDir = path.resolve(cwd, 'dist/assets');
    if (!fs.existsSync(distAssetsDir)) {
      if (isCi) {
        throw new Error(
          `Expected production build output at ${distAssetsDir} in CI. Run \`npm run build\` before executing tests.`,
        );
      }
      return;
    }

    const zlibSpecifier = 'node:zlib';
    const zlib = (await import(/* @vite-ignore */ zlibSpecifier)) as {
      gzipSync(data: Uint8Array, options?: { level?: number }): Uint8Array;
    };

    const assets = fs.readdirSync(distAssetsDir);
    const entryChunk = assets.find((name) => /^index-.*\.js$/.test(name));
    expect(entryChunk).toBeDefined();

    const entryRaw = fs.readFileSync(path.resolve(distAssetsDir, entryChunk!));
    const entryGzipBytes = zlib.gzipSync(entryRaw, { level: 9 }).byteLength;
    expect(entryGzipBytes).toBeLessThan(100 * 1024);

    // Vendor & lazy-loaded async chunks
    expect(assets.some((name) => /^react-vendor-.*\.js$/.test(name))).toBe(true);
    expect(assets.some((name) => /^three-.*\.js$/.test(name))).toBe(true);
    expect(assets.some((name) => /^VirtualOfficeStage-.*\.js$/.test(name))).toBe(true);
    expect(assets.some((name) => /^CommandPalette-.*\.js$/.test(name))).toBe(false);
    expect(assets.some((name) => /^TaskDetailDrawer-.*\.js$/.test(name))).toBe(true);
    expect(assets.some((name) => /^CreateTaskModal-.*\.js$/.test(name))).toBe(true);

    // Entry chunk must not eagerly bundle virtual office stage choreography, socialBreakMode dialogues, or closed overlays
    const entryContent = fs.readFileSync(
      path.resolve(distAssetsDir, entryChunk!),
      'utf8',
    );
    expect(entryContent).not.toContain('CLARA_PATROL_LOOP');
    expect(entryContent).not.toContain('office-3d-detail-drawer');
    expect(entryContent).not.toContain('NIGHT_MODE_CONVERSATIONS');
    expect(entryContent).not.toContain('咖啡机旁');

    // WOFF2-only font assets: 0 legacy .woff files and all 7 .woff2 files
    const legacyWoffFiles = assets.filter((name) => name.endsWith('.woff'));
    const woff2Files = assets.filter((name) => name.endsWith('.woff2'));
    expect(legacyWoffFiles).toHaveLength(0);
    expect(woff2Files).toHaveLength(7);

    // Split lazy CSS chunks & slim render-blocking entry CSS budget (< 70 KiB raw)
    const entryCss = assets.find((name) => /^index-.*\.css$/.test(name));
    expect(entryCss).toBeDefined();
    const entryCssBytes = fs.readFileSync(path.resolve(distAssetsDir, entryCss!)).byteLength;
    expect(entryCssBytes).toBeLessThan(70 * 1024);
    expect(assets.some((name) => /^VirtualOfficeStage-.*\.css$/.test(name))).toBe(true);
    expect(assets.some((name) => /^Office3DCanvas-.*\.css$/.test(name))).toBe(true);
    expect(assets.some((name) => /^overlays-.*\.css$/.test(name))).toBe(true);

    // three/examples/jsm/* addons (GLTFLoader, OrbitControls, DRACOLoader) must live in three-*.js, not Office3DCanvas-*.js
    const threeChunk = assets.find((name) => /^three-.*\.js$/.test(name));
    const officeChunk = assets.find((name) => /^Office3DCanvas-.*\.js$/.test(name));
    expect(threeChunk).toBeDefined();
    expect(officeChunk).toBeDefined();

    // Procedural rig fallback must be split into its own async chunk, not statically bundled in Office3DCanvas-*.js
    const proceduralRigChunk = assets.find((name) =>
      /^proceduralRigAdapter-.*\.js$/.test(name),
    );
    expect(proceduralRigChunk).toBeDefined();

    const threeContent = fs.readFileSync(
      path.resolve(distAssetsDir, threeChunk!),
      'utf8',
    );
    const officeContent = fs.readFileSync(
      path.resolve(distAssetsDir, officeChunk!),
      'utf8',
    );
    expect(threeContent).toContain('THREE.GLTFLoader');
    expect(threeContent).toContain('THREE.DRACOLoader');
    expect(officeContent).not.toContain('THREE.GLTFLoader');
    expect(officeContent).not.toContain('THREE.DRACOLoader');
    expect(officeContent).not.toContain('buildArticulatedHuman');
    expect(officeContent).not.toContain('updateArticulatedHumanPose');
  });

  it('resolves logical model paths via manifest in production and emits 16 content-hashed GLBs under dist/models/', async () => {
    // Dev/test mode keeps unhashed paths
    expect(resolvePublicAssetUrl('models/characters/clara.glb')).toMatch(
      /\/models\/characters\/clara\.glb$/,
    );
    // Production manifest maps logical paths to content-hashed URLs
    expect(
      resolvePublicAssetUrl('models/characters/clara.glb', {
        'models/characters/clara.glb': 'models/characters/clara-deadbeef.glb',
      }),
    ).toMatch(/\/models\/characters\/clara-deadbeef\.glb$/);

    const { fs, path, cwd, isCi } = await loadNodeFsAndPath();
    const distModelsDir = path.resolve(cwd, 'dist/models');
    if (!fs.existsSync(distModelsDir)) {
      if (isCi) {
        throw new Error(
          `Expected production build output at ${distModelsDir} in CI. Run \`npm run build\` before executing tests.`,
        );
      }
      return;
    }

    const charFiles = fs
      .readdirSync(path.resolve(distModelsDir, 'characters'))
      .filter((name) => name.endsWith('.glb'));
    const furnFiles = fs
      .readdirSync(path.resolve(distModelsDir, 'furniture'))
      .filter((name) => name.endsWith('.glb'));
    const allGlbs = [...charFiles, ...furnFiles];

    expect(charFiles).toHaveLength(11);
    expect(furnFiles).toHaveLength(5);
    expect(allGlbs).toHaveLength(16);
    for (const file of allGlbs) {
      expect(file, `Expected content-hashed filename for ${file}`).toMatch(
        /-[0-9a-f]{8}\.glb$/,
      );
    }
  });
});
