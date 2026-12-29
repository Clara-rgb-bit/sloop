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
import {
  getLifecyclePhaseById,
  RELEASE_WRAPUP_DURATION_MS,
  resolveLifecyclePhase,
  resolveOfficeBreakMode,
  type LifecyclePhaseId,
  type OfficeActivityMode,
  type OfficeModeOverride,
} from '../three/lifecyclePhases';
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
  selectLifecyclePhase: (phaseId: LifecyclePhaseId) => void;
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

type WorkflowControlMode =
  | { kind: 'live' }
  | { kind: 'replay'; replayIndex: number }
  | { kind: 'manual_stage'; stage: WorkflowStageId }
  | { kind: 'manual_idle' }
  | { kind: 'manual_work' };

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
  const queuedSig = Array.isArray(snapshot.queuedTasks)
    ? snapshot.queuedTasks
        .map((q) => `${q.id ?? ''}:${q.title}:${q.priority ?? ''}:${q.role ?? ''}:${q.status ?? ''}`)
        .join(',')
    : '';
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
    queuedSig,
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
  const [controlMode, setControlMode] = useState<WorkflowControlMode>({
    kind: 'live',
  });
  const [taskStageIndex, setTaskStageIndex] = useState<number | null>(null);
  const [releaseWrapupComplete, setReleaseWrapupComplete] = useState(false);
  const [claraSyncPulse, setClaraSyncPulse] = useState(false);
  const [claraSyncSeq, setClaraSyncSeq] = useState(0);

  const isReplaying = controlMode.kind === 'replay';
  const replayIndex = controlMode.kind === 'replay' ? controlMode.replayIndex : 0;
  const manualStage =
    controlMode.kind === 'manual_stage' ? controlMode.stage : null;
  const officeModeOverride: OfficeModeOverride =
    controlMode.kind === 'manual_idle'
      ? 'break'
      : controlMode.kind === 'manual_work'
        ? 'work'
        : 'auto';
  const hasManualOverride =
    controlMode.kind === 'manual_stage' ||
    controlMode.kind === 'manual_idle' ||
    controlMode.kind === 'manual_work';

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

    try {
      const snapshot = await fetchWorkflowState(controller.signal);
      if (mountedRef.current && !controller.signal.aborted) {
        lastPollAtRef.current = Date.now();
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
    if (deferInitialLoad) {
      return;
    }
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
  }, [deferInitialLoad, loadWorkflowSnapshot, enablePassiveFallback, pollIntervalMs]);

  // When a new task is submitted via "+ 新建研发任务", kick off the 7-stage progression
  useEffect(() => {
    if (!drivenTask || drivenTask.id === lastDrivenTaskIdRef.current) {
      return;
    }
    lastDrivenTaskIdRef.current = drivenTask.id;
    setControlMode({ kind: 'live' });
    setReleaseWrapupComplete(false);
    setTaskStageIndex(0);
  }, [drivenTask]);

  // Advance task-driven 7-stage pipeline automatically from stage 0 -> 6
  useEffect(() => {
    if (taskStageIndex === null || controlMode.kind !== 'live') {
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
  }, [taskStageIndex, controlMode.kind, stepIntervalMs]);

  // Subtle 5-phase Replay loop when user enables "流程回放"
  // Steps 0..6 cover the 7 work stages across phases 1-4; step 7 enters Phase 5 idle break mode.
  const replayCycleLength = WORKFLOW_STAGE_ORDER.length + 1;
  useEffect(() => {
    if (!isReplaying) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setControlMode((prev) =>
        prev.kind === 'replay'
          ? { kind: 'replay', replayIndex: (prev.replayIndex + 1) % replayCycleLength }
          : prev,
      );
    }, stepIntervalMs);
    return () => window.clearInterval(timer);
  }, [isReplaying, stepIntervalMs, replayCycleLength]);

  const isReplayIdleStep = isReplaying && replayIndex >= WORKFLOW_STAGE_ORDER.length;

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
      const reqId = drivenTask?.id ?? liveDerived.requirementId;
      const reqTitle = drivenTask?.title ?? liveDerived.requirementTitle;
      if (isReplayIdleStep) {
        return {
          requirementId: reqId,
          requirementTitle: reqTitle,
          stage: 'deploy_release',
          stageIndex: WORKFLOW_STAGE_ORDER.length - 1,
          lifecyclePhase: 'idle',
          stageLabel: '待机休整',
          activeDepartment: '全员茶歇待机',
          activeRoles: [],
          activeOwners: [],
          activeTaskSummary: `${reqId} · ${reqTitle}`,
          broadcast:
            '流程回放 · 待机休整：发布任务已收尾，全员进入茶歇与自由交流待机模式',
          updatedAt: liveDerived.updatedAt,
          lastSyncedAt: liveDerived.lastSyncedAt,
          prNumber: drivenTask?.pipeline?.prNumber ?? liveDerived.prNumber,
          runId: liveDerived.runId,
          ciStatus: liveDerived.ciStatus,
          recentCommit: liveDerived.recentCommit,
          roles: undefined,
          lastHandoff: undefined,
          gateway: liveDerived.gateway,
          queuedTasks: liveDerived.queuedTasks,
          mode: 'replay',
        };
      }
      const stageId = WORKFLOW_STAGE_ORDER[replayIndex] ?? 'intake_translate';
      const stageMeta =
        WORKFLOW_STAGES.find((item) => item.id === stageId) ??
        WORKFLOW_STAGES[0];
      const lookup = getStageMetadata(stageId);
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
        roles: undefined,
        lastHandoff: undefined,
        gateway: liveDerived.gateway,
        queuedTasks: liveDerived.queuedTasks,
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
        roles: undefined,
        lastHandoff: undefined,
        gateway: liveDerived.gateway,
        queuedTasks: liveDerived.queuedTasks,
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
        queuedTasks: liveDerived.queuedTasks,
        mode: 'task_driven',
      };
    }

    return liveDerived;
  }, [
    isReplaying,
    isReplayIdleStep,
    replayIndex,
    manualStage,
    drivenTask,
    taskStageIndex,
    liveDerived,
  ]);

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

  // When shared/workflowEngine already settled the run into 'idle' (>15m since last main deploy),
  // enter idle break mode immediately without flashing a 4.2s release wrap-up beat on load.
  // Manual previews never auto-transition to idle.
  const isSettledIdle =
    controlMode.kind === 'live' &&
    baseWorkflow.stage === 'deploy_release' &&
    baseWorkflow.lifecyclePhase === 'idle' &&
    !isIssueAlert;

  // Play a smooth "上线 (Release / Live)" wrap-up celebration beat on live deploy_release
  // before smoothly transitioning into "待机 (Idle / Social Break Mode)".
  // Restricted strictly to live mode so manual Phase 4 previews stay pinned indefinitely.
  useEffect(() => {
    if (
      controlMode.kind !== 'live' ||
      baseWorkflow.stage !== 'deploy_release' ||
      isIssueAlert
    ) {
      setReleaseWrapupComplete(false);
      return;
    }
    if (isSettledIdle) {
      setReleaseWrapupComplete(true);
      return;
    }
    setReleaseWrapupComplete(false);
    const timer = window.setTimeout(() => {
      setReleaseWrapupComplete(true);
    }, RELEASE_WRAPUP_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [
    controlMode.kind,
    baseWorkflow.stage,
    isIssueAlert,
    isSettledIdle,
  ]);

  const officeActivityMode = useMemo<OfficeActivityMode>(
    () =>
      resolveOfficeBreakMode({
        override: officeModeOverride,
        stage: baseWorkflow.stage,
        workflowMode:
          controlMode.kind === 'manual_stage' ? 'manual' : baseWorkflow.mode,
        isReplaying,
        isReplayIdle: isReplayIdleStep,
        isIssueAlert,
        releaseWrapupComplete: isSettledIdle || releaseWrapupComplete,
      }),
    [
      officeModeOverride,
      baseWorkflow.stage,
      baseWorkflow.mode,
      controlMode.kind,
      isReplaying,
      isReplayIdleStep,
      isIssueAlert,
      isSettledIdle,
      releaseWrapupComplete,
    ],
  );

  const workflow = useMemo<ResolvedWorkflowState>(() => {
    const lifecyclePhase = resolveLifecyclePhase(
      baseWorkflow.stage,
      officeActivityMode,
    );
    if (officeActivityMode === 'break') {
      const breakBroadcast = isReplaying
        ? '流程回放 · 待机休整：发布任务已收尾，全员进入茶歇与自由交流待机模式'
        : officeModeOverride === 'break'
          ? '待机休整 · 预览模式：全员处于茶歇与自由交流待机状态，等待下一轮任务派发'
          : '待机休整 · 全员茶歇：最近发布已稳定上线，全员茶歇交流并待命接收下一轮需求';
      if (
        baseWorkflow.lifecyclePhase === lifecyclePhase &&
        baseWorkflow.broadcast === breakBroadcast
      ) {
        return baseWorkflow;
      }
      return {
        ...baseWorkflow,
        lifecyclePhase,
        broadcast: breakBroadcast,
      };
    }
    if (baseWorkflow.lifecyclePhase === lifecyclePhase) {
      return baseWorkflow;
    }
    return {
      ...baseWorkflow,
      lifecyclePhase,
    };
  }, [baseWorkflow, officeActivityMode, isReplaying, officeModeOverride]);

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
    setReleaseWrapupComplete(false);
    setControlMode((prev) =>
      prev.kind === 'replay'
        ? { kind: 'live' }
        : { kind: 'replay', replayIndex: 0 },
    );
  }, []);

  const selectStageOverride = useCallback((stage: WorkflowStageId) => {
    setReleaseWrapupComplete(false);
    setControlMode({ kind: 'manual_stage', stage });
  }, []);

  const clearManualOverride = useCallback(() => {
    setControlMode({ kind: 'live' });
  }, []);

  const handleSetOfficeModeOverride = useCallback(
    (override: OfficeModeOverride) => {
      if (override === 'break') {
        setReleaseWrapupComplete(false);
        setControlMode({ kind: 'manual_idle' });
        return;
      }
      if (override === 'work') {
        setReleaseWrapupComplete(false);
        setControlMode({ kind: 'manual_work' });
        return;
      }
      // 'auto': exit break/work override back to live while preserving manual_stage if active
      setControlMode((prev) =>
        prev.kind === 'manual_idle' || prev.kind === 'manual_work'
          ? { kind: 'live' }
          : prev,
      );
    },
    [],
  );

  const currentLifecyclePhase = workflow.lifecyclePhase;
  const selectLifecyclePhase = useCallback(
    (phaseId: LifecyclePhaseId) => {
      if (phaseId === 'idle') {
        setReleaseWrapupComplete(false);
        setControlMode({ kind: 'manual_idle' });
        return;
      }
      const targetDef = getLifecyclePhaseById(phaseId);
      if (!targetDef.targetStage) {
        return;
      }
      setControlMode((prev) => {
        if (
          (prev.kind === 'live' || prev.kind === 'manual_stage') &&
          currentLifecyclePhase === phaseId
        ) {
          return prev;
        }
        return { kind: 'manual_stage', stage: targetDef.targetStage! };
      });
    },
    [currentLifecyclePhase],
  );

  return useMemo(
    () => ({
      workflow,
      isReplaying,
      toggleReplay,
      selectLifecyclePhase,
      selectStageOverride,
      clearManualOverride,
      hasManualOverride,
      officeModeOverride,
      officeActivityMode,
      setOfficeModeOverride: handleSetOfficeModeOverride,
      claraSyncPulse,
      claraSyncSeq,
      refreshWorkflow,
    }),
    [
      workflow,
      isReplaying,
      toggleReplay,
      selectLifecyclePhase,
      selectStageOverride,
      clearManualOverride,
      hasManualOverride,
      officeModeOverride,
      officeActivityMode,
      handleSetOfficeModeOverride,
      claraSyncPulse,
      claraSyncSeq,
      refreshWorkflow,
    ],
  );
}
