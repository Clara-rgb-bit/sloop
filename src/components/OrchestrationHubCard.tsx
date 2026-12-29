import { memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Zap,
} from 'lucide-react';
import { getRoleEmployeeCode } from '../../shared/loopRoster';
import {
  PERMANENT_OFFICE_CHARACTERS,
  TEMPORARY_COLLABORATORS,
  WORKFLOW_STAGES,
} from '../data/officeCharacters';
import { AUTONOMY_META, ROLE_GROUPS } from '../data/seedData';
import type { UseWorkflowEngineResult } from '../hooks/useWorkflowEngine';
import { SHOW_GITHUB_UI, sanitizeDemoCopy } from '../config/features';
import {
  formatRelativeTime,
  selectFeaturedWorkflowRuns,
} from '../services/github';
import type {
  GitHubDataSource,
  GitHubPullRequest,
  GitHubWorkflowRun,
} from '../types/github';
import type { KanbanTask, LoopAgent } from '../types/stitch';
import { getLifecyclePhaseById } from '../three/lifecyclePhases';
import { isWebGLAvailable } from '../three/webglSupport';
import {
  deriveLiveLoopTelemetry,
  type DerivedLoopTelemetry,
} from '../utils/liveLoopMetrics';
import type { OverviewMetricsData } from '../utils/metrics';
import { BentoCard } from './BentoCard';
import { CharacterAvatarBadge } from './CharacterAvatarBadge';
import { ErrorBoundary } from './ErrorBoundary';
import { Office3DSkeleton } from './Office3DSkeleton';
import {
  createLazyVirtualOfficeStage,
  getSyncVirtualOfficeStage,
  LazyVirtualOfficeStage,
  triggerManualCacheBustReload,
} from './VirtualOfficeStageLoader';
import type { MobileHeroTelemetryMeta } from './VirtualOfficeStage';

interface OrchestrationHubCardProps {
  loops: LoopAgent[];
  tasks: KanbanTask[];
  activePrTask: KanbanTask | null;
  workflowEngine: UseWorkflowEngineResult;
  metrics: OverviewMetricsData;
  githubPulls?: GitHubPullRequest[];
  workflowRuns?: GitHubWorkflowRun[];
  githubSource?: GitHubDataSource;
  githubLoading?: boolean;
  lastSyncedAt?: number | null;
  mobileHeroMeta?: MobileHeroTelemetryMeta;
  isMobileViewport?: boolean;
  selectedLoopId: string | 'ALL';
  taskCountByLoop: Map<string, number>;
  closureRate: string;
  highlighted?: boolean;
  singleKeyShortcutsEnabled?: boolean;
  onToggleSingleKeyShortcuts?: () => void;
  onSelectLoop: (loopId: string) => void;
  onClearLoopFilter: () => void;
  onOpenTaskDetail?: (task: KanbanTask) => void;
  onJumpToPrStream?: () => void;
  onCreateLocalDraft?: (task: KanbanTask) => void;
  onRemoveLocalDraft?: (taskId: string) => void;
  onTaskDispatched?: () => void;
}

