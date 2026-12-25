import type { ComponentType, LazyExoticComponent } from 'react';
import type { CreateTaskModalProps } from './CreateTaskModal';
import type { TaskDetailDrawerProps } from './TaskDetailDrawer';
import {
  createRetryableLazy,
  type RetryDynamicImportOptions,
} from './VirtualOfficeStageLoader';

export interface SyncOverlayRegistry {
  TaskDetailDrawer: ComponentType<TaskDetailDrawerProps>;
  CreateTaskModal: ComponentType<CreateTaskModalProps>;
}

let syncOverlayRegistry: SyncOverlayRegistry | null = null;

type OverlayImporter<TProps extends object> = () => Promise<{
  default: ComponentType<TProps>;
}>;

const defaultTaskDetailDrawerImporter: OverlayImporter<TaskDetailDrawerProps> = () =>
  import('./TaskDetailDrawer').then((mod) => ({
    default: mod.TaskDetailDrawer,
  }));

const defaultCreateTaskModalImporter: OverlayImporter<CreateTaskModalProps> = () =>
  import('./CreateTaskModal').then((mod) => ({
    default: mod.CreateTaskModal,
  }));

let taskDetailDrawerHandle = createRetryableLazy(defaultTaskDetailDrawerImporter);
let createTaskModalHandle = createRetryableLazy(defaultCreateTaskModalImporter);

/**
 * Test-only hook (invoked from src/test/setup.ts) so synchronous jsdom unit tests
 * can open overlays without Suspense waterfalls or act(...) warnings while production
 * builds strictly code-split TaskDetailDrawer and CreateTaskModal.
 */
export function registerSyncOverlays(
  registry: SyncOverlayRegistry | null,
): void {
  syncOverlayRegistry = registry;
}

export function getSyncOverlays(): SyncOverlayRegistry | null {
  return syncOverlayRegistry;
}

export function configureOverlayImportersForTest(options?: {
  taskDetailDrawerImporter?: OverlayImporter<TaskDetailDrawerProps>;
  createTaskModalImporter?: OverlayImporter<CreateTaskModalProps>;
  retryOptions?: RetryDynamicImportOptions;
}): void {
  taskDetailDrawerHandle = createRetryableLazy(
    options?.taskDetailDrawerImporter ?? defaultTaskDetailDrawerImporter,
    { retryOptions: options?.retryOptions },
  );
  createTaskModalHandle = createRetryableLazy(
    options?.createTaskModalImporter ?? defaultCreateTaskModalImporter,
    { retryOptions: options?.retryOptions },
  );
}

export function createLazyTaskDetailDrawer(
  importer?: OverlayImporter<TaskDetailDrawerProps>,
  retryOptions?: RetryDynamicImportOptions,
): LazyExoticComponent<ComponentType<TaskDetailDrawerProps>> {
  if (importer || retryOptions) {
    return createRetryableLazy(importer ?? defaultTaskDetailDrawerImporter, {
      retryOptions,
    }).createLazy();
  }
  return taskDetailDrawerHandle.createLazy();
}

export function createLazyCreateTaskModal(
  importer?: OverlayImporter<CreateTaskModalProps>,
  retryOptions?: RetryDynamicImportOptions,
): LazyExoticComponent<ComponentType<CreateTaskModalProps>> {
  if (importer || retryOptions) {
    return createRetryableLazy(importer ?? defaultCreateTaskModalImporter, {
      retryOptions,
    }).createLazy();
  }
  return createTaskModalHandle.createLazy();
}

export const LazyTaskDetailDrawer = createLazyTaskDetailDrawer();
export const LazyCreateTaskModal = createLazyCreateTaskModal();
