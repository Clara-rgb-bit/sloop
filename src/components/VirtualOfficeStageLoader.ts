import { lazy, type ComponentType } from 'react';
import type { VirtualOfficeStageProps } from './VirtualOfficeStage';

let syncVirtualOfficeStage: ComponentType<VirtualOfficeStageProps> | null = null;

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

export const LazyVirtualOfficeStage = lazy(() =>
  import('./VirtualOfficeStage').then((mod) => ({
    default: mod.VirtualOfficeStage,
  })),
);
