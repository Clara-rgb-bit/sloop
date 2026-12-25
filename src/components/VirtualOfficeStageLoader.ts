import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { isWebGLAvailable } from '../three/webglSupport';
import type { VirtualOfficeStageProps } from './VirtualOfficeStage';

export const CHUNK_RELOAD_GUARD_KEY = 'sloop_stage_chunk_reload_v1';
export const CHUNK_RELOAD_COOLDOWN_MS = 30_000;
export const DEFAULT_CHUNK_RETRY_DELAYS_MS: readonly number[] = [250, 600];

let syncVirtualOfficeStage: ComponentType<VirtualOfficeStageProps> | null = null;
let office3DCanvasPromise: Promise<typeof import('./Office3DCanvas')> | null = null;
let virtualOfficeStagePromise: Promise<{ default: ComponentType<VirtualOfficeStageProps> }> | null =
  null;

export interface RetryDynamicImportOptions {
  /** Backoff delays in milliseconds for each retry attempt (length === max retries). */
  retryDelaysMs?: readonly number[];
  /** Optional custom sleep function (primarily for deterministic unit tests). */
  sleep?: (ms: number) => Promise<void>;
  /** Predicate deciding whether a failure is transient / retryable. */
  shouldRetry?: (error: unknown) => boolean;
}

export interface ChunkReloadRecoveryOptions {
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  getHref?: () => string;
  navigate?: (url: string) => void;
  now?: () => number;
  cooldownMs?: number;
}

const CHUNK_LOAD_ERROR_PATTERNS: readonly RegExp[] = [
  /ChunkLoadError/i,
  /Loading chunk [\w-]+ failed/i,
  /Failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /Importing a module script failed/i,
  /Unable to preload CSS/i,
  /Failed to load module script/i,
  /dynamically imported module/i,
];

/**
 * Returns true when an error indicates a transient dynamic import or stale deployment chunk failure.
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const name =
    typeof error === 'object' && 'name' in error && typeof error.name === 'string'
      ? error.name
      : '';
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && 'message' in error && typeof error.message === 'string'
        ? error.message
        : typeof error === 'string'
          ? error
          : '';
  const combined = `${name} ${message}`.trim();
  if (!combined) return false;
  return CHUNK_LOAD_ERROR_PATTERNS.some((pattern) => pattern.test(combined));
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, ms);
  });
}

/**
 * Retries a dynamic `import()` with bounded short backoff delays before surfacing the error.
 * Prevents a single transient network blip from trapping the 3D stage in an error-isolated state.
 */
export async function retryDynamicImport<T>(
  importer: () => Promise<T>,
  options: RetryDynamicImportOptions = {},
): Promise<T> {
  const retryDelaysMs = options.retryDelaysMs ?? DEFAULT_CHUNK_RETRY_DELAYS_MS;
  const sleep = options.sleep ?? defaultSleep;
  const shouldRetry = options.shouldRetry ?? (() => true);

  let lastError: unknown;
  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
    try {
      return await importer();
    } catch (error) {
      lastError = error;
      if (attempt >= retryDelaysMs.length || !shouldRetry(error)) {
        throw error;
      }
      const delayMs = retryDelaysMs[attempt] ?? 0;
      if (delayMs > 0) {
        await sleep(delayMs);
      }
    }
  }
  throw lastError;
}

export interface RetryableLazyHandle<TProps extends object> {
  /** Loads the module with bounded retries, clearing cached promise on rejection. */
  load: () => Promise<{ default: ComponentType<TProps> }>;
  /** Creates a fresh React.lazy wrapper so manual retries bypass React's rejected lazy cache. */
  createLazy: () => LazyExoticComponent<ComponentType<TProps>>;
  /** Clears any cached in-flight or resolved module promise (used in tests/reset). */
  reset: () => void;
}

/**
 * Shared factory that wraps a dynamic importer with `retryDynamicImport`, deduplicates
 * concurrent calls, clears the cached promise on rejection, and produces fresh
 * `React.lazy()` wrappers on demand so ErrorBoundary retries can recover cleanly.
 */
export function createRetryableLazy<TProps extends object>(
  importer: () => Promise<{ default: ComponentType<TProps> }>,
  options: {
    retryOptions?: RetryDynamicImportOptions;
    onRejected?: (error: unknown) => void;
  } = {},
): RetryableLazyHandle<TProps> {
  let cachedPromise: Promise<{ default: ComponentType<TProps> }> | null = null;

  const load = (): Promise<{ default: ComponentType<TProps> }> => {
    if (!cachedPromise) {
      cachedPromise = retryDynamicImport(importer, options.retryOptions).catch((err) => {
        cachedPromise = null;
        options.onRejected?.(err);
        throw err;
      });
    }
    return cachedPromise;
  };

  return {
    load,
    createLazy: () => lazy(load),
    reset: () => {
      cachedPromise = null;
    },
  };
}

function getSafeSessionStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // Ignore SecurityError in restricted browsing contexts
  }
  return null;
}

export function buildCacheBustReloadUrl(href: string, timestamp: number): string {
  try {
    const parsed = new URL(href);
    parsed.searchParams.set('_sloop_reload', String(timestamp));
    return parsed.toString();
  } catch {
    const separator = href.includes('?') ? '&' : '?';
    return `${href}${separator}_sloop_reload=${timestamp}`;
  }
}

/**
 * Attempts a single bounded cache-busting reload when a stale deployment chunk hash causes
 * dynamic import exhaustion. Guarded by `sessionStorage` so it can never enter an infinite reload loop.
 * Returns `true` when a reload was triggered, or `false` when suppressed/unavailable.
 */
