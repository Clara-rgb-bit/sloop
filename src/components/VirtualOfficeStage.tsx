import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Box,
  Check,
  Diamond,
  FileCode2,
  GitPullRequest,
  Play,
  Radio,
  Rocket,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
} from 'lucide-react';
import {
  CLARA_DEPARTMENT_RESPONSES,
  CLARA_LOOP_ID,
  CLARA_PATROL_LOOP,
  CLARA_PATROL_STATUS_BY_STAGE,
  CLARA_STAGE_TARGET_LOOP,
  PERMANENT_OFFICE_CHARACTERS,
  TEMPORARY_COLLABORATORS,
  WORKFLOW_STAGES,
  type PermanentOfficeCharacter,
} from '../data/officeCharacters';
import type { LoopAgent } from '../types/stitch';
import type {
  CharacterCoordinate,
  ResolvedWorkflowState,
  WorkflowStageId,
} from '../types/workflow';

interface VirtualOfficeStageProps {
  loops: LoopAgent[];
  selectedLoopId: string | 'ALL';
  selectedCollaboratorId: string | null;
  workflow: ResolvedWorkflowState;
  isReplaying: boolean;
  hasManualOverride: boolean;
  claraSyncPulse?: boolean;
  taskCountByLoop: Map<string, number>;
  activePrNumber: number;
  activePrCiLabel: string;
  activePrCiTone: 'emerald' | 'cyan' | 'amber' | 'red';
  githubActionsSummary: string;
  onToggleReplay: () => void;
  onSelectStage: (stage: WorkflowStageId) => void;
  onClearStageOverride: () => void;
  onSelectLoop: (loopId: string) => void;
  onSelectCollaborator: (collaboratorId: string) => void;
  onInspectPrHandoff?: () => void;
}

const PERMANENT_ORDER = [
  'nOMWV1Hacco',
  'yEfP99g5IZw',
  'bJ12_be9kYk',
  'KLtMgzvhtP8',
  'Up1trh_F8Hw',
  '6q03Q_Kh-H4',
  'Z5RnqIOqgY4',
];

const GATE_TERMINALS = [
  {
    loopId: 'Up1trh_F8Hw',
    x: 22,
    y: 90,
    label: 'Web Accessibility · WCAG AA ✓',
    shortMetric: 'WCAG AA',
    accent: 'emerald' as const,
  },
  {
    loopId: '6q03Q_Kh-H4',
    x: 50,
    y: 90,
    label: 'Performance · LCP 0.8s',
    shortMetric: 'LCP 0.8s',
    accent: 'cyan' as const,
  },
  {
    loopId: 'Z5RnqIOqgY4',
    x: 78,
    y: 90,
    label: 'Security · 0 告警',
    shortMetric: '0 告警',
    accent: 'violet' as const,
  },
];

function getDriveModeLabel(mode: ResolvedWorkflowState['mode']): string {
  switch (mode) {
    case 'live_github':
      return 'GitHub 实时驱动';
    case 'task_driven':
      return '新任务自动驱动';
    case 'replay':
      return '流程回放中';
    default:
      return '工作流实时状态';
  }
}

const CLARA_PATROL_INTERVAL_MS = 3200;
const CLARA_WALK_STEP_MS = 1350;
const CHARACTER_WALK_STEP_MS = 1050;

interface CharacterMotionState {
  isWalking: boolean;
  facing: 'left' | 'right';
}

function useCharacterMotion(
  x: number,
  y: number,
  walkDurationMs: number,
  walkOnMount = false,
  initialFacing: 'left' | 'right' = 'right',
): CharacterMotionState {
  const [isWalking, setIsWalking] = useState(walkOnMount);
  const [facing, setFacing] = useState<'left' | 'right'>(initialFacing);
  const prevPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!walkOnMount) return;
    const timer = window.setTimeout(() => {
      setIsWalking(false);
    }, walkDurationMs);
    return () => window.clearTimeout(timer);
    // Run only on mount when walkOnMount is enabled
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (prevPosRef.current === null) {
      prevPosRef.current = { x, y };
      return;
    }
    const dx = x - prevPosRef.current.x;
    const dy = y - prevPosRef.current.y;
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
      return;
    }
    prevPosRef.current = { x, y };

    if (dx < -0.5) {
      setFacing('left');
    } else if (dx > 0.5) {
      setFacing('right');
    }

    setIsWalking(true);
    const timer = window.setTimeout(() => {
      setIsWalking(false);
    }, walkDurationMs);
    return () => window.clearTimeout(timer);
  }, [x, y, walkDurationMs]);

  return { isWalking, facing };
}

interface CharacterSpriteProps {
  loop: LoopAgent;
  character: PermanentOfficeCharacter;
  stage: WorkflowStageId;
  isSelected: boolean;
  isStageActive: boolean;
  isClaraCoordinator: boolean;
  isSyncPulsing: boolean;
  positionOverride?: CharacterCoordinate;
  bubbleOverride?: string;
  claraMode?: 'patrolling' | 'responding';
  claraTargetLoopId?: string | null;
  isClaraWalkingOverride?: boolean;
  taskCount: number;
  onSelect: () => void;
}

function CharacterSprite({
  loop,
  character,
  stage,
  isSelected,
  isStageActive,
  isClaraCoordinator,
  isSyncPulsing,
  positionOverride,
  bubbleOverride,
  claraMode,
  claraTargetLoopId,
  isClaraWalkingOverride,
  taskCount,
  onSelect,
}: CharacterSpriteProps) {
  const pos = positionOverride ?? character.stagePositions[stage];
  const bubbleText = bubbleOverride ?? character.stageBubbles[stage];
  const isGateRole = character.zone === 'gates';
  const showBubble = isStageActive || isClaraCoordinator;

  const motion = useCharacterMotion(
    pos.x,
    pos.y,
    isClaraCoordinator ? CLARA_WALK_STEP_MS : CHARACTER_WALK_STEP_MS,
    false,
    pos.x > 65 ? 'left' : 'right',
  );
  const isWalking = isClaraCoordinator
    ? (isClaraWalkingOverride ?? motion.isWalking)
    : motion.isWalking;

  const depthZIndex =
    (isSelected ? 40 : isClaraCoordinator ? 35 : isStageActive ? 25 : 10) +
    Math.round(pos.y * 0.25);

  return (
    <button
      type="button"
      data-testid={`office-character-${loop.id}`}
      data-x={pos.x}
      data-y={pos.y}
      data-walking={isWalking ? 'true' : 'false'}
      data-facing={motion.facing}
      data-sync-pulsing={
        isClaraCoordinator ? (isSyncPulsing ? 'true' : 'false') : undefined
      }
      data-clara-mode={isClaraCoordinator ? claraMode : undefined}
      data-clara-target={
        isClaraCoordinator && claraTargetLoopId ? claraTargetLoopId : undefined
      }
      data-clara-walking={
        isClaraCoordinator ? (isWalking ? 'true' : 'false') : undefined
      }
      className={`office-sprite accent-${character.accent}${
        isSelected ? ' is-selected' : ''
      }${isStageActive ? ' is-stage-active' : ''}${
        isGateRole ? ' is-gate-role' : ''
      }${isWalking ? ' is-walking' : ''}${
        isClaraCoordinator ? ' is-clara-coordinator' : ''
      }${isClaraCoordinator && isSyncPulsing ? ' is-sync-pulsing' : ''}${
        isClaraCoordinator && isWalking ? ' is-clara-walking' : ''
      }${
        isClaraCoordinator && claraMode === 'responding'
          ? ' is-clara-responding'
          : ''
      }`}
      style={{
        left: `${pos.x}%`,
        top: `${pos.y}%`,
        zIndex: depthZIndex,
      }}
      aria-pressed={isSelected}
      aria-label={`${loop.name} (${loop.id})，${character.roleTitle}，${character.stationLabel}，${bubbleText}，${taskCount} 项任务，点击查看详情`}
      onClick={onSelect}
    >
      <span
        className={`sprite-speech-bubble${showBubble ? ' is-visible' : ''}`}
        aria-hidden="true"
      >
        <span className={`node-status-dot accent-${character.accent}`} />
        <span className="sprite-speech-text">{bubbleText}</span>
      </span>

      <span className="sprite-figure-wrap">
        {isClaraCoordinator && (
          <>
            <span
              className="clara-sync-pulse-ring"
              data-testid="clara-sync-pulse-ring"
              aria-hidden="true"
            />
            <span
              className="clara-sync-pulse-ring is-secondary"
              aria-hidden="true"
            />
          </>
        )}
        <span className="sprite-floor-glow" aria-hidden="true" />
        {isWalking && (
          <span className="sprite-walk-trail" aria-hidden="true">
            <span className="walk-step-dot" />
            <span className="walk-step-dot" />
            <span className="walk-step-dot" />
          </span>
        )}
        <span
          className={`sprite-facing-wrap is-facing-${motion.facing}`}
        >
          <img
            src={character.avatarSrc}
            alt={`${loop.name} 2.5D 办公室成员`}
            className="office-sprite-img"
            loading="eager"
            decoding="async"
          />
        </span>
      </span>

      <span className="sprite-nameplate">
        <span className="sprite-name">{character.displayName}</span>
        <span className="sprite-task-count mono-value">{taskCount}</span>
      </span>
    </button>
  );
}

