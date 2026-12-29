import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deriveCoreWorkflowFromGitHub,
  isMeaningfulMainRun,
  isWorkflowRunActive,
  normalizeWorkflowRunConclusion,
  normalizeWorkflowRunStatus,
  SHARED_WORKFLOW_IDLE_SETTLE_MS,
  type SharedWorkflowCommit,
  type SharedWorkflowRunInput,
} from '../../shared/workflowEngine';
import { normalizeCanonicalRoleId } from '../../shared/loopRoster';
import { useWorkflowEngine } from '../hooks/useWorkflowEngine';
import { RELEASE_WRAPUP_DURATION_MS } from '../three/lifecyclePhases';
import { resolveOfficeBreakMode } from '../three/socialBreakMode';
import type { GitHubWorkflowRun } from '../types/github';

const BASE_NOW_MS = Date.parse('2026-12-23T12:00:00.000Z');
const SYNCED_AT_ISO = new Date(BASE_NOW_MS).toISOString();

const SAMPLE_COMMIT: SharedWorkflowCommit = {
  shortSha: 'a1b2c3d',
  message: 'fix: tighten workflow derivation',
  author: 'Clara-rgb-bit',
  date: new Date(BASE_NOW_MS - 3 * 60 * 1000).toISOString(),
};

function makeRun(
  overrides: Partial<SharedWorkflowRunInput> & Pick<SharedWorkflowRunInput, 'id'>,
): SharedWorkflowRunInput {
  return {
    name: 'CI',
    status: 'completed',
    conclusion: 'success',
    branch: 'main',
    updatedAt: new Date(BASE_NOW_MS - 2 * 60 * 1000).toISOString(),
    ...overrides,
  };
}

describe('isMeaningfulMainRun', () => {
  it('returns true for active runs and meaningful terminal conclusions', () => {
    expect(isMeaningfulMainRun({ status: 'in_progress', conclusion: '' })).toBe(true);
    expect(isMeaningfulMainRun({ status: 'queued', conclusion: '' })).toBe(true);
    expect(isMeaningfulMainRun({ status: 'completed', conclusion: 'success' })).toBe(true);
    expect(isMeaningfulMainRun({ status: 'completed', conclusion: 'failure' })).toBe(true);
    expect(isMeaningfulMainRun({ status: 'completed', conclusion: 'timed_out' })).toBe(true);
  });

  it('returns false for skipped, cancelled, and neutral terminal conclusions', () => {
    expect(isMeaningfulMainRun({ status: 'completed', conclusion: 'skipped' })).toBe(false);
    expect(isMeaningfulMainRun({ status: 'completed', conclusion: 'cancelled' })).toBe(false);
    expect(isMeaningfulMainRun({ status: 'completed', conclusion: 'neutral' })).toBe(false);
    expect(isMeaningfulMainRun({ status: 'completed', conclusion: 'SKIPPED' })).toBe(false);
  });
});

