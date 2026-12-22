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
const CLARA_WALK_STEP_MS = 950;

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
  isClaraWalking?: boolean;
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
  isClaraWalking = false,
  taskCount,
  onSelect,
}: CharacterSpriteProps) {
  const pos = positionOverride ?? character.stagePositions[stage];
  const bubbleText = bubbleOverride ?? character.stageBubbles[stage];
  const isGateRole = character.zone === 'gates';
  const showBubble = isStageActive || isClaraCoordinator;

  return (
    <button
      type="button"
      data-testid={`office-character-${loop.id}`}
      data-x={pos.x}
      data-y={pos.y}
      data-sync-pulsing={
        isClaraCoordinator ? (isSyncPulsing ? 'true' : 'false') : undefined
      }
      data-clara-mode={isClaraCoordinator ? claraMode : undefined}
      data-clara-target={
        isClaraCoordinator && claraTargetLoopId ? claraTargetLoopId : undefined
      }
      data-clara-walking={
        isClaraCoordinator ? (isClaraWalking ? 'true' : 'false') : undefined
      }
      className={`office-sprite accent-${character.accent}${
        isSelected ? ' is-selected' : ''
      }${isStageActive ? ' is-stage-active' : ''}${
        isGateRole ? ' is-gate-role' : ''
      }${isClaraCoordinator ? ' is-clara-coordinator' : ''}${
        isClaraCoordinator && isSyncPulsing ? ' is-sync-pulsing' : ''
      }${isClaraCoordinator && isClaraWalking ? ' is-clara-walking' : ''}${
        isClaraCoordinator && claraMode === 'responding'
          ? ' is-clara-responding'
          : ''
      }`}
      style={{
        left: `${pos.x}%`,
        top: `${pos.y}%`,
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
        <img
          src={character.avatarSrc}
          alt={`${loop.name} 3D Q版骨架角色`}
          className="office-sprite-img"
          loading="eager"
          decoding="async"
        />
      </span>

      <span className="sprite-nameplate">
        <span className="sprite-name">{character.displayName}</span>
        <span className="sprite-task-count mono-value">{taskCount}</span>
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
        y: Math.max(13, Math.min(handoffArc.from.y, handoffArc.to.y) - 14),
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

          {/* Sleek translucent frosted-glass vertical divider (Conference | Workstations) */}
          <line
            x1="435"
            y1="44"
            x2="435"
            y2="322"
            stroke="url(#frosted-divider-v)"
            strokeWidth="2"
          />
          <rect
            x="431"
            y="64"
            width="8"
            height="236"
            rx="4"
            fill="rgba(148, 163, 184, 0.05)"
          />

          {/* Sleek translucent frosted-glass horizontal divider (Main Floor | Quality Gate Terminals) */}
          <line
            x1="48"
            y1="348"
            x2="952"
            y2="348"
            stroke="url(#frosted-divider-h)"
            strokeWidth="1.6"
          />
          <rect
            x="76"
            y="344"
            width="848"
            height="8"
            rx="4"
            fill="rgba(148, 163, 184, 0.04)"
          />

          {/* Isometric Dual-Monitor Dev Workstation Desk (top-center-right) */}
          <g className="room-desk-prop" opacity="0.92">
            <polygon
              points="528,128 632,128 648,154 512,154"
              fill="rgba(18, 24, 38, 0.85)"
              stroke="rgba(76, 215, 246, 0.32)"
              strokeWidth="1.1"
            />
            {/* Dual monitors */}
            <rect
              x="544"
              y="102"
              width="32"
              height="20"
              rx="3"
              fill="rgba(6, 182, 212, 0.16)"
              stroke="rgba(76, 215, 246, 0.55)"
              strokeWidth="1"
            />
            <rect
              x="582"
              y="102"
              width="32"
              height="20"
              rx="3"
              fill="rgba(139, 92, 246, 0.16)"
              stroke="rgba(167, 139, 250, 0.5)"
              strokeWidth="1"
            />
          </g>

          {/* Isometric Dual-Monitor QA Workstation Desk (top-right) */}
          <g className="room-desk-prop" opacity="0.92">
            <polygon
              points="788,128 892,128 908,154 772,154"
              fill="rgba(18, 24, 38, 0.85)"
              stroke="rgba(52, 211, 153, 0.34)"
              strokeWidth="1.1"
            />
            <rect
              x="804"
              y="102"
              width="32"
              height="20"
              rx="3"
              fill="rgba(16, 185, 129, 0.16)"
              stroke="rgba(52, 211, 153, 0.55)"
              strokeWidth="1"
            />
            <rect
              x="842"
              y="102"
              width="32"
              height="20"
              rx="3"
              fill="rgba(6, 182, 212, 0.16)"
              stroke="rgba(76, 215, 246, 0.5)"
              strokeWidth="1"
            />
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

        {/* Layer 2: All 7 Permanent Transparent-Background Skeleton Characters */}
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
                isClaraWalking={isClara ? isClaraWalking : false}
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
              <button
                key={collab.id}
                type="button"
                data-testid={`temp-collaborator-${collab.id}`}
                data-x={pos.x}
                data-y={pos.y}
                className={`office-sprite is-temp-collaborator accent-${collab.accent}${
                  isSelected ? ' is-selected' : ''
                }${isExiting ? ' is-exiting' : ' is-stage-active'}`}
                style={{
                  left: `${pos.x}%`,
                  top: `${pos.y}%`,
                }}
                aria-pressed={isSelected}
                aria-label={`临时协作者 ${collab.name}，由${collab.dispatchedByName}派发，${bubble}`}
                onClick={() => onSelectCollaborator(collab.id)}
              >
                <span className="sprite-speech-bubble is-visible" aria-hidden="true">
                  <span className="temp-bubble-tag">临时支援</span>
                  <span className="sprite-speech-text">{bubble}</span>
                </span>

                <span className="sprite-figure-wrap">
                  <span className="sprite-floor-glow" aria-hidden="true" />
                  <img
                    src={collab.avatarSrc}
                    alt={`${collab.name} 3D Q版骨架临时协作者`}
                    className="office-sprite-img"
                    loading="eager"
                    decoding="async"
                  />
                </span>

                <span className="sprite-nameplate is-temp">
                  <span className="sprite-name">{collab.name}</span>
                </span>
              </button>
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
