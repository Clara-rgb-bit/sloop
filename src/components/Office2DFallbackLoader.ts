import { lazy, type ComponentType } from 'react';
import type { WorkflowStageId } from '../types/workflow';
import type { HumanPosture, HumanRoleKey } from './HumanCharacter3D';

export interface OfficeDioramaSvgProps {
  stage: WorkflowStageId;
}

export interface HumanCharacter3DProps {
  role: HumanRoleKey;
  posture: HumanPosture;
  className?: string;
}

interface SyncOffice2DFallbackRegistry {
  OfficeDioramaSvg: ComponentType<OfficeDioramaSvgProps>;
  HumanCharacter3D: ComponentType<HumanCharacter3DProps>;
}

let syncFallbackRegistry: SyncOffice2DFallbackRegistry | null = null;

/**
 * Test-only hook (invoked from src/test/setup.ts) so synchronous jsdom unit tests
 * can render the 2D SVG fallback without Suspense waterfalls while production builds
 * strictly code-split OfficeDioramaSvg & HumanCharacter3D out of the entry bundle.
 */
export function registerSyncOffice2DFallback(
  registry: SyncOffice2DFallbackRegistry,
): void {
  syncFallbackRegistry = registry;
}

export function getSyncOffice2DFallback(): SyncOffice2DFallbackRegistry | null {
  return syncFallbackRegistry;
}

export const LazyOfficeDioramaSvg = lazy(() =>
  import('./OfficeDioramaSvg').then((mod) => ({
    default: mod.OfficeDioramaSvg,
  })),
);

export const LazyHumanCharacter3D = lazy(() =>
  import('./HumanCharacter3D').then((mod) => ({
    default: mod.HumanCharacter3D,
  })),
);
