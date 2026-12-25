import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import {
  layoutProjectedOverlays,
  type ProjectedOverlayItem,
} from '../components/office3d/overlayLayout';
import { LivePrStreamCard } from '../components/LivePrStreamCard';
import { TopNavbar } from '../components/TopNavbar';
import { VirtualOfficeStage } from '../components/VirtualOfficeStage';
import { SEED_LOOPS, SEED_TASKS } from '../data/seedData';
import { useOverlayFocus } from '../hooks/useOverlayFocus';
import type { KanbanTask } from '../types/stitch';
import type { ResolvedWorkflowState } from '../types/workflow';

function makeSpeaker(
  id: string,
  displayName: string,
  bubble: string,
  screenX: number,
  screenY: number,
  isSelected = false,
): ProjectedOverlayItem {
  return {
    id,
    kind: 'permanent',
    displayName,
    accent: 'cyan',
    bubble,
    isExpanded: true,
    showBubble: true,
    isSelected,
    isSpeaking: true,
    screenX,
    screenY,
    visible: true,
  };
}

function computeOverlayRect(item: ProjectedOverlayItem, isCompact: boolean) {
  const nameCharW = isCompact ? 9.5 : 11;
  const pillW = Math.min(
    isCompact ? 124 : 156,
    36 + item.displayName.length * nameCharW,
  );
  const bubbleW =
    item.showBubble && item.bubble
      ? Math.min(
          isCompact ? 164 : 212,
          26 + item.bubble.length * (isCompact ? 9.5 : 10.5),
        )
      : 0;
  const boxW = Math.max(pillW, bubbleW) + 8;
  const boxH = item.showBubble ? (isCompact ? 52 : 60) : isCompact ? 26 : 30;
  return {
    left: item.screenX - boxW / 2,
    right: item.screenX + boxW / 2,
    top: item.screenY - boxH,
    bottom: item.screenY,
  };
}

const SAMPLE_WORKFLOW: ResolvedWorkflowState = {
  requirementId: 'PR-162',
  requirementTitle: 'Round 2 polish audit',
  stage: 'pr_review',
  stageIndex: 3,
  lifecyclePhase: 'working',
  stageLabel: '提交 PR 与代码审查',
  activeDepartment: '研发工程部 · 质量保障部',
  activeRoles: ['clara', 'dev-lead', 'qa-lead'],
  activeOwners: [],
  activeTaskSummary: 'PR-162 · Round 2 polish audit',
  broadcast: '正在审查 PR #162',
  updatedAt: '刚刚',
  lastSyncedAt: '2026-06-01T12:00:00.000Z',
  prNumber: 162,
  runId: 9162,
  ciStatus: 'passing',
  recentCommit: null,
  mode: 'live_github',
};

