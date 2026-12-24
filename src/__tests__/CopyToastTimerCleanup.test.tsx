import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveSprintCard } from '../components/ActiveSprintCard';
import { CreateTaskModal } from '../components/CreateTaskModal';
import { TaskDetailDrawer } from '../components/TaskDetailDrawer';
import { SEED_LOOPS } from '../data/seedData';
import type { KanbanTask } from '../types/stitch';

const SAMPLE_DRAFT: KanbanTask = {
  id: 'DRAFT-TMR1',
  title: 'Timer cleanup verification draft',
  description: 'Verify copy-toast timers are deduplicated and cleared on unmount.',
  insightSummary: 'Local draft',
  loopId: SEED_LOOPS[0].id,
  stage: 'discovery',
  priority: 'P1',
  altitude: 'MEDIUM',
  updatedAt: '刚刚',
  isLocalDraft: true,
};

const LOOP_MAP = new Map(SEED_LOOPS.map((loop) => [loop.id, loop]));

describe('Copy-toast setTimeout timer cleanup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('ActiveSprintCard debounces rapid copy clicks and clears pending timeout on unmount', async () => {
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout');
    const { unmount } = render(
      <ActiveSprintCard
        tasks={[SAMPLE_DRAFT]}
        totalCount={1}
        sprintProgress={20}
        filters={{ loopId: 'ALL', roleGroup: 'ALL', stage: 'ALL', priority: 'ALL', search: '' }}
        loopMap={LOOP_MAP}
        activePrTaskId={null}
        onChangeFilters={vi.fn()}
        onResetFilters={vi.fn()}
        onResetDemoData={vi.fn()}
        onSelectTask={vi.fn()}
        onPreviewPr={vi.fn()}
      />,
    );

    const copyBtn = screen.getByTestId(`copy-draft-template-${SAMPLE_DRAFT.id}`);

    // First click schedules 2000ms timer
    await act(async () => {
      fireEvent.click(copyBtn);
    });
    expect(copyBtn).toHaveTextContent('已复制');

    // Advance 1500ms, then click again — previous timer must be cleared so copied state stays active past t=2000ms
    await act(async () => {
      vi.advanceTimersByTime(1500);
      fireEvent.click(copyBtn);
    });
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(copyBtn).toHaveTextContent('已复制');

    // Unmount while the second timer is still pending — must clear without firing
    unmount();
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('CreateTaskModal debounces rapid copy clicks and clears pending timeout on close/unmount', async () => {
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout');
    const { rerender, unmount } = render(
      <CreateTaskModal
        isOpen={true}
        loops={SEED_LOOPS}
        onClose={vi.fn()}
        onCreate={vi.fn()}
      />,
    );

    const copyBtn = screen.getByTestId('create-modal-copy-template-btn');

    await act(async () => {
      fireEvent.click(copyBtn);
    });
    expect(copyBtn).toHaveTextContent('已复制派发模板');

    await act(async () => {
      vi.advanceTimersByTime(1500);
      fireEvent.click(copyBtn);
    });
    const clearsAfterDoubleClick = clearTimeoutSpy.mock.calls.length;
    expect(clearsAfterDoubleClick).toBeGreaterThanOrEqual(1);

    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(copyBtn).toHaveTextContent('已复制派发模板');

    // Closing the modal clears the pending timer immediately
    rerender(
      <CreateTaskModal
        isOpen={false}
        loops={SEED_LOOPS}
        onClose={vi.fn()}
        onCreate={vi.fn()}
      />,
    );
    expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(clearsAfterDoubleClick);
    expect(vi.getTimerCount()).toBe(0);
    unmount();
  });

  it('TaskDetailDrawer debounces rapid copy clicks and clears pending timeout on close/unmount', async () => {
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout');
    const { rerender, unmount } = render(
      <TaskDetailDrawer
        task={SAMPLE_DRAFT}
        loop={SEED_LOOPS[0]}
        onClose={vi.fn()}
        onMoveStage={vi.fn()}
        onMergePr={vi.fn()}
      />,
    );

    const copyBtn = screen.getByTestId('drawer-copy-template-btn');

    await act(async () => {
      fireEvent.click(copyBtn);
    });
    expect(copyBtn).toHaveTextContent('已复制派发模板');

    await act(async () => {
      vi.advanceTimersByTime(1500);
      fireEvent.click(copyBtn);
    });
    const clearsAfterDoubleClick = clearTimeoutSpy.mock.calls.length;
    expect(clearsAfterDoubleClick).toBeGreaterThanOrEqual(1);

    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(copyBtn).toHaveTextContent('已复制派发模板');

    // Closing the drawer (task -> null) clears the pending timer immediately
    rerender(
      <TaskDetailDrawer
        task={null}
        loop={undefined}
        onClose={vi.fn()}
        onMoveStage={vi.fn()}
        onMergePr={vi.fn()}
      />,
    );
    expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(clearsAfterDoubleClick);
    expect(vi.getTimerCount()).toBe(0);
    unmount();
  });
});
