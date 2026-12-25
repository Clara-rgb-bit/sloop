import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WORKFLOW_STAGES } from '../data/officeCharacters';
import { selectFeaturedWorkflowRuns } from '../services/github';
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
import { RELEASE_WRAPUP_DURATION_MS } from '../three/lifecycleChoreography';
import { resolveLifecyclePhase } from '../three/lifecyclePhases';
import {
  resolveOfficeBreakMode,
  type OfficeActivityMode,
  type OfficeModeOverride,
} from '../three/socialBreakMode';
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
  isIssueAlert?: boolean;
  stepIntervalMs?: number;
  enablePassiveFallback?: boolean;
  pollIntervalMs?: number;
  deferInitialLoad?: boolean;
}

export interface UseWorkflowEngineResult {
  workflow: ResolvedWorkflowState;
  isReplaying: boolean;
  toggleReplay: () => void;
  selectStageOverride: (stage: WorkflowStageId) => void;
  clearManualOverride: () => void;
  hasManualOverride: boolean;
  officeModeOverride: OfficeModeOverride;
  officeActivityMode: OfficeActivityMode;
  setOfficeModeOverride: (override: OfficeModeOverride) => void;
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
  isIssueAlert: isIssueAlertOverride,
  stepIntervalMs = DEFAULT_STEP_INTERVAL_MS,
  enablePassiveFallback,
  pollIntervalMs = WORKFLOW_POLL_INTERVAL_MS,
  deferInitialLoad = false,
}: UseWorkflowEngineOptions): UseWorkflowEngineResult {
  const [fallbackState, setFallbackState] = useState<WorkflowStateSnapshot>(
    DEFAULT_WORKFLOW_STATE,
  );
  const [isReplaying, setIsReplaying] = useState(false);
  const [replayIndex, setReplayIndex] = useState(0);
  const [taskStageIndex, setTaskStageIndex] = useState<number | null>(null);
  const [manualStage, setManualStage] = useState<WorkflowStageId | null>(null);
  const [officeModeOverride, setOfficeModeOverride] =
    useState<OfficeModeOverride>('auto');
  const [releaseWrapupComplete, setReleaseWrapupComplete] = useState(false);
  const [releaseBeatNonce, setReleaseBeatNonce] = useState(0);
  const [claraSyncPulse, setClaraSyncPulse] = useState(false);
  const [claraSyncSeq, setClaraSyncSeq] = useState(0);

  const mountedRef = useRef(true);
  const activeControllerRef = useRef<AbortController | null>(null);
  const hasInitialLoadFiredRef = useRef(false);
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
        setFallbackState((prev) => {
          if (prev.source === 'live_github' && snapshot.source !== 'live_github') {
            return prev;
          }
          return getWorkflowSnapshotSignature(prev) ===
            getWorkflowSnapshotSignature(snapshot)
            ? prev
            : snapshot;
        });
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

  // Track mount lifecycle and abort in-flight requests on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      hasInitialLoadFiredRef.current = false;
      activeControllerRef.current?.abort();
    };
  }, []);

  // Initial load of Clara's /api/workflow signal (or workflow-state.json), sequenced after cold /api/github when deferred
  useEffect(() => {
    if (deferInitialLoad || hasInitialLoadFiredRef.current) {
      return;
    }
    hasInitialLoadFiredRef.current = true;
    void loadWorkflowSnapshot();
  }, [deferInitialLoad, loadWorkflowSnapshot]);

  // Passive focus/visibility/3m fallback sync
  useEffect(() => {
    const shouldEnablePassiveSync =
      enablePassiveFallback ?? shouldTryEdgeWorkflowApi();
    if (!shouldEnablePassiveSync) {
      return;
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
    setOfficeModeOverride('auto');
    setReleaseWrapupComplete(false);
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

  const baseWorkflow = useMemo<ResolvedWorkflowState>(() => {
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

  const featuredRuns = useMemo(
    () => selectFeaturedWorkflowRuns(workflowRuns),
    [workflowRuns],
  );

  const isIssueAlert = useMemo(() => {
    if (typeof isIssueAlertOverride === 'boolean') {
      return isIssueAlertOverride;
    }
    if (githubSource === 'live' && featuredRuns.length > 0) {
      return featuredRuns.some((r) => r.conclusion === 'failure');
    }
    return baseWorkflow.ciStatus === 'failing';
  }, [isIssueAlertOverride, githubSource, featuredRuns, baseWorkflow.ciStatus]);

  // Play a smooth "上线 (Release / Live)" wrap-up celebration beat on deploy_release
  // before smoothly transitioning into "待机 (Idle / Social Break Mode)".
  useEffect(() => {
    if (baseWorkflow.stage !== 'deploy_release' || isIssueAlert) {
      setReleaseWrapupComplete(false);
      return;
    }
    if (officeModeOverride === 'break') {
      setReleaseWrapupComplete(true);
      return;
    }
    setReleaseWrapupComplete(false);
    const timer = window.setTimeout(() => {
      setReleaseWrapupComplete(true);
    }, RELEASE_WRAPUP_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [baseWorkflow.stage, isIssueAlert, officeModeOverride, releaseBeatNonce]);

  const officeActivityMode = useMemo<OfficeActivityMode>(
    () =>
      resolveOfficeBreakMode({
        override: officeModeOverride,
        stage: baseWorkflow.stage,
        workflowMode: baseWorkflow.mode,
        isReplaying,
        isIssueAlert,
        releaseWrapupComplete,
      }),
    [
      officeModeOverride,
      baseWorkflow.stage,
      baseWorkflow.mode,
      isReplaying,
      isIssueAlert,
      releaseWrapupComplete,
    ],
  );

  const workflow = useMemo<ResolvedWorkflowState>(() => {
    const lifecyclePhase = resolveLifecyclePhase(
      baseWorkflow.stage,
      officeActivityMode,
    );
    if (baseWorkflow.lifecyclePhase === lifecyclePhase) {
      return baseWorkflow;
    }
    return {
      ...baseWorkflow,
      lifecyclePhase,
    };
  }, [baseWorkflow, officeActivityMode]);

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
    setOfficeModeOverride('auto');
    setReleaseWrapupComplete(false);
    setIsReplaying((prev) => {
      if (!prev) {
        setReplayIndex(0);
      }
      return !prev;
    });
  }, []);

  const selectStageOverride = useCallback((stage: WorkflowStageId) => {
    setIsReplaying(false);
    setOfficeModeOverride('auto');
    if (stage === 'deploy_release') {
      setReleaseWrapupComplete(false);
      setReleaseBeatNonce((prev) => prev + 1);
    }
    setManualStage((prev) => (prev === stage ? null : stage));
  }, []);

  const clearManualOverride = useCallback(() => {
    setManualStage(null);
    setOfficeModeOverride('auto');
    setIsReplaying(false);
  }, []);

  const handleSetOfficeModeOverride = useCallback(
    (override: OfficeModeOverride) => {
      if (override === 'break') {
        setManualStage(null);
      }
      setOfficeModeOverride(override);
    },
    [],
  );

  return {
    workflow,
    isReplaying,
    toggleReplay,
    selectStageOverride,
    clearManualOverride,
    hasManualOverride: manualStage !== null || officeModeOverride !== 'auto',
    officeModeOverride,
    officeActivityMode,
    setOfficeModeOverride: handleSetOfficeModeOverride,
    claraSyncPulse,
    claraSyncSeq,
    refreshWorkflow,
  };
}
