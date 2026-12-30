import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getRoleEmployeeCode,
  PERMANENT_LOOP_ROSTER,
  TEMP_COLLABORATOR_ROSTER,
} from '../../shared/loopRoster';
import globalCssRaw from '../styles/global.css?raw';
import virtualOfficeCssRaw from '../styles/virtualOfficeStage.css?raw';
import { renderApp } from '../test/renderApp';

const EXPECTED_11_ROLES = [
  { code: '001', id: 'nOMWV1Hacco', name: 'Clara', kind: 'permanent' as const },
  { code: '002', id: 'yEfP99g5IZw', name: '产品经理', kind: 'permanent' as const },
  { code: '003', id: 'bJ12_be9kYk', name: '研发主管', kind: 'permanent' as const },
  { code: '004', id: 'KLtMgzvhtP8', name: '测试主管', kind: 'permanent' as const },
  { code: '005', id: '5lVbOYZ1IK4', name: '美工', kind: 'permanent' as const },
  { code: '006', id: 'Up1trh_F8Hw', name: '无障碍体验官', kind: 'permanent' as const },
  { code: '007', id: '6q03Q_Kh-H4', name: '疯狂性能专家', kind: 'permanent' as const },
  { code: '008', id: 'Z5RnqIOqgY4', name: '前台', kind: 'permanent' as const },
  { code: '009', id: 'temp-dev-engineer', name: '研发工程师', kind: 'collaborator' as const },
  { code: '010', id: 'temp-test-engineer', name: '测试工程师', kind: 'collaborator' as const },
  { code: '011', id: 'temp-ops-engineer', name: '运维工程师', kind: 'collaborator' as const },
] as const;

