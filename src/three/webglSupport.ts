/**
 * Safely checks whether WebGL is available in the current browser/runtime.
 * Returns false cleanly in jsdom / headless environments without WebGL support.
 */
let cachedWebGLSupport: boolean | null = null;

export function isWebGLAvailable(): boolean {
  if (cachedWebGLSupport !== null) {
    return cachedWebGLSupport;
  }
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
  ) {
    cachedWebGLSupport = false;
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ??
      canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false }) ??
      canvas.getContext('experimental-webgl');
    cachedWebGLSupport = Boolean(gl);
    if (gl && typeof (gl as WebGLRenderingContext).getExtension === 'function') {
      try {
        const loseCtx = (gl as WebGLRenderingContext).getExtension('WEBGL_lose_context');
        loseCtx?.loseContext();
      } catch {
        // Ignore cleanup errors on partial or mocked contexts
      }
    }
    return cachedWebGLSupport;
  } catch {
    cachedWebGLSupport = false;
    return false;
  }
}

export function resetWebGLSupportCacheForTest(): void {
  cachedWebGLSupport = null;
}
