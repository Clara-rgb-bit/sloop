import { describe, expect, it } from 'vitest';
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
