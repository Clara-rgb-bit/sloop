import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WORKFLOW_STAGES } from '../data/officeCharacters';
import {
  DEFAULT_WORKFLOW_STATE,
  deriveLiveWorkflowState,
  fetchWorkflowState,
  getStageIndex,
  getStageMetadata,
  resolveWorkflowOwners,
  shouldTryEdgeWorkflowApi,
  WORKFLOW_STAGE_ORDER,
} from '../services/workflowState';
import type {
  GitHubCommitSummary,
  GitHubDataSource,
  GitHubPullRequest,
  GitHubWorkflowRun,
} from '../types/github';
import type { KanbanTask } from '../types/stitch';
import type {
  ResolvedWorkflowState,
  WorkflowStageId,
  WorkflowStateSnapshot,
} from '../types/workflow';

export interface UseWorkflowEngineOptions {
  githubSource: GitHubDataSource;
  githubPulls: GitHubPullRequest[];
  workflowRuns: GitHubWorkflowRun[];
  latestCommit?: GitHubCommitSummary | null;
  drivenTask: KanbanTask | null;
  stepIntervalMs?: number;
  enablePassiveFallback?: boolean;
  pollIntervalMs?: number;
}

export interface UseWorkflowEngineResult {
  workflow: ResolvedWorkflowState;
  isReplaying: boolean;
  toggleReplay: () => void;
  selectStageOverride: (stage: WorkflowStageId) => void;
  clearManualOverride: () => void;
  hasManualOverride: boolean;
  claraSyncPulse: boolean;
  claraSyncSeq: number;
  refreshWorkflow: () => Promise<void>;
}

const DEFAULT_STEP_INTERVAL_MS = 2600;
const CLARA_SYNC_PULSE_MS = 1800;
// State changes are driven by Clara updating /api/workflow when departments/Loops report to her.
// Frontend uses initial load + tab focus/visibility when stale + manual refresh + 3m passive fallback.
export const WORKFLOW_POLL_INTERVAL_MS = 180_000;

function getWorkflowSnapshotSignature(snapshot: WorkflowStateSnapshot): string {
  const rolesSig = snapshot.roles
    ? Object.keys(snapshot.roles)
        .sort()
        .map((k) => {
          const r = snapshot.roles?.[k];
          return r ? `${k}:${r.stage}:${r.progress}:${r.updatedAt}:${r.prNumber ?? ''}` : k;
        })
        .join(',')
    : '';
  const handoffSig = snapshot.lastHandoff
    ? `${snapshot.lastHandoff.from}->${snapshot.lastHandoff.to}:${snapshot.lastHandoff.updatedAt}`
    : '';
  const gatewaySig = snapshot.gateway ? JSON.stringify(snapshot.gateway) : '';
  return [
    snapshot.stage,
    snapshot.requirementId,
    snapshot.requirementTitle,
    snapshot.updatedAt,
    snapshot.prNumber ?? '',
    snapshot.runId ?? '',
    snapshot.ciStatus ?? '',
    snapshot.broadcast,
    snapshot.source ?? '',
    rolesSig,
    handoffSig,
    gatewaySig,
  ].join('|');
}

