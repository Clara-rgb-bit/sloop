import { lazy, type ComponentType } from 'react';
import { isWebGLAvailable } from '../three/webglSupport';
import type { VirtualOfficeStageProps } from './VirtualOfficeStage';

let syncVirtualOfficeStage: ComponentType<VirtualOfficeStageProps> | null = null;
let office3DCanvasPromise: Promise<typeof import('./Office3DCanvas')> | null = null;

/**
 * Test-only hook (invoked from src/test/setup.ts) so synchronous jsdom unit tests
 * can render VirtualOfficeStage without Suspense waterfalls or act(...) warnings
 * while production builds strictly code-split VirtualOfficeStage out of the entry bundle.
 */
export function registerSyncVirtualOfficeStage(
  component: ComponentType<VirtualOfficeStageProps>,
): void {
  syncVirtualOfficeStage = component;
}

export function getSyncVirtualOfficeStage(): ComponentType<VirtualOfficeStageProps> | null {
  return syncVirtualOfficeStage;
}

export function loadOffice3DCanvas(): Promise<typeof import('./Office3DCanvas')> {
  if (!office3DCanvasPromise) {
    office3DCanvasPromise = import('./Office3DCanvas').catch((err) => {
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

export const LazyVirtualOfficeStage = lazy(() => {
  // Eliminate the 2-hop lazy-load waterfall: prefetch Office3DCanvas (+ three)
  // concurrently with VirtualOfficeStage on WebGL-capable browsers.
  preloadOffice3DCanvas();
  return import('./VirtualOfficeStage').then((mod) => ({
    default: mod.VirtualOfficeStage,
  }));
});
