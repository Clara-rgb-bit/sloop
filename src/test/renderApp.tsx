import { act, render, type RenderOptions, type RenderResult } from '@testing-library/react';
import { App } from '../App';

const DEFAULT_MICROTASK_FLUSH_TICKS = 10;

/**
 * Flushes pending microtasks (e.g. settled offline fallback fetches from
 * useGitHubLiveData and useWorkflowEngine) inside React's act(...) boundary
 * without advancing fake timers.
 */
export async function flushMicrotasks(
  ticks = DEFAULT_MICROTASK_FLUSH_TICKS,
): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i += 1) {
      await Promise.resolve();
    }
  });
}

/**
 * Renders <App /> and flushes initial mount-time async effects inside act(...)
 * so tests run with zero React act(...) warnings under both real and fake timers.
 */
export async function renderApp(
  options?: RenderOptions,
): Promise<RenderResult> {
  let result!: RenderResult;
  await act(async () => {
    result = render(<App />, options);
    for (let i = 0; i < DEFAULT_MICROTASK_FLUSH_TICKS; i += 1) {
      await Promise.resolve();
    }
  });
  return result;
}