export function useWorkflowEngine({
  githubSource,
  githubPulls,
  workflowRuns,
  latestCommit = null,
  drivenTask,
  stepIntervalMs = DEFAULT_STEP_INTERVAL_MS,
  enablePassiveFallback,
  pollIntervalMs = WORKFLOW_POLL_INTERVAL_MS,
}: UseWorkflowEngineOptions): UseWorkflowEngineResult {
  const [fallbackState, setFallbackState] = useState<WorkflowStateSnapshot>(
    DEFAULT_WORKFLOW_STATE,
  );
  const [isReplaying, setIsReplaying] = useState(false);
  const [replayIndex, setReplayIndex] = useState(0);
  const [taskStageIndex, setTaskStageIndex] = useState<number | null>(null);
  const [manualStage, setManualStage] = useState<WorkflowStageId | null>(null);
  const [claraSyncPulse, setClaraSyncPulse] = useState(false);
  const [claraSyncSeq, setClaraSyncSeq] = useState(0);

  const mountedRef = useRef(true);
  const activeControllerRef = useRef<AbortController | null>(null);
  const lastDrivenTaskIdRef = useRef<string | null>(null);
  const lastSyncSignatureRef = useRef<string | null>(null);
  const lastPollAtRef = useRef<number>(0);

  const loadWorkflowSnapshot = useCallback(async () => {
    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;
    lastPollAtRef.current = Date.now();

    try {
      const snapshot = await fetchWorkflowState(controller.signal);
      if (mountedRef.current && !controller.signal.aborted) {
        setFallbackState((prev) =>
          getWorkflowSnapshotSignature(prev) ===
          getWorkflowSnapshotSignature(snapshot)
            ? prev
            : snapshot,
        );
      }
    } catch {
      // Falls back cleanly to current or DEFAULT_WORKFLOW_STATE
    }
  }, []);

  const refreshWorkflow = useCallback(async () => {
    if (!shouldTryEdgeWorkflowApi()) {
      return;
    }
    await loadWorkflowSnapshot();
  }, [loadWorkflowSnapshot]);

  // Initial load of Clara's /api/workflow signal (or workflow-state.json) + passive focus/3m fallback
  useEffect(() => {
    mountedRef.current = true;
    void loadWorkflowSnapshot();

    const shouldEnablePassiveSync =
      enablePassiveFallback ?? shouldTryEdgeWorkflowApi();
    if (!shouldEnablePassiveSync) {
      return () => {
        mountedRef.current = false;
        activeControllerRef.current?.abort();
      };
    }

    const refreshIfStale = () => {
      if (
        typeof document !== 'undefined' &&
        !document.hidden &&
        Date.now() - lastPollAtRef.current >= pollIntervalMs
      ) {
        void loadWorkflowSnapshot();
      }
    };

    const intervalId = window.setInterval(() => {
      if (
        (typeof document !== 'undefined' && document.hidden) ||
        Date.now() - lastPollAtRef.current < pollIntervalMs
      ) {
        return;
      }
      void loadWorkflowSnapshot();
    }, pollIntervalMs);

    document.addEventListener('visibilitychange', refreshIfStale);
    window.addEventListener('focus', refreshIfStale);

    return () => {
      mountedRef.current = false;
      activeControllerRef.current?.abort();
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', refreshIfStale);
      window.removeEventListener('focus', refreshIfStale);
    };
  }, [loadWorkflowSnapshot, enablePassiveFallback, pollIntervalMs]);

  // When a new task is submitted via "+ 新建研发任务", kick off the 7-stage progression
  useEffect(() => {
    if (!drivenTask || drivenTask.id === lastDrivenTaskIdRef.current) {
      return;
    }
    lastDrivenTaskIdRef.current = drivenTask.id;
    setIsReplaying(false);
    setManualStage(null);
    setTaskStageIndex(0);
  }, [drivenTask]);

  // Advance task-driven 7-stage pipeline automatically from stage 0 -> 6
  useEffect(() => {
    if (taskStageIndex === null || isReplaying || manualStage !== null) {
      return;
    }
    if (taskStageIndex >= WORKFLOW_STAGE_ORDER.length - 1) {
      return;
    }

    const timer = window.setTimeout(() => {
      setTaskStageIndex((prev) =>
        prev !== null && prev < WORKFLOW_STAGE_ORDER.length - 1
          ? prev + 1
          : prev,
      );
    }, stepIntervalMs);

    return () => window.clearTimeout(timer);
  }, [taskStageIndex, isReplaying, manualStage, stepIntervalMs]);

  // Subtle Replay loop when user enables "流程回放"
  useEffect(() => {
    if (!isReplaying) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setReplayIndex((prev) => (prev + 1) % WORKFLOW_STAGE_ORDER.length);
    }, stepIntervalMs);
    return () => window.clearInterval(timer);
  }, [isReplaying, stepIntervalMs]);

  const liveDerived = useMemo(
    () =>
      deriveLiveWorkflowState({
        githubSource,
        pulls: githubPulls,
        workflowRuns,
        latestCommit,
        fallbackState,
      }),
    [githubSource, githubPulls, workflowRuns, latestCommit, fallbackState],
  );

  const workflow = useMemo<ResolvedWorkflowState>(() => {
    if (isReplaying) {
      const stageId = WORKFLOW_STAGE_ORDER[replayIndex] ?? 'intake_translate';
      const stageMeta =
        WORKFLOW_STAGES.find((item) => item.id === stageId) ??
        WORKFLOW_STAGES[0];
      const lookup = getStageMetadata(stageId);
      const reqId = drivenTask?.id ?? liveDerived.requirementId;
      const reqTitle = drivenTask?.title ?? liveDerived.requirementTitle;
      return {
        requirementId: reqId,
        requirementTitle: reqTitle,
        stage: stageId,
        stageIndex: replayIndex,
        lifecyclePhase: lookup.lifecyclePhase,
        stageLabel: stageMeta.label,
        activeDepartment: lookup.department,
        activeRoles: stageMeta.activeRoles,
        activeOwners: resolveWorkflowOwners(stageMeta.activeRoles),
        activeTaskSummary: `${reqId} · ${reqTitle}`,
        broadcast: `流程回放 · ${stageMeta.label}：${stageMeta.defaultBroadcast}`,
        updatedAt: liveDerived.updatedAt,
        lastSyncedAt: liveDerived.lastSyncedAt,
        prNumber: drivenTask?.pipeline?.prNumber ?? liveDerived.prNumber,
        runId: liveDerived.runId,
        ciStatus: liveDerived.ciStatus,
        recentCommit: liveDerived.recentCommit,
        roles: liveDerived.roles,
        lastHandoff: liveDerived.lastHandoff,
        gateway: liveDerived.gateway,
        mode: 'replay',
      };
    }

    if (manualStage !== null) {
      const stageMeta =
        WORKFLOW_STAGES.find((item) => item.id === manualStage) ??
        WORKFLOW_STAGES[0];
      const lookup = getStageMetadata(manualStage);
      const reqId = drivenTask?.id ?? liveDerived.requirementId;
      const reqTitle = drivenTask?.title ?? liveDerived.requirementTitle;
      return {
        requirementId: reqId,
        requirementTitle: reqTitle,
        stage: manualStage,
        stageIndex: getStageIndex(manualStage),
        lifecyclePhase: lookup.lifecyclePhase,
        stageLabel: stageMeta.label,
        activeDepartment: lookup.department,
        activeRoles: stageMeta.activeRoles,
        activeOwners: resolveWorkflowOwners(stageMeta.activeRoles),
        activeTaskSummary: `${reqId} · ${reqTitle}`,
        broadcast: stageMeta.defaultBroadcast,
        updatedAt: liveDerived.updatedAt,
        lastSyncedAt: liveDerived.lastSyncedAt,
        prNumber: drivenTask?.pipeline?.prNumber ?? liveDerived.prNumber,
        runId: liveDerived.runId,
        ciStatus: liveDerived.ciStatus,
        recentCommit: liveDerived.recentCommit,
        roles: liveDerived.roles,
        lastHandoff: liveDerived.lastHandoff,
        gateway: liveDerived.gateway,
        mode: drivenTask ? 'task_driven' : liveDerived.mode,
      };
    }

    if (drivenTask && taskStageIndex !== null) {
      const stageId =
        WORKFLOW_STAGE_ORDER[taskStageIndex] ?? 'intake_translate';
      const stageMeta =
        WORKFLOW_STAGES.find((item) => item.id === stageId) ??
        WORKFLOW_STAGES[0];
      const lookup = getStageMetadata(stageId);
      return {
        requirementId: drivenTask.id,
        requirementTitle: drivenTask.title,
        stage: stageId,
        stageIndex: taskStageIndex,
        lifecyclePhase: lookup.lifecyclePhase,
        stageLabel: stageMeta.label,
        activeDepartment: lookup.department,
        activeRoles: stageMeta.activeRoles,
        activeOwners: resolveWorkflowOwners(stageMeta.activeRoles),
        activeTaskSummary: `${drivenTask.id} · ${drivenTask.title}`,
        broadcast: `新需求「${drivenTask.title}」· ${stageMeta.defaultBroadcast}`,
        updatedAt: '刚刚',
        lastSyncedAt: new Date().toISOString(),
        prNumber: drivenTask.pipeline?.prNumber ?? liveDerived.prNumber,
        runId: null,
        ciStatus: 'running',
        recentCommit: liveDerived.recentCommit,
        roles: liveDerived.roles,
        lastHandoff: liveDerived.lastHandoff,
        gateway: liveDerived.gateway,
        mode: 'task_driven',
      };
    }

    return liveDerived;
  }, [isReplaying, replayIndex, manualStage, drivenTask, taskStageIndex, liveDerived]);

  // Trigger a brief Clara heartbeat/sync pulse whenever real workflow state updates or transitions stages
  const syncSignature = `${workflow.stage}|${workflow.mode}|${workflow.requirementId}|${workflow.updatedAt}|${workflow.prNumber ?? ''}|${workflow.runId ?? ''}`;

  useEffect(() => {
    if (lastSyncSignatureRef.current === syncSignature) {
      return;
    }
    lastSyncSignatureRef.current = syncSignature;
    setClaraSyncPulse(true);
    setClaraSyncSeq((prev) => prev + 1);

    const timer = window.setTimeout(() => {
      setClaraSyncPulse(false);
    }, CLARA_SYNC_PULSE_MS);

    return () => window.clearTimeout(timer);
  }, [syncSignature]);

  const toggleReplay = useCallback(() => {
    setManualStage(null);
    setIsReplaying((prev) => {
      if (!prev) {
        setReplayIndex(0);
      }
      return !prev;
    });
  }, []);

  const selectStageOverride = useCallback((stage: WorkflowStageId) => {
    setIsReplaying(false);
    setManualStage((prev) => (prev === stage ? null : stage));
  }, []);

  const clearManualOverride = useCallback(() => {
    setManualStage(null);
    setIsReplaying(false);
  }, []);

  return {
    workflow,
    isReplaying,
    toggleReplay,
    selectStageOverride,
    clearManualOverride,
    hasManualOverride: manualStage !== null,
    claraSyncPulse,
    claraSyncSeq,
    refreshWorkflow,
  };
}