export function attemptChunkReloadRecovery(
  error: unknown,
  options: ChunkReloadRecoveryOptions = {},
): boolean {
  if (!isChunkLoadError(error)) {
    return false;
  }

  const storage = options.storage !== undefined ? options.storage : getSafeSessionStorage();
  const nowMs = (options.now ?? Date.now)();
  const cooldownMs = options.cooldownMs ?? CHUNK_RELOAD_COOLDOWN_MS;

  if (!storage) {
    return false;
  }

  try {
    const rawPrev = storage.getItem(CHUNK_RELOAD_GUARD_KEY);
    if (rawPrev) {
      const prevTs = Number(rawPrev);
      if (Number.isFinite(prevTs) && nowMs - prevTs < cooldownMs) {
        return false;
      }
    }
    storage.setItem(CHUNK_RELOAD_GUARD_KEY, String(nowMs));
  } catch {
    return false;
  }

  const href =
    options.getHref?.() ??
    (typeof window !== 'undefined' && window.location ? window.location.href : '');
  if (!href) {
    return false;
  }

  const nextUrl = buildCacheBustReloadUrl(href, nowMs);
  if (options.navigate) {
    options.navigate(nextUrl);
    return true;
  }

  if (typeof window !== 'undefined' && window.location) {
    if (typeof window.location.replace === 'function') {
      window.location.replace(nextUrl);
      return true;
    }
    if (typeof window.location.reload === 'function') {
      window.location.reload();
      return true;
    }
  }
  return false;
}

/**
 * Explicit user-triggered cache-busting reload from the fallback UI.
 */
export function triggerManualCacheBustReload(
  options: Pick<ChunkReloadRecoveryOptions, 'getHref' | 'navigate' | 'now'> = {},
): void {
  const nowMs = (options.now ?? Date.now)();
  const href =
    options.getHref?.() ??
    (typeof window !== 'undefined' && window.location ? window.location.href : '');
  if (!href) return;
  const nextUrl = buildCacheBustReloadUrl(href, nowMs);
  if (options.navigate) {
    options.navigate(nextUrl);
    return;
  }
  if (typeof window !== 'undefined' && window.location) {
    if (typeof window.location.replace === 'function') {
      window.location.replace(nextUrl);
    } else if (typeof window.location.reload === 'function') {
      window.location.reload();
    }
  }
}

/**
 * Test-only hook (invoked from src/test/setup.ts) so synchronous jsdom unit tests
 * can render VirtualOfficeStage without Suspense waterfalls or act(...) warnings
 * while production builds strictly code-split VirtualOfficeStage out of the entry bundle.
 */
export function registerSyncVirtualOfficeStage(
  component: ComponentType<VirtualOfficeStageProps> | null,
): void {
  syncVirtualOfficeStage = component;
}

export function getSyncVirtualOfficeStage(): ComponentType<VirtualOfficeStageProps> | null {
  return syncVirtualOfficeStage;
}

export function resetVirtualOfficeStageLoaderForTest(): void {
  office3DCanvasPromise = null;
  virtualOfficeStagePromise = null;
}

export function loadOffice3DCanvas(
  importer: () => Promise<typeof import('./Office3DCanvas')> = () =>
    import('./Office3DCanvas'),
  retryOptions?: RetryDynamicImportOptions,
): Promise<typeof import('./Office3DCanvas')> {
  if (!office3DCanvasPromise) {
    office3DCanvasPromise = retryDynamicImport(importer, retryOptions).catch((err) => {
      office3DCanvasPromise = null;
      throw err;
    });
  }
  return office3DCanvasPromise;
}

export function preloadOffice3DCanvas(): void {
  if (!isWebGLAvailable()) {
    return;
  }
  void loadOffice3DCanvas().catch(() => {
    // Any load failure will be surfaced cleanly by Office3DErrorBoundary when LazyOffice3DCanvas mounts
  });
}

export function loadVirtualOfficeStage(
  importer: () => Promise<typeof import('./VirtualOfficeStage')> = () =>
    import('./VirtualOfficeStage'),
  options: {
    retryOptions?: RetryDynamicImportOptions;
    reloadOptions?: ChunkReloadRecoveryOptions;
    skipPreload?: boolean;
  } = {},
): Promise<{ default: ComponentType<VirtualOfficeStageProps> }> {
  if (!options.skipPreload) {
    // Eliminate the 2-hop lazy-load waterfall: prefetch Office3DCanvas (+ three)
    // concurrently with VirtualOfficeStage on WebGL-capable browsers.
    preloadOffice3DCanvas();
  }
  if (!virtualOfficeStagePromise) {
    virtualOfficeStagePromise = retryDynamicImport(importer, options.retryOptions)
      .then((mod) => ({ default: mod.VirtualOfficeStage }))
      .catch((err) => {
        virtualOfficeStagePromise = null;
        attemptChunkReloadRecovery(err, options.reloadOptions);
        throw err;
      });
  }
  return virtualOfficeStagePromise;
}

/**
 * Creates a fresh `React.lazy` wrapper for VirtualOfficeStage so manual retry after
 * chunk-load exhaustion clears React's cached rejected lazy payload and triggers a clean load.
 */
export function createLazyVirtualOfficeStage(
  loader: () => Promise<{ default: ComponentType<VirtualOfficeStageProps> }> = () =>
    loadVirtualOfficeStage(),
) {
  return lazy(loader);
}

export const LazyVirtualOfficeStage = createLazyVirtualOfficeStage();
