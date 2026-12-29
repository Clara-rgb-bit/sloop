import type { ComponentType, LazyExoticComponent } from 'react';
import type { ClaraLlmPilotPanelProps } from './ClaraLlmPilotPanel';
import {
  createRetryableLazy,
  type RetryDynamicImportOptions,
} from './VirtualOfficeStageLoader';

type ClaraLlmPilotImporter = () => Promise<{
  default: ComponentType<ClaraLlmPilotPanelProps>;
}>;

const defaultClaraLlmPilotImporter: ClaraLlmPilotImporter = () =>
  import('./ClaraLlmPilotPanel').then((mod) => ({
    default: mod.ClaraLlmPilotPanel,
  }));

let claraLlmPilotHandle = createRetryableLazy(defaultClaraLlmPilotImporter);
let cachedClaraLlmPilotComponent: LazyExoticComponent<
  ComponentType<ClaraLlmPilotPanelProps>
> = claraLlmPilotHandle.createLazy();

export function configureClaraLlmPilotImporterForTest(options?: {
  importer?: ClaraLlmPilotImporter;
  retryOptions?: RetryDynamicImportOptions;
}): void {
  claraLlmPilotHandle = createRetryableLazy(
    options?.importer ?? defaultClaraLlmPilotImporter,
    { retryOptions: options?.retryOptions },
  );
  cachedClaraLlmPilotComponent = claraLlmPilotHandle.createLazy();
}

export function getClaraLlmPilotPanel(): LazyExoticComponent<
  ComponentType<ClaraLlmPilotPanelProps>
> {
  return cachedClaraLlmPilotComponent;
}

export function createLazyClaraLlmPilotPanel(
  importer?: ClaraLlmPilotImporter,
  retryOptions?: RetryDynamicImportOptions,
): LazyExoticComponent<ComponentType<ClaraLlmPilotPanelProps>> {
  if (importer || retryOptions) {
    return createRetryableLazy(importer ?? defaultClaraLlmPilotImporter, {
      retryOptions,
    }).createLazy();
  }
  cachedClaraLlmPilotComponent = claraLlmPilotHandle.createLazy();
  return cachedClaraLlmPilotComponent;
}

export const LazyClaraLlmPilotPanel = cachedClaraLlmPilotComponent;
