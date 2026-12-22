import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WORKFLOW_STAGES } from '../data/officeCharacters';
import {
  DEFAULT_WORKFLOW_STATE,
  deriveLiveWorkflowState,
  fetchWorkflowState,
  getStageIndex,
  WORKFLOW_STAGE_ORDER,
} from '../services/workflowState';
import type {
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
  drivenTask: KanbanTask | null;
  stepIntervalMs?: number;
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
}

const DEFAULT_STEP_INTERVAL_MS = 2600;
const CLARA_SYNC_PULSE_MS = 1800;

export function useWorkflowEngine({
  githubSource,
  githubPulls,
  workflowRuns,
  drivenTask,
  stepIntervalMs = DEFAULT_STEP_INTERVAL_MS,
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
  const lastDrivenTaskIdRef = useRef<string | null>(null);
  const lastSyncSignatureRef = useRef<string | null>(null);

  // Fetch public/workflow-state.json or /api/workflow on mount
  useEffect(() => {
    mountedRef.current = true;
    const controller = new AbortController();

    fetchWorkflowState(controller.signal)
      .then((snapshot) => {
        if (mountedRef.current && !controller.signal.aborted) {
          setFallbackState(snapshot);
        }
      })
      .catch(() => {
        // Already falls back cleanly to DEFAULT_WORKFLOW_STATE
      });

    return () => {
      mountedRef.current = false;
      controller.abort();
    };
  }, []);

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
        fallbackState,
      }),
    [githubSource, githubPulls, workflowRuns, fallbackState],
  );

  const workflow = useMemo<ResolvedWorkflowState>(() => {
    if (isReplaying) {
      const stageId = WORKFLOW_STAGE_ORDER[replayIndex] ?? 'intake_translate';
      const stageMeta =
        WORKFLOW_STAGES.find((item) => item.id === stageId) ??
        WORKFLOW_STAGES[0];
      return {
        requirementId: drivenTask?.id ?? liveDerived.requirementId,
        requirementTitle: drivenTask?.title ?? liveDerived.requirementTitle,
        stage: stageId,
        stageIndex: replayIndex,
        activeRoles: stageMeta.activeRoles,
        broadcast: `流程回放 · ${stageMeta.label}：${stageMeta.defaultBroadcast}`,
        updatedAt: liveDerived.updatedAt,
        prNumber: drivenTask?.pipeline?.prNumber ?? liveDerived.prNumber,
        runId: liveDerived.runId,
        mode: 'replay',
      };
    }

    if (manualStage !== null) {
      const stageMeta =
        WORKFLOW_STAGES.find((item) => item.id === manualStage) ??
        WORKFLOW_STAGES[0];
      return {
        requirementId: drivenTask?.id ?? liveDerived.requirementId,
        requirementTitle: drivenTask?.title ?? liveDerived.requirementTitle,
        stage: manualStage,
        stageIndex: getStageIndex(manualStage),
        activeRoles: stageMeta.activeRoles,
        broadcast: stageMeta.defaultBroadcast,
        updatedAt: liveDerived.updatedAt,
        prNumber: drivenTask?.pipeline?.prNumber ?? liveDerived.prNumber,
        runId: liveDerived.runId,
        mode: drivenTask ? 'task_driven' : liveDerived.mode,
      };
    }

    if (drivenTask && taskStageIndex !== null) {
      const stageId =
        WORKFLOW_STAGE_ORDER[taskStageIndex] ?? 'intake_translate';
      const stageMeta =
        WORKFLOW_STAGES.find((item) => item.id === stageId) ??
        WORKFLOW_STAGES[0];
      return {
        requirementId: drivenTask.id,
        requirementTitle: drivenTask.title,
        stage: stageId,
        stageIndex: taskStageIndex,
        activeRoles: stageMeta.activeRoles,
        broadcast: `新需求「${drivenTask.title}」· ${stageMeta.defaultBroadcast}`,
        updatedAt: '刚刚',
        prNumber: drivenTask.pipeline?.prNumber ?? liveDerived.prNumber,
        runId: null,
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
  };
}
