import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import globalCss from '../styles/global.css?raw';
import claraLlmPilotCss from '../styles/claraLlmPilot.css?raw';
import overlaysCss from '../styles/overlays.css?raw';
import virtualOfficeStageCss from '../styles/virtualOfficeStage.css?raw';
import { ActiveSprintCard } from '../components/ActiveSprintCard';
import { ClaraLlmPilotPanel } from '../components/ClaraLlmPilotPanel';
import { CreateTaskModal } from '../components/CreateTaskModal';
import { LivePrStreamCard } from '../components/LivePrStreamCard';
import { TaskDetailDrawer } from '../components/TaskDetailDrawer';
import { VirtualOfficeStage } from '../components/VirtualOfficeStage';
import { renderClaraMarkdown } from '../components/claraMarkdown';
import { CLARA_LOOP_ID } from '../data/officeCharacters';
import { SEED_LOOPS, SEED_TASKS } from '../data/seedData';
import {
  getClaraChatStoreSnapshot,
  resetClaraChatOnConfigClear,
} from '../services/claraChatStore';
import {
  saveClaraLlmConfig,
} from '../services/claraLlm';
import {
  DEFAULT_WORKFLOW_STATE,
  ROLE_ID_TO_LOOP_ID,
} from '../services/workflowState';
import type { KanbanTask, LoopAgent } from '../types/stitch';
import type { ResolvedWorkflowState } from '../types/workflow';
import {
  matchesLabelInName,
  normalizeAccessibleText,
} from '../utils/accessibleName';
import {
  ACCESSIBLE_SCROLL_REGION_CLASS,
  getScrollRegionProps,
} from '../utils/accessibleScrollRegion';

function getComputedAccessibleName(el: HTMLElement): string {
  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel && ariaLabel.trim()) {
    return normalizeAccessibleText(ariaLabel);
  }
  return normalizeAccessibleText(el.textContent ?? '');
}

function getVisibleTextExcludingAriaHidden(el: HTMLElement): string {
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('[aria-hidden="true"], .sr-only').forEach((n) => n.remove());
  return normalizeAccessibleText(clone.textContent ?? '');
}

function makeWorkflowFixture(
  overrides: Partial<ResolvedWorkflowState> = {},
): ResolvedWorkflowState {
  return {
    ...DEFAULT_WORKFLOW_STATE,
    mode: 'workflow_state',
    stage: 'dev_dispatch',
    stageIndex: 2,
    lifecyclePhase: 'dispatch',
    stageLabel: '派发与协同开发',
    activeDepartment: '研发工程部',
    activeOwners: [],
    activeTaskSummary: 'WCAG 2.2 无障碍修复',
    lastSyncedAt: new Date().toISOString(),
    ciStatus: 'passing',
    requirementTitle: 'WCAG 2.2 无障碍修复',
    activeRoles: ['nOMWV1Hacco'],
    roles: {
      'dev-lead': {
        roleId: 'dev-lead',
        stage: 'developing',
        stageLabel: '派发与协同开发',
        progress: 65,
        taskTitle: '修复可访问性问题',
        statusText: '推进中',
        updatedAt: new Date().toISOString(),
        ttlMinutes: 60,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      },
    },
    queuedTasks: [
      { id: 'Q-1', title: '队列任务一', priority: 'P0', role: 'dev-lead', status: 'queued' },
      { id: 'Q-2', title: '队列任务二', priority: 'P1', role: 'qa', status: 'queued' },
    ],
    ...overrides,
  };
}

function makeLoopMap(): Map<string, LoopAgent> {
  return new Map(SEED_LOOPS.map((loop) => [loop.id, loop]));
}

