import { lazy, type ComponentType } from 'react';
import type { CreateTaskModalProps } from './CreateTaskModal';
import type { TaskDetailDrawerProps } from './TaskDetailDrawer';

export interface SyncOverlayRegistry {
  TaskDetailDrawer: ComponentType<TaskDetailDrawerProps>;
  CreateTaskModal: ComponentType<CreateTaskModalProps>;
}

let syncOverlayRegistry: SyncOverlayRegistry | null = null;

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

export const LazyTaskDetailDrawer = lazy(() =>
  import('./TaskDetailDrawer').then((mod) => ({
    default: mod.TaskDetailDrawer,
  })),
);

export const LazyCreateTaskModal = lazy(() =>
  import('./CreateTaskModal').then((mod) => ({
    default: mod.CreateTaskModal,
  })),
);