interface TempCollaboratorSpriteProps {
  collab: (typeof TEMPORARY_COLLABORATORS)[number];
  pos: CharacterCoordinate;
  bubble: string;
  isSelected: boolean;
  isExiting: boolean;
  onSelect: () => void;
}

function TempCollaboratorSprite({
  collab,
  pos,
  bubble,
  isSelected,
  isExiting,
  onSelect,
}: TempCollaboratorSpriteProps) {
  const motion = useCharacterMotion(
    pos.x,
    pos.y,
    CHARACTER_WALK_STEP_MS,
    true,
    isExiting ? 'left' : 'right',
  );
  const depthZIndex = (isSelected ? 40 : 28) + Math.round(pos.y * 0.25);

  return (
    <button
      type="button"
      data-testid={`temp-collaborator-${collab.id}`}
      data-x={pos.x}
      data-y={pos.y}
      data-walking={motion.isWalking ? 'true' : 'false'}
      data-facing={motion.facing}
      className={`office-sprite is-temp-collaborator accent-${collab.accent}${
        isSelected ? ' is-selected' : ''
      }${isExiting ? ' is-exiting' : ' is-stage-active'}${
        motion.isWalking ? ' is-walking' : ''
      }`}
      style={{
        left: `${pos.x}%`,
        top: `${pos.y}%`,
        zIndex: depthZIndex,
      }}
      aria-pressed={isSelected}
      aria-label={`临时协作者 ${collab.name}，由${collab.dispatchedByName}派发，${bubble}`}
      onClick={onSelect}
    >
      <span className="sprite-speech-bubble is-visible" aria-hidden="true">
        <span className="temp-bubble-tag">临时支援</span>
        <span className="sprite-speech-text">{bubble}</span>
      </span>

      <span className="sprite-figure-wrap">
        <span className="sprite-floor-glow" aria-hidden="true" />
        {motion.isWalking && (
          <span className="sprite-walk-trail" aria-hidden="true">
            <span className="walk-step-dot" />
            <span className="walk-step-dot" />
            <span className="walk-step-dot" />
          </span>
        )}
        <span className={`sprite-facing-wrap is-facing-${motion.facing}`}>
          <img
            src={collab.avatarSrc}
            alt={`${collab.name} 2.5D 临时协作者`}
            className="office-sprite-img"
            loading="eager"
            decoding="async"
          />
        </span>
      </span>

      <span className="sprite-nameplate is-temp">
        <span className="sprite-name">{collab.name}</span>
      </span>
    </button>
  );
}

