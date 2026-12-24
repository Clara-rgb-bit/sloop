import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearGitHubCache } from '../services/github';
import { renderApp } from '../test/renderApp';
import {
  matchesLabelInName,
  normalizeAccessibleText,
} from '../utils/accessibleName';
import {
  loadMotionPausePreference,
  MOTION_PAUSE_STORAGE_KEY,
  saveMotionPausePreference,
} from '../utils/motionPreference';
import { SINGLE_KEY_SHORTCUTS_STORAGE_KEY } from '../utils/shortcutPreference';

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

describe('WCAG 2.2 P2 Accessibility Remediation (PR 2 of 2)', () => {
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

  describe('2. SC 1.4.11 / 1.4.1 / 1.4.3 / 1.3.1 — Semantic status cues & diff annotations', () => {
    it('renders distinct Lucide icons and sr-only status labels on CI check pills and sr-only diff line labels', async () => {
      await renderApp();

      const prSection = document.getElementById('pr-stream') as HTMLElement;
      expect(prSection).not.toBeNull();

      // CI check pills must render SVG icons (aria-hidden) + sr-only status text instead of color-only dots
      const checkPills = prSection.querySelectorAll('.check-pill');
      expect(checkPills.length).toBeGreaterThan(0);
      for (const pill of checkPills) {
        const icon = pill.querySelector('svg.check-pill-icon');
        expect(icon).not.toBeNull();
        expect(icon).toHaveAttribute('aria-hidden', 'true');
        const srStatus = pill.querySelector('.sr-only');
        expect(srStatus).not.toBeNull();
        expect(srStatus?.textContent).toMatch(/已通过|运行中|失败|等待中/);
      }

      // Diff lines keep visual +/- prefixes aria-hidden while exposing sr-only 新增行 / 删除行
      const addedLines = prSection.querySelectorAll('.diff-line.diff-add');
      expect(addedLines.length).toBeGreaterThan(0);
      for (const line of addedLines) {
        expect(line.querySelector('.diff-prefix')).toHaveAttribute(
          'aria-hidden',
          'true',
        );
        expect(line.querySelector('.sr-only')?.textContent).toContain('新增行');
      }

      const removedLines = prSection.querySelectorAll('.diff-line.diff-remove');
      for (const line of removedLines) {
        expect(line.querySelector('.diff-prefix')).toHaveAttribute(
          'aria-hidden',
          'true',
        );
        expect(line.querySelector('.sr-only')?.textContent).toContain('删除行');
      }
    });
  });

  describe('4. SC 4.1.2 / 1.3.1 / 3.3.1 / 2.4.7 — WAI-ARIA widgets and form semantics', () => {
    it('implements complete WAI-ARIA Tabs semantics with roving tabIndex and keyboard navigation in LivePrStreamCard', async () => {
      await renderApp();

      const tablist = screen.getByRole('tablist', { name: '切换活跃 PR 代码流' });
      const tabs = within(tablist).getAllByRole('tab');
      expect(tabs.length).toBeGreaterThanOrEqual(2);

      // Selected tab has tabIndex=0, others have tabIndex=-1, all reference pr-stream-tabpanel
      const initiallySelectedIdx = tabs.findIndex(
        (t) => t.getAttribute('aria-selected') === 'true',
      );
      expect(initiallySelectedIdx).toBeGreaterThanOrEqual(0);
      tabs.forEach((tab, idx) => {
        expect(tab.id).toMatch(/^pr-tab-/);
        expect(tab).toHaveAttribute('aria-controls', 'pr-stream-tabpanel');
        expect(tab.tabIndex).toBe(idx === initiallySelectedIdx ? 0 : -1);
      });

      const tabpanel = document.getElementById('pr-stream-tabpanel');
      expect(tabpanel).not.toBeNull();
      expect(tabpanel).toHaveAttribute('role', 'tabpanel');
      expect(tabpanel).toHaveAttribute('aria-labelledby', tabs[initiallySelectedIdx].id);
      expect(tabpanel?.tabIndex).toBe(0);

      // ArrowRight moves selection and focus to next tab
      tabs[initiallySelectedIdx].focus();
      fireEvent.keyDown(tabs[initiallySelectedIdx], { key: 'ArrowRight' });
      const nextIdx = (initiallySelectedIdx + 1) % tabs.length;
      expect(tabs[nextIdx]).toHaveAttribute('aria-selected', 'true');
      expect(tabs[nextIdx].tabIndex).toBe(0);
      expect(document.activeElement).toBe(tabs[nextIdx]);
      expect(tabpanel).toHaveAttribute('aria-labelledby', tabs[nextIdx].id);

      // End moves to last tab, Home moves to first tab
      fireEvent.keyDown(tabs[nextIdx], { key: 'End' });
      const lastIdx = tabs.length - 1;
      expect(tabs[lastIdx]).toHaveAttribute('aria-selected', 'true');
      expect(document.activeElement).toBe(tabs[lastIdx]);

      fireEvent.keyDown(tabs[lastIdx], { key: 'Home' });
      expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
      expect(document.activeElement).toBe(tabs[0]);

      // ArrowLeft wraps to last tab
      fireEvent.keyDown(tabs[0], { key: 'ArrowLeft' });
      expect(tabs[lastIdx]).toHaveAttribute('aria-selected', 'true');
      expect(document.activeElement).toBe(tabs[lastIdx]);
    });

    it('implements proper combobox/listbox group hierarchy, non-tabbable options, scrollIntoView, and empty-state ARIA in CommandPalette', async () => {
      const user = userEvent.setup();
      const scrollSpy = vi.fn();
      Element.prototype.scrollIntoView = scrollSpy;

      await renderApp();

      await user.click(screen.getByTestId('cmd-trigger-pill'));
      const dialog = screen.getByRole('dialog', { name: '快速命令面板' });
      const combobox = within(dialog).getByRole('combobox');
      const listbox = within(dialog).getByRole('listbox', { name: '命令结果' });

      expect(combobox).toHaveAttribute('aria-expanded', 'true');
      const initialActiveId = combobox.getAttribute('aria-activedescendant');
      expect(initialActiveId).toBeTruthy();
      expect(document.getElementById(initialActiveId!)).not.toBeNull();

      // Every .command-group has role="group" + aria-labelledby pointing to presentation title
      const groups = listbox.querySelectorAll('.command-group');
      expect(groups.length).toBeGreaterThan(0);
      for (const group of groups) {
        expect(group).toHaveAttribute('role', 'group');
        const labelId = group.getAttribute('aria-labelledby');
        expect(labelId).toBeTruthy();
        const titleEl = document.getElementById(labelId!);
        expect(titleEl).not.toBeNull();
        expect(titleEl).toHaveAttribute('role', 'presentation');
      }

      // Every role="option" has tabIndex=-1 so Tab skips listbox options
      const options = within(listbox).getAllByRole('option');
      expect(options.length).toBeGreaterThan(0);
      for (const opt of options) {
        expect(opt.tabIndex).toBe(-1);
      }

      // ArrowDown updates aria-activedescendant and calls scrollIntoView
      fireEvent.keyDown(window, { key: 'ArrowDown' });
      const nextActiveId = combobox.getAttribute('aria-activedescendant');
      expect(nextActiveId).toBeTruthy();
      expect(nextActiveId).not.toBe(initialActiveId);
      expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest' });

      // Empty search collapses aria-expanded, clears aria-activedescendant & aria-controls,
      // omits role="listbox", and exposes empty state with role="status"
      await user.type(combobox, 'zzzz-no-match-99999');
      expect(combobox).toHaveAttribute('aria-expanded', 'false');
      expect(combobox).not.toHaveAttribute('aria-activedescendant');
      expect(combobox).not.toHaveAttribute('aria-controls');
      expect(within(dialog).queryByRole('listbox')).not.toBeInTheDocument();
      const emptyStatus = within(dialog).getByRole('status');
      expect(emptyStatus).toHaveTextContent('未找到匹配');
    });

    it('binds aria-required, aria-invalid, and aria-describedby on #new-task-title in CreateTaskModal', async () => {
      const user = userEvent.setup();
      await renderApp();

      await user.click(screen.getByRole('button', { name: /\+ 新建研发任务/ }));
      const dialog = screen.getByRole('dialog', { name: '新建研发任务' });
      const titleInput = within(dialog).getByLabelText('任务标题 *');

      expect(titleInput).toHaveAttribute('aria-required', 'true');
      expect(titleInput).not.toHaveAttribute('aria-invalid');
      expect(titleInput).not.toHaveAttribute('aria-describedby');

      // Submitting empty title sets aria-invalid="true" and links to alert error message
      await user.click(within(dialog).getByRole('button', { name: '创建任务' }));
      expect(titleInput).toHaveAttribute('aria-invalid', 'true');
      expect(titleInput).toHaveAttribute('aria-describedby', 'new-task-title-error');
      const alertEl = document.getElementById('new-task-title-error');
      expect(alertEl).not.toBeNull();
      expect(alertEl).toHaveAttribute('role', 'alert');
      expect(alertEl?.textContent).toContain('请填写任务标题');

      // Typing clears error and removes aria-invalid / aria-describedby
      await user.type(titleInput, 'A');
      expect(titleInput).not.toHaveAttribute('aria-invalid');
      expect(titleInput).not.toHaveAttribute('aria-describedby');
      expect(document.getElementById('new-task-title-error')).toBeNull();
    });

    it('adds role="status" on TopNavbar health pill and role="list"/role="listitem" on PerformanceRadarCard breakdown', async () => {
      await renderApp();

      const healthPill = screen.getByTestId('navbar-health-pill');
      expect(healthPill).toHaveAttribute('role', 'status');

      const radarList = screen.getByRole('list', { name: '效能维度拆解' });
      const items = within(radarList).getAllByRole('listitem');
      expect(items).toHaveLength(3);
    });
  });

  describe('5. SC 2.2.2 Pause, Stop, Hide — Persisted motion pause toggle & shortcut P', () => {
    it('persists motion pause preference safely in localStorage', () => {
      expect(loadMotionPausePreference()).toBeNull();
      saveMotionPausePreference(true);
      expect(window.localStorage.getItem(MOTION_PAUSE_STORAGE_KEY)).toBe('true');
      expect(loadMotionPausePreference()).toBe(true);
      saveMotionPausePreference(false);
      expect(loadMotionPausePreference()).toBe(false);
    });

    it('toggles motion pause via button and P shortcut, updates aria-pressed, .is-motion-paused, localStorage, and live region', async () => {
      const user = userEvent.setup();
      await renderApp();

      const motionBtn = screen.getByTestId('office-motion-toggle');
      const stage = screen.getByTestId('virtual-office-stage');
      const liveRegion = screen.getByTestId('office-a11y-announcer');

      // SC 2.5.3 Label in Name compliance
      expect(
        matchesLabelInName(
          getVisibleTextExcludingAriaHidden(motionBtn),
          getComputedAccessibleName(motionBtn),
        ),
      ).toBe(true);

      expect(motionBtn).toHaveAttribute('aria-pressed', 'false');
      expect(motionBtn).toHaveTextContent('暂停动画');
      expect(stage).not.toHaveClass('is-motion-paused');
      expect(stage).toHaveAttribute('data-motion-paused', 'false');

      // Click to pause
      await user.click(motionBtn);
      expect(motionBtn).toHaveAttribute('aria-pressed', 'true');
      expect(motionBtn).toHaveTextContent('恢复动画');
      expect(stage).toHaveClass('is-motion-paused');
      expect(stage).toHaveAttribute('data-motion-paused', 'true');
      expect(window.localStorage.getItem(MOTION_PAUSE_STORAGE_KEY)).toBe('true');
      expect(liveRegion.textContent).toContain('已暂停');

      // Shortcut P resumes when singleKeyShortcutsEnabled is true
      fireEvent.keyDown(window, { key: 'p' });
      expect(motionBtn).toHaveAttribute('aria-pressed', 'false');
      expect(motionBtn).toHaveTextContent('暂停动画');
      expect(stage).not.toHaveClass('is-motion-paused');
      expect(window.localStorage.getItem(MOTION_PAUSE_STORAGE_KEY)).toBe('false');
      expect(liveRegion.textContent).toContain('已恢复');

      // Shortcuts popover documents P
      await user.click(screen.getByTestId('office-shortcuts-toggle'));
      const popover = screen.getByTestId('office-shortcuts-popover');
      expect(within(popover).getByText('P')).toBeInTheDocument();
      expect(within(popover).getByText(/暂停 \/ 恢复办公室动画/)).toBeInTheDocument();
    });

    it('gates shortcut P when single-key shortcuts are disabled', async () => {
      window.localStorage.setItem(SINGLE_KEY_SHORTCUTS_STORAGE_KEY, 'false');
      await renderApp();

      const motionBtn = screen.getByTestId('office-motion-toggle');
      expect(motionBtn).toHaveAttribute('aria-pressed', 'false');

      fireEvent.keyDown(window, { key: 'p' });
      expect(motionBtn).toHaveAttribute('aria-pressed', 'false');
    });

    it('initializes paused when prefers-reduced-motion: reduce matches and no saved override exists', async () => {
      vi.stubGlobal(
        'matchMedia',
        vi.fn().mockImplementation((query: string) => ({
          matches: query === '(prefers-reduced-motion: reduce)',
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      );

      await renderApp();
      const motionBtn = screen.getByTestId('office-motion-toggle');
      const stage = screen.getByTestId('virtual-office-stage');
      expect(motionBtn).toHaveAttribute('aria-pressed', 'true');
      expect(stage).toHaveClass('is-motion-paused');
    });
  });

  describe('6. SC 1.3.1 & SC 2.1.1 — Empty-state ARIA list semantics & 3D character roster popover', () => {
    it('renders role="status" with zero role="list" containers when ActiveSprintCard filters match zero tasks', async () => {
      const user = userEvent.setup();
      await renderApp();

      const sprintCard = document
        .getElementById('sprint-card-heading')
        ?.closest('article') as HTMLElement | null;
      expect(sprintCard).not.toBeNull();
      expect(within(sprintCard!).getAllByRole('list').length).toBeGreaterThan(0);

      // Filter by "问题发现" stage + "P3" priority to produce an empty result set
      await user.click(within(sprintCard!).getByRole('button', { name: '问题发现' }));
      await user.click(within(sprintCard!).getByRole('button', { name: 'P3' }));

      expect(within(sprintCard!).queryByRole('list')).not.toBeInTheDocument();
      const emptyStatus = within(sprintCard!).getByRole('status');
      expect(emptyStatus).toHaveTextContent('当前筛选条件下暂无匹配任务');
    });

    it('provides keyboard-accessible 成员列表 roster popover when single-key shortcuts are disabled, supports arrow navigation, Escape without closing drawer, and mutual exclusivity with shortcuts popover', async () => {
      window.localStorage.setItem(SINGLE_KEY_SHORTCUTS_STORAGE_KEY, 'false');
      const user = userEvent.setup();
      await renderApp();

      const rosterToggle = screen.getByTestId('office-roster-toggle');
      const shortcutsToggle = screen.getByTestId('office-shortcuts-toggle');
      const liveRegion = screen.getByTestId('office-a11y-announcer');

      expect(rosterToggle).toHaveAttribute('aria-expanded', 'false');
      expect(rosterToggle).toHaveAttribute('aria-controls', 'office-roster-popover');
      expect(
        matchesLabelInName(
          getVisibleTextExcludingAriaHidden(rosterToggle),
          getComputedAccessibleName(rosterToggle),
        ),
      ).toBe(true);

      // Open roster popover via keyboard click/Enter even with single-key shortcuts disabled
      rosterToggle.focus();
      await user.click(rosterToggle);

      const rosterPopover = screen.getByTestId('office-roster-popover');
      expect(rosterToggle).toHaveAttribute('aria-expanded', 'true');
      expect(rosterPopover).toHaveAttribute('role', 'region');
      expect(document.activeElement).toBe(
        screen.getByTestId('office-roster-close-btn'),
      );

      // Lists permanent loops and ambient residents
      const rosterItems = Array.from(
        rosterPopover.querySelectorAll<HTMLButtonElement>('[data-roster-item="true"]'),
      );
      expect(rosterItems.length).toBeGreaterThanOrEqual(8);

      // ArrowDown / ArrowUp / End / Home navigation
      fireEvent.keyDown(rosterPopover, { key: 'ArrowDown' });
      expect(document.activeElement).toBe(rosterItems[0]);
      fireEvent.keyDown(rosterPopover, { key: 'End' });
      expect(document.activeElement).toBe(rosterItems[rosterItems.length - 1]);
      fireEvent.keyDown(rosterPopover, { key: 'Home' });
      expect(document.activeElement).toBe(rosterItems[0]);

      // Select an idle permanent loop (e.g. Security gate Z5RnqIOqgY4)
      const secItem = screen.getByTestId('office-roster-item-Z5RnqIOqgY4');
      await user.click(secItem);
      expect(
        screen.queryByTestId('office-roster-popover'),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId('office-character-drawer')).toBeInTheDocument();
      expect(document.activeElement).toBe(
        screen.getByTestId('office-drawer-close-btn'),
      );
      expect(liveRegion.textContent).toContain('安全门禁');

      // Re-open roster while detail drawer is already open, then press Escape:
      // closes roster popover and returns focus to rosterToggle WITHOUT closing detail drawer
      rosterToggle.focus();
      await user.click(rosterToggle);
      expect(screen.getByTestId('office-roster-popover')).toBeInTheDocument();
      expect(screen.getByTestId('office-roster-item-Z5RnqIOqgY4')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(screen.getByTestId('office-roster-item-Z5RnqIOqgY4')).toHaveAttribute(
        'aria-current',
        'true',
      );

      await user.keyboard('{Escape}');
      expect(
        screen.queryByTestId('office-roster-popover'),
      ).not.toBeInTheDocument();
      expect(document.activeElement).toBe(rosterToggle);
      expect(screen.getByTestId('office-character-drawer')).toBeInTheDocument();

      // Mutual exclusivity with shortcuts popover
      await user.click(rosterToggle);
      expect(screen.getByTestId('office-roster-popover')).toBeInTheDocument();
      await user.click(shortcutsToggle);
      expect(
        screen.queryByTestId('office-roster-popover'),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId('office-shortcuts-popover')).toBeInTheDocument();
    });
  });
});