describe('deriveCoreWorkflowFromGitHub — main branch run filtering', () => {
  it('ignores newest main Auto Merge skipped run and derives live deploy_release from earlier successful CI run', () => {
    const autoMergeRun = makeRun({
      id: 2002,
      name: 'Auto Merge',
      status: 'completed',
      conclusion: 'skipped',
      updatedAt: new Date(BASE_NOW_MS - 60 * 1000).toISOString(),
    });
    const ciRun = makeRun({
      id: 2001,
      name: 'CI',
      status: 'completed',
      conclusion: 'success',
      updatedAt: new Date(BASE_NOW_MS - 90 * 1000).toISOString(),
    });

    const result = deriveCoreWorkflowFromGitHub({
      pulls: [],
      runs: [autoMergeRun, ciRun],
      recentCommit: SAMPLE_COMMIT,
      syncedAtIso: SYNCED_AT_ISO,
      nowMs: BASE_NOW_MS,
    });

    expect(result.kind).toBe('derived');
    if (result.kind !== 'derived') return;
    expect(result.payload.stage).toBe('deploy_release');
    expect(result.payload.lifecyclePhase).toBe('release');
    expect(result.payload.runId).toBe(2001);
    expect(result.payload.requirementId).toBe('RUN #2001');
    expect(result.payload.ciStatus).toBe('passing');
    expect(result.payload.source).toBe('live_github');
  });

  it('transitions to idle lifecyclePhase when earlier successful main CI run is older than idle settle window and masked by skipped Auto Merge', () => {
    const settledIso = new Date(
      BASE_NOW_MS - SHARED_WORKFLOW_IDLE_SETTLE_MS - 5 * 60 * 1000,
    ).toISOString();
    const autoMergeRun = makeRun({
      id: 2012,
      name: 'Auto Merge',
      status: 'completed',
      conclusion: 'skipped',
      updatedAt: new Date(BASE_NOW_MS - 60 * 1000).toISOString(),
    });
    const ciRun = makeRun({
      id: 2011,
      name: 'CI',
      status: 'completed',
      conclusion: 'success',
      updatedAt: settledIso,
    });

    const result = deriveCoreWorkflowFromGitHub({
      pulls: [],
      runs: [autoMergeRun, ciRun],
      recentCommit: SAMPLE_COMMIT,
      syncedAtIso: SYNCED_AT_ISO,
      nowMs: BASE_NOW_MS,
    });

    expect(result.kind).toBe('derived');
    if (result.kind !== 'derived') return;
    expect(result.payload.stage).toBe('deploy_release');
    expect(result.payload.lifecyclePhase).toBe('idle');
    expect(result.payload.runId).toBe(2011);
    expect(result.payload.ciStatus).toBe('passing');
  });

  it.each(['cancelled', 'neutral'] as const)(
    'ignores newest main run with conclusion "%s" and derives live workflow state from earlier successful CI run',
    (conclusion) => {
      const nonMeaningfulRun = makeRun({
        id: 2022,
        name: 'Auto Merge',
        status: 'completed',
        conclusion,
        updatedAt: new Date(BASE_NOW_MS - 30 * 1000).toISOString(),
      });
      const ciRun = makeRun({
        id: 2021,
        name: 'CI',
        status: 'completed',
        conclusion: 'success',
        updatedAt: new Date(BASE_NOW_MS - 2 * 60 * 1000).toISOString(),
      });

      const result = deriveCoreWorkflowFromGitHub({
        pulls: [],
        runs: [nonMeaningfulRun, ciRun],
        recentCommit: SAMPLE_COMMIT,
        syncedAtIso: SYNCED_AT_ISO,
        nowMs: BASE_NOW_MS,
      });

      expect(result.kind).toBe('derived');
      if (result.kind !== 'derived') return;
      expect(result.payload.stage).toBe('deploy_release');
      expect(result.payload.lifecyclePhase).toBe('release');
      expect(result.payload.runId).toBe(2021);
      expect(result.payload.ciStatus).toBe('passing');
    },
  );

  it('picks an active main run even when preceded by skipped/cancelled/neutral runs', () => {
    const skippedRun = makeRun({
      id: 2033,
      name: 'Auto Merge',
      status: 'completed',
      conclusion: 'skipped',
      updatedAt: new Date(BASE_NOW_MS - 10 * 1000).toISOString(),
    });
    const activeRun = makeRun({
      id: 2032,
      name: 'Deploy to Cloudflare Pages',
      status: 'in_progress',
      conclusion: '',
      updatedAt: new Date(BASE_NOW_MS - 20 * 1000).toISOString(),
    });

    const result = deriveCoreWorkflowFromGitHub({
      pulls: [],
      runs: [skippedRun, activeRun],
      recentCommit: SAMPLE_COMMIT,
      syncedAtIso: SYNCED_AT_ISO,
      nowMs: BASE_NOW_MS,
    });

    expect(result.kind).toBe('derived');
    if (result.kind !== 'derived') return;
    expect(result.payload.stage).toBe('deploy_release');
    expect(result.payload.lifecyclePhase).toBe('release');
    expect(result.payload.runId).toBe(2032);
    expect(result.payload.ciStatus).toBe('running');
  });

  it('does not ignore a failed main run in favor of an older successful run', () => {
    const failedRun = makeRun({
      id: 2042,
      name: 'CI',
      status: 'completed',
      conclusion: 'failure',
      updatedAt: new Date(BASE_NOW_MS - 60 * 1000).toISOString(),
    });
    const olderSuccessRun = makeRun({
      id: 2041,
      name: 'CI',
      status: 'completed',
      conclusion: 'success',
      updatedAt: new Date(BASE_NOW_MS - 10 * 60 * 1000).toISOString(),
    });

    const result = deriveCoreWorkflowFromGitHub({
      pulls: [],
      runs: [failedRun, olderSuccessRun],
      recentCommit: SAMPLE_COMMIT,
      syncedAtIso: SYNCED_AT_ISO,
      nowMs: BASE_NOW_MS,
    });

    expect(result).toEqual({ kind: 'none' });
  });

  it('safely returns { kind: "none" } when all main runs have non-meaningful conclusions', () => {
    const runs: SharedWorkflowRunInput[] = [
      makeRun({
        id: 2053,
        name: 'Auto Merge',
        status: 'completed',
        conclusion: 'skipped',
      }),
      makeRun({
        id: 2052,
        name: 'CI',
        status: 'completed',
        conclusion: 'cancelled',
      }),
      makeRun({
        id: 2051,
        name: 'Advisory Check',
        status: 'completed',
        conclusion: 'neutral',
      }),
    ];

    const result = deriveCoreWorkflowFromGitHub({
      pulls: [],
      runs,
      recentCommit: SAMPLE_COMMIT,
      syncedAtIso: SYNCED_AT_ISO,
      nowMs: BASE_NOW_MS,
    });

    expect(result).toEqual({ kind: 'none' });
  });

  it('safely returns { kind: "none" } when there are no main runs', () => {
    const featureRun = makeRun({
      id: 2061,
      name: 'CI',
      branch: 'feat/some-branch',
      status: 'completed',
      conclusion: 'success',
    });

    const result = deriveCoreWorkflowFromGitHub({
      pulls: [],
      runs: [featureRun],
      recentCommit: SAMPLE_COMMIT,
      syncedAtIso: SYNCED_AT_ISO,
      nowMs: BASE_NOW_MS,
    });

    expect(result).toEqual({ kind: 'none' });
  });

  it('normalizes CI run status/conclusion consistently and guards prototype keys in role normalization', () => {
    expect(normalizeWorkflowRunStatus('waiting')).toBe('queued');
    expect(normalizeWorkflowRunStatus('pending')).toBe('queued');
    expect(normalizeWorkflowRunStatus('in_progress')).toBe('in_progress');
    expect(normalizeWorkflowRunStatus('completed')).toBe('completed');
    expect(isWorkflowRunActive({ status: 'waiting', conclusion: 'queued' })).toBe(true);
    expect(isWorkflowRunActive({ status: 'pending', conclusion: 'queued' })).toBe(true);
    expect(isWorkflowRunActive({ status: 'completed', conclusion: 'success' })).toBe(false);

    expect(normalizeWorkflowRunConclusion('completed', 'timed_out')).toBe('failure');
    expect(normalizeWorkflowRunConclusion('completed', 'action_required')).toBe('failure');
    expect(normalizeWorkflowRunConclusion('completed', 'success')).toBe('success');
    expect(normalizeWorkflowRunConclusion('completed', 'skipped')).toBe('skipped');
    expect(normalizeWorkflowRunConclusion('in_progress', null)).toBe('in_progress');
    expect(normalizeWorkflowRunConclusion('waiting', null)).toBe('queued');
    expect(normalizeWorkflowRunConclusion('completed', null)).toBe('neutral');

    for (const key of ['constructor', '__proto__', 'prototype', 'toString', 'valueOf']) {
      expect(normalizeCanonicalRoleId(key)).toBeUndefined();
    }
    expect(normalizeCanonicalRoleId('dev-lead')).toBe('dev-lead');
  });
});