describe('Polish & Bug-Hunt Round 2 Regressions', () => {
  it('separates 3 closely gathered speakers with bubbles on desktop and mobile with zero overlap', () => {
    const desktopSpeakers = [
      makeSpeaker('a', 'Clara', '这版黑曜石质感很稳', 640, 320, true),
      makeSpeaker('b', '研发主管', '玻璃会议室又差点订不到', 648, 324),
      makeSpeaker('c', '测试主管', '回归测试全绿通过', 636, 328),
    ];

    const laidOutDesktop = layoutProjectedOverlays(desktopSpeakers, 1280, 680, false);
    expect(laidOutDesktop).toHaveLength(3);

    const desktopRects = laidOutDesktop.map((it) => computeOverlayRect(it, false));
    for (let i = 0; i < desktopRects.length; i++) {
      for (let j = i + 1; j < desktopRects.length; j++) {
        const a = desktopRects[i];
        const b = desktopRects[j];
        const overlaps =
          a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        expect(overlaps).toBe(false);
      }
    }

    const mobileSpeakers = [
      makeSpeaker('a', 'Clara', '茶歇一下聊需求', 195, 220, true),
      makeSpeaker('b', '美工', '动效减缓模式已验收', 200, 224),
      makeSpeaker('c', '前台', '网关规则刚加固完', 192, 228),
    ];
    const laidOutMobile = layoutProjectedOverlays(mobileSpeakers, 390, 390, false);
    expect(laidOutMobile).toHaveLength(3);

    const mobileRects = laidOutMobile.map((it) => computeOverlayRect(it, true));
    for (let i = 0; i < mobileRects.length; i++) {
      for (let j = i + 1; j < mobileRects.length; j++) {
        const a = mobileRects[i];
        const b = mobileRects[j];
        const overlaps =
          a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        expect(overlaps).toBe(false);
      }
    }
  });

  it('closes shortcuts help popover on outside pointerdown', async () => {
    const user = userEvent.setup();
    render(
      <VirtualOfficeStage
        loops={SEED_LOOPS}
        selectedLoopId="ALL"
        selectedCollaboratorId={null}
        workflow={SAMPLE_WORKFLOW}
        isReplaying={false}
        hasManualOverride={false}
        taskCountByLoop={new Map()}
        activePrNumber={162}
        activePrCiLabel="CI PASS"
        activePrCiTone="emerald"
        githubActionsSummary="CI PASS"
        onToggleReplay={vi.fn()}
        onSelectStage={vi.fn()}
        onClearStageOverride={vi.fn()}
        onSelectLoop={vi.fn()}
        onSelectCollaborator={vi.fn()}
      />,
    );

    await user.click(screen.getByTestId('office-shortcuts-toggle'));
    expect(screen.getByTestId('office-shortcuts-popover')).toBeInTheDocument();

    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId('office-shortcuts-popover')).not.toBeInTheDocument();
  });

  it('closes only the substep popover on Escape without dismissing selected character', async () => {
    const user = userEvent.setup();
    const onClearSelection = vi.fn();

    render(
      <VirtualOfficeStage
        loops={SEED_LOOPS}
        selectedLoopId="nOMWV1Hacco"
        selectedCollaboratorId={null}
        workflow={SAMPLE_WORKFLOW}
        isReplaying={false}
        hasManualOverride={false}
        taskCountByLoop={new Map()}
        activePrNumber={162}
        activePrCiLabel="CI PASS"
        activePrCiTone="emerald"
        githubActionsSummary="CI PASS"
        onToggleReplay={vi.fn()}
        onSelectStage={vi.fn()}
        onClearStageOverride={vi.fn()}
        onSelectLoop={vi.fn()}
        onSelectCollaborator={vi.fn()}
        onClearSelection={onClearSelection}
      />,
    );

    const substepTrigger = screen.getByTestId('workflow-substep-trigger');
    await user.click(substepTrigger);
    expect(screen.getByTestId('workflow-substep-popover')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('workflow-substep-popover')).not.toBeInTheDocument();
    expect(onClearSelection).not.toHaveBeenCalled();
  });

  it('stops Escape propagation and supports arrow navigation in TopNavbar mobile nav', async () => {
    const user = userEvent.setup();
    const windowEscapeSpy = vi.fn();
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') windowEscapeSpy();
    };
    window.addEventListener('keydown', onWindowKeyDown);

    try {
      render(
        <TopNavbar
          activeSection="showcase-top"
          onNavigateSection={vi.fn()}
          onOpenCreateModal={vi.fn()}
        />,
      );

      await user.click(screen.getByTestId('mobile-nav-toggle'));
      const panel = screen.getByTestId('mobile-nav-panel');
      const items = within(panel).getAllByRole('button');
      items[0].focus();
      expect(document.activeElement).toBe(items[0]);

      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toBe(items[1]);

      await user.keyboard('{End}');
      expect(document.activeElement).toBe(items[items.length - 1]);

      await user.keyboard('{Home}');
      expect(document.activeElement).toBe(items[0]);

      await user.keyboard('{Escape}');
      expect(screen.queryByTestId('mobile-nav-panel')).not.toBeInTheDocument();
      expect(windowEscapeSpy).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', onWindowKeyDown);
    }
  });

  it('uses preventScroll when restoring fallback focus in useOverlayFocus', async () => {
    const user = userEvent.setup();
    const focusSpy = vi.fn();

    function Harness() {
      const [open, setOpen] = useState(true);
      const ref = useRef<HTMLDivElement | null>(null);
      useOverlayFocus({
        isOpen: open,
        containerRef: ref,
        mode: 'non-modal',
        fallbackFocusSelector: '#test-fallback-target',
      });
      return (
        <div>
          <div id="test-fallback-target" tabIndex={-1} ref={(el) => {
            if (el) el.focus = focusSpy;
          }} />
          {open && (
            <div ref={ref}>
              <button type="button" onClick={() => setOpen(false)}>
                关闭
              </button>
            </div>
          )}
        </div>
      );
    }

    render(<Harness />);
    await user.click(screen.getByRole('button', { name: '关闭' }));
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('deduplicates PR-# tab label when task.id matches PR-<prNumber>', () => {
    const loopMap = new Map(SEED_LOOPS.map((l) => [l.id, l]));
    const liveTask: KanbanTask = {
      ...SEED_TASKS[0],
      id: 'PR-162',
      pipeline: {
        codingTaskId: 'CT-162',
        codingStatus: 'completed',
        branch: 'main',
        prNumber: 162,
        prTitle: 'Round 2 polish',
        prStatus: 'merged',
        checks: [{ name: 'CI', status: 'passed', duration: '1m' }],
      },
    };
    const customIdTask: KanbanTask = {
      ...SEED_TASKS[0],
      id: 'SL-408',
      pipeline: {
        codingTaskId: 'CT-408',
        codingStatus: 'completed',
        branch: 'feat/demo',
        prNumber: 1284,
        prTitle: 'Demo PR',
        prStatus: 'open',
        checks: [{ name: 'CI', status: 'passed', duration: '1m' }],
      },
    };

    render(
      <LivePrStreamCard
        prTasks={[liveTask, customIdTask]}
        activePrTask={liveTask}
        loopMap={loopMap}
        onSelectPrTask={vi.fn()}
        onMergePr={vi.fn()}
        onInspectTask={vi.fn()}
      />,
    );

    const liveTab = screen.getByRole('tab', { name: '#162' });
    expect(liveTab.textContent).not.toContain('PR-162');

    const customTab = screen.getByRole('tab', { name: /#1284/ });
    expect(customTab.textContent).toContain('SL-408');
  });
});