describe('OrchestrationHubCard 3-digit employee codes (001–011) & 2-row scrollable 11-role roster', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline test fallback'))),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('assigns sequential 001–011 employee codes across all 11 canonical roles while preserving internal Loop IDs', () => {
    expect(PERMANENT_LOOP_ROSTER).toHaveLength(8);
    expect(TEMP_COLLABORATOR_ROSTER).toHaveLength(3);

    for (const role of EXPECTED_11_ROLES) {
      expect(getRoleEmployeeCode(role.id)).toBe(role.code);
    }

    // Internal Loop IDs remain completely intact in canonical roster
    expect(PERMANENT_LOOP_ROSTER[0].loopId).toBe('nOMWV1Hacco');
    expect(PERMANENT_LOOP_ROSTER[0].employeeCode).toBe('001');
  });

  it('renders Clara (001) featured with 个人秘书 label, all 10 remaining roles (002–011) below, and zero raw Loop IDs in OrchestrationHubCard', async () => {
    await renderApp();

    const hubCard = document.getElementById('orchestration-hub');
    expect(hubCard).not.toBeNull();

    // No raw alphanumeric Loop IDs leaked as visible text anywhere inside OrchestrationHubCard
    const hubText = hubCard!.textContent ?? '';
    for (const entry of PERMANENT_LOOP_ROSTER) {
      expect(hubText).not.toContain(entry.loopId);
    }

    // Clara's label uses 个人秘书 and never 贴身秘书
    expect(screen.getByTestId('inspector-employee-code')).toHaveTextContent('001');
    expect(screen.getByTestId('inspector-role-subtitle')).toHaveTextContent('个人秘书');
    expect(screen.getByTestId('hub-roster-clara-role')).toHaveTextContent('个人秘书');
    expect(hubText).not.toContain('贴身秘书');

    // Featured Clara item (001) is at the top of hub-team-roster, outside the 10-role scroll container
    const roster = screen.getByTestId('hub-team-roster');
    const scrollContainer = within(roster).getByTestId('hub-roster-scroll');

    const claraItem = within(roster).getByTestId('hub-roster-item-001');
    expect(claraItem).toHaveTextContent('001');
    expect(claraItem).toHaveTextContent('Clara');
    expect(claraItem).toHaveTextContent('个人秘书');
    expect(scrollContainer.contains(claraItem)).toBe(false);

    // Remaining 10 roles (002–011) are all rendered inside the scrollable container
    const subItems = within(scrollContainer).getAllByRole('listitem');
    expect(subItems).toHaveLength(10);

    for (const role of EXPECTED_11_ROLES.slice(1)) {
      const btn = within(scrollContainer).getByTestId(`hub-roster-item-${role.code}`);
      expect(btn).toHaveTextContent(role.code);
      expect(btn).toHaveTextContent(role.name);
    }
  });

  it('allows clicking every one of the 11 roles (Clara, 7 permanent Loops, and 3 execution collaborators) to select and inspect them', async () => {
    const user = userEvent.setup();
    await renderApp();

    const roster = screen.getByTestId('hub-team-roster');
    const inspector = screen.getByTestId('loop-inspector');

    // Click Clara (001) to explicitly select/focus her
    const claraBtn = within(roster).getByTestId('hub-roster-item-001');
    await user.click(claraBtn);
    expect(claraBtn).toHaveAttribute('aria-pressed', 'true');
    expect(inspector).toHaveTextContent('Clara');
    expect(screen.getByTestId('inspector-employee-code')).toHaveTextContent('001');
    expect(screen.getByTestId('office-character-drawer')).toHaveTextContent('Clara');

    // Click permanent Loop 005 (美工)
    const artistBtn = within(roster).getByTestId('hub-roster-item-005');
    await user.click(artistBtn);
    expect(artistBtn).toHaveAttribute('aria-pressed', 'true');
    expect(inspector).toHaveTextContent('美工');
    expect(screen.getByTestId('inspector-employee-code')).toHaveTextContent('005');
    expect(inspector).not.toHaveTextContent('5lVbOYZ1IK4');
    expect(screen.getByTestId('office-character-drawer')).toHaveTextContent('美工');

    // Click execution collaborator 009 (研发工程师)
    const devEngBtn = within(roster).getByTestId('hub-roster-item-009');
    await user.click(devEngBtn);
    expect(devEngBtn).toHaveAttribute('aria-pressed', 'true');
    expect(inspector).toHaveTextContent('研发工程师');
    expect(screen.getByTestId('inspector-employee-code')).toHaveTextContent('009');
    expect(screen.getByTestId('office-character-drawer')).toHaveTextContent('研发工程师');

    // Click execution collaborator 011 (运维工程师)
    const opsBtn = within(roster).getByTestId('hub-roster-item-011');
    await user.click(opsBtn);
    expect(opsBtn).toHaveAttribute('aria-pressed', 'true');
    expect(inspector).toHaveTextContent('运维工程师');
    expect(screen.getByTestId('inspector-employee-code')).toHaveTextContent('011');
    expect(screen.getByTestId('office-character-drawer')).toHaveTextContent('运维工程师');
  });

  it('constrains .hub-roster-scroll to a bounded 2-row max-height with vertical scrolling (overflow-y: auto)', () => {
    const scrollRule = globalCssRaw.match(
      /(?:^|\n)\.hub-roster-scroll\s*\{([^}]*)\}/,
    );
    expect(scrollRule, 'Expected .hub-roster-scroll CSS rule').not.toBeNull();
    const body = scrollRule![1];
    expect(body).toContain('overflow-y: auto;');
    expect(body).toMatch(/max-height:\s*11[0-9]px;/);
    expect(body).toContain('grid-template-columns: repeat(2, minmax(0, 1fr));');

    // Mobile breakpoint switches to 1-column with bounded 2-row height
    const mobileBlockIndex = globalCssRaw.indexOf('@media (max-width: 720px)');
    expect(mobileBlockIndex).toBeGreaterThan(-1);
    const mobileSlice = globalCssRaw.slice(mobileBlockIndex, mobileBlockIndex + 2500);
    expect(mobileSlice).toContain('.hub-roster-scroll');
    expect(mobileSlice).toContain('grid-template-columns: minmax(0, 1fr);');
  });

  it('sizes .office-roster-popover max-height >= 480px on desktop so all 11 members fit without bottom clipping', () => {
    const popoverRule = virtualOfficeCssRaw.match(
      /(?:^|\n)\.office-roster-popover\s*\{([^}]*)\}/,
    );
    expect(popoverRule, 'Expected .office-roster-popover CSS rule').not.toBeNull();
    const body = popoverRule![1];
    expect(body).toContain('overflow-y: auto;');
    const maxHeightMatch = body.match(/max-height:\s*min\((\d+)px,\s*(\d+)vh\);/);
    expect(maxHeightMatch, 'Expected min(<px>, <vh>) max-height on .office-roster-popover').not.toBeNull();
    expect(Number(maxHeightMatch![1])).toBeGreaterThanOrEqual(480);
    expect(Number(maxHeightMatch![2])).toBeGreaterThanOrEqual(70);
  });
});