function makeVirtualOfficeProps(workflow: ResolvedWorkflowState) {
  return {
    loops: SEED_LOOPS,
    tasks: SEED_TASKS,
    selectedLoopId: CLARA_LOOP_ID,
    selectedCollaboratorId: null,
    workflow,
    isReplaying: false,
    hasManualOverride: false,
    taskCountByLoop: new Map<string, number>(),
    activePrNumber: null,
    activePrCiLabel: 'CI 通过',
    activePrCiTone: 'emerald' as const,
    githubActionsSummary: '100%',
    onToggleReplay: vi.fn(),
    onSelectStage: vi.fn(),
    onClearStageOverride: vi.fn(),
    onSelectLoop: vi.fn(),
    onSelectCollaborator: vi.fn(),
  };
}

function makeSseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  let index = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(encoder.encode(chunks[index]));
        index += 1;
      } else {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('WCAG 2.2 Accessibility Remediations (Scroll Regions, Clara Panel, Overlays & Sprint)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetClaraChatOnConfigClear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    resetClaraChatOnConfigClear();
  });

  describe('1. Shared accessible scroll-region pattern', () => {
    it('getScrollRegionProps supplies tabIndex=0, shared class, and preserves native semantics when role is omitted', () => {
      const listProps = getScrollRegionProps({
        className: 'sprint-queued-list',
        ariaLabel: '排期任务队列',
      });
      expect(listProps).toEqual({
        tabIndex: 0,
        className: `sprint-queued-list ${ACCESSIBLE_SCROLL_REGION_CLASS}`,
        'aria-label': '排期任务队列',
      });
      expect('role' in listProps).toBe(false);

      const regionProps = getScrollRegionProps({
        className: 'panel-body',
        role: 'region',
        ariaLabel: '任务详情内容',
      });
      expect(regionProps).toEqual({
        tabIndex: 0,
        className: `panel-body ${ACCESSIBLE_SCROLL_REGION_CLASS}`,
        role: 'region',
        'aria-label': '任务详情内容',
      });
    });

    it('applies tabIndex=0 and accessible names to .github-pr-list, .panel-body, .sprint-queued-list, .clara-queued-tasks-list, .clara-llm-messages, and .clara-md-code-block', () => {
      const loopMap = makeLoopMap();
      const prTasks = SEED_TASKS.filter((t) => Boolean(t.pipeline));
      const workflow = makeWorkflowFixture();

      // 1. LivePrStreamCard (.github-pr-list)
      const { container: prContainer } = render(
        <LivePrStreamCard
          prTasks={prTasks}
          activePrTask={prTasks[0] ?? null}
          loopMap={loopMap}
          githubPulls={[
            {
              number: 101,
              title: 'feat: accessibility scroll region',
              state: 'OPEN',
              branch: 'feat/a11y',
              author: 'alice',
              updatedAt: new Date().toISOString(),
              url: 'https://github.com/Clara-rgb-bit/sloop/pull/101',
              isDraft: false,
            },
          ]}
          onSelectPrTask={vi.fn()}
          onMergePr={vi.fn()}
          onInspectTask={vi.fn()}
        />,
      );
      const prList = prContainer.querySelector('.github-pr-list');
      expect(prList).not.toBeNull();
      expect(prList).toHaveAttribute('tabindex', '0');
      expect(prList).toHaveAttribute('role', 'list');
      expect(prList).toHaveClass(ACCESSIBLE_SCROLL_REGION_CLASS);
      expect(prList?.getAttribute('aria-label')).toBeTruthy();

      // 2. TaskDetailDrawer (.panel-body)
      const { container: drawerContainer } = render(
        <TaskDetailDrawer
          task={SEED_TASKS[0]}
          loop={SEED_LOOPS[0]}
          onClose={vi.fn()}
          onMoveStage={vi.fn()}
          onMergePr={vi.fn()}
        />,
      );
      const panelBody = drawerContainer.querySelector('.panel-body');
      expect(panelBody).not.toBeNull();
      expect(panelBody).toHaveAttribute('tabindex', '0');
      expect(panelBody).toHaveAttribute('role', 'region');
      expect(panelBody).toHaveAttribute('aria-label', '任务详情内容');
      expect(panelBody).toHaveClass(ACCESSIBLE_SCROLL_REGION_CLASS);

      // 3. ActiveSprintCard (.sprint-queued-list)
      render(
        <ActiveSprintCard
          tasks={SEED_TASKS}
          totalCount={SEED_TASKS.length}
          sprintProgress={50}
          filters={{
            stage: 'ALL',
            priority: 'ALL',
            loopId: 'ALL',
            roleGroup: 'ALL',
            search: '',
          }}
          loopMap={loopMap}
          activePrTaskId={null}
          workflow={workflow}
          onChangeFilters={vi.fn()}
          onResetFilters={vi.fn()}
          onResetDemoData={vi.fn()}
          onSelectTask={vi.fn()}
          onPreviewPr={vi.fn()}
        />,
      );
      const sprintQueued = screen.getByTestId('sprint-queued-tasks-list');
      expect(sprintQueued.tagName).toBe('OL');
      expect(sprintQueued).toHaveAttribute('tabindex', '0');
      expect(sprintQueued).not.toHaveAttribute('role');
      expect(sprintQueued).toHaveAttribute('aria-label', '排期任务队列');
      expect(sprintQueued).toHaveClass(ACCESSIBLE_SCROLL_REGION_CLASS);

      // 4. VirtualOfficeStage (.clara-queued-tasks-list)
      render(<VirtualOfficeStage {...makeVirtualOfficeProps(workflow)} />);
      const claraQueued = screen.getByTestId('clara-queued-tasks-list');
      expect(claraQueued.tagName).toBe('OL');
      expect(claraQueued).toHaveAttribute('tabindex', '0');
      expect(claraQueued).not.toHaveAttribute('role');
      expect(claraQueued).toHaveAttribute('aria-label', 'Clara 排期任务队列');
      expect(claraQueued).toHaveClass(ACCESSIBLE_SCROLL_REGION_CLASS);

      // 5. ClaraLlmPilotPanel (.clara-llm-messages)
      saveClaraLlmConfig({
        baseUrl: 'http://localhost:11434/v1',
        model: 'qwen2.5',
        apiKey: '',
      });
      render(
        <ClaraLlmPilotPanel
          workflow={workflow}
          tasks={SEED_TASKS}
        />,
      );
      const messages = screen.getByTestId('clara-llm-messages');
      expect(messages).toHaveAttribute('tabindex', '0');
      expect(messages).toHaveAttribute('role', 'log');
      expect(messages).toHaveAttribute('aria-label', 'Clara 对话记录');
      expect(messages).toHaveAttribute('aria-live', 'polite');
      expect(messages).toHaveAttribute('aria-relevant', 'additions text');
      expect(messages).toHaveAttribute('aria-busy', 'false');
      expect(messages).toHaveClass(ACCESSIBLE_SCROLL_REGION_CLASS);

      // 6. claraMarkdown (<pre className="clara-md-code-block">)
      const { container: mdContainer } = render(
        <div>{renderClaraMarkdown('```ts\nconst x = 1;\n```')}</div>,
      );
      const codeBlock = mdContainer.querySelector('pre.clara-md-code-block');
      expect(codeBlock).not.toBeNull();
      expect(codeBlock).toHaveAttribute('tabindex', '0');
      expect(codeBlock).toHaveAttribute('role', 'region');
      expect(codeBlock).toHaveAttribute('aria-label', '代码块');
      expect(codeBlock).toHaveClass(ACCESSIBLE_SCROLL_REGION_CLASS);
    });
  });

  describe('2. Clara chat panel WCAG 2.2 remediation', () => {
    it('supports APG roving-tabindex keyboard navigation on clara-drawer-tablist (ArrowRight, ArrowLeft, Home, End)', async () => {
      const workflow = makeWorkflowFixture();
      render(<VirtualOfficeStage {...makeVirtualOfficeProps(workflow)} />);

      const chatTab = screen.getByTestId('clara-drawer-tab-chat');
      const detailsTab = screen.getByTestId('clara-drawer-tab-details');

      // No saved config => defaults to 'details' tab active
      expect(detailsTab).toHaveAttribute('aria-selected', 'true');
      expect(detailsTab).toHaveAttribute('tabindex', '0');
      expect(chatTab).toHaveAttribute('aria-selected', 'false');
      expect(chatTab).toHaveAttribute('tabindex', '-1');

      detailsTab.focus();
      fireEvent.keyDown(detailsTab, { key: 'ArrowLeft' });
      expect(chatTab).toHaveAttribute('aria-selected', 'true');
      expect(chatTab).toHaveAttribute('tabindex', '0');
      expect(detailsTab).toHaveAttribute('tabindex', '-1');
      expect(document.activeElement).toBe(chatTab);
      await screen.findByTestId('clara-llm-pilot-section');

      fireEvent.keyDown(chatTab, { key: 'End' });
      expect(detailsTab).toHaveAttribute('aria-selected', 'true');
      expect(document.activeElement).toBe(detailsTab);

      fireEvent.keyDown(detailsTab, { key: 'Home' });
      expect(chatTab).toHaveAttribute('aria-selected', 'true');
      expect(document.activeElement).toBe(chatTab);

      fireEvent.keyDown(chatTab, { key: 'ArrowRight' });
      expect(detailsTab).toHaveAttribute('aria-selected', 'true');
      expect(document.activeElement).toBe(detailsTab);
    });

    it('provides accessible labels on all 4 inputs, links BYOK configError with aria-invalid/aria-describedby, and sets ARIA group/pressed on tone presets', async () => {
      const user = userEvent.setup();

      render(
        <ClaraLlmPilotPanel
          workflow={makeWorkflowFixture()}
          tasks={SEED_TASKS}
        />,
      );

      await user.click(screen.getByTestId('clara-llm-configure-prompt'));

      // Persona note input has accessible name
      const personaNote = screen.getByTestId('clara-persona-note-input');
      expect(personaNote).toHaveAccessibleName('Clara 风格备注');

      // Tone presets wrapped in role="group" with aria-labelledby and aria-pressed
      const toneGroup = screen.getByRole('group', { name: 'Clara 语气偏好' });
      const conciseBtn = within(toneGroup).getByTestId('clara-tone-concise');
      const warmBtn = within(toneGroup).getByTestId('clara-tone-warm');
      expect(conciseBtn).toHaveAttribute('aria-pressed', 'true');
      expect(warmBtn).toHaveAttribute('aria-pressed', 'false');

      await user.click(warmBtn);
      expect(warmBtn).toHaveAttribute('aria-pressed', 'true');
      expect(conciseBtn).toHaveAttribute('aria-pressed', 'false');

      // Trigger BYOK validation error (empty fields)
      await user.click(screen.getByTestId('clara-llm-save-btn'));
      const configError = screen.getByTestId('clara-llm-config-error');
      expect(configError).toHaveAttribute('id', 'clara-llm-config-error');
      expect(configError).toHaveAttribute('role', 'alert');

      for (const testId of [
        'clara-llm-base-url-input',
        'clara-llm-model-input',
        'clara-llm-api-key-input',
      ]) {
        const input = screen.getByTestId(testId);
        expect(input).toHaveAttribute('aria-invalid', 'true');
        expect(input).toHaveAttribute('aria-describedby', 'clara-llm-config-error');
      }

      // Open memory book and verify add & edit inputs have accessible names
      await user.click(screen.getByTestId('clara-memory-toggle-btn'));
      const memoryAddInput = screen.getByTestId('clara-memory-add-input');
      expect(memoryAddInput).toHaveAccessibleName('添加长期记忆');
      await user.type(memoryAddInput, '优先汇报 P0 阻塞');
      await user.click(screen.getByTestId('clara-memory-add-btn'));
      await user.click(screen.getByTestId('clara-memory-edit-btn'));
      expect(screen.getByTestId('clara-memory-edit-input')).toHaveAccessibleName(
        '编辑长期记忆',
      );
    });

    it('provides accessible name on chat input and aria-expanded/aria-controls on clara-llm-dispatch-edit-btn', async () => {
      const user = userEvent.setup();
      const saved = saveClaraLlmConfig({
        baseUrl: 'http://localhost:11434/v1',
        model: 'qwen2.5',
        apiKey: '',
      });
      expect(saved.normalized).toBeTruthy();

      const replyWithDispatch =
        '好的，我来帮你派发。\n```json\n{"action":"dispatch_task","targetRole":"前台","title":"补齐无障碍回归测试","priority":"P1","summary":"校验 WCAG 2.2"}\n```';
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          makeSseResponse([
            `data: ${JSON.stringify({ choices: [{ delta: { content: replyWithDispatch } }] })}\n\n`,
            'data: [DONE]\n\n',
          ]),
        ),
      );

      render(
        <ClaraLlmPilotPanel
          workflow={makeWorkflowFixture()}
          tasks={SEED_TASKS}
        />,
      );

      const chatInput = screen.getByTestId('clara-llm-chat-input');
      expect(chatInput).toHaveAccessibleName('给 Clara 发消息');

      await user.type(chatInput, '派发一个测试任务');
      await user.click(screen.getByTestId('clara-llm-send-btn'));

      const editBtn = await screen.findByTestId('clara-llm-dispatch-edit-btn');
      await waitFor(() => {
        expect(getClaraChatStoreSnapshot().isStreaming).toBe(false);
      });
      expect(editBtn).toHaveAttribute('aria-expanded', 'false');
      const controlsId = editBtn.getAttribute('aria-controls');
      expect(controlsId).toBeTruthy();

      await user.click(editBtn);
      expect(editBtn).toHaveAttribute('aria-expanded', 'true');
      const editor = screen.getByTestId('clara-llm-dispatch-editor');
      expect(editor).toHaveAttribute('id', controlsId!);
    });

    it('renders Markdown #, ##, ### headings as semantic h4, h5, h6 elements with .clara-md-heading', () => {
      const { container } = render(
        <div>
          {renderClaraMarkdown('# 一级标题\n## 二级标题\n### 三级标题')}
        </div>,
      );

      const h4 = container.querySelector('h4.clara-md-heading');
      const h5 = container.querySelector('h5.clara-md-heading');
      const h6 = container.querySelector('h6.clara-md-heading');
      expect(h4).toHaveTextContent('一级标题');
      expect(h5).toHaveTextContent('二级标题');
      expect(h6).toHaveTextContent('三级标题');
      expect(container.querySelector('p.clara-md-heading')).toBeNull();
    });
  });

  describe('3. Task overlays & sprint controls remediation', () => {
    it('moves focus cleanly on unlock cancel, unlock confirm, lock dispatch, and dispatch success in CreateTaskModal', async () => {
      const user = userEvent.setup();
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              ok: true,
              issueNumber: 321,
              issueUrl: 'https://github.com/Clara-rgb-bit/sloop/issues/321',
              title: '验证焦点迁移',
              signalUpdated: true,
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
      );

      render(
        <CreateTaskModal
          isOpen
          loops={SEED_LOOPS}
          enableGitHubDispatch
          onClose={vi.fn()}
          onCreate={vi.fn()}
        />,
      );

      // Open unlock form, then cancel -> focus restores to dispatch-unlock-toggle-btn
      await user.click(screen.getByTestId('dispatch-unlock-toggle-btn'));
      const unlockForm = screen.getByTestId('dispatch-unlock-form');
      await user.click(within(unlockForm).getByRole('button', { name: '取消' }));
      await waitFor(() => {
        expect(document.activeElement).toBe(
          screen.getByTestId('dispatch-unlock-toggle-btn'),
        );
      });

      // Open unlock form, enter token, confirm -> focus moves to dispatch-lock-btn
      await user.click(screen.getByTestId('dispatch-unlock-toggle-btn'));
      await user.type(screen.getByLabelText(/派发口令/), 'secret-token');
      await user.click(screen.getByTestId('dispatch-unlock-confirm-btn'));
      await waitFor(() => {
        expect(document.activeElement).toBe(
          screen.getByTestId('dispatch-lock-btn'),
        );
      });

      // Lock dispatch -> focus moves back to dispatch-unlock-toggle-btn
      await user.click(screen.getByTestId('dispatch-lock-btn'));
      await waitFor(() => {
        expect(document.activeElement).toBe(
          screen.getByTestId('dispatch-unlock-toggle-btn'),
        );
      });

      // Unlock again and submit -> focus moves inside dispatch-success-panel
      await user.click(screen.getByTestId('dispatch-unlock-toggle-btn'));
      await user.type(screen.getByLabelText(/派发口令/), 'secret-token');
      await user.click(screen.getByTestId('dispatch-unlock-confirm-btn'));
      await user.type(screen.getByLabelText(/任务标题/), '验证焦点迁移');
      await user.click(screen.getByTestId('create-modal-submit-btn'));

      const successPanel = await screen.findByTestId('dispatch-success-panel');
      await waitFor(() => {
        expect(successPanel.contains(document.activeElement)).toBe(true);
      });
    });

    it('satisfies WCAG 2.5.3 Label in Name on all 3 TaskDetailDrawer action buttons across states', async () => {
      const user = userEvent.setup();
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText },
      });

      const draftWithFailedCi: KanbanTask = {
        ...SEED_TASKS[0],
        id: 'DRAFT-A11Y-1',
        title: '修复抽屉按钮命名',
        isLocalDraft: true,
        pipeline: {
          codingTaskId: 'CODING-A11Y-1',
          codingStatus: 'completed',
          branch: 'fix/a11y',
          prNumber: 77,
          prStatus: 'open',
          checks: [
            {
              name: 'Typecheck & Lint',
              status: 'failed',
              duration: '12s',
              failureSummary: {
                checkName: 'Typecheck & Lint',
                stepName: 'npm run lint',
                summary: '1 error found',
              },
            },
          ],
          diffPreview: {
            filePath: 'src/App.tsx',
            additions: 1,
            deletions: 1,
            lines: [{ type: 'context', lineNumber: 1, content: 'export {}' }],
          },
        },
      };

      render(
        <TaskDetailDrawer
          task={draftWithFailedCi}
          loop={SEED_LOOPS[0]}
          onClose={vi.fn()}
          onMoveStage={vi.fn()}
          onMergePr={vi.fn()}
          onEditDraft={vi.fn()}
          onDeleteDraft={vi.fn()}
        />,
      );

      // 1. Copy CI failure summary (default -> copied)
      const copyCiBtn = screen.getByTestId('drawer-copy-ci-failure-btn');
      expect(
        matchesLabelInName(
          getVisibleTextExcludingAriaHidden(copyCiBtn),
          getComputedAccessibleName(copyCiBtn),
        ),
      ).toBe(true);
      await user.click(copyCiBtn);
      await waitFor(() => {
        expect(copyCiBtn).toHaveTextContent('已复制');
      });
      expect(
        matchesLabelInName(
          getVisibleTextExcludingAriaHidden(copyCiBtn),
          getComputedAccessibleName(copyCiBtn),
        ),
      ).toBe(true);

      // 2. Edit draft button
      const editDraftBtn = screen.getByTestId('drawer-edit-draft-btn');
      expect(
        matchesLabelInName(
          getVisibleTextExcludingAriaHidden(editDraftBtn),
          getComputedAccessibleName(editDraftBtn),
        ),
      ).toBe(true);

      // 3. Delete draft button (initial -> confirming)
      const deleteDraftBtn = screen.getByTestId('drawer-delete-draft-btn');
      expect(
        matchesLabelInName(
          getVisibleTextExcludingAriaHidden(deleteDraftBtn),
          getComputedAccessibleName(deleteDraftBtn),
        ),
      ).toBe(true);
      await user.click(deleteDraftBtn);
      expect(deleteDraftBtn).toHaveTextContent('确认删除草稿');
      expect(
        matchesLabelInName(
          getVisibleTextExcludingAriaHidden(deleteDraftBtn),
          getComputedAccessibleName(deleteDraftBtn),
        ),
      ).toBe(true);
    });

    it('exposes role="group" on sprint-active-roles-strip and aria-pressed on sprint-role-chip-* in ActiveSprintCard', () => {
      const workflow = makeWorkflowFixture();
      const { rerender } = render(
        <ActiveSprintCard
          tasks={SEED_TASKS}
          totalCount={SEED_TASKS.length}
          sprintProgress={50}
          filters={{
            stage: 'ALL',
            priority: 'ALL',
            loopId: 'ALL',
            roleGroup: 'ALL',
            search: '',
          }}
          loopMap={makeLoopMap()}
          activePrTaskId={null}
          workflow={workflow}
          onChangeFilters={vi.fn()}
          onResetFilters={vi.fn()}
          onResetDemoData={vi.fn()}
          onSelectTask={vi.fn()}
          onPreviewPr={vi.fn()}
        />,
      );

      const strip = screen.getByTestId('sprint-active-roles-strip');
      expect(strip).toHaveAttribute('role', 'group');
      expect(strip).toHaveAttribute('aria-label', '实时同步中的角色任务进度');

      const devLeadChip = screen.getByTestId('sprint-role-chip-dev-lead');
      expect(devLeadChip).toHaveAttribute('aria-pressed', 'false');

      rerender(
        <ActiveSprintCard
          tasks={SEED_TASKS}
          totalCount={SEED_TASKS.length}
          sprintProgress={50}
          filters={{
            stage: 'ALL',
            priority: 'ALL',
            loopId: ROLE_ID_TO_LOOP_ID['dev-lead'] ?? 'ALL',
            roleGroup: 'ALL',
            search: '',
          }}
          loopMap={makeLoopMap()}
          activePrTaskId={null}
          workflow={workflow}
          onChangeFilters={vi.fn()}
          onResetFilters={vi.fn()}
          onResetDemoData={vi.fn()}
          onSelectTask={vi.fn()}
          onPreviewPr={vi.fn()}
        />,
      );
      expect(screen.getByTestId('sprint-role-chip-dev-lead')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });

    it('enforces CSS focus rings, >=24px interactive targets, and reduced-motion spinner guard', () => {
      // global.css
      expect(globalCss).toMatch(
        /\.accessible-scroll-region:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent-cyan-bright\)/,
      );
      expect(globalCss).not.toMatch(/\.sprint-search-input:focus\s*\{[^}]*outline:\s*none/);
      expect(globalCss).toMatch(
        /\.sprint-search-input:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent-cyan-bright\)/,
      );
      expect(globalCss).toMatch(
        /\.sprint-search-clear-btn\s*\{[^}]*min-width:\s*var\(--a11y-target-min\)/,
      );
      expect(globalCss).toMatch(
        /\.sprint-search-clear-btn\s*\{[^}]*min-height:\s*var\(--a11y-target-min\)/,
      );

      // claraLlmPilot.css
      expect(claraLlmPilotCss).not.toMatch(/\.clara-llm-input\s*\{[^}]*outline:\s*none/);
      expect(claraLlmPilotCss).not.toMatch(/\.clara-llm-textarea\s*\{[^}]*outline:\s*none/);
      for (const selector of [
        '\\.clara-llm-key-toggle',
        '\\.clara-llm-toast-dismiss',
        '\\.clara-llm-msg-action-btn',
        '\\.clara-llm-text-btn',
        '\\.clara-llm-preset-btn',
      ]) {
        expect(claraLlmPilotCss).toMatch(
          new RegExp(`${selector}\\s*\\{[^}]*min-height:\\s*var\\(--a11y-target-min`),
        );
      }

      // virtualOfficeStage.css (relocated .clara-llm-configure-pill)
      expect(virtualOfficeStageCss).toMatch(
        /\.clara-llm-configure-pill\s*\{[^}]*min-height:\s*var\(--a11y-target-min/,
      );

      // overlays.css
      expect(overlaysCss).toMatch(
        /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*\.spin-icon\s*\{[^}]*animation:\s*none/,
      );
    });
  });
});
