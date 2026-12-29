import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { CreateTaskModal } from '../components/CreateTaskModal';
import { HumanCharacter3D } from '../components/HumanCharacter3D';
import { registerSyncOffice2DFallback } from '../components/Office2DFallbackLoader';
import { OfficeDioramaSvg } from '../components/OfficeDioramaSvg';
import { registerSyncOverlays } from '../components/OverlayLoader';
import { TaskDetailDrawer } from '../components/TaskDetailDrawer';
import { VirtualOfficeStage } from '../components/VirtualOfficeStage';
import { registerSyncVirtualOfficeStage } from '../components/VirtualOfficeStageLoader';

configure({ asyncUtilTimeout: 3000 });

registerSyncOffice2DFallback({
  OfficeDioramaSvg,
  HumanCharacter3D,
});

registerSyncVirtualOfficeStage(VirtualOfficeStage);

registerSyncOverlays({
  TaskDetailDrawer,
  CreateTaskModal,
});

// Stub HTMLCanvasElement.prototype.getContext in jsdom so canvas texture/probe helpers
// return null cleanly without emitting "Not implemented: HTMLCanvasElement.prototype.getContext".
// Preserves isWebGLAvailable() === false in jsdom.
if (
  typeof HTMLCanvasElement !== 'undefined' &&
  typeof navigator !== 'undefined' &&
  /jsdom/i.test(navigator.userAgent)
) {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    writable: true,
    value: () => null,
  });
}

let allowConsoleErrorsForCurrentTest = false;
let capturedConsoleErrors: string[] = [];

/**
 * Opt out of the zero-stderr console.error guard for the current test
 * (for example, tests that intentionally trigger React Error Boundaries).
 */
export function allowConsoleErrorsInCurrentTest(): void {
  allowConsoleErrorsForCurrentTest = true;
}

/**
 * Returns console.error messages captured so far during the active test.
 */
export function getCapturedConsoleErrorsForCurrentTest(): readonly string[] {
  return [...capturedConsoleErrors];
}

function formatConsoleArgs(args: unknown[]): string {
  return args
    .map((arg) => {
      if (typeof arg === 'string') return arg;
      if (arg instanceof Error) return arg.message;
      try {
        return JSON.stringify(arg);
      } catch {
        return String(arg);
      }
    })
    .join(' ');
}

const originalConsoleError = console.error.bind(console);
const guardedConsoleError = (...args: unknown[]): void => {
  const message = formatConsoleArgs(args);
  capturedConsoleErrors.push(message);
  if (!allowConsoleErrorsForCurrentTest) {
    originalConsoleError(...args);
  }
};

// Direct assignment (not vi.spyOn) so suite-level vi.restoreAllMocks() cannot disable the guard.
console.error = guardedConsoleError;

beforeEach(() => {
  allowConsoleErrorsForCurrentTest = false;
  capturedConsoleErrors = [];
  if (console.error !== guardedConsoleError) {
    console.error = guardedConsoleError;
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('offline in unit test'))),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();

  const violations = capturedConsoleErrors;
  const isAllowed = allowConsoleErrorsForCurrentTest;
  capturedConsoleErrors = [];
  allowConsoleErrorsForCurrentTest = false;

  if (!isAllowed && violations.length > 0) {
    throw new Error(
      `Unexpected console.error call(s) detected in test (${violations.length}). Call allowConsoleErrorsInCurrentTest() if this error path is intentional:\n${violations.join('\n---\n')}`,
    );
  }
});

