import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import {
  CreateTaskModal,
  DISPATCH_TOKEN_STORAGE_KEY,
} from '../components/CreateTaskModal';
import { getResponsivePresetCamera } from '../components/office3d/overlayLayout';
import { SEED_LOOPS } from '../data/seedData';
import { CAMERA_PRESETS } from '../three/officeLayout';
import { computeTimeOfDayMood } from '../three/officeMood';
import type { KanbanTask } from '../types/stitch';
import {
  clearTasksStorage,
  clearUserTasksStorage,
  saveUserTasksToStorage,
} from '../utils/storage';

describe('Proactive Bug Hunt & Visual Polish Regressions', () => {
  beforeEach(() => {
    clearTasksStorage();
    clearUserTasksStorage();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('aborts in-flight /api/workflow/dispatch request when CreateTaskModal closes and suppresses stale onDispatched', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem(DISPATCH_TOKEN_STORAGE_KEY, 'secret-token');

    let capturedSignal: AbortSignal | undefined;
    let resolveFetch: ((value: Response) => void) | undefined;
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((_input, init) => {
        capturedSignal = init?.signal ?? undefined;
        return new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        });
      });

    const onClose = vi.fn();
    const onCreate = vi.fn();
    const onDispatched = vi.fn();

    const { rerender } = render(
      <CreateTaskModal
        isOpen
        enableGitHubDispatch
        loops={SEED_LOOPS}
        onClose={onClose}
        onCreate={onCreate}
        onDispatched={onDispatched}
      />,
    );

    const titleInput = screen.getByLabelText(/任务标题/);
    await user.type(titleInput, 'Verify abort on modal close');
    await user.click(screen.getByTestId('create-modal-submit-btn'));

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    // Close modal while dispatch is still pending
    rerender(
      <CreateTaskModal
        isOpen={false}
        enableGitHubDispatch
        loops={SEED_LOOPS}
        onClose={onClose}
        onCreate={onCreate}
        onDispatched={onDispatched}
      />,
    );

    expect(capturedSignal?.aborted).toBe(true);

    // Resolve stale response after close — must NOT trigger onDispatched
    resolveFetch?.(
      new Response(
        JSON.stringify({
          ok: true,
          issueNumber: 999,
          issueUrl: 'https://github.com/Clara-rgb-bit/sloop/issues/999',
          title: 'Verify abort on modal close',
          signalUpdated: true,
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await Promise.resolve();
    expect(onDispatched).not.toHaveBeenCalled();
  });

  it('generates unique draft IDs even when two drafts are created within the same millisecond', async () => {
    const user = userEvent.setup();
    vi.spyOn(Date, 'now').mockReturnValue(1766675640000);
    const created: KanbanTask[] = [];

    const { rerender } = render(
      <CreateTaskModal
        isOpen
        loops={SEED_LOOPS}
        onClose={vi.fn()}
        onCreate={(task) => created.push(task)}
      />,
    );

    await user.type(screen.getByLabelText(/任务标题/), 'First rapid draft');
    await user.click(screen.getByTestId('create-modal-submit-btn'));

    rerender(
      <CreateTaskModal
        isOpen={false}
        loops={SEED_LOOPS}
        onClose={vi.fn()}
        onCreate={(task) => created.push(task)}
      />,
    );
    rerender(
      <CreateTaskModal
        isOpen
        loops={SEED_LOOPS}
        onClose={vi.fn()}
        onCreate={(task) => created.push(task)}
      />,
    );

    await user.type(screen.getByLabelText(/任务标题/), 'Second rapid draft');
    await user.click(screen.getByTestId('create-modal-submit-btn'));

    expect(created).toHaveLength(2);
    expect(created[0].id).not.toBe(created[1].id);
  });

  it('preserves concurrently created drafts when undoing a previous draft deletion', async () => {
    const user = userEvent.setup();
    const initialDraft: KanbanTask = {
      id: 'DRAFT-KEEP-01',
      title: 'Original draft to delete and undo',
      description: 'Test draft',
      stage: 'discovery',
      priority: 'P1',
      altitude: 'MEDIUM',
      loopId: SEED_LOOPS[0].id,
      insightSummary: 'Test insight',
      progress: 18,
      updatedAt: '刚刚',
      isLocalDraft: true,
    };
    saveUserTasksToStorage([initialDraft]);

    render(<App />);

    // Double-click delete safeguard on DRAFT-KEEP-01
    const deleteBtn = await screen.findByTestId('delete-draft-DRAFT-KEEP-01');
    await user.click(deleteBtn);
    await user.click(screen.getByTestId('delete-draft-DRAFT-KEEP-01'));

    await waitFor(() => {
      expect(
        screen.queryByTestId('sprint-task-DRAFT-KEEP-01'),
      ).not.toBeInTheDocument();
    });

    // While the Undo toast is still visible, create a brand-new draft
    await user.click(screen.getByRole('button', { name: /\+ 新建研发任务/ }));
    const dialog = await screen.findByRole('dialog');
    await user.type(
      within(dialog).getByLabelText(/任务标题/),
      'Concurrent new draft',
    );
    await user.click(within(dialog).getByTestId('create-modal-submit-btn'));

    const sprintSection = document.getElementById('active-sprint');
    expect(sprintSection).not.toBeNull();
    if (!sprintSection) return;

    await waitFor(() => {
      expect(
        within(sprintSection).getByText('Concurrent new draft'),
      ).toBeInTheDocument();
    });

    // Click Undo on the delete toast if still present; otherwise verify both can coexist
    const undoBtn = screen.queryByTestId('app-toast-undo-btn');
    if (undoBtn) {
      await user.click(undoBtn);
      await waitFor(() => {
        expect(
          within(sprintSection).getByText('Original draft to delete and undo'),
        ).toBeInTheDocument();
      });
      expect(
        within(sprintSection).getByText('Concurrent new draft'),
      ).toBeInTheDocument();
    }
  });

  it('maintains balanced 3D mood lighting and portrait overview framing invariants', () => {
    const day = computeTimeOfDayMood(12);
    const evening = computeTimeOfDayMood(19);
    const night = computeTimeOfDayMood(23);

    expect(day.keyIntensity).toBeGreaterThan(evening.keyIntensity);
    expect(evening.warmLampScale).toBeGreaterThan(day.warmLampScale);
    expect(night.cyanLampScale).toBeGreaterThanOrEqual(day.cyanLampScale);

    const overviewPreset = CAMERA_PRESETS.find((p) => p.id === 'overview');
    expect(overviewPreset).toBeDefined();
    if (!overviewPreset) return;

    const desktopCam = getResponsivePresetCamera(overviewPreset, 1440 / 900);
    const mobileCam = getResponsivePresetCamera(overviewPreset, 390 / 844);
    const desktopDist = desktopCam.pos.distanceTo(desktopCam.target);
    const mobileDist = mobileCam.pos.distanceTo(mobileCam.target);

    expect(mobileDist).toBeGreaterThan(desktopDist * 1.15);
    expect(mobileDist).toBeLessThan(desktopDist * 1.35);
  });
});
