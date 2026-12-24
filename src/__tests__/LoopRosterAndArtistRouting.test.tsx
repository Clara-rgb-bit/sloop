import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  PERMANENT_LOOP_IDS,
  PERMANENT_LOOP_ROSTER,
  ROSTER_LOOP_ID_TO_ROLE_ID,
  ROSTER_ROLE_DISPLAY_NAMES,
  ROSTER_ROLE_TO_LOOP_ID,
} from '../../shared/loopRoster';
import { normalizeRoleId } from '../../functions/api/workflow';
import { ActiveSprintCard } from '../components/ActiveSprintCard';
import { SEED_LOOPS, SEED_TASKS, VALID_LOOP_IDS } from '../data/seedData';
import {
  getRoleDisplayName,
  LOOP_ID_TO_ROLE_ID,
  normalizeFrontendRoleId,
  ROLE_ID_TO_LOOP_ID,
} from '../services/workflowState';
import type { GitHubLiveSnapshot } from '../types/github';
import type { ResolvedWorkflowState, RoleTaskState } from '../types/workflow';
import { deriveLiveTasksFromGitHubAndWorkflow, inferLoopIdFromText } from '../utils/liveTasks';

const NOW_ISO = new Date().toISOString();
const FUTURE_ISO = new Date(Date.now() + 30 * 60_000).toISOString();