export function VirtualOfficeStage({
  loops,
  selectedLoopId,
  selectedCollaboratorId,
  workflow,
  isReplaying,
  hasManualOverride,
  claraSyncPulse = false,
  taskCountByLoop,
  activePrNumber,
  activePrCiLabel,
  activePrCiTone,
  githubActionsSummary,
  onToggleReplay,
  onSelectStage,
  onClearStageOverride,
  onSelectLoop,
  onSelectCollaborator,
  onInspectPrHandoff,
}: VirtualOfficeStageProps) {
  const stageDef =
    WORKFLOW_STAGES.find((item) => item.id === workflow.stage) ??
    WORKFLOW_STAGES[0];
  const loopById = new Map(loops.map((loop) => [loop.id, loop]));

  const activeTempCollaborators = TEMPORARY_COLLABORATORS.filter((collab) =>
    stageDef.activeTempIds.includes(collab.id),
  );
  const showEntranceGlow =
    stageDef.collaboratorPresence === 'active' ||
    stageDef.collaboratorPresence === 'exiting';

  const handoffArc = stageDef.handoffArc;
  const arcMid = handoffArc
    ? {
        x: (handoffArc.from.x + handoffArc.to.x) / 2,
        y: Math.max(11, Math.min(handoffArc.from.y, handoffArc.to.y) - 18),
      }
    : null;

  const isPrArcStage =
    workflow.stage === 'pr_review' || workflow.stage === 'qa_ci';

  // Clara animation state machine:
  // 1) Idle Patrol / Strolling ("平时巡检溜达") during ambient live state
  // 2) On-Call / Respond-to-Department ("随叫随到协同") on click/summon, CI issue, or active stage handoff
  const [patrolIndex, setPatrolIndex] = useState(0);
  const [isClaraWalking, setIsClaraWalking] = useState(false);

  const summonedDepartmentId = useMemo(() => {
    if (selectedCollaboratorId) {
      const collab = TEMPORARY_COLLABORATORS.find(
        (item) => item.id === selectedCollaboratorId,
      );
      if (collab && CLARA_DEPARTMENT_RESPONSES[collab.dispatchedByLoopId]) {
        return collab.dispatchedByLoopId;
      }
    }
    if (
      selectedLoopId !== 'ALL' &&
      selectedLoopId !== CLARA_LOOP_ID &&
      CLARA_DEPARTMENT_RESPONSES[selectedLoopId]
    ) {
      return selectedLoopId;
    }
    return null;
  }, [selectedCollaboratorId, selectedLoopId]);

  const isIssueAlert = activePrCiTone === 'red';
  const isActiveHandoff =
    hasManualOverride || isReplaying || workflow.mode === 'task_driven';
  const isAmbientIdlePatrol =
    !summonedDepartmentId && !isIssueAlert && !isActiveHandoff;

  useEffect(() => {
    if (!isAmbientIdlePatrol) return;
    const timer = window.setInterval(() => {
      setPatrolIndex((prev) => (prev + 1) % CLARA_PATROL_LOOP.length);
    }, CLARA_PATROL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isAmbientIdlePatrol]);

  const claraMotion = useMemo(() => {
    if (summonedDepartmentId) {
      const response = CLARA_DEPARTMENT_RESPONSES[summonedDepartmentId];
      return {
        mode: 'responding' as const,
        position: response.position,
        bubble: response.bubble,
        patrolStatus: response.patrolStatus,
        targetLoopId: response.targetLoopId,
        showTether: true,
        metaLabel: `随叫随到 · ${response.departmentLabel}`,
      };
    }

    if (isIssueAlert) {
      const qaResponse = CLARA_DEPARTMENT_RESPONSES['KLtMgzvhtP8'];
      return {
        mode: 'responding' as const,
        position: qaResponse.position,
        bubble: qaResponse.bubble,
        patrolStatus: 'Clara 巡检同步 · 告警响应：已收到测试反馈，先由我协调',
        targetLoopId: qaResponse.targetLoopId,
        showTether: true,
        metaLabel: '随叫随到 · 异常协调',
      };
    }

    if (isActiveHandoff) {
      const claraChar = PERMANENT_OFFICE_CHARACTERS[CLARA_LOOP_ID];
      return {
        mode: 'responding' as const,
        position: claraChar.stagePositions[workflow.stage],
        bubble: claraChar.stageBubbles[workflow.stage],
        patrolStatus: CLARA_PATROL_STATUS_BY_STAGE[workflow.stage],
        targetLoopId: CLARA_STAGE_TARGET_LOOP[workflow.stage],
        showTether: false,
        metaLabel: claraSyncPulse ? '状态已同步 · 驱动切换' : '随叫随到 · 阶段协同',
      };
    }

    const waypoint =
      CLARA_PATROL_LOOP[patrolIndex % CLARA_PATROL_LOOP.length] ??
      CLARA_PATROL_LOOP[0];
    return {
      mode: 'patrolling' as const,
      position: waypoint.position,
      bubble: waypoint.bubble,
      patrolStatus: waypoint.patrolStatus,
      targetLoopId: waypoint.targetLoopId,
      showTether: false,
      metaLabel: claraSyncPulse ? '状态已同步 · 巡检中' : '平时巡检溜达',
    };
  }, [
    summonedDepartmentId,
    isIssueAlert,
    isActiveHandoff,
    workflow.stage,
    patrolIndex,
    claraSyncPulse,
  ]);

  const prevClaraPosRef = useRef<string | null>(null);
  const claraPosSignature = `${claraMotion.position.x},${claraMotion.position.y}`;

  useEffect(() => {
    if (prevClaraPosRef.current === null) {
      prevClaraPosRef.current = claraPosSignature;
      return;
    }
    if (prevClaraPosRef.current === claraPosSignature) {
      return;
    }
    prevClaraPosRef.current = claraPosSignature;
    setIsClaraWalking(true);
    const timer = window.setTimeout(() => {
      setIsClaraWalking(false);
    }, CLARA_WALK_STEP_MS);
    return () => window.clearTimeout(timer);
  }, [claraPosSignature]);

  const claraTetherTargetPos =
    claraMotion.showTether && claraMotion.targetLoopId
      ? PERMANENT_OFFICE_CHARACTERS[claraMotion.targetLoopId]?.stagePositions[
          workflow.stage
        ] ?? null
      : null;

  const claraPatrolStatus = claraMotion.patrolStatus;

  return (
    <div className="virtual-office-wrapper">
      {/* Live Workflow Broadcast Bar + Clara Sync/Patrol Indicator + Subtle Replay Toggle */}
      <div className="office-live-bar">
        <div className="office-live-status" aria-live="polite">
          <span
            className={`office-drive-pill mode-${workflow.mode}`}
            data-testid="workflow-drive-mode"
          >
            <Radio size={11} aria-hidden="true" />
            <span>{getDriveModeLabel(workflow.mode)}</span>
          </span>
          <span className="office-req-chip mono-value">
            {workflow.requirementId}
          </span>
          <span
            className="office-broadcast-text"
            data-testid="workflow-broadcast"
            title={workflow.broadcast}
          >
            {workflow.broadcast}
          </span>
        </div>

        <div className="office-live-controls">
          {hasManualOverride && (
            <button
              type="button"
              className="office-subtle-btn"
              onClick={onClearStageOverride}
              title="恢复由真实 GitHub 与工作流状态自动驱动"
            >
              <RotateCcw size={11} aria-hidden="true" />
              <span>恢复实时</span>
            </button>
          )}
          <button
            type="button"
            data-testid="office-replay-toggle"
            className={`office-subtle-btn${isReplaying ? ' is-active' : ''}`}
            aria-pressed={isReplaying}
            onClick={onToggleReplay}
            title="切换 7 阶段全流程动画回放"
          >
            {isReplaying ? (
              <Square size={10} aria-hidden="true" />
            ) : (
              <Play size={10} aria-hidden="true" />
            )}
            <span>{isReplaying ? '停止回放' : '流程回放'}</span>
          </button>
        </div>

        <div
          className={`office-clara-patrol-bar${claraSyncPulse ? ' is-pulsing' : ''}`}
          data-testid="clara-patrol-indicator"
          data-pulsing={claraSyncPulse ? 'true' : 'false'}
        >
          <span className="clara-patrol-dot" aria-hidden="true" />
          <Activity size={11} className="text-cyan" aria-hidden="true" />
          <span className="clara-patrol-text">{claraPatrolStatus}</span>
          <span className="clara-patrol-meta mono-value">
            {claraMotion.metaLabel}
          </span>
        </div>
      </div>

      {/* Unified 2.5D Obsidian Isometric Room Stage (Zero Card-in-Card) */}
      <div
        className={`virtual-office-stage stage-${workflow.stage}`}
        data-testid="virtual-office-stage"
        data-stage={workflow.stage}
        role="region"
        aria-label="需求全流程驱动的一体式 2.5D 虚拟办公室主舞台"
      >
        {/* Layer 1: Unified Isometric Obsidian Floor, Ambient Lighting & Frosted Architectural Dividers */}
        <svg
          className="office-room-architecture-svg"
          viewBox="0 0 1000 520"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <pattern
              id="obsidian-iso-pattern"
              width="68"
              height="38"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 34 0 L 68 19 L 34 38 L 0 19 Z"
                fill="none"
                stroke="rgba(76, 215, 246, 0.085)"
                strokeWidth="0.9"
              />
            </pattern>
            <radialGradient id="room-center-glow" cx="50%" cy="38%" r="58%">
              <stop offset="0%" stopColor="rgba(6, 182, 212, 0.14)" />
              <stop offset="55%" stopColor="rgba(139, 92, 246, 0.07)" />
              <stop offset="100%" stopColor="rgba(9, 9, 11, 0)" />
            </radialGradient>
            <linearGradient
              id="frosted-divider-v"
              x1="0%"
              y1="0%"
              x2="0%"
              y2="100%"
            >
              <stop offset="0%" stopColor="rgba(76, 215, 246, 0)" />
              <stop offset="25%" stopColor="rgba(148, 163, 184, 0.24)" />
              <stop offset="75%" stopColor="rgba(76, 215, 246, 0.28)" />
              <stop offset="100%" stopColor="rgba(76, 215, 246, 0)" />
            </linearGradient>
            <linearGradient
              id="frosted-divider-h"
              x1="0%"
              y1="0%"
              x2="100%"
              y2="0%"
            >
              <stop offset="0%" stopColor="rgba(76, 215, 246, 0)" />
              <stop offset="20%" stopColor="rgba(148, 163, 184, 0.22)" />
              <stop offset="50%" stopColor="rgba(52, 211, 153, 0.28)" />
              <stop offset="80%" stopColor="rgba(139, 92, 246, 0.22)" />
              <stop offset="100%" stopColor="rgba(139, 92, 246, 0)" />
            </linearGradient>
            <linearGradient
              id="desk-top-surface"
              x1="0%"
              y1="0%"
              x2="100%"
              y2="100%"
            >
              <stop offset="0%" stopColor="#27324a" />
              <stop offset="55%" stopColor="#1c2436" />
              <stop offset="100%" stopColor="#141b29" />
            </linearGradient>
            <linearGradient
              id="desk-front-edge"
              x1="0%"
              y1="0%"
              x2="0%"
              y2="100%"
            >
              <stop offset="0%" stopColor="#334155" />
              <stop offset="100%" stopColor="#0f172a" />
            </linearGradient>
            <linearGradient
              id="chair-fabric"
              x1="0%"
              y1="0%"
              x2="100%"
              y2="100%"
            >
              <stop offset="0%" stopColor="#334155" />
              <stop offset="100%" stopColor="#1e293b" />
            </linearGradient>
            <radialGradient id="screen-glow-cyan" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(34, 211, 238, 0.34)" />
              <stop offset="100%" stopColor="rgba(34, 211, 238, 0)" />
            </radialGradient>
            <radialGradient id="screen-glow-emerald" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(52, 211, 153, 0.32)" />
              <stop offset="100%" stopColor="rgba(52, 211, 153, 0)" />
            </radialGradient>
            <radialGradient id="screen-glow-amber" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(251, 191, 36, 0.28)" />
              <stop offset="100%" stopColor="rgba(251, 191, 36, 0)" />
            </radialGradient>
            <radialGradient id="screen-glow-violet" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(167, 139, 250, 0.3)" />
              <stop offset="100%" stopColor="rgba(167, 139, 250, 0)" />
            </radialGradient>
          </defs>

          {/* Isometric grid & ambient lighting */}
          <rect width="1000" height="520" fill="url(#obsidian-iso-pattern)" />
          <rect width="1000" height="520" fill="url(#room-center-glow)" />

          {/* Architectural back wall rim */}
          <path
            d="M 28 52 L 500 18 L 972 52"
            fill="none"
            stroke="rgba(255, 255, 255, 0.08)"
            strokeWidth="1.2"
          />

          {/* Subtle recessed floor walkways connecting hubs */}
          <path
            d="M 250 238 L 435 238 L 580 185 M 435 238 L 840 185 M 435 238 L 500 390"
            fill="none"
            stroke="rgba(76, 215, 246, 0.09)"
            strokeWidth="12"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Sleek translucent frosted-glass vertical divider (Conference | Workstations) */}
          <line
            x1="435"
            y1="44"
            x2="435"
            y2="342"
            stroke="url(#frosted-divider-v)"
            strokeWidth="2"
          />
          <rect
            x="431"
            y="64"
            width="8"
            height="256"
            rx="4"
            fill="rgba(148, 163, 184, 0.05)"
          />

          {/* Sleek translucent frosted-glass horizontal divider (Main Floor | Quality Gate Terminals) */}
          <line
            x1="48"
            y1="356"
            x2="952"
            y2="356"
            stroke="url(#frosted-divider-h)"
            strokeWidth="1.6"
          />
          <rect
            x="76"
            y="352"
            width="848"
            height="8"
            rx="4"
            fill="rgba(148, 163, 184, 0.04)"
          />

          {/* ===== 1. PRODUCT / CLARA HUB CREDENZA DESK (Top-Left) ===== */}
          <g className="room-desk-prop" data-testid="office-furniture-hub-desk">
            {/* Floor shadow */}
            <polygon
              points="64,132 238,132 252,158 50,158"
              fill="rgba(0, 0, 0, 0.45)"
            />
            {/* Desk legs */}
            <rect x="74" y="126" width="6" height="24" rx="2" fill="#475569" />
            <rect x="224" y="126" width="6" height="24" rx="2" fill="#475569" />
            <rect x="64" y="138" width="5" height="18" rx="2" fill="#334155" />
            <rect x="234" y="138" width="5" height="18" rx="2" fill="#334155" />
            {/* Desk front thickness */}
            <polygon
              points="56,128 248,128 248,136 56,136"
              fill="url(#desk-front-edge)"
              stroke="rgba(148, 163, 184, 0.35)"
              strokeWidth="0.9"
            />
            {/* Desk beveled tabletop */}
            <polygon
              points="72,100 232,100 248,128 56,128"
              fill="url(#desk-top-surface)"
              stroke="rgba(167, 139, 250, 0.55)"
              strokeWidth="1.2"
            />
            {/* Subtle tabletop screen glow */}
            <ellipse
              cx="152"
              cy="115"
              rx="48"
              ry="10"
              fill="url(#screen-glow-violet)"
            />
            {/* Ultrawide curved monitor */}
            <rect x="147" y="96" width="10" height="10" rx="2" fill="#475569" />
            <ellipse cx="152" cy="107" rx="16" ry="3.5" fill="#334155" />
            <rect
              x="110"
              y="66"
              width="84"
              height="32"
              rx="5"
              fill="#0b1120"
              stroke="#a78bfa"
              strokeWidth="1.6"
            />
            {/* Mini Kanban / Roadmap UI on monitor */}
            <rect x="116" y="72" width="21" height="20" rx="2" fill="rgba(139, 92, 246, 0.25)" />
            <rect x="119" y="75" width="15" height="4" rx="1.5" fill="#c4b5fd" />
            <rect x="119" y="82" width="12" height="3" rx="1.5" fill="#7c3aed" />
            <rect x="141" y="72" width="21" height="20" rx="2" fill="rgba(6, 182, 212, 0.22)" />
            <rect x="144" y="75" width="15" height="4" rx="1.5" fill="#67e8f9" />
            <rect x="144" y="82" width="13" height="3" rx="1.5" fill="#06b6d4" />
            <rect x="166" y="72" width="22" height="20" rx="2" fill="rgba(16, 185, 129, 0.22)" />
            <rect x="169" y="75" width="16" height="4" rx="1.5" fill="#6ee7b7" />
            <rect x="169" y="82" width="11" height="3" rx="1.5" fill="#10b981" />
            {/* Keyboard & mouse */}
            <polygon
              points="132,113 172,113 175,121 129,121"
              fill="#0f172a"
              stroke="rgba(148, 163, 184, 0.45)"
              strokeWidth="0.9"
            />
            <ellipse cx="188" cy="117" rx="5.5" ry="3.5" fill="#1e293b" stroke="#a78bfa" strokeWidth="0.8" />
            {/* Small desk plant */}
            <rect x="78" y="106" width="12" height="10" rx="2" fill="#475569" />
            <circle cx="84" cy="102" r="7" fill="#10b981" opacity="0.85" />
            <circle cx="80" cy="99" r="4.5" fill="#34d399" opacity="0.9" />
          </g>

          {/* ===== 2. CENTRAL 2.5D CONFERENCE TABLE & 4 ERGONOMIC CHAIRS ===== */}
          <g className="room-conference-furniture" data-testid="office-furniture-conference">
            {/* Back chairs (behind table) */}
            <g className="office-chair-prop">
              <ellipse cx="182" cy="196" rx="16" ry="7" fill="#0f172a" opacity="0.65" />
              <rect x="168" y="176" width="28" height="16" rx="6" fill="url(#chair-fabric)" stroke="rgba(76, 215, 246, 0.42)" strokeWidth="1.1" />
              <ellipse cx="182" cy="194" rx="14" ry="6" fill="#1e293b" stroke="rgba(148, 163, 184, 0.4)" strokeWidth="0.9" />
            </g>
            <g className="office-chair-prop">
              <ellipse cx="312" cy="196" rx="16" ry="7" fill="#0f172a" opacity="0.65" />
              <rect x="298" y="176" width="28" height="16" rx="6" fill="url(#chair-fabric)" stroke="rgba(167, 139, 250, 0.45)" strokeWidth="1.1" />
              <ellipse cx="312" cy="194" rx="14" ry="6" fill="#1e293b" stroke="rgba(148, 163, 184, 0.4)" strokeWidth="0.9" />
            </g>

            {/* Conference table shadow & pedestal */}
            <ellipse cx="248" cy="256" rx="108" ry="34" fill="rgba(0, 0, 0, 0.52)" />
            <rect x="226" y="236" width="44" height="22" rx="6" fill="#1e293b" stroke="rgba(76, 215, 246, 0.3)" strokeWidth="1" />
            <ellipse cx="248" cy="258" rx="46" ry="12" fill="#0f172a" stroke="rgba(148, 163, 184, 0.3)" strokeWidth="1" />
            {/* 2.5D table rim thickness */}
            <ellipse cx="248" cy="238" rx="106" ry="38" fill="#1e293b" stroke="rgba(76, 215, 246, 0.42)" strokeWidth="1.2" />
            {/* 2.5D tabletop */}
            <ellipse cx="248" cy="231" rx="106" ry="37" fill="url(#desk-top-surface)" stroke="rgba(76, 215, 246, 0.72)" strokeWidth="1.6" />
            {/* Tabletop meeting notebooks & coffee */}
            <rect x="176" y="220" width="22" height="14" rx="2.5" transform="rotate(-10 187 227)" fill="#0f172a" stroke="#38bdf8" strokeWidth="1" />
            <rect x="300" y="222" width="22" height="14" rx="2.5" transform="rotate(12 311 229)" fill="#0f172a" stroke="#a78bfa" strokeWidth="1" />
            <circle cx="292" cy="242" r="4" fill="#e2e8f0" stroke="#64748b" strokeWidth="1" />

            {/* Front chairs (in front of table) */}
            <g className="office-chair-prop">
              <ellipse cx="186" cy="284" rx="16" ry="7" fill="#0f172a" opacity="0.65" />
              <ellipse cx="186" cy="276" rx="14" ry="6" fill="#1e293b" stroke="rgba(148, 163, 184, 0.4)" strokeWidth="0.9" />
              <rect x="172" y="276" width="28" height="12" rx="5" fill="url(#chair-fabric)" stroke="rgba(76, 215, 246, 0.42)" strokeWidth="1.1" />
            </g>
            <g className="office-chair-prop">
              <ellipse cx="310" cy="284" rx="16" ry="7" fill="#0f172a" opacity="0.65" />
              <ellipse cx="310" cy="276" rx="14" ry="6" fill="#1e293b" stroke="rgba(148, 163, 184, 0.4)" strokeWidth="0.9" />
              <rect x="296" y="276" width="28" height="12" rx="5" fill="url(#chair-fabric)" stroke="rgba(167, 139, 250, 0.45)" strokeWidth="1.1" />
            </g>
          </g>

          {/* ===== 3. DEV LEAD DUAL-MONITOR WORKSTATION (Top-Center-Right) ===== */}
          <g className="room-desk-prop" data-testid="office-furniture-dev-desk">
            {/* Floor shadow */}
            <polygon points="484,154 676,154 692,186 468,186" fill="rgba(0, 0, 0, 0.48)" />
            {/* Ergonomic office chair (at workstation) */}
            <ellipse cx="580" cy="198" rx="22" ry="8" fill="rgba(0,0,0,0.45)" />
            <line x1="580" y1="184" x2="580" y2="196" stroke="#64748b" strokeWidth="3.5" />
            <line x1="564" y1="196" x2="596" y2="196" stroke="#475569" strokeWidth="2.5" strokeLinecap="round" />
            <ellipse cx="580" cy="180" rx="20" ry="8" fill="#1e293b" stroke="rgba(76, 215, 246, 0.45)" strokeWidth="1.1" />
            <rect x="562" y="182" width="36" height="14" rx="6" fill="url(#chair-fabric)" stroke="rgba(76, 215, 246, 0.55)" strokeWidth="1.2" />

            {/* Sturdy desk legs */}
            <rect x="492" y="150" width="7" height="32" rx="2" fill="#475569" />
            <rect x="661" y="150" width="7" height="32" rx="2" fill="#475569" />
            <rect x="480" y="160" width="6" height="24" rx="2" fill="#334155" />
            <rect x="674" y="160" width="6" height="24" rx="2" fill="#334155" />
            {/* Desk front edge (2.5D thickness) */}
            <polygon
              points="474,154 686,154 686,164 474,164"
              fill="url(#desk-front-edge)"
              stroke="rgba(76, 215, 246, 0.4)"
              strokeWidth="1"
            />
            {/* Desk beveled tabletop */}
            <polygon
              points="496,118 664,118 686,154 474,154"
              fill="url(#desk-top-surface)"
              stroke="rgba(76, 215, 246, 0.7)"
              strokeWidth="1.4"
            />
            {/* Tabletop screen glow */}
            <ellipse cx="580" cy="136" rx="68" ry="14" fill="url(#screen-glow-cyan)" />

            {/* Dual monitor stands */}
            <rect x="546" y="114" width="8" height="12" rx="2" fill="#475569" />
            <ellipse cx="550" cy="126" rx="14" ry="3.5" fill="#334155" />
            <rect x="606" y="114" width="8" height="12" rx="2" fill="#475569" />
            <ellipse cx="610" cy="126" rx="14" ry="3.5" fill="#334155" />

            {/* Left Dev Monitor (Syntax-highlighted Code IDE) */}
            <rect
              x="512"
              y="76"
              width="66"
              height="40"
              rx="4"
              fill="#080d18"
              stroke="#22d3ee"
              strokeWidth="1.8"
            />
            <rect x="516" y="80" width="58" height="32" rx="2" fill="#0b1222" />
            {/* Code lines */}
            <line x1="521" y1="86" x2="542" y2="86" stroke="#38bdf8" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="525" y1="93" x2="564" y2="93" stroke="#a78bfa" strokeWidth="2.2" strokeLinecap="round" />
            <line x1="525" y1="100" x2="554" y2="100" stroke="#34d399" strokeWidth="2.2" strokeLinecap="round" />
            <line x1="521" y1="107" x2="546" y2="107" stroke="#fbbf24" strokeWidth="2.2" strokeLinecap="round" />

            {/* Right Dev Monitor (Git Diff & Terminal) */}
            <rect
              x="584"
              y="76"
              width="66"
              height="40"
              rx="4"
              fill="#080d18"
              stroke="#a78bfa"
              strokeWidth="1.8"
            />
            <rect x="588" y="80" width="58" height="32" rx="2" fill="#0d111d" />
            <rect x="592" y="84" width="48" height="6" rx="1.5" fill="rgba(16, 185, 129, 0.35)" />
            <line x1="595" y1="87" x2="626" y2="87" stroke="#34d399" strokeWidth="2" strokeLinecap="round" />
            <rect x="592" y="93" width="38" height="6" rx="1.5" fill="rgba(239, 68, 68, 0.28)" />
            <line x1="595" y1="96" x2="618" y2="96" stroke="#f87171" strokeWidth="2" strokeLinecap="round" />
            <line x1="593" y1="106" x2="634" y2="106" stroke="#67e8f9" strokeWidth="2.2" strokeLinecap="round" />

            {/* Mechanical Keyboard + Mouse + Coffee Mug */}
            <polygon
              points="550,136 608,136 612,146 546,146"
              fill="#0f172a"
              stroke="#38bdf8"
              strokeWidth="1"
            />
            <line x1="554" y1="141" x2="604" y2="141" stroke="rgba(56, 189, 248, 0.55)" strokeWidth="1.5" strokeDasharray="4 3" />
            <rect x="618" y="135" width="18" height="12" rx="3" fill="#111827" stroke="rgba(148,163,184,0.35)" strokeWidth="0.8" />
            <ellipse cx="627" cy="141" rx="4.5" ry="3" fill="#334155" stroke="#22d3ee" strokeWidth="0.9" />
            <circle cx="516" cy="140" r="5" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1" />
            <circle cx="516" cy="140" r="3" fill="#78350f" />
          </g>

          {/* ===== 4. QA / TEST LEAD DUAL-MONITOR WORKSTATION (Top-Right) ===== */}
          <g className="room-desk-prop" data-testid="office-furniture-qa-desk">
            {/* Floor shadow */}
            <polygon points="746,154 938,154 954,186 730,186" fill="rgba(0, 0, 0, 0.48)" />
            {/* Ergonomic office chair */}
            <ellipse cx="842" cy="198" rx="22" ry="8" fill="rgba(0,0,0,0.45)" />
            <line x1="842" y1="184" x2="842" y2="196" stroke="#64748b" strokeWidth="3.5" />
            <line x1="826" y1="196" x2="858" y2="196" stroke="#475569" strokeWidth="2.5" strokeLinecap="round" />
            <ellipse cx="842" cy="180" rx="20" ry="8" fill="#1e293b" stroke="rgba(52, 211, 153, 0.45)" strokeWidth="1.1" />
            <rect x="824" y="182" width="36" height="14" rx="6" fill="url(#chair-fabric)" stroke="rgba(52, 211, 153, 0.55)" strokeWidth="1.2" />

            {/* Desk legs */}
            <rect x="754" y="150" width="7" height="32" rx="2" fill="#475569" />
            <rect x="923" y="150" width="7" height="32" rx="2" fill="#475569" />
            <rect x="742" y="160" width="6" height="24" rx="2" fill="#334155" />
            <rect x="936" y="160" width="6" height="24" rx="2" fill="#334155" />
            {/* Desk front edge */}
            <polygon
              points="736,154 948,154 948,164 736,164"
              fill="url(#desk-front-edge)"
              stroke="rgba(52, 211, 153, 0.42)"
              strokeWidth="1"
            />
            {/* Desk beveled tabletop */}
            <polygon
              points="758,118 926,118 948,154 736,154"
              fill="url(#desk-top-surface)"
              stroke="rgba(52, 211, 153, 0.72)"
              strokeWidth="1.4"
            />
            {/* Tabletop glow */}
            <ellipse cx="842" cy="136" rx="68" ry="14" fill="url(#screen-glow-emerald)" />

            {/* Monitor stands */}
            <rect x="808" y="114" width="8" height="12" rx="2" fill="#475569" />
            <ellipse cx="812" cy="126" rx="14" ry="3.5" fill="#334155" />
            <rect x="868" y="114" width="8" height="12" rx="2" fill="#475569" />
            <ellipse cx="872" cy="126" rx="14" ry="3.5" fill="#334155" />

            {/* Left QA Monitor (Green/Amber Test Pass Bars) */}
            <rect
              x="774"
              y="76"
              width="66"
              height="40"
              rx="4"
              fill="#071310"
              stroke="#34d399"
              strokeWidth="1.8"
            />
            <rect x="778" y="80" width="58" height="32" rx="2" fill="#091a15" />
            <rect x="783" y="85" width="46" height="5" rx="2" fill="#10b981" />
            <rect x="783" y="94" width="40" height="5" rx="2" fill="#34d399" />
            <rect x="783" y="103" width="28" height="5" rx="2" fill="#fbbf24" />

            {/* Right QA Monitor (CI Coverage & Telemetry) */}
            <rect
              x="846"
              y="76"
              width="66"
              height="40"
              rx="4"
              fill="#080f18"
              stroke="#22d3ee"
              strokeWidth="1.8"
            />
            <rect x="850" y="80" width="58" height="32" rx="2" fill="#0b1522" />
            <circle cx="868" cy="96" r="10" fill="none" stroke="rgba(52, 211, 153, 0.25)" strokeWidth="3.2" />
            <path d="M 868 86 A 10 10 0 1 1 859 101" fill="none" stroke="#34d399" strokeWidth="3.2" strokeLinecap="round" />
            <line x1="884" y1="88" x2="902" y2="88" stroke="#67e8f9" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="884" y1="96" x2="899" y2="96" stroke="#34d399" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="884" y1="104" x2="903" y2="104" stroke="#a78bfa" strokeWidth="2.4" strokeLinecap="round" />

            {/* Keyboard & mouse */}
            <polygon
              points="812,136 870,136 874,146 808,146"
              fill="#0f172a"
              stroke="#34d399"
              strokeWidth="1"
            />
            <line x1="816" y1="141" x2="866" y2="141" stroke="rgba(52, 211, 153, 0.55)" strokeWidth="1.5" strokeDasharray="4 3" />
            <ellipse cx="888" cy="141" rx="5" ry="3.2" fill="#334155" stroke="#34d399" strokeWidth="0.9" />
          </g>

          {/* ===== 5. OPS / DEV COLLABORATOR WORKSTATION DESK (Mid-Center-Right) ===== */}
          <g className="room-desk-prop" data-testid="office-furniture-ops-desk">
            <polygon points="494,284 670,284 684,310 480,310" fill="rgba(0, 0, 0, 0.44)" />
            {/* Ergonomic chair */}
            <ellipse cx="582" cy="318" rx="18" ry="6.5" fill="rgba(0,0,0,0.4)" />
            <ellipse cx="582" cy="306" rx="17" ry="6.5" fill="#1e293b" stroke="rgba(251, 191, 36, 0.45)" strokeWidth="1" />
            <rect x="567" y="308" width="30" height="11" rx="5" fill="url(#chair-fabric)" stroke="rgba(251, 191, 36, 0.5)" strokeWidth="1.1" />
            {/* Legs */}
            <rect x="502" y="282" width="6" height="24" rx="2" fill="#475569" />
            <rect x="656" y="282" width="6" height="24" rx="2" fill="#475569" />
            {/* Desk front edge */}
            <polygon points="486,282 678,282 678,290 486,290" fill="url(#desk-front-edge)" stroke="rgba(251, 191, 36, 0.38)" strokeWidth="0.9" />
            {/* Desk tabletop */}
            <polygon points="504,252 660,252 678,282 486,282" fill="url(#desk-top-surface)" stroke="rgba(251, 191, 36, 0.58)" strokeWidth="1.2" />
            <ellipse cx="582" cy="268" rx="56" ry="11" fill="url(#screen-glow-amber)" />
            {/* Wide Ops/CI monitor */}
            <rect x="578" y="248" width="8" height="10" rx="2" fill="#475569" />
            <rect x="542" y="218" width="80" height="32" rx="4" fill="#0d0b09" stroke="#fbbf24" strokeWidth="1.6" />
            <polyline points="550,242 564,234 576,237 592,226 612,230" fill="none" stroke="#fbbf24" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="552" cy="226" r="2.2" fill="#34d399" />
            <circle cx="560" cy="226" r="2.2" fill="#22d3ee" />
            {/* Keyboard & mouse */}
            <polygon points="556,268 606,268 609,276 553,276" fill="#0f172a" stroke="#fbbf24" strokeWidth="0.8" />
            <ellipse cx="620" cy="272" rx="4.5" ry="2.8" fill="#334155" stroke="#fbbf24" strokeWidth="0.8" />
          </g>

          {/* ===== 6. QA COLLABORATOR WORKSTATION DESK (Mid-Right) ===== */}
          <g className="room-desk-prop" data-testid="office-furniture-qa-collab-desk">
            <polygon points="756,284 930,284 944,310 742,310" fill="rgba(0, 0, 0, 0.44)" />
            {/* Ergonomic chair */}
            <ellipse cx="842" cy="318" rx="18" ry="6.5" fill="rgba(0,0,0,0.4)" />
            <ellipse cx="842" cy="306" rx="17" ry="6.5" fill="#1e293b" stroke="rgba(52, 211, 153, 0.45)" strokeWidth="1" />
            <rect x="827" y="308" width="30" height="11" rx="5" fill="url(#chair-fabric)" stroke="rgba(52, 211, 153, 0.5)" strokeWidth="1.1" />
            {/* Legs */}
            <rect x="764" y="282" width="6" height="24" rx="2" fill="#475569" />
            <rect x="916" y="282" width="6" height="24" rx="2" fill="#475569" />
            {/* Desk front edge */}
            <polygon points="748,282 936,282 936,290 748,290" fill="url(#desk-front-edge)" stroke="rgba(52, 211, 153, 0.38)" strokeWidth="0.9" />
            {/* Desk tabletop */}
            <polygon points="766,252 918,252 936,282 748,282" fill="url(#desk-top-surface)" stroke="rgba(52, 211, 153, 0.58)" strokeWidth="1.2" />
            <ellipse cx="842" cy="268" rx="56" ry="11" fill="url(#screen-glow-emerald)" />
            {/* Test Runner Monitor */}
            <rect x="838" y="248" width="8" height="10" rx="2" fill="#475569" />
            <rect x="804" y="218" width="76" height="32" rx="4" fill="#071310" stroke="#34d399" strokeWidth="1.6" />
            <rect x="812" y="225" width="44" height="4.5" rx="2" fill="#34d399" />
            <rect x="812" y="233" width="54" height="4.5" rx="2" fill="#10b981" />
            <rect x="812" y="241" width="36" height="4.5" rx="2" fill="#22d3ee" />
            {/* Keyboard & mouse */}
            <polygon points="816,268 866,268 869,276 813,276" fill="#0f172a" stroke="#34d399" strokeWidth="0.8" />
            <ellipse cx="880" cy="272" rx="4.5" ry="2.8" fill="#334155" stroke="#34d399" strokeWidth="0.8" />
          </g>

          {/* ===== 7. THREE 2.5D QUALITY GATE INSPECTION CONSOLES (Lower Perimeter) ===== */}
          {/* Gate Console 1: Web Accessibility (x=220) */}
          <g className="room-gate-console-svg" data-testid="office-furniture-gate-a11y">
            <ellipse cx="220" cy="466" rx="74" ry="14" fill="rgba(0, 0, 0, 0.5)" />
            <polygon points="164,442 276,442 288,460 152,460" fill="url(#desk-top-surface)" stroke="#34d399" strokeWidth="1.3" />
            <polygon points="152,460 288,460 288,468 152,468" fill="url(#desk-front-edge)" stroke="rgba(52, 211, 153, 0.45)" strokeWidth="1" />
            <rect x="184" y="408" width="72" height="32" rx="5" fill="#061410" stroke="#34d399" strokeWidth="1.6" />
            <rect x="191" y="415" width="24" height="18" rx="3" fill="rgba(16, 185, 129, 0.28)" />
            <line x1="221" y1="419" x2="248" y2="419" stroke="#6ee7b7" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="221" y1="427" x2="242" y2="427" stroke="#34d399" strokeWidth="2.4" strokeLinecap="round" />
            <ellipse cx="220" cy="450" rx="42" ry="7" fill="url(#screen-glow-emerald)" />
          </g>

          {/* Gate Console 2: Performance (x=500) */}
          <g className="room-gate-console-svg" data-testid="office-furniture-gate-perf">
            <ellipse cx="500" cy="466" rx="74" ry="14" fill="rgba(0, 0, 0, 0.5)" />
            <polygon points="444,442 556,442 568,460 432,460" fill="url(#desk-top-surface)" stroke="#22d3ee" strokeWidth="1.3" />
            <polygon points="432,460 568,460 568,468 432,468" fill="url(#desk-front-edge)" stroke="rgba(34, 211, 238, 0.45)" strokeWidth="1" />
            <rect x="464" y="408" width="72" height="32" rx="5" fill="#07131e" stroke="#22d3ee" strokeWidth="1.6" />
            <polyline points="472,432 484,424 496,428 510,415 528,420" fill="none" stroke="#22d3ee" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="510" cy="415" r="2.8" fill="#67e8f9" />
            <ellipse cx="500" cy="450" rx="42" ry="7" fill="url(#screen-glow-cyan)" />
          </g>

          {/* Gate Console 3: Security (x=780) */}
          <g className="room-gate-console-svg" data-testid="office-furniture-gate-sec">
            <ellipse cx="780" cy="466" rx="74" ry="14" fill="rgba(0, 0, 0, 0.5)" />
            <polygon points="724,442 836,442 848,460 712,460" fill="url(#desk-top-surface)" stroke="#a78bfa" strokeWidth="1.3" />
            <polygon points="712,460 848,460 848,468 712,468" fill="url(#desk-front-edge)" stroke="rgba(167, 139, 250, 0.45)" strokeWidth="1" />
            <rect x="744" y="408" width="72" height="32" rx="5" fill="#100c1e" stroke="#a78bfa" strokeWidth="1.6" />
            <path d="M 780 413 L 792 418 L 791 428 C 790 432, 785 435, 780 437 C 775 435, 770 432, 769 428 L 768 418 Z" fill="rgba(167, 139, 250, 0.25)" stroke="#c4b5fd" strokeWidth="1.6" />
            <path d="M 775 425 L 779 429 L 786 421" fill="none" stroke="#34d399" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            <ellipse cx="780" cy="450" rx="42" ry="7" fill="url(#screen-glow-violet)" />
          </g>
        </svg>

        {/* Subtle Architectural Floor Stencils (Not Cards) */}
        <span className="room-floor-stencil stencil-conference" aria-hidden="true">
          CONFERENCE · 全息圆桌
        </span>
        <span
          className="room-floor-stencil stencil-workstations"
          aria-hidden="true"
        >
          WORKSTATIONS · 双屏研发 / 测试工位
        </span>
        <span className="room-floor-stencil stencil-gates" aria-hidden="true">
          QUALITY GATES · 专项门禁终端
        </span>
        <span
          className="room-ci-hud mono-value"
          data-testid="office-gates-ci-summary"
        >
          <ShieldCheck size={11} aria-hidden="true" />
          <span>{githubActionsSummary}</span>
        </span>

        {/* Room Entrance Portal (Left-Middle Edge for Temporary Collaborators) */}
        <div
          className={`room-entrance-portal${showEntranceGlow ? ' is-active' : ''}`}
          aria-hidden="true"
        >
          <span className="entrance-portal-beam" />
          <span className="entrance-portal-label mono-value">ENTRANCE</span>
        </div>

        {/* Central Holographic Round Table (Conference Area) */}
        <div
          className={`room-holo-table${
            workflow.stage === 'intake_translate' ||
            workflow.stage === 'pm_analysis' ||
            workflow.stage === 'deploy_release'
              ? ' is-active'
              : ''
          }`}
          data-testid="office-holo-table"
          aria-hidden="true"
        >
          <span className="holo-table-outer-ring" />
          <span className="holo-table-inner-core" />
          <span className="holo-table-caption mono-value">
            {workflow.requirementId}
          </span>
        </div>

        {/* Three Sleek Gate Terminals along Lower Perimeter */}
        <div
          className={`room-gate-terminals${
            workflow.stage === 'gate_audit' ? ' is-auditing' : ''
          }`}
          data-testid="office-gate-terminals"
        >
          {GATE_TERMINALS.map((terminal, idx) => (
            <div
              key={terminal.loopId}
              className={`gate-terminal-console accent-${terminal.accent}${
                workflow.stage === 'gate_audit' ? ' is-lit' : ''
              }`}
              style={{
                left: `${terminal.x}%`,
                top: `${terminal.y}%`,
                transitionDelay: `${idx * 90}ms`,
              }}
            >
              <span className="gate-terminal-beam" aria-hidden="true" />
              <span
                className={`gate-telemetry-pill accent-${terminal.accent} mono-value`}
                data-testid={`gate-pill-${terminal.loopId}`}
              >
                {terminal.label}
              </span>
            </div>
          ))}
        </div>

        {/* Clara On-Call Coordination Tether (when summoned to assist a department) */}
        {claraTetherTargetPos && (
          <svg
            className="office-clara-tether-svg"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            data-testid="clara-coordination-tether"
            aria-hidden="true"
          >
            <path
              d={`M ${claraMotion.position.x} ${claraMotion.position.y - 3} Q ${(claraMotion.position.x + claraTetherTargetPos.x) / 2} ${Math.min(claraMotion.position.y, claraTetherTargetPos.y) - 9} ${claraTetherTargetPos.x} ${claraTetherTargetPos.y - 3}`}
              fill="none"
              stroke="rgba(76, 215, 246, 0.72)"
              strokeWidth="0.48"
              strokeDasharray="1.5 1.2"
              className="clara-tether-path"
            />
          </svg>
        )}

        {/* Dynamic Energy Handoff Arc Overlay */}
        {handoffArc && arcMid && (
          <svg
            className="office-handoff-arc-svg"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient
                id="workflow-arc-grad"
                x1="0%"
                y1="0%"
                x2="100%"
                y2="0%"
              >
                <stop offset="0%" stopColor="#06B6D4" />
                <stop offset="50%" stopColor="#A78BFA" />
                <stop offset="100%" stopColor="#34D399" />
              </linearGradient>
            </defs>
            <path
              d={`M ${handoffArc.from.x} ${handoffArc.from.y} Q ${arcMid.x} ${arcMid.y - 6} ${handoffArc.to.x} ${handoffArc.to.y}`}
              fill="none"
              stroke="url(#workflow-arc-grad)"
              strokeWidth="0.55"
              strokeDasharray="1.8 1.2"
              className="pr-energy-arc-path"
            />
          </svg>
        )}

        {/* Floating Holographic Handoff Artifact Pill */}
        {handoffArc && arcMid && !isPrArcStage && (
          <div
            className={`room-handoff-artifact accent-${handoffArc.accent}`}
            data-testid="workflow-handoff-artifact"
            style={{ left: `${arcMid.x}%`, top: `${arcMid.y}%` }}
            aria-hidden="true"
          >
            <span className="artifact-icon-orb">
              {handoffArc.artifactType === 'crystal' && <Diamond size={12} />}
              {handoffArc.artifactType === 'spec' && <FileCode2 size={12} />}
              {handoffArc.artifactType === 'deploy_beam' && (
                <Rocket size={12} />
              )}
            </span>
            <span className="artifact-label">{handoffArc.label}</span>
          </div>
        )}

        {/* Holographic PR Cube (Highlighted on Energy Arc during PR Review / QA CI, Docked near Workstations otherwise) */}
        <button
          type="button"
          className={`room-pr-cube-beacon${
            isPrArcStage ? ' is-arc-active' : ' is-docked'
          }`}
          data-testid="pr-handoff-pill"
          style={
            isPrArcStage && arcMid
              ? { left: `${arcMid.x}%`, top: `${arcMid.y}%` }
              : { left: '71%', top: '18%' }
          }
          onClick={onInspectPrHandoff}
          aria-label={`查看 PR #${activePrNumber}，状态 ${activePrCiLabel}`}
        >
          <span className="pr-holo-cube-icon" aria-hidden="true">
            <Box size={12} />
          </span>
          <span className="pr-handoff-badges">
            <span className="pr-handoff-num mono-value">
              <GitPullRequest size={10} aria-hidden="true" />
              PR #{activePrNumber}
            </span>
            <span className={`pr-handoff-ci tone-${activePrCiTone} mono-value`}>
              {activePrCiLabel}
            </span>
          </span>
        </button>

        {/* Layer 2: All 7 Permanent Transparent-Background Human Office Characters */}
        <div className="office-characters-layer">
          {PERMANENT_ORDER.map((loopId) => {
            const loop = loopById.get(loopId);
            const character = PERMANENT_OFFICE_CHARACTERS[loopId];
            if (!loop || !character) return null;

            const isStageActive =
              stageDef.activeRoles.includes(loop.id) ||
              workflow.activeRoles.includes(loop.id);

            const isClara = loop.id === CLARA_LOOP_ID;
            return (
              <CharacterSprite
                key={loop.id}
                loop={loop}
                character={character}
                stage={workflow.stage}
                isSelected={selectedLoopId === loop.id}
                isStageActive={isStageActive}
                isClaraCoordinator={isClara}
                isSyncPulsing={claraSyncPulse}
                positionOverride={isClara ? claraMotion.position : undefined}
                bubbleOverride={isClara ? claraMotion.bubble : undefined}
                claraMode={isClara ? claraMotion.mode : undefined}
                claraTargetLoopId={
                  isClara ? claraMotion.targetLoopId : undefined
                }
                isClaraWalkingOverride={isClara ? isClaraWalking : undefined}
                taskCount={taskCountByLoop.get(loop.id) ?? 0}
                onSelect={() => onSelectLoop(loop.id)}
              />
            );
          })}

          {/* Layer 3: Dynamic Temporary Collaborators Entering / Collaborating / Exiting */}
          {activeTempCollaborators.map((collab) => {
            const pos =
              collab.stagePositions[workflow.stage] ?? collab.entrancePosition;
            const bubble =
              collab.stageBubbles[workflow.stage] ?? collab.statusBubble;
            const isSelected = selectedCollaboratorId === collab.id;
            const isExiting = stageDef.collaboratorPresence === 'exiting';

            return (
              <TempCollaboratorSprite
                key={collab.id}
                collab={collab}
                pos={pos}
                bubble={bubble}
                isSelected={isSelected}
                isExiting={isExiting}
                onSelect={() => onSelectCollaborator(collab.id)}
              />
            );
          })}
        </div>
      </div>

      {/* 7-Stage Requirement Workflow Progress Bar */}
      <nav
        className="workflow-progress-bar"
        data-testid="workflow-progress-bar"
        aria-label="7 阶段需求全流程进度条"
      >
        <div className="workflow-progress-header">
          <span className="workflow-progress-current">
            <Sparkles size={12} className="text-cyan" aria-hidden="true" />
            <span>
              Stage {stageDef.stepNumber}/7 · {stageDef.label}
            </span>
          </span>
          <span
            className="workflow-handoff-direction mono-value"
            data-testid="workflow-handoff-direction"
          >
            {stageDef.handoffLabel}
          </span>
        </div>

        <ol className="workflow-steps-track">
          {WORKFLOW_STAGES.map((item, idx) => {
            const isCurrent = item.id === workflow.stage;
            const isCompleted = idx < workflow.stageIndex;
            return (
              <li
                key={item.id}
                className={`workflow-step-item${isCurrent ? ' is-current' : ''}${
                  isCompleted ? ' is-completed' : ''
                }`}
              >
                <button
                  type="button"
                  data-testid={`workflow-stage-${item.id}`}
                  className="workflow-step-btn"
                  aria-current={isCurrent ? 'step' : undefined}
                  onClick={() => onSelectStage(item.id)}
                  title={`${item.stepNumber}. ${item.label}（${item.handoffLabel}）`}
                >
                  <span className="workflow-step-node mono-value">
                    {isCompleted ? (
                      <Check size={10} aria-hidden="true" />
                    ) : (
                      item.stepNumber
                    )}
                  </span>
                  <span className="workflow-step-label">{item.shortLabel}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
    </div>
  );
}
