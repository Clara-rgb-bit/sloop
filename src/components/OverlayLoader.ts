import { lazy, type ComponentType } from 'react';
import type { CommandPaletteProps } from './CommandPalette';
import type { CreateTaskModalProps } from './CreateTaskModal';
import type { TaskDetailDrawerProps } from './TaskDetailDrawer';

export interface SyncOverlayRegistry {
  CommandPalette: ComponentType<CommandPaletteProps>;
  TaskDetailDrawer: ComponentType<TaskDetailDrawerProps>;
  CreateTaskModal: ComponentType<CreateTaskModalProps>;
}

let syncOverlayRegistry: SyncOverlayRegistry | null = null;

/**
 * Test-only hook (invoked from src/test/setup.ts) so synchronous jsdom unit tests
 * can open overlays without Suspense waterfalls or act(...) warnings while production
 * builds strictly code-split CommandPalette, TaskDetailDrawer, and CreateTaskModal.
 */
export function registerSyncOverlays(
  registry: SyncOverlayRegistry | null,
): void {
  syncOverlayRegistry = registry;
}

export function getSyncOverlays(): SyncOverlayRegistry | null {
  return syncOverlayRegistry;
}

export const LazyCommandPalette = lazy(() =>
  import('./CommandPalette').then((mod) => ({
    default: mod.CommandPalette,
  })),
);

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