describe('8-Loop Shared Roster Parity & Artist Routing', () => {
  it('maintains 8-loop parity across shared/loopRoster.ts, src/, and functions/api/workflow.ts', () => {
    expect(PERMANENT_LOOP_ROSTER).toHaveLength(8);
    expect(PERMANENT_LOOP_IDS).toHaveLength(8);
    expect(SEED_LOOPS).toHaveLength(8);
    expect(VALID_LOOP_IDS.size).toBe(8);

    const expectedRoster: Array<[string, string, string]> = [
      ['nOMWV1Hacco', 'clara', 'Clara'],
      ['yEfP99g5IZw', 'pm', '产品经理'],
      ['bJ12_be9kYk', 'dev-lead', '研发主管'],
      ['KLtMgzvhtP8', 'qa-lead', '测试主管'],
      ['5lVbOYZ1IK4', 'artist', '美工'],
      ['Up1trh_F8Hw', 'a11y', '无障碍体验官'],
      ['6q03Q_Kh-H4', 'perf', '疯狂性能专家'],
      ['Z5RnqIOqgY4', 'security', '前台'],
    ];

    for (const [loopId, roleId, displayName] of expectedRoster) {
      expect(VALID_LOOP_IDS.has(loopId)).toBe(true);
      expect(ROSTER_ROLE_TO_LOOP_ID[roleId as keyof typeof ROSTER_ROLE_TO_LOOP_ID]).toBe(loopId);
      expect(ROLE_ID_TO_LOOP_ID[roleId as keyof typeof ROLE_ID_TO_LOOP_ID]).toBe(loopId);
      expect(ROSTER_LOOP_ID_TO_ROLE_ID[loopId]).toBe(roleId);
      expect(LOOP_ID_TO_ROLE_ID[loopId]).toBe(roleId);
      expect(ROSTER_ROLE_DISPLAY_NAMES[roleId as keyof typeof ROSTER_ROLE_DISPLAY_NAMES]).toBe(displayName);
      expect(getRoleDisplayName(roleId)).toBe(displayName);

      const seedLoop = SEED_LOOPS.find((loop) => loop.id === loopId);
      expect(seedLoop).toBeDefined();
      expect(seedLoop!.name).toBe(displayName);
    }

    // Backward-compatible alias normalization across both backend (worker) and frontend
    const aliasChecks: Array<[string, string]> = [
      ['5lvboyz1ik4', 'artist'],
      ['5lVbOYZ1IK4', 'artist'],
      ['artist', 'artist'],
      ['dev_lead', 'dev-lead'],
      ['test_lead', 'qa-lead'],
      ['a11y', 'a11y'],
      ['Ensure Web Accessibility', 'a11y'],
      ['perf', 'perf'],
      ['Optimize System Performance', 'perf'],
      ['security', 'security'],
      ['sec', 'security'],
      ['前台', 'security'],
      ['Harden Application Security', 'security'],
    ];

    for (const [input, expectedRole] of aliasChecks) {
      expect(normalizeRoleId(input)).toBe(expectedRole);
      expect(normalizeFrontendRoleId(input)).toBe(expectedRole);
    }
  });

  it('routes 3D model, texture, art, design, visual, and UI polish signals to artist (5lVbOYZ1IK4)', () => {
    expect(inferLoopIdFromText('feat(3d): add female artist model & PBR texture')).toBe('5lVbOYZ1IK4');
    expect(inferLoopIdFromText('UI polish for dark bento visual hierarchy')).toBe('5lVbOYZ1IK4');
    expect(inferLoopIdFromText('美工精修角色光影与贴图材质')).toBe('5lVbOYZ1IK4');
    expect(inferLoopIdFromText('Update design system palette swatches')).toBe('5lVbOYZ1IK4');

    // Non-art signals still route to their respective specialists
    expect(inferLoopIdFromText('WCAG 2.2 AA focus trap fix')).toBe('Up1trh_F8Hw');
    expect(inferLoopIdFromText('Optimize LCP bundle size')).toBe('6q03Q_Kh-H4');
    expect(inferLoopIdFromText('Harden CSP headers and XSS sanitize')).toBe('Z5RnqIOqgY4');
    expect(inferLoopIdFromText('Update PRD roadmap requirements')).toBe('yEfP99g5IZw');
  });

  it('attributes active synced artist role tasks to 5lVbOYZ1IK4 instead of Clara and filters on sprint-role-chip-artist click', () => {
    const artistRoleState: RoleTaskState = {
      roleId: 'artist',
      loopId: '5lVbOYZ1IK4',
      taskId: 'ART-301',
      taskTitle: '美工妹子 3D 造型与创意工位精修',
      stage: 'designing',
      stageLabel: '美术打磨',
      progress: 65,
      statusText: '正在精修数位板双屏与人物发丝高光',
      updatedAt: NOW_ISO,
      ttlMinutes: 30,
      expiresAt: FUTURE_ISO,
    };

    const mockSnapshot: GitHubLiveSnapshot = {
      fetchedAt: Date.now(),
      repo: {
        fullName: 'Clara-rgb-bit/sloop',
        defaultBranch: 'main',
        openIssuesCount: 0,
        stargazersCount: 10,
        htmlUrl: 'https://github.com/Clara-rgb-bit/sloop',
        pushedAt: NOW_ISO,
      },
      pulls: [],
      workflowRuns: [],
      latestCommit: null,
    };

    const mockWorkflow: ResolvedWorkflowState = {
      stage: 'dev_dispatch',
      stageIndex: 2,
      mode: 'live_github',
      lifecyclePhase: 'dispatch',
      requirementId: 'ART-301',
      requirementTitle: '美工妹子 3D 造型与创意工位精修',
      stageLabel: '派发与协同开发',
      activeDepartment: '视觉与 3D 美术部',
      activeRoles: ['5lVbOYZ1IK4'],
      activeOwners: [],
      activeTaskSummary: '美工妹子 3D 造型与创意工位精修',
      broadcast: '美工正在精修 3D 办公室角色与工位',
      updatedAt: NOW_ISO,
      lastSyncedAt: NOW_ISO,
      prNumber: null,
      runId: null,
      ciStatus: 'passing',
      recentCommit: null,
      roles: { artist: artistRoleState },
    };

    const derived = deriveLiveTasksFromGitHubAndWorkflow({
      githubSnapshot: mockSnapshot,
      workflow: mockWorkflow,
    });
    const artistTask = derived.find((t) => t.id === 'ART-301');
    expect(artistTask).toBeDefined();
    expect(artistTask!.loopId).toBe('5lVbOYZ1IK4');

    // Clicking sprint-role-chip-artist toggles filters.loopId to 5lVbOYZ1IK4
    const onChangeFilters = vi.fn();
    const loopMap = new Map(SEED_LOOPS.map((loop) => [loop.id, loop]));

    render(
      <ActiveSprintCard
        tasks={[artistTask ?? SEED_TASKS[0]]}
        totalCount={1}
        sprintProgress={65}
        filters={{
          loopId: 'ALL',
          roleGroup: 'ALL',
          stage: 'ALL',
          priority: 'ALL',
          search: '',
        }}
        loopMap={loopMap}
        activePrTaskId={null}
        workflowRoles={{ artist: artistRoleState }}
        githubSource="live"
        onChangeFilters={onChangeFilters}
        onResetFilters={vi.fn()}
        onResetDemoData={vi.fn()}
        onSelectTask={vi.fn()}
        onPreviewPr={vi.fn()}
      />,
    );

    const artistChip = screen.getByTestId('sprint-role-chip-artist');
    expect(artistChip).toHaveTextContent('美工');
    expect(artistChip).toHaveTextContent('美术打磨 · 65%');

    fireEvent.click(artistChip);
    expect(onChangeFilters).toHaveBeenCalledWith(
      expect.objectContaining({ loopId: '5lVbOYZ1IK4' }),
    );
  });
});
