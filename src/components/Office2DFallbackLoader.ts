import type { ComponentType, LazyExoticComponent } from 'react';
import type { WorkflowStageId } from '../types/workflow';
import type { HumanPosture, HumanRoleKey } from './HumanCharacter3D';
import {
  createRetryableLazy,
  type RetryDynamicImportOptions,
} from './VirtualOfficeStageLoader';

export interface OfficeDioramaSvgProps {
  stage: WorkflowStageId;
}

export interface HumanCharacter3DProps {
  role: HumanRoleKey;
  posture: HumanPosture;
  className?: string;
}

export interface SyncOffice2DFallbackRegistry {
  OfficeDioramaSvg: ComponentType<OfficeDioramaSvgProps>;
  HumanCharacter3D: ComponentType<HumanCharacter3DProps>;
}

let syncFallbackRegistry: SyncOffice2DFallbackRegistry | null = null;

type FallbackImporter<TProps extends object> = () => Promise<{
  default: ComponentType<TProps>;
}>;

const defaultOfficeDioramaImporter: FallbackImporter<OfficeDioramaSvgProps> = () =>
  import('./OfficeDioramaSvg').then((mod) => ({
    default: mod.OfficeDioramaSvg,
  }));

const defaultHumanCharacterImporter: FallbackImporter<HumanCharacter3DProps> = () =>
  import('./HumanCharacter3D').then((mod) => ({
    default: mod.HumanCharacter3D,
  }));

let officeDioramaHandle = createRetryableLazy(defaultOfficeDioramaImporter);
let humanCharacterHandle = createRetryableLazy(defaultHumanCharacterImporter);

/**
 * Test-only hook (invoked from src/test/setup.ts) so synchronous jsdom unit tests
 * can render the 2D SVG fallback without Suspense waterfalls while production builds
 * strictly code-split OfficeDioramaSvg & HumanCharacter3D out of the entry bundle.
 */
export function registerSyncOffice2DFallback(
  registry: SyncOffice2DFallbackRegistry | null,
): void {
  syncFallbackRegistry = registry;
}

export function getSyncOffice2DFallback(): SyncOffice2DFallbackRegistry | null {
  return syncFallbackRegistry;
}

export function configureOffice2DFallbackImportersForTest(options?: {
  officeDioramaImporter?: FallbackImporter<OfficeDioramaSvgProps>;
  humanCharacterImporter?: FallbackImporter<HumanCharacter3DProps>;
  retryOptions?: RetryDynamicImportOptions;
}): void {
  officeDioramaHandle = createRetryableLazy(
    options?.officeDioramaImporter ?? defaultOfficeDioramaImporter,
    { retryOptions: options?.retryOptions },
  );
  humanCharacterHandle = createRetryableLazy(
    options?.humanCharacterImporter ?? defaultHumanCharacterImporter,
    { retryOptions: options?.retryOptions },
  );
}

export function createLazyOfficeDioramaSvg(
  importer?: FallbackImporter<OfficeDioramaSvgProps>,
  retryOptions?: RetryDynamicImportOptions,
): LazyExoticComponent<ComponentType<OfficeDioramaSvgProps>> {
  if (importer || retryOptions) {
    return createRetryableLazy(importer ?? defaultOfficeDioramaImporter, {
      retryOptions,
    }).createLazy();
  }
  return officeDioramaHandle.createLazy();
}

export function createLazyHumanCharacter3D(
  importer?: FallbackImporter<HumanCharacter3DProps>,
  retryOptions?: RetryDynamicImportOptions,
): LazyExoticComponent<ComponentType<HumanCharacter3DProps>> {
  if (importer || retryOptions) {
    return createRetryableLazy(importer ?? defaultHumanCharacterImporter, {
      retryOptions,
    }).createLazy();
  }
  return humanCharacterHandle.createLazy();
}

export const LazyOfficeDioramaSvg = createLazyOfficeDioramaSvg();
export const LazyHumanCharacter3D = createLazyHumanCharacter3D();