export const OrchestrationHubCard = memo(function OrchestrationHubCard({
  loops,
  tasks,
  activePrTask,
  workflowEngine,
  metrics,
  githubPulls = [],
  workflowRuns = [],
  githubSource = 'demo',
  githubLoading = false,
  lastSyncedAt = null,
  mobileHeroMeta,
  isMobileViewport = false,
  selectedLoopId,
  taskCountByLoop,
  closureRate,
  highlighted = false,
  singleKeyShortcutsEnabled = true,
  onToggleSingleKeyShortcuts,
  onSelectLoop,
  onClearLoopFilter,
  onOpenTaskDetail,
  onJumpToPrStream,
  onCreateLocalDraft,
  onRemoveLocalDraft,
  onTaskDispatched,
}: OrchestrationHubCardProps) {
  const [selectedCollaboratorId, setSelectedCollaboratorId] = useState<
    string | null
  >(null);
  const [stageRetryCount, setStageRetryCount] = useState(0);
  const [mobileTelemetryDrawerOpen, setMobileTelemetryDrawerOpen] = useState(false);
  const mobileTelemetryToggleRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isMobileViewport && mobileTelemetryDrawerOpen) {
      setMobileTelemetryDrawerOpen(false);
    }
  }, [isMobileViewport, mobileTelemetryDrawerOpen]);

  const handleCloseMobileTelemetryDrawer = useCallback(() => {
    setMobileTelemetryDrawerOpen(false);
    mobileTelemetryToggleRef.current?.focus();
  }, []);

  const StageLazyComponent = useMemo(
    () =>
      stageRetryCount === 0
        ? LazyVirtualOfficeStage
        : createLazyVirtualOfficeStage(),
    [stageRetryCount],
  );

  const {
    workflow,
    isReplaying,
    toggleReplay,
    selectLifecyclePhase,
    selectStageOverride,
    clearManualOverride,
    hasManualOverride,
    officeModeOverride,
    officeActivityMode,
    setOfficeModeOverride,
    claraSyncPulse,
  } = workflowEngine;

  const activeStageMeta =
    WORKFLOW_STAGES.find((stage) => stage.id === workflow.stage) ??
    WORKFLOW_STAGES[0];

  const activeLifecyclePhase = getLifecyclePhaseById(workflow.lifecyclePhase);

  const activeTempCount = activeStageMeta.activeTempIds.length;

  const centerLoop =
    loops.find((loop) => loop.id === 'nOMWV1Hacco') ?? loops[0];

  const inspectedLoop =
    selectedLoopId !== 'ALL'
      ? loops.find((loop) => loop.id === selectedLoopId) ?? centerLoop
      : centerLoop;

  const inspectedCollaborator = useMemo(
    () =>
      selectedCollaboratorId
        ? TEMPORARY_COLLABORATORS.find(
            (c) => c.id === selectedCollaboratorId,
          ) ?? null
        : null,
    [selectedCollaboratorId],
  );

  const isInspectedCollaboratorActive = Boolean(
    inspectedCollaborator &&
      activeStageMeta.activeTempIds.includes(inspectedCollaborator.id),
  );

  // Keep selectedCollaboratorId and selectedLoopId strictly mutually exclusive when
  // selectedLoopId changes externally (e.g. clicking a role chip in ActiveSprintCard).
  const prevSelectedLoopIdRef = useRef(selectedLoopId);
  useEffect(() => {
    if (
      prevSelectedLoopIdRef.current !== selectedLoopId &&
      selectedLoopId !== 'ALL'
    ) {
      setSelectedCollaboratorId(null);
    }
    prevSelectedLoopIdRef.current = selectedLoopId;
  }, [selectedLoopId]);

  const activeCount = loops.filter((l) => l.active).length;

  const loopTelemetryById = useMemo(() => {
    const map = new Map<string, DerivedLoopTelemetry>();
    for (const loop of loops) {
      map.set(
        loop.id,
        deriveLiveLoopTelemetry({
          loop,
          githubSource,
          pulls: githubPulls,
          workflowRuns,
          tasks,
          workflow,
        }),
      );
    }
    return map;
  }, [loops, githubSource, githubPulls, workflowRuns, tasks, workflow]);

  const inspectedTelemetry = inspectedLoop
    ? loopTelemetryById.get(inspectedLoop.id) ?? null
    : null;
  const roleLabel = inspectedLoop
    ? ROLE_GROUPS.find((g) => g.id === inspectedLoop.roleGroup)?.label ??
      inspectedLoop.roleGroup
    : '';

  const inspectedCharacter = inspectedLoop
    ? PERMANENT_OFFICE_CHARACTERS[inspectedLoop.id]
    : undefined;

  const inspectedEmployeeCode = inspectedLoop
    ? inspectedLoop.employeeCode ?? getRoleEmployeeCode(inspectedLoop.id) ?? '001'
    : '';

  const inspectedCollaboratorCode = inspectedCollaborator
    ? getRoleEmployeeCode(inspectedCollaborator.id) ?? ''
    : '';

  const centerCharacter = centerLoop
    ? PERMANENT_OFFICE_CHARACTERS[centerLoop.id]
    : undefined;

  const centerEmployeeCode = centerLoop
    ? centerLoop.employeeCode ?? getRoleEmployeeCode(centerLoop.id) ?? '001'
    : '001';

  const subRosterLoops = useMemo(
    () => (centerLoop ? loops.filter((loop) => loop.id !== centerLoop.id) : loops),
    [loops, centerLoop],
  );

  const primaryTaskForInspectedLoop = useMemo(() => {
    if (!inspectedLoop) return null;
    return tasks.find((task) => task.loopId === inspectedLoop.id) ?? null;
  }, [tasks, inspectedLoop]);

  const featuredRuns = useMemo(
    () => selectFeaturedWorkflowRuns(workflowRuns),
    [workflowRuns],
  );

  // Resolve PR handoff number & CI status from real GitHub live sync when available
  const handoffTelemetry = useMemo(() => {
    const livePr =
      githubSource === 'live' && githubPulls.length > 0
        ? githubPulls.find((pr) => pr.state === 'OPEN') ?? githubPulls[0]
        : null;

    const workflowPrNumber =
      githubSource === 'live' && workflow.source === 'default_fallback'
        ? null
        : workflow.prNumber;

    const prNumber: number | null =
      livePr?.number ??
      workflowPrNumber ??
      activePrTask?.pipeline?.prNumber ??
      null;

    if (githubSource === 'live' && featuredRuns.length > 0) {
      const hasFailed = featuredRuns.some((r) => r.conclusion === 'failure');
      const hasRunning = featuredRuns.some(
        (r) => r.conclusion === 'in_progress' || r.conclusion === 'queued',
      );
      if (hasFailed) {
        return {
          prNumber,
          ciLabel: '验证失败',
          ciTone: 'red' as const,
          actionsSummary: SHOW_GITHUB_UI
            ? 'GitHub Actions · 失败'
            : '云端构建 · 失败',
        };
      }
      if (hasRunning) {
        return {
          prNumber,
          ciLabel: '验证中',
          ciTone: 'cyan' as const,
          actionsSummary: SHOW_GITHUB_UI
            ? 'GitHub Actions · 进行中'
            : '云端构建 · 进行中',
        };
      }
      return {
        prNumber,
        ciLabel: '验证通过',
        ciTone: 'emerald' as const,
        actionsSummary: SHOW_GITHUB_UI
          ? 'GitHub Actions · 已通过'
          : '云端构建 · 已通过',
      };
    }

    const checks = activePrTask?.pipeline?.checks ?? [];
    const hasFailed = checks.some((c) => c.status === 'failed');
    const hasRunning = checks.some((c) => c.status === 'running');
    if (hasFailed) {
      return {
        prNumber,
        ciLabel: '验证失败',
        ciTone: 'red' as const,
        actionsSummary: SHOW_GITHUB_UI ? 'Actions · 告警' : '自动流水线 · 告警',
      };
    }
    if (hasRunning) {
      return {
        prNumber,
        ciLabel: '验证中',
        ciTone: 'cyan' as const,
        actionsSummary: SHOW_GITHUB_UI ? 'Actions · 运行中' : '自动流水线 · 运行中',
      };
    }
    return {
      prNumber,
      ciLabel: '验证通过',
      ciTone: 'emerald' as const,
      actionsSummary: SHOW_GITHUB_UI ? 'Actions · 全绿通过' : '自动流水线 · 全绿通过',
    };
  }, [
    githubSource,
    githubPulls,
    featuredRuns,
    workflow.prNumber,
    workflow.source,
    activePrTask,
  ]);

  const handleSelectPermanentLoop = useCallback(
    (loopId: string) => {
      const hadCollaborator = selectedCollaboratorId !== null;
      setSelectedCollaboratorId(null);
      if (hadCollaborator && selectedLoopId === loopId) {
        // Switching from a collaborator back to the already-active loop keeps it focused
        return;
      }
      onSelectLoop(loopId);
    },
    [onSelectLoop, selectedCollaboratorId, selectedLoopId],
  );

  const handleSelectCollaborator = useCallback(
    (collaboratorId: string) => {
      const nextId =
        selectedCollaboratorId === collaboratorId ? null : collaboratorId;
      setSelectedCollaboratorId(nextId);
      if (nextId !== null && selectedLoopId !== 'ALL') {
        onClearLoopFilter();
      }
    },
    [onClearLoopFilter, selectedCollaboratorId, selectedLoopId],
  );

  const collaboratorTask =
    inspectedCollaborator && isInspectedCollaboratorActive
      ? tasks.find((t) => t.id === inspectedCollaborator.taskId) ??
        tasks.find(
          (t) =>
            t.loopId === inspectedCollaborator.dispatchedByLoopId &&
            t.stage !== 'done',
        ) ??
        tasks.find(
          (t) => t.loopId === inspectedCollaborator.dispatchedByLoopId,
        ) ??
        activePrTask ??
        null
      : null;

  const activeInspectedTask = inspectedCollaborator
    ? collaboratorTask
    : primaryTaskForInspectedLoop;

  const handleClearSelection = useCallback(() => {
    setSelectedCollaboratorId(null);
    if (selectedLoopId !== 'ALL') {
      onClearLoopFilter();
    }
  }, [onClearLoopFilter, selectedLoopId]);

  const handleOpenInspectedTask = useMemo(
    () =>
      activeInspectedTask && onOpenTaskDetail
        ? () => onOpenTaskDetail(activeInspectedTask)
        : undefined,
    [activeInspectedTask, onOpenTaskDetail],
  );

  const SyncVirtualOfficeStage = getSyncVirtualOfficeStage();
  const virtualOfficeStageProps = {
    loops,
    tasks,
    selectedLoopId,
    selectedCollaboratorId,
    workflow,
    metrics,
    githubSource,
    loopTelemetryById,
    isReplaying,
    hasManualOverride,
    officeModeOverride,
    officeActivityMode,
    onSetOfficeModeOverride: setOfficeModeOverride,
    claraSyncPulse,
    taskCountByLoop,
    activePrNumber: handoffTelemetry.prNumber,
    activePrCiLabel: handoffTelemetry.ciLabel,
    activePrCiTone: handoffTelemetry.ciTone,
    githubActionsSummary: handoffTelemetry.actionsSummary,
    onToggleReplay: toggleReplay,
    onSelectLifecyclePhase: selectLifecyclePhase,
    onSelectStage: selectStageOverride,
    onClearStageOverride: clearManualOverride,
    singleKeyShortcutsEnabled,
    onToggleSingleKeyShortcuts,
    onSelectLoop: handleSelectPermanentLoop,
    onSelectCollaborator: handleSelectCollaborator,
    onClearSelection: handleClearSelection,
    onOpenInspectedTask: handleOpenInspectedTask,
    inspectedTaskId: activeInspectedTask?.id ?? null,
    onInspectPrHandoff: onJumpToPrStream,
    onCreateLocalDraft,
    onRemoveLocalDraft,
    onTaskDispatched,
    isMobileViewport,
    mobileTelemetryDrawerOpen,
    onCloseMobileTelemetryDrawer: handleCloseMobileTelemetryDrawer,
    mobileHeroMeta: isMobileViewport ? mobileHeroMeta : undefined,
  };

  return (
    <BentoCard
      id="orchestration-hub"
      className="bento-cell-hub"
      highlighted={highlighted}
      ariaLabelledBy="hub-card-heading"
    >
      <div className="bento-header office-hub-header">
        <div className="office-title-cluster">
          <div className="bento-eyebrow office-eyebrow-inline">
            <span className="eyebrow-dot cyan" aria-hidden="true" />
            <span>{isWebGLAvailable() ? '3D 实时办公场景' : '2.5D 实时办公场景'}</span>
          </div>
          <h2 id="hub-card-heading" className="bento-title">
            {isWebGLAvailable() ? '实时 3D 虚拟办公室' : '实时 2.5D 虚拟办公室'}
          </h2>
          <span className="office-member-pill mono-value">
            {isWebGLAvailable() ? 'Three.js 8 区空间' : '一体式黑曜石空间'} · {activeCount} 位常驻成员
            {activeTempCount > 0 ? ` (+${activeTempCount} 临时支援)` : ''}
          </span>
        </div>

        <div className="bento-header-actions">
          {selectedLoopId !== 'ALL' && (
            <button
              type="button"
              className="ghost-pill-btn"
              onClick={onClearLoopFilter}
            >
              <RotateCcw size={12} aria-hidden="true" />
              <span>显示全部 {loops.length} 位角色</span>
            </button>
          )}
          <span
            className="office-latency-pill mono-value"
            data-testid="hub-sync-freshness"
          >
            {githubSource === 'live' && lastSyncedAt
              ? `Clara 同步 · ${formatRelativeTime(new Date(lastSyncedAt).toISOString())}`
              : '离线回退'}
          </span>
          <span
            className={`mobile-sync-dot ${
              githubLoading
                ? 'is-loading'
                : githubSource === 'live'
                  ? 'is-live'
                  : 'is-demo'
            }`}
            data-testid="mobile-sync-dot"
            role="status"
            aria-label={
              githubLoading
                ? SHOW_GITHUB_UI
                  ? 'GitHub 同步中'
                  : '实时同步中'
                : githubSource === 'live'
                  ? SHOW_GITHUB_UI
                    ? 'GitHub 实时同步在线'
                    : '实时同步在线'
                  : '本地演示模式'
            }
            title={
              githubLoading
                ? SHOW_GITHUB_UI
                  ? 'GitHub 同步中...'
                  : '实时同步中...'
                : githubSource === 'live'
                  ? SHOW_GITHUB_UI
                    ? 'GitHub 实时同步'
                    : '实时同步'
                  : '本地演示模式'
            }
          />
          <span className="cyan-status-pill" data-testid="hub-active-badge">
            阶段 {activeLifecyclePhase.stepNumber}/5 · {activeLifecyclePhase.label}
            {activeLifecyclePhase.id !== 'idle' && (
              <span className="hub-active-substep">
                {' '}
                · {activeStageMeta.shortLabel}
              </span>
            )}
          </span>
          <button
            ref={mobileTelemetryToggleRef}
            type="button"
            data-testid="mobile-telemetry-toggle"
            className={`mobile-telemetry-toggle-btn${mobileTelemetryDrawerOpen ? ' is-open' : ''}`}
            aria-expanded={mobileTelemetryDrawerOpen}
            aria-controls="office-mobile-telemetry-drawer"
            onClick={() => setMobileTelemetryDrawerOpen((prev) => !prev)}
          >
            <span>状态与控制</span>
            <ChevronDown
              size={12}
              className="mobile-telemetry-toggle-chevron"
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      {/* Unified Live Workflow-Driven 2.5D Virtual Office Stage */}
      <ErrorBoundary
        key={`stage-boundary-${stageRetryCount}`}
        fallbackRender={({ error, retry }) => (
          <div
            className="office-diorama-static-fallback"
            role="alert"
            aria-live="polite"
            data-testid="virtual-office-stage-load-fallback"
          >
            <div className="error-boundary-badge">
              <AlertTriangle size={14} aria-hidden="true" />
              <span>3D 舞台模块加载异常</span>
            </div>
            <p className="office-diorama-static-title">
              3D 虚拟办公室舞台暂未就绪（已自动重试）
            </p>
            <p className="office-diorama-static-desc">
              可能是网络波动或新版本发布导致静态资源哈希更新。其它看板卡片仍可正常操作，你可点击重试或刷新页面恢复。
            </p>
            {error?.message && (
              <p className="error-boundary-detail mono-value" title={error.message}>
                {error.message}
              </p>
            )}
            <div className="error-boundary-actions">
              <button
                type="button"
                className="error-boundary-btn error-boundary-btn-primary"
                data-testid="virtual-office-stage-retry-btn"
                onClick={() => {
                  setStageRetryCount((c) => c + 1);
                  retry();
                }}
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span>重试加载</span>
              </button>
              <button
                type="button"
                className="error-boundary-btn error-boundary-btn-secondary"
                data-testid="virtual-office-stage-reload-btn"
                onClick={() => triggerManualCacheBustReload()}
              >
                <RefreshCw size={13} aria-hidden="true" />
                <span>刷新页面恢复</span>
              </button>
            </div>
          </div>
        )}
      >
        {SyncVirtualOfficeStage ? (
          <SyncVirtualOfficeStage {...virtualOfficeStageProps} />
        ) : (
          <Suspense fallback={<Office3DSkeleton />}>
            <StageLazyComponent {...virtualOfficeStageProps} />
          </Suspense>
        )}
      </ErrorBoundary>

      {/* Selected / Inspected Character or Loop Inspector Strip */}
      {inspectedCollaborator ? (
        <div
          className="loop-inspector-strip is-collaborator"
          data-testid="loop-inspector"
          aria-live="polite"
        >
          <div className="loop-inspector-top">
            <div className="loop-inspector-identity">
              <CharacterAvatarBadge
                roleKey={inspectedCollaborator.roleKey}
                accent={inspectedCollaborator.accent}
                label={`${inspectedCollaborator.name} 角色徽章`}
                className="inspector-avatar-thumb"
              />
              <Zap size={14} className="text-amber" aria-hidden="true" />
              <strong className="loop-inspector-name">
                {inspectedCollaborator.name}
              </strong>
              {inspectedCollaboratorCode && (
                <code
                  className="mono-chip"
                  data-testid="inspector-employee-code"
                >
                  {inspectedCollaboratorCode}
                </code>
              )}
              <span className="role-pill">
                {inspectedCollaborator.roleTitle}
              </span>
              <span className="autonomy-pill">
                派发自 {inspectedCollaborator.dispatchedByName}
              </span>
            </div>

            <div className="loop-inspector-badges">
              {collaboratorTask && onOpenTaskDetail && (
                <button
                  type="button"
                  className="ghost-pill-btn inspector-action-btn"
                  onClick={() => onOpenTaskDetail(collaboratorTask)}
                >
                  <span>查看 {collaboratorTask.id} 详情</span>
                  <ArrowUpRight size={12} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <p className="loop-inspector-desc">
            {isInspectedCollaboratorActive
              ? `当前临时子任务：${inspectedCollaborator.subtaskTitle}（工位：${inspectedCollaborator.stationLabel}，子任务闭环后自动离场）。`
              : `在岗值守中（工位：${inspectedCollaborator.stationLabel}，当前阶段待命，随时响应 ${inspectedCollaborator.dispatchedByName} 派发）。`}
          </p>
        </div>
      ) : (
        inspectedLoop &&
        inspectedTelemetry && (
          <div
            className="loop-inspector-strip"
            data-testid="loop-inspector"
            aria-live="polite"
          >
            <div className="loop-inspector-top">
              <div className="loop-inspector-identity">
                {inspectedCharacter && (
                  <CharacterAvatarBadge
                    roleKey={inspectedCharacter.roleKey}
                    accent={inspectedCharacter.accent}
                    label={`${inspectedLoop.name} 角色徽章`}
                    className="inspector-avatar-thumb"
                  />
                )}
                <Sparkles size={14} className="text-cyan" aria-hidden="true" />
                <strong className="loop-inspector-name">
                  {inspectedLoop.name}
                </strong>
                <code
                  className="mono-chip"
                  data-testid="inspector-employee-code"
                >
                  {inspectedEmployeeCode}
                </code>
                <span className="role-pill">{roleLabel}</span>
                {inspectedCharacter && (
                  <span
                    className="inspector-role-subtitle"
                    data-testid="inspector-role-subtitle"
                  >
                    {inspectedCharacter.roleTitle}
                  </span>
                )}
              </div>

              <div className="loop-inspector-badges">
                <span className="autonomy-pill">
                  {AUTONOMY_META[inspectedLoop.autonomyLevel].shortLabel}
                </span>
                <span
                  className={`health-pill tone-${inspectedTelemetry.healthTone}`}
                  data-testid="inspector-health-pill"
                >
                  {inspectedTelemetry.healthScore === null
                    ? `健康度 · ${inspectedTelemetry.healthLabel}`
                    : `健康度 ${
                        inspectedTelemetry.healthScore > 0
                          ? `+${inspectedTelemetry.healthScore}`
                          : inspectedTelemetry.healthScore
                      } · ${inspectedTelemetry.healthLabel}`}
                </span>
                {primaryTaskForInspectedLoop && onOpenTaskDetail && (
                  <button
                    type="button"
                    data-testid="inspector-open-task-btn"
                    className="ghost-pill-btn inspector-action-btn"
                    onClick={() =>
                      onOpenTaskDetail(primaryTaskForInspectedLoop)
                    }
                  >
                    <span>打开 {primaryTaskForInspectedLoop.id} 抽屉</span>
                    <ArrowUpRight size={12} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            <p className="loop-inspector-desc">
              {sanitizeDemoCopy(inspectedLoop.responsibility)}
            </p>

            <div className="loop-inspector-metrics">
              {inspectedTelemetry.metrics.map((metric) => (
                <div key={metric.label} className="inspector-metric-item">
                  <span className="inspector-metric-label">{metric.label}</span>
                  <span className="inspector-metric-value mono-value">
                    {metric.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )
      )}

      {/* 11-Role Team Roster: Clara (001) featured + 2-row scrollable 10-role sub-roster */}
      {centerLoop && (
        <section
          className="hub-team-roster"
          data-testid="hub-team-roster"
          aria-label="编排团队成员花名册"
        >
          <div className="hr-head">
            <span className="hr-title">团队花名册 · 001–011</span>
            <span className="hr-cnt mono-value">
              {loops.length + TEMPORARY_COLLABORATORS.length} 位成员
            </span>
          </div>

          {(() => {
            const isClaraSelected =
              !selectedCollaboratorId && selectedLoopId === centerLoop.id;
            const isClaraActive =
              activeStageMeta.activeRoles.includes(centerLoop.id) ||
              workflow.activeRoles.includes(centerLoop.id);
            const claraStatus =
              officeActivityMode === 'break'
                ? '茶歇中'
                : isClaraActive
                  ? '巡检协同中'
                  : '在岗巡检';
            return (
              <button
                type="button"
                data-testid={`hub-roster-item-${centerEmployeeCode}`}
                className={`hr-feat${isClaraSelected ? ' is-selected' : ''}`}
                aria-pressed={isClaraSelected}
                onClick={() => handleSelectPermanentLoop(centerLoop.id)}
              >
                <div className="hr-main">
                  {centerCharacter && (
                    <CharacterAvatarBadge
                      roleKey={centerCharacter.roleKey}
                      accent={centerCharacter.accent}
                      label={`${centerLoop.name} 角色徽章`}
                      className="hr-av"
                    />
                  )}
                  <code className="mono-chip hr-code">
                    {centerEmployeeCode}
                  </code>
                  <strong className="hr-name">{centerLoop.name}</strong>
                  <span
                    className="hr-role"
                    data-testid="hub-roster-clara-role"
                  >
                    个人秘书
                  </span>
                </div>
                <span className={`hr-st${isClaraActive ? ' is-active' : ''}`}>
                  <span
                    className={`node-status-dot accent-${centerCharacter?.accent ?? 'cyan'}`}
                    aria-hidden="true"
                  />
                  <span>{claraStatus}</span>
                </span>
              </button>
            );
          })()}

          <div
            className="hub-roster-scroll"
            data-testid="hub-roster-scroll"
            role="list"
            aria-label="其余 10 位团队成员"
          >
            {subRosterLoops.map((loop) => {
              const code =
                loop.employeeCode ?? getRoleEmployeeCode(loop.id) ?? '';
              const character = PERMANENT_OFFICE_CHARACTERS[loop.id];
              const isSelected =
                !selectedCollaboratorId && selectedLoopId === loop.id;
              const isActive =
                activeStageMeta.activeRoles.includes(loop.id) ||
                workflow.activeRoles.includes(loop.id);
              const statusLabel =
                officeActivityMode === 'break'
                  ? '茶歇中'
                  : isActive
                    ? '协作中'
                    : '在岗';
              const accent = character?.accent ?? loop.accentColor;

              return (
                <div key={loop.id} role="listitem" className="hr-cell">
                  <button
                    type="button"
                    data-testid={`hub-roster-item-${code}`}
                    className={`hr-item accent-${accent}${isSelected ? ' is-selected' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => handleSelectPermanentLoop(loop.id)}
                  >
                    <div className="hr-main">
                      {character && (
                        <CharacterAvatarBadge
                          roleKey={character.roleKey}
                          accent={character.accent}
                          label={`${loop.name} 角色徽章`}
                          className="hr-av"
                        />
                      )}
                      <code className="mono-chip hr-code">{code}</code>
                      <div className="hr-txt">
                        <span className="hr-name">{loop.name}</span>
                        {character && (
                          <span className="hr-sub">{character.roleTitle}</span>
                        )}
                      </div>
                    </div>
                    <span className={`hr-st${isActive ? ' is-active' : ''}`}>
                      <span
                        className={`node-status-dot accent-${accent}`}
                        aria-hidden="true"
                      />
                      <span>{statusLabel}</span>
                    </span>
                  </button>
                </div>
              );
            })}

            {TEMPORARY_COLLABORATORS.map((collab) => {
              const code = getRoleEmployeeCode(collab.id) ?? '';
              const isSelected = selectedCollaboratorId === collab.id;
              const isActive = activeStageMeta.activeTempIds.includes(collab.id);
              const statusLabel = isActive ? '执行中' : '待命';

              return (
                <div key={collab.id} role="listitem" className="hr-cell">
                  <button
                    type="button"
                    data-testid={`hub-roster-item-${code}`}
                    className={`hr-item is-collab accent-${collab.accent}${isSelected ? ' is-selected' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => handleSelectCollaborator(collab.id)}
                  >
                    <div className="hr-main">
                      <CharacterAvatarBadge
                        roleKey={collab.roleKey}
                        accent={collab.accent}
                        label={`${collab.name} 角色徽章`}
                        className="hr-av"
                      />
                      <code className="mono-chip hr-code">{code}</code>
                      <div className="hr-txt">
                        <span className="hr-name">{collab.name}</span>
                        <span className="hr-sub">{collab.roleTitle}</span>
                      </div>
                    </div>
                    <span className={`hr-st${isActive ? ' is-active' : ''}`}>
                      <span
                        className={`node-status-dot accent-${collab.accent}`}
                        aria-hidden="true"
                      />
                      <span>{statusLabel}</span>
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Key Orchestration Telemetry Footer */}
      <div className="hub-telemetry-grid">
        <div className="telemetry-tile">
          <span className="telemetry-label">活跃 / 已合入 PR</span>
          <div
            className="telemetry-value mono-value"
            data-testid="hub-pr-counts"
          >
            {metrics.openPrCount}{' '}
            <span className="telemetry-unit text-cyan">
              Open / {metrics.mergedPrCount} Merged
            </span>
          </div>
        </div>
        <div className="telemetry-tile">
          <span className="telemetry-label">CI 通过率</span>
          <div
            className="telemetry-value mono-value"
            data-testid="hub-ci-pass-rate"
          >
            {metrics.ciPassRate}
            <span className="telemetry-unit text-violet">
              % ({metrics.passingCiCount}/{metrics.totalCiPipelines})
            </span>
          </div>
        </div>
        <div className="telemetry-tile">
          <span className="telemetry-label">交付闭环率</span>
          <div className="telemetry-value mono-value">{closureRate}</div>
        </div>
        <div className="telemetry-tile">
          <span className="telemetry-label">活跃智能体</span>
          <div
            className="telemetry-value mono-value"
            data-testid="active-loops-ratio"
          >
            {activeCount}
            <span className="telemetry-unit text-emerald">/{loops.length}</span>
          </div>
        </div>
      </div>
    </BentoCard>
  );
});
