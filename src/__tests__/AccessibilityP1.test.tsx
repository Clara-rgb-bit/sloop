import { StrictMode, useRef, useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { Office3DSkeleton } from '../components/Office3DSkeleton';
import { getSyncOverlays, registerSyncOverlays } from '../components/OverlayLoader';
import { resolveMobile2DSpritePositions } from '../components/virtualOffice/officeStageHelpers';
import { useOverlayFocus } from '../hooks/useOverlayFocus';
import { clearGitHubCache } from '../services/github';
import { renderApp } from '../test/renderApp';
import {
  formatLabelInName,
  matchesLabelInName,
  normalizeAccessibleText,
} from '../utils/accessibleName';
import {
  loadSingleKeyShortcutsPreference,
  saveSingleKeyShortcutsPreference,
  SINGLE_KEY_SHORTCUTS_STORAGE_KEY,
} from '../utils/shortcutPreference';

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

describe('WCAG 2.2 P1 Accessibility Remediation (PR 1 of 2)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearGitHubCache();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline in unit test'))),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearGitHubCache();
  });

  describe('1. SC 2.5.3 Label in Name', () => {
    it('formats accessible names starting with exact visible label text (Technique G208)', () => {
      expect(formatLabelInName('ESC', '关闭快速命令面板')).toBe(
        'ESC，关闭快速命令面板',
      );
      expect(formatLabelInName(['无障碍体验官', 2])).toBe('无障碍体验官 2');
      expect(matchesLabelInName('⌘K 快速命令 /', '⌘K 快速命令 /')).toBe(true);
      expect(matchesLabelInName('静音', '关闭办公室提示音')).toBe(false);
    });

    it('aligns accessible names to visible labels across TopNavbar, ActiveSprintCard, and VirtualOfficeStage', async () => {
      await renderApp();

      // CommandPalette & New Year badge are removed
      expect(screen.queryByTestId('cmd-trigger-pill')).not.toBeInTheDocument();
      expect(screen.queryByTestId('newyear-hud-badge')).not.toBeInTheDocument();

      // ActiveSprintCard .sprint-task-main-btn
      const sprintRow = screen.getByTestId('sprint-task-SL-408');
      const taskMainBtn = sprintRow.querySelector<HTMLButtonElement>(
        '.sprint-task-main-btn',
      );
      expect(taskMainBtn).not.toBeNull();
      expect(
        matchesLabelInName(
          getVisibleTextExcludingAriaHidden(taskMainBtn!),
          getComputedAccessibleName(taskMainBtn!),
        ),
      ).toBe(true);
      expect(taskMainBtn).toHaveAccessibleDescription(/点击查看任务详情抽屉/);

      // VirtualOfficeStage: office-sound-toggle, room-pr-cube-beacon, CharacterSprite
      const soundBtn = screen.getByTestId('office-sound-toggle');
      expect(
        matchesLabelInName(
          getVisibleTextExcludingAriaHidden(soundBtn),
          getComputedAccessibleName(soundBtn),
        ),
      ).toBe(true);
      expect(soundBtn).toHaveAccessibleDescription(/开启办公室提示音/);

      const prBeacon = screen.getByTestId('pr-handoff-pill');
      expect(
        matchesLabelInName(
          getVisibleTextExcludingAriaHidden(prBeacon),
          getComputedAccessibleName(prBeacon),
        ),
      ).toBe(true);
      expect(prBeacon).toHaveAccessibleDescription(/实时 PR 代码流/);

      const a11yCharBtn = screen.getByTestId('office-character-Up1trh_F8Hw');
      expect(
        matchesLabelInName(
          getVisibleTextExcludingAriaHidden(a11yCharBtn),
          getComputedAccessibleName(a11yCharBtn),
        ),
      ).toBe(true);
      expect(a11yCharBtn).toHaveAccessibleDescription(/Up1trh_F8Hw/);
    });
  });

  describe('2. SC 2.4.3 / 2.4.11 / 2.1.2 / 4.1.2 Overlay Focus Trap, Background Inert & Dialog Roles', () => {
    it('traps Tab/Shift+Tab in CreateTaskModal, marks background shell inert while keeping live region outside inert, and restores focus on Escape', async () => {
      const user = userEvent.setup();
      render(<App />);

      const backgroundShell = screen.getByTestId('showcase-background-shell');
      const liveRegion = screen.getByTestId('app-a11y-announcer');
      const createBtn = screen.getByRole('button', { name: /\+ 新建研发任务/ });

      expect(backgroundShell).not.toHaveAttribute('inert');
      expect(backgroundShell.contains(liveRegion)).toBe(false);

      createBtn.focus();
      await user.click(createBtn);

      const dialog = screen.getByRole('dialog', { name: '新建研发任务' });
      expect(backgroundShell).toHaveAttribute('inert');
      expect(document.activeElement).toBe(
        within(dialog).getByLabelText('任务标题 *'),
      );

      // Wrap forward from last button ("创建任务") to first focusable (close button)
      const submitBtn = within(dialog).getByRole('button', { name: '创建任务' });
      const closeBtn = within(dialog).getByRole('button', {
        name: '关闭新建研发任务弹窗',
      });
      submitBtn.focus();
      fireEvent.keyDown(document, { key: 'Tab' });
      expect(document.activeElement).toBe(closeBtn);

      // Wrap backward from first focusable to last focusable
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(submitBtn);

      // Escape closes modal, removes inert, and restores focus to trigger
      await user.keyboard('{Escape}');
      expect(
        screen.queryByRole('dialog', { name: '新建研发任务' }),
      ).not.toBeInTheDocument();
      expect(backgroundShell).not.toHaveAttribute('inert');
      expect(document.activeElement).toBe(createBtn);
    });

    it('renders TaskDetailDrawer as <div role="dialog" aria-modal="true"> with focus trap, inert backdrop, and focus restoration', async () => {
      const user = userEvent.setup();
      render(<App />);

      const backgroundShell = screen.getByTestId('showcase-background-shell');
      const taskRow = screen.getByTestId('sprint-task-SL-413');
      const triggerBtn = within(taskRow).getByRole('button', { name: /SL-413/ });
      triggerBtn.focus();
      await user.click(triggerBtn);

      const drawer = screen.getByRole('dialog', {
        name: '规划暗黑 Bento 展示台核心指标卡片与用户故事拆解',
      });
      expect(drawer.tagName).toBe('DIV');
      expect(drawer).toHaveAttribute('aria-modal', 'true');
      expect(backgroundShell).toHaveAttribute('inert');

      const closeHeaderBtn = within(drawer).getByRole('button', {
        name: '关闭任务详情',
      });
      const closeFooterBtn = within(drawer).getByRole('button', { name: '关闭' });
      expect(document.activeElement).toBe(closeHeaderBtn);

      // Shift+Tab wraps to last focusable button
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(closeFooterBtn);

      // Tab wraps back to first focusable button
      fireEvent.keyDown(document, { key: 'Tab' });
      expect(document.activeElement).toBe(closeHeaderBtn);

      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(backgroundShell).not.toHaveAttribute('inert');
      expect(document.activeElement).toBe(triggerBtn);
    });

    it('focuses close button on non-modal OfficeCharacterDrawer and ShortcutsPopover and restores focus on Escape', async () => {
      const user = userEvent.setup();
      render(<App />);

      const backgroundShell = screen.getByTestId('showcase-background-shell');

      // 1. ShortcutsPopover
      const shortcutsToggle = screen.getByTestId('office-shortcuts-toggle');
      shortcutsToggle.focus();
      await user.click(shortcutsToggle);

      expect(screen.getByTestId('office-shortcuts-popover')).toBeInTheDocument();
      expect(document.activeElement).toBe(
        screen.getByTestId('office-shortcuts-close-btn'),
      );
      expect(backgroundShell).not.toHaveAttribute('inert');

      await user.keyboard('{Escape}');
      expect(
        screen.queryByTestId('office-shortcuts-popover'),
      ).not.toBeInTheDocument();
      expect(document.activeElement).toBe(shortcutsToggle);

      // 2. OfficeCharacterDrawer
      const devLeadChar = screen.getByTestId('office-character-bJ12_be9kYk');
      devLeadChar.focus();
      await user.click(devLeadChar);

      const charDrawer = screen.getByTestId('office-character-drawer');
      expect(charDrawer).toHaveAttribute('tabIndex', '0');
      expect(document.activeElement).toBe(
        screen.getByTestId('office-drawer-close-btn'),
      );
      expect(backgroundShell).not.toHaveAttribute('inert');

      await user.keyboard('{Escape}');
      expect(
        screen.queryByTestId('office-character-drawer'),
      ).not.toBeInTheDocument();
      expect(document.activeElement).toBe(devLeadChar);
    });

    it('falls back focus to #main-content if the saved trigger unmounts before modal close', async () => {
      const user = userEvent.setup();

      function FallbackHarness() {
        const [open, setOpen] = useState(false);
        const [showTrigger, setShowTrigger] = useState(true);
        const containerRef = useRef<HTMLDivElement>(null);
        const closeRef = useRef<HTMLButtonElement>(null);

        useOverlayFocus({
          isOpen: open,
          containerRef,
          initialFocusRef: closeRef,
          mode: 'modal',
          onClose: () => setOpen(false),
        });

        return (
          <div>
            <main id="main-content" tabIndex={-1}>
              {showTrigger && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(true);
                    setShowTrigger(false);
                  }}
                >
                  Open Ephemeral
                </button>
              )}
            </main>
            {open && (
              <div ref={containerRef} role="dialog" aria-modal="true">
                <button ref={closeRef} type="button" onClick={() => setOpen(false)}>
                  Close
                </button>
              </div>
            )}
          </div>
        );
      }

      render(<FallbackHarness />);
      await user.click(screen.getByRole('button', { name: 'Open Ephemeral' }));
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Close' }),
      );

      await user.keyboard('{Escape}');
      expect(document.activeElement).toBe(document.getElementById('main-content'));
    });

    it('restores trigger focus on close for lazy-loaded Suspense modals without prematurely setting inert', async () => {
      const user = userEvent.setup();
      const prevSyncOverlays = getSyncOverlays();
      registerSyncOverlays(null);
      try {
        render(<App />);

        const backgroundShell = screen.getByTestId('showcase-background-shell');
        const createBtn = screen.getByRole('button', { name: /\+ 新建研发任务/ });
        createBtn.focus();
        await user.click(createBtn);

        await waitFor(
          () => {
            expect(document.querySelector('[role="dialog"]')).not.toBeNull();
          },
          { timeout: 5000 },
        );
        const dialog = screen.getByRole('dialog', { name: '新建研发任务' });
        await waitFor(
          () => {
            expect(backgroundShell).toHaveAttribute('inert');
          },
          { timeout: 5000 },
        );
        expect(document.activeElement).toBe(
          within(dialog).getByLabelText('任务标题 *'),
        );

        await user.keyboard('{Escape}');
        expect(
          screen.queryByRole('dialog', { name: '新建研发任务' }),
        ).not.toBeInTheDocument();
        expect(backgroundShell).not.toHaveAttribute('inert');
        expect(document.activeElement).toBe(createBtn);
      } finally {
        registerSyncOverlays(prevSyncOverlays);
      }
    });

    it('preserves modal trigger focus restoration under React 19 StrictMode double-invocation', async () => {
      const user = userEvent.setup();
      render(
        <StrictMode>
          <App />
        </StrictMode>,
      );

      const createBtn = screen.getByRole('button', { name: /\+ 新建研发任务/ });
      createBtn.focus();
      await user.click(createBtn);
      expect(
        screen.getByRole('dialog', { name: '新建研发任务' }),
      ).toBeInTheDocument();

      await user.keyboard('{Escape}');
      expect(document.activeElement).toBe(createBtn);

      const taskRow = screen.getByTestId('sprint-task-SL-413');
      const taskTrigger = within(taskRow).getByRole('button', { name: /SL-413/ });
      taskTrigger.focus();
      await user.click(taskTrigger);
      expect(
        screen.getByRole('dialog', {
          name: '规划暗黑 Bento 展示台核心指标卡片与用户故事拆解',
        }),
      ).toBeInTheDocument();

      await user.keyboard('{Escape}');
      expect(document.activeElement).toBe(taskTrigger);
    });

    it('preserves independent trigger focus across stacked TaskDetailDrawer -> edit-draft CreateTaskModal transitions', async () => {
      const user = userEvent.setup();
      render(
        <StrictMode>
          <App />
        </StrictMode>,
      );

      // Create a local draft first so we can open it in TaskDetailDrawer and edit it
      const createBtn = screen.getByRole('button', { name: /\+ 新建研发任务/ });
      createBtn.focus();
      await user.click(createBtn);
      const createDialog = screen.getByRole('dialog', { name: '新建研发任务' });
      await user.type(within(createDialog).getByLabelText('任务标题 *'), '焦点回归测试草稿');
      await user.click(within(createDialog).getByRole('button', { name: '创建任务' }));

      // Open the draft in TaskDetailDrawer
      const draftTrigger = screen.getAllByRole('button', {
        name: /焦点回归测试草稿/,
      })[0];
      draftTrigger.focus();
      await user.click(draftTrigger);
      const drawer = screen.getByRole('dialog', { name: '焦点回归测试草稿' });

      // Open edit-draft CreateTaskModal from inside TaskDetailDrawer (which closes TaskDetailDrawer)
      const editBtn = within(drawer).getByTestId('drawer-edit-draft-btn');
      editBtn.focus();
      await user.click(editBtn);
      expect(screen.getByRole('dialog', { name: '编辑本地草稿' })).toBeInTheDocument();

      // Closing CreateTaskModal returns focus cleanly to the original draft row trigger
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog', { name: '编辑本地草稿' })).not.toBeInTheDocument();
      expect(document.activeElement).toBe(draftTrigger);
    });
  });

  describe('3. SC 2.4.4 / 2.1.1 / 1.4.10 / 1.4.4 Mobile Nav Disclosure & Reflow', () => {
    it('provides an accessible mobile navigation disclosure panel with all 5 sections, Escape focus return, and outside-click close', async () => {
      const user = userEvent.setup();
      render(<App />);

      const toggle = screen.getByTestId('mobile-nav-toggle');
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(toggle).toHaveAttribute('aria-controls', 'mobile-nav-disclosure');

      await user.click(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', 'true');

      const panel = screen.getByTestId('mobile-nav-panel');
      expect(panel).not.toHaveAttribute('role', 'menu');

      const expectedSections = [
        '概览展示台',
        '3D 办公室',
        'PR 代码流',
        '冲刺任务',
        '门禁与效能',
      ];
      for (const label of expectedSections) {
        expect(
          within(panel).getByRole('button', { name: label }),
        ).toBeInTheDocument();
      }
      expect(
        within(panel).getByRole('button', { name: '概览展示台' }),
      ).toHaveAttribute('aria-current', 'location');

      // Escape closes panel and restores focus to toggle
      await user.keyboard('{Escape}');
      expect(screen.queryByTestId('mobile-nav-panel')).not.toBeInTheDocument();
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(document.activeElement).toBe(toggle);

      // Re-open and select a section closes panel
      await user.click(toggle);
      const prBtn = within(screen.getByTestId('mobile-nav-panel')).getByRole(
        'button',
        { name: 'PR 代码流' },
      );
      await user.click(prBtn);
      expect(screen.queryByTestId('mobile-nav-panel')).not.toBeInTheDocument();

      // Re-open and click outside closes panel
      await user.click(toggle);
      expect(screen.getByTestId('mobile-nav-panel')).toBeInTheDocument();
      fireEvent.mouseDown(document.body);
      expect(screen.queryByTestId('mobile-nav-panel')).not.toBeInTheDocument();
    });

    it('keeps a.brand-link named and makes .terminal-diff-body keyboard-focusable', async () => {
      await renderApp();

      const brandLink = screen.getByRole('link', { name: 'AI Office' });
      expect(brandLink).toBeInTheDocument();

      const diffRegion = screen.getByRole('region', { name: /代码差异预览/ });
      expect(diffRegion).toHaveClass('terminal-diff-body');
      expect(diffRegion).toHaveAttribute('tabIndex', '0');
      diffRegion.focus();
      expect(document.activeElement).toBe(diffRegion);
    });
  });

  describe('4. SC 2.1.4 Character Key Shortcuts Toggle & Persistence', () => {
    it('loads true by default and persists boolean preference safely', () => {
      expect(loadSingleKeyShortcutsPreference()).toBe(true);
      saveSingleKeyShortcutsPreference(false);
      expect(window.localStorage.getItem(SINGLE_KEY_SHORTCUTS_STORAGE_KEY)).toBe(
        'false',
      );
      expect(loadSingleKeyShortcutsPreference()).toBe(false);
      saveSingleKeyShortcutsPreference(true);
      expect(loadSingleKeyShortcutsPreference()).toBe(true);
    });

    it('disables bare single-character shortcuts while keeping Escape active, syncs both toggles, announces changes, and persists across remounts', async () => {
      const user = userEvent.setup();
      const { unmount } = render(<App />);

      const navToggle = screen.getByTestId('navbar-shortcuts-toggle');
      const soundBtn = screen.getByTestId('office-sound-toggle');
      const announcer = screen.getByTestId('app-a11y-announcer');

      expect(navToggle).toHaveAttribute('aria-pressed', 'true');

      // Turn off single-character shortcuts via TopNavbar toggle
      await user.click(navToggle);
      expect(navToggle).toHaveAttribute('aria-pressed', 'false');
      expect(announcer).toHaveTextContent('已关闭单键快捷键');
      expect(window.localStorage.getItem(SINGLE_KEY_SHORTCUTS_STORAGE_KEY)).toBe(
        'false',
      );

      // Bare single-character shortcuts must not fire
      await user.keyboard('?');
      expect(
        screen.queryByTestId('office-shortcuts-popover'),
      ).not.toBeInTheDocument();

      await user.keyboard('m');
      expect(soundBtn).toHaveAttribute('aria-pressed', 'false');

      await user.keyboard('3');
      expect(
        screen.queryByTestId('office-character-drawer'),
      ).not.toBeInTheDocument();

      // Remount restores disabled state before any single-key shortcut fires
      unmount();
      render(<App />);
      expect(screen.getByTestId('navbar-shortcuts-toggle')).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      await user.keyboard('?');
      expect(
        screen.queryByTestId('office-shortcuts-popover'),
      ).not.toBeInTheDocument();

      // Open shortcuts popover by click and re-enable via popover toggle
      await user.click(screen.getByTestId('office-shortcuts-toggle'));
      const popoverToggle = screen.getByTestId('office-shortcuts-enable-toggle');
      expect(popoverToggle).toHaveAttribute('aria-pressed', 'false');

      await user.click(popoverToggle);
      expect(popoverToggle).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByTestId('navbar-shortcuts-toggle')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(screen.getByTestId('app-a11y-announcer')).toHaveTextContent(
        '已开启单键快捷键',
      );

      // Close popover with Escape and verify '?' works again
      await user.keyboard('{Escape}');
      expect(
        screen.queryByTestId('office-shortcuts-popover'),
      ).not.toBeInTheDocument();
      await user.keyboard('?');
      expect(
        screen.getByTestId('office-shortcuts-popover'),
      ).toBeInTheDocument();
    });

    it('renders 11 characters in Office3DSkeleton and includes P and - in TopNavbar/App summaries', async () => {
      const user = userEvent.setup();
      render(<App />);

      // TopNavbar tooltip includes P and -
      const navbarToggle = screen.getByTestId('navbar-shortcuts-toggle');
      expect(navbarToggle).toHaveAttribute(
        'title',
        expect.stringContaining('?、M、P、R、[、]、0-9、-'),
      );

      // Toggle off and back on -> App live-region announcement includes P and -
      await user.click(navbarToggle);
      await user.click(navbarToggle);
      expect(screen.getByTestId('app-a11y-announcer')).toHaveTextContent(
        '?、M、P、R、[、]、0-9、-',
      );

      // Office3DSkeleton renders dynamic 11-character count from shared/loopRoster.ts
      const { unmount: unmountSkeleton } = render(<Office3DSkeleton />);
      expect(screen.getByTestId('office-3d-skeleton')).toHaveTextContent(
        '11 位角色编排',
      );
      unmountSkeleton();
    });

    it('renders 2D speech bubbles outside character buttons and separates mobile 2D sprite targets to >= 24px spacing', async () => {
      await renderApp();

      const claraBtn = screen.getByTestId('office-character-nOMWV1Hacco');
      const claraBubble = screen.getByTestId('office-character-bubble-nOMWV1Hacco');
      expect(claraBtn.contains(claraBubble)).toBe(false);
      expect(claraBubble).toHaveAttribute('aria-hidden', 'true');
      expect(
        matchesLabelInName(
          getVisibleTextExcludingAriaHidden(claraBtn),
          getComputedAccessibleName(claraBtn),
        ),
      ).toBe(true);

      // Verify deterministic mobile (< 720px) collision separation on overlapping coordinates
      const separated = resolveMobile2DSpritePositions(
        [
          { id: 'dev', x: 28, y: 54 },
          { id: 'qa-eng', x: 29, y: 55, isCompact: true },
          { id: 'clara', x: 28, y: 54 },
          { id: 'a11y', x: 30, y: 56, isCompact: true },
        ],
        358,
        390,
      );
      const pts = Array.from(separated.values()).map((p) => ({
        px: (p.x / 100) * 358,
        py: (p.y / 100) * 390,
      }));

      for (let i = 0; i < pts.length; i += 1) {
        expect(pts[i].px).toBeGreaterThanOrEqual(24);
        expect(pts[i].px).toBeLessThanOrEqual(358 - 24);
        expect(pts[i].py).toBeGreaterThanOrEqual(24);
        expect(pts[i].py).toBeLessThanOrEqual(390 - 12);
        for (let j = i + 1; j < pts.length; j += 1) {
          const dist = Math.hypot(pts[i].px - pts[j].px, pts[i].py - pts[j].py);
          expect(dist).toBeGreaterThanOrEqual(24);
        }
      }
    });
  });
});