describe('useWorkflowEngine — five-stage alignment across idle, preview & replay', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function makeLiveRun(overrides: Partial<GitHubWorkflowRun> = {}): GitHubWorkflowRun {
    return {
      id: 9001,
      name: 'CI',
      status: 'completed',
      conclusion: 'success',
      branch: 'main',
      url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/9001',
      updatedAt: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
      ...overrides,
    };
  }

  it('enters idle break mode immediately on settled load (>15m) without a 4.2s release flash, while keeping manual deploy_release preview pinned indefinitely', () => {
    vi.useFakeTimers();
    const settledRun = makeLiveRun({
      updatedAt: new Date(Date.now() - SHARED_WORKFLOW_IDLE_SETTLE_MS - 10 * 60 * 1000).toISOString(),
    });

    const { result } = renderHook(() =>
      useWorkflowEngine({
        githubSource: 'live',
        githubPulls: [],
        workflowRuns: [settledRun],
        drivenTask: null,
        deferInitialLoad: true,
        enablePassiveFallback: false,
      }),
    );

    // First settled render is immediately idle + break mode with synthesized idle broadcast
    expect(result.current.workflow.stage).toBe('deploy_release');
    expect(result.current.workflow.lifecyclePhase).toBe('idle');
    expect(result.current.officeActivityMode).toBe('break');
    expect(result.current.workflow.broadcast).toContain('待机休整');

    // Manual deploy_release preview stays pinned in release/work past 4200ms until user exits manually
    act(() => {
      result.current.selectLifecyclePhase('release');
    });
    expect(result.current.workflow.stage).toBe('deploy_release');
    expect(result.current.workflow.lifecyclePhase).toBe('release');
    expect(result.current.officeActivityMode).toBe('work');

    act(() => {
      vi.advanceTimersByTime(RELEASE_WRAPUP_DURATION_MS + 2000);
    });
    expect(result.current.workflow.stage).toBe('deploy_release');
    expect(result.current.workflow.lifecyclePhase).toBe('release');
    expect(result.current.officeActivityMode).toBe('work');
  });

  it('still transitions fresh live deploy_release runs to idle break mode after 4200ms when isIssueAlert is false', () => {
    vi.useFakeTimers();
    const freshRun = makeLiveRun({
      updatedAt: new Date(Date.now() - 60 * 1000).toISOString(),
    });

    const { result } = renderHook(() =>
      useWorkflowEngine({
        githubSource: 'live',
        githubPulls: [],
        workflowRuns: [freshRun],
        drivenTask: null,
        isIssueAlert: false,
        deferInitialLoad: true,
        enablePassiveFallback: false,
      }),
    );

    expect(result.current.workflow.stage).toBe('deploy_release');
    expect(result.current.workflow.lifecyclePhase).toBe('release');
    expect(result.current.officeActivityMode).toBe('work');

    act(() => {
      vi.advanceTimersByTime(RELEASE_WRAPUP_DURATION_MS);
    });
    expect(result.current.workflow.lifecyclePhase).toBe('idle');
    expect(result.current.officeActivityMode).toBe('break');
  });

  it('stops replay immediately when selecting Phase 5 idle and preserves sub-steps on active parent phase clicks', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() =>
      useWorkflowEngine({
        githubSource: 'demo',
        githubPulls: [],
        workflowRuns: [],
        drivenTask: null,
        stepIntervalMs: 1000,
        deferInitialLoad: true,
        enablePassiveFallback: false,
      }),
    );

    // Start replay, then click Phase 5 idle -> replay stops immediately and manual break banner appears
    act(() => {
      result.current.toggleReplay();
    });
    expect(result.current.isReplaying).toBe(true);

    act(() => {
      result.current.selectLifecyclePhase('idle');
    });
    expect(result.current.isReplaying).toBe(false);
    expect(result.current.officeActivityMode).toBe('break');
    expect(result.current.workflow.lifecyclePhase).toBe('idle');
    expect(result.current.workflow.broadcast).toContain('预览模式');

    // Advancing timers does not resume replay or advance stages
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current.isReplaying).toBe(false);
    expect(result.current.workflow.lifecyclePhase).toBe('idle');

    // Selecting non-default sub-step pm_analysis, then clicking parent 'intake' is a no-op
    act(() => {
      result.current.selectStageOverride('pm_analysis');
    });
    expect(result.current.workflow.stage).toBe('pm_analysis');
    act(() => {
      result.current.selectLifecyclePhase('intake');
    });
    expect(result.current.workflow.stage).toBe('pm_analysis');
    expect(result.current.hasManualOverride).toBe(true);

    // Same for qa_ci and gate_audit under parent 'working'
    act(() => {
      result.current.selectStageOverride('qa_ci');
    });
    act(() => {
      result.current.selectLifecyclePhase('working');
    });
    expect(result.current.workflow.stage).toBe('qa_ci');

    act(() => {
      result.current.selectStageOverride('gate_audit');
    });
    act(() => {
      result.current.selectLifecyclePhase('working');
    });
    expect(result.current.workflow.stage).toBe('gate_audit');
  });

  it('synthesizes break-mode broadcast copy on manual Phase 5 idle override with zero live broadcast leakage', async () => {
    const liveBroadcastText = 'LIVE-PR-888 正在进行代码审查';
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              requirementId: 'PR #888',
              requirementTitle: 'Live PR Broadcast',
              stage: 'pr_review',
              lifecyclePhase: 'working',
              stageLabel: 'PR 代码审查',
              activeDepartment: '研发工程部',
              activeRoles: ['bJ12_be9kYk'],
              activeTaskSummary: 'PR #888 · Live PR Broadcast',
              broadcast: liveBroadcastText,
              updatedAt: new Date().toISOString(),
              lastSyncedAt: new Date().toISOString(),
              prNumber: 888,
              runId: null,
              ciStatus: 'passing',
              source: 'live_github',
              roles: {
                'dev-lead': {
                  roleId: 'dev-lead',
                  stage: 'review',
                  stageLabel: 'PR 审查中',
                  progress: 75,
                  updatedAt: new Date().toISOString(),
                  prNumber: 888,
                },
              },
              lastHandoff: {
                from: 'clara',
                to: 'dev-lead',
                summary: 'Live handoff to Dev Lead',
                updatedAt: new Date().toISOString(),
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
      ),
    );

    const { result } = renderHook(() =>
      useWorkflowEngine({
        githubSource: 'demo',
        githubPulls: [],
        workflowRuns: [],
        drivenTask: null,
        enablePassiveFallback: false,
      }),
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.workflow.broadcast).toBe(liveBroadcastText);
    expect(result.current.workflow.roles?.['dev-lead']).toBeDefined();
    expect(result.current.workflow.lastHandoff?.to).toBe('dev-lead');

    // Manual Phase 5 idle override synthesizes break broadcast with zero live broadcast leakage
    act(() => {
      result.current.setOfficeModeOverride('break');
    });
    expect(result.current.officeActivityMode).toBe('break');
    expect(result.current.workflow.lifecyclePhase).toBe('idle');
    expect(result.current.workflow.broadcast).toContain('待机休整');
    expect(result.current.workflow.broadcast).not.toContain(liveBroadcastText);

    // Manual preview isolates roles and lastHandoff from liveDerived
    act(() => {
      result.current.selectStageOverride('pm_analysis');
    });
    expect(result.current.workflow.stage).toBe('pm_analysis');
    expect(result.current.workflow.roles).toBeUndefined();
    expect(result.current.workflow.lastHandoff).toBeUndefined();

    // Clicking the already-active sub-step is idempotent (stays in manual preview until clearManualOverride)
    act(() => {
      result.current.selectStageOverride('pm_analysis');
    });
    expect(result.current.hasManualOverride).toBe(true);
    expect(result.current.workflow.stage).toBe('pm_analysis');

    act(() => {
      result.current.clearManualOverride();
    });
    expect(result.current.hasManualOverride).toBe(false);
    expect(result.current.workflow.stage).toBe('pr_review');
  });

  it('cycles through all 7 work stages across phases 1-4 and enters Phase 5 idle break mode on step 8 before looping back to Phase 1 intake', () => {
    vi.useFakeTimers();

    const { result } = renderHook(() =>
      useWorkflowEngine({
        githubSource: 'demo',
        githubPulls: [],
        workflowRuns: [],
        drivenTask: null,
        stepIntervalMs: 1000,
        deferInitialLoad: true,
        enablePassiveFallback: false,
      }),
    );

    act(() => {
      result.current.toggleReplay();
    });

    // Step 1 (index 0): intake_translate in work mode, clean roles/lastHandoff
    expect(result.current.isReplaying).toBe(true);
    expect(result.current.workflow.stage).toBe('intake_translate');
    expect(result.current.workflow.lifecyclePhase).toBe('intake');
    expect(result.current.officeActivityMode).toBe('work');
    expect(result.current.workflow.roles).toBeUndefined();
    expect(result.current.workflow.lastHandoff).toBeUndefined();

    // Advance through indices 1..6 (remaining 6 work stages) -> all stay in work mode
    for (let step = 1; step <= 6; step += 1) {
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(result.current.officeActivityMode).toBe('work');
      expect(result.current.workflow.roles).toBeUndefined();
      expect(result.current.workflow.lastHandoff).toBeUndefined();
    }
    expect(result.current.workflow.stage).toBe('deploy_release');
    expect(result.current.workflow.lifecyclePhase).toBe('release');

    // Step 8 (index 7): Phase 5 idle break mode
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.workflow.lifecyclePhase).toBe('idle');
    expect(result.current.officeActivityMode).toBe('break');
    expect(result.current.workflow.broadcast).toContain('待机休整');
    expect(result.current.workflow.roles).toBeUndefined();
    expect(result.current.workflow.lastHandoff).toBeUndefined();

    // Step 9 (wraps to index 0): cleanly loops back to Phase 1 intake in work mode
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.workflow.stage).toBe('intake_translate');
    expect(result.current.workflow.lifecyclePhase).toBe('intake');
    expect(result.current.officeActivityMode).toBe('work');
  });

  it('resolveOfficeBreakMode supports explicit isReplayIdle flag while preserving isIssueAlert priority', () => {
    expect(
      resolveOfficeBreakMode({
        override: 'auto',
        stage: 'deploy_release',
        workflowMode: 'replay',
        isReplaying: true,
        isReplayIdle: false,
        isIssueAlert: false,
      }),
    ).toBe('work');

    expect(
      resolveOfficeBreakMode({
        override: 'auto',
        stage: 'deploy_release',
        workflowMode: 'replay',
        isReplaying: true,
        isReplayIdle: true,
        isIssueAlert: false,
      }),
    ).toBe('break');

    // Active CI failure alert keeps office in work mode even on replay idle step
    expect(
      resolveOfficeBreakMode({
        override: 'auto',
        stage: 'deploy_release',
        workflowMode: 'replay',
        isReplaying: true,
        isReplayIdle: true,
        isIssueAlert: true,
      }),
    ).toBe('work');

    // Manual preview stays in work mode even when releaseWrapupComplete is true
    expect(
      resolveOfficeBreakMode({
        override: 'auto',
        stage: 'deploy_release',
        workflowMode: 'manual',
        isReplaying: false,
        isIssueAlert: false,
        releaseWrapupComplete: true,
      }),
    ).toBe('work');
  });

  it('scopes activeCiRun to openPull.branch so an active main run does not hijack Draft PR #42 into qa_ci', () => {
    const nowIso = '2026-12-28T10:00:00Z';
    const draftPr = {
      number: 42,
      title: 'feat: draft feature',
      state: 'OPEN' as const,
      isDraft: true,
      branch: 'feat/draft',
      updatedAt: nowIso,
      mergedAt: null,
    };

    const withMainRunOnly = deriveCoreWorkflowFromGitHub({
      pulls: [draftPr],
      runs: [
        {
          id: 777,
          name: 'Cloudflare Pages Deploy',
          status: 'in_progress',
          conclusion: '',
          branch: 'main',
          updatedAt: nowIso,
        },
      ],
      recentCommit: null,
      syncedAtIso: nowIso,
      nowMs: Date.parse(nowIso),
    });

    expect(withMainRunOnly.kind).toBe('derived');
    if (withMainRunOnly.kind === 'derived') {
      expect(withMainRunOnly.payload.stage).toBe('dev_dispatch');
      expect(withMainRunOnly.payload.ciStatus).toBe('idle');
      expect(withMainRunOnly.payload.prNumber).toBe(42);
      expect(withMainRunOnly.payload.runId).toBeNull();
    }

    const withBranchRun = deriveCoreWorkflowFromGitHub({
      pulls: [draftPr],
      runs: [
        {
          id: 777,
          name: 'Cloudflare Pages Deploy',
          status: 'in_progress',
          conclusion: '',
          branch: 'main',
          updatedAt: nowIso,
        },
        {
          id: 888,
          name: 'CI',
          status: 'in_progress',
          conclusion: '',
          branch: 'feat/draft',
          updatedAt: nowIso,
        },
      ],
      recentCommit: null,
      syncedAtIso: nowIso,
      nowMs: Date.parse(nowIso),
    });

    expect(withBranchRun.kind).toBe('derived');
    if (withBranchRun.kind === 'derived') {
      expect(withBranchRun.payload.stage).toBe('qa_ci');
      expect(withBranchRun.payload.ciStatus).toBe('running');
      expect(withBranchRun.payload.runId).toBe(888);
    }
  });
});
