import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Box,
  Check,
  Compass,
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
import { HumanCharacter3D, type HumanPosture } from './HumanCharacter3D';
import { OfficeDioramaSvg } from './OfficeDioramaSvg';
import {
  AMBIENT_STROLL_3D,
  CLARA_PATROL_3D,
  PERMANENT_STAGE_POSES_3D,
  TEMP_COLLABORATOR_POSES_3D,
} from './office3d/officeLayout';
import {
  isWebGLSupported,
  ThreeOfficeCanvas,
  type OfficeCharacter3DInput,
  type ProjectedBadgePosition,
} from './office3d/ThreeOfficeCanvas';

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
    x: 56,
    y: 93,
    label: 'Web Accessibility · WCAG AA ✓',
    shortMetric: 'WCAG AA',
    accent: 'emerald' as const,
  },
  {
    loopId: '6q03Q_Kh-H4',
    x: 76,
    y: 84,
    label: 'Performance · LCP 0.8s',
    shortMetric: 'LCP 0.8s',
    accent: 'cyan' as const,
  },
  {
    loopId: 'Z5RnqIOqgY4',
    x: 90,
    y: 93,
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
const AMBIENT_STROLL_INTERVAL_MS = 5400;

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
  isWebGLActive: boolean;
  buttonRef?: (el: HTMLButtonElement | null) => void;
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
  isWebGLActive,
  buttonRef,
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
  const showBubble = isClaraCoordinator || isSelected;

  const initialFacing: 'left' | 'right' =
    character.roleKey === 'perf' || character.roleKey === 'sec'
      ? 'left'
      : 'right';

  const motion = useCharacterMotion(
    pos.x,
    pos.y,
    isClaraCoordinator ? CLARA_WALK_STEP_MS : CHARACTER_WALK_STEP_MS,
    false,
    initialFacing,
  );
  const isWalking = isClaraCoordinator
    ? (isClaraWalkingOverride ?? motion.isWalking)
    : motion.isWalking;

  const activePosture: HumanPosture = isWalking
    ? 'walking'
    : character.roleKey === 'a11y' && stage === 'gate_audit'
      ? 'standing'
      : character.defaultPosture;

  // Natural Y-order depth sorting so foreground characters layer cleanly in front of background ones
  const depthZIndex =
    Math.round(pos.y * 0.45) +
    (isSelected ? 45 : isClaraCoordinator ? 18 : isStageActive ? 10 : 4);

  return (
    <button
      ref={buttonRef}
      type="button"
      data-testid={`office-character-${loop.id}`}
      data-x={pos.x}
      data-y={pos.y}
      data-walking={isWalking ? 'true' : 'false'}
      data-facing={motion.facing}
      data-posture={activePosture}
      data-role-key={character.roleKey}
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
        isWebGLActive ? ' is-webgl-hud-badge' : ''
      }${isSelected ? ' is-selected' : ''}${
        isStageActive ? ' is-stage-active' : ''
      }${isGateRole ? ' is-gate-role' : ''}${isWalking ? ' is-walking' : ''}${
        activePosture === 'seated' ? ' is-seated' : ''
      }${isClaraCoordinator ? ' is-clara-coordinator' : ''}${
        isClaraCoordinator && isSyncPulsing ? ' is-sync-pulsing' : ''
      }${isClaraCoordinator && isWalking ? ' is-clara-walking' : ''}${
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

      {!isWebGLActive ? (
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
          <span className={`sprite-facing-wrap is-facing-${motion.facing}`}>
            <HumanCharacter3D
              role={character.roleKey}
              posture={activePosture}
            />
          </span>
        </span>
      ) : (
        isClaraCoordinator && (
          <span
            className="sr-only"
            data-testid="clara-sync-pulse-ring"
            aria-hidden="true"
          />
        )
      )}

      <span className="sprite-nameplate">
        <img
          src={character.avatarSrc}
          alt={`${loop.name} 2.5D 办公室成员`}
          className="sprite-nameplate-avatar"
          loading="eager"
          decoding="async"
        />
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
  isWebGLActive: boolean;
  buttonRef?: (el: HTMLButtonElement | null) => void;
  onSelect: () => void;
}

function TempCollaboratorSprite({
  collab,
  pos,
  bubble,
  isSelected,
  isExiting,
  isWebGLActive,
  buttonRef,
  onSelect,
}: TempCollaboratorSpriteProps) {
  const motion = useCharacterMotion(
    pos.x,
    pos.y,
    CHARACTER_WALK_STEP_MS,
    true,
    collab.roleKey === 'qa-eng' ? 'left' : 'right',
  );
  const activePosture: HumanPosture =
    motion.isWalking || isExiting ? 'walking' : collab.defaultPosture;
  const depthZIndex = Math.round(pos.y * 0.45) + (isSelected ? 45 : 14);

  return (
    <button
      ref={buttonRef}
      type="button"
      data-testid={`temp-collaborator-${collab.id}`}
      data-x={pos.x}
      data-y={pos.y}
      data-walking={motion.isWalking ? 'true' : 'false'}
      data-facing={motion.facing}
      data-posture={activePosture}
      data-role-key={collab.roleKey}
      className={`office-sprite is-temp-collaborator accent-${collab.accent}${
        isWebGLActive ? ' is-webgl-hud-badge' : ''
      }${isSelected ? ' is-selected' : ''}${
        isExiting ? ' is-exiting' : ' is-stage-active'
      }${motion.isWalking ? ' is-walking' : ''}${
        activePosture === 'seated' ? ' is-seated' : ''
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
      <span
        className={`sprite-speech-bubble${isSelected ? ' is-visible' : ''}`}
        aria-hidden="true"
      >
        <span className="temp-bubble-tag">临时支援</span>
        <span className="sprite-speech-text">{bubble}</span>
      </span>

      {!isWebGLActive && (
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
            <HumanCharacter3D role={collab.roleKey} posture={activePosture} />
          </span>
        </span>
      )}

      <span className="sprite-nameplate is-temp">
        <img
          src={collab.avatarSrc}
          alt={`${collab.name} 2.5D 临时协作者`}
          className="sprite-nameplate-avatar"
          loading="eager"
          decoding="async"
        />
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
  // Execution specialists not currently dispatched still occupy their ambient stations so all 10 roles remain alive
  const ambientResidents = TEMPORARY_COLLABORATORS.filter(
    (collab) => !stageDef.activeTempIds.includes(collab.id),
  );
  const showEntranceGlow =
    stageDef.collaboratorPresence === 'active' ||
    stageDef.collaboratorPresence === 'exiting';

  const handoffArc = stageDef.handoffArc;
  const arcMid = handoffArc
    ? {
        x: (handoffArc.from.x + handoffArc.to.x) / 2,
        y: Math.max(14, Math.min(handoffArc.from.y, handoffArc.to.y) - 16),
      }
    : null;

  const isPrArcStage =
    workflow.stage === 'pr_review' || workflow.stage === 'qa_ci';

  // Clara animation state machine + ambient strolling tick for Dev Lead & QA Lead
  const [patrolIndex, setPatrolIndex] = useState(0);
  const [strollTick, setStrollTick] = useState(0);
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

  // Ambient strolling for Dev Lead & Test Lead during routine office mode
  useEffect(() => {
    if (!isAmbientIdlePatrol) return;
    const timer = window.setInterval(() => {
      setStrollTick((prev) => prev + 1);
    }, AMBIENT_STROLL_INTERVAL_MS);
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

  // WebGL 3D state, camera reset token, and 60fps DOM-ref badge projection
  const [isWebGLActive, setIsWebGLActive] = useState<boolean>(() =>
    isWebGLSupported(),
  );
  const [resetCameraToken, setResetCameraToken] = useState(0);
  const badgeRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const registerBadgeRef = useCallback(
    (id: string) => (el: HTMLButtonElement | null) => {
      if (el) {
        badgeRefs.current.set(id, el);
      } else {
        badgeRefs.current.delete(id);
      }
    },
    [],
  );

  const handleProjectBadges = useCallback(
    (positions: Map<string, ProjectedBadgePosition>) => {
      positions.forEach((p, id) => {
        const el = badgeRefs.current.get(id);
        if (!el) return;
        el.style.left = `${p.xPct.toFixed(2)}%`;
        el.style.top = `${p.yPct.toFixed(2)}%`;
        el.style.opacity = p.visible ? '1' : '0';
      });
    },
    [],
  );

  const handleSelect3DCharacter = useCallback(
    (id: string, kind: 'loop' | 'temp' | 'ambient') => {
      if (kind === 'loop') {
        onSelectLoop(id);
      } else if (kind === 'temp') {
        onSelectCollaborator(id);
      } else {
        const resident = TEMPORARY_COLLABORATORS.find(
          (item) => `ambient-${item.id}` === id,
        );
        if (resident) {
          onSelectLoop(resident.dispatchedByLoopId);
        }
      }
    },
    [onSelectLoop, onSelectCollaborator],
  );

  // Build unified 3D character targets for all 10 articulated human roles
  const characters3D = useMemo<OfficeCharacter3DInput[]>(() => {
    const list: OfficeCharacter3DInput[] = [];

    for (const loopId of PERMANENT_ORDER) {
      const character = PERMANENT_OFFICE_CHARACTERS[loopId];
      if (!character) continue;
      const isClara = loopId === CLARA_LOOP_ID;

      let targetPose =
        PERMANENT_STAGE_POSES_3D[loopId]?.[workflow.stage] ?? {
          position: { x: 0, y: 0, z: 0 },
          yaw: 0,
        };

      if (isClara) {
        if (
          claraMotion.targetLoopId &&
          (claraMotion.mode === 'patrolling' || summonedDepartmentId || isIssueAlert)
        ) {
          targetPose =
            CLARA_PATROL_3D[claraMotion.targetLoopId] ?? targetPose;
        }
      } else if (isAmbientIdlePatrol && AMBIENT_STROLL_3D[loopId]) {
        const strolls = AMBIENT_STROLL_3D[loopId]!;
        const offset = character.roleKey === 'qa-lead' ? 1 : 0;
        targetPose = strolls[(strollTick + offset) % strolls.length];
      }

      list.push({
        id: loopId,
        role: character.roleKey,
        kind: 'loop',
        targetPose,
        defaultPosture: character.defaultPosture,
        isSelected: selectedLoopId === loopId,
        isSyncPulsing: isClara && claraSyncPulse,
      });
    }

    for (const collab of activeTempCollaborators) {
      const poseSpec = TEMP_COLLABORATOR_POSES_3D[collab.id];
      if (!poseSpec) continue;
      const isExiting = stageDef.collaboratorPresence === 'exiting';
      list.push({
        id: collab.id,
        role: collab.roleKey,
        kind: 'temp',
        targetPose: isExiting ? poseSpec.entrance : poseSpec.station,
        defaultPosture: collab.defaultPosture,
        isSelected: selectedCollaboratorId === collab.id,
      });
    }

    for (const resident of ambientResidents) {
      const poseSpec = TEMP_COLLABORATOR_POSES_3D[resident.id];
      if (!poseSpec) continue;
      list.push({
        id: `ambient-${resident.id}`,
        role: resident.roleKey,
        kind: 'ambient',
        targetPose: poseSpec.station,
        defaultPosture: resident.defaultPosture,
        isSelected: false,
      });
    }

    return list;
  }, [
    workflow.stage,
    claraMotion.targetLoopId,
    claraMotion.mode,
    summonedDepartmentId,
    isIssueAlert,
    isAmbientIdlePatrol,
    strollTick,
    selectedLoopId,
    claraSyncPulse,
    activeTempCollaborators,
    stageDef.collaboratorPresence,
    selectedCollaboratorId,
    ambientResidents,
  ]);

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

      {/* Unified 3D WebGL Studio Stage (with graceful non-WebGL fallback) */}
      <div
        className={`virtual-office-stage stage-${workflow.stage}${
          isWebGLActive ? ' is-webgl-mode' : ' is-fallback-mode'
        }`}
        data-testid="virtual-office-stage"
        data-stage={workflow.stage}
        data-render-mode={isWebGLActive ? 'webgl3d' : 'fallback2d'}
        role="region"
        aria-label="需求全流程驱动的一体式 3D 虚拟办公室主舞台"
      >
        {/* Layer 1: True Three.js / WebGL 3D Studio Scene OR graceful non-WebGL SVG fallback */}
        {isWebGLActive ? (
          <ThreeOfficeCanvas
            characters={characters3D}
            stage={workflow.stage}
            claraTetherTargetId={
              claraMotion.showTether ? claraMotion.targetLoopId : null
            }
            resetCameraToken={resetCameraToken}
            onSelectCharacter={handleSelect3DCharacter}
            onProjectBadges={handleProjectBadges}
            onWebGLStatusChange={setIsWebGLActive}
          />
        ) : (
          <OfficeDioramaSvg stage={workflow.stage} />
        )}

        {/* Camera Controls & Reset View HUD */}
        <div className="office-camera-hud" data-testid="office-camera-hud">
          <span className="office-webgl-pill mono-value">
            <Compass size={11} aria-hidden="true" />
            <span>{isWebGLActive ? 'Three.js 3D 实景' : '2.5D 兼容视图'}</span>
          </span>
          {isWebGLActive && (
            <span className="office-camera-hint">拖拽旋转 · 滚轮缩放</span>
          )}
          <button
            type="button"
            data-testid="office-reset-camera-btn"
            className="office-reset-camera-btn"
            onClick={() => setResetCameraToken((prev) => prev + 1)}
            title="重置 3D 镜头至默认等距工作室视角"
          >
            <RotateCcw size={11} aria-hidden="true" />
            <span>复位视角</span>
          </button>
        </div>

        {/* Subtle Architectural HUD Badges */}
        <span
          className="room-ci-hud mono-value"
          data-testid="office-gates-ci-summary"
        >
          <ShieldCheck size={11} aria-hidden="true" />
          <span>{githubActionsSummary}</span>
        </span>

        {/* Far-Right Entrance Security Portal Glow */}
        <div
          className={`room-entrance-portal${showEntranceGlow ? ' is-active' : ''}`}
          aria-hidden="true"
        >
          <span className="entrance-portal-beam" />
        </div>

        {/* Center Glass Conference Room Subtle Table Sync Projection */}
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
          <span className="holo-table-caption mono-value">
            SYNC · {workflow.requirementId}
          </span>
        </div>

        {/* Three Quality Gate Telemetry Pills Anchored to Reference Stations */}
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

        {/* Clara On-Call Coordination Tether */}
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
                <stop offset="0%" stopColor="#22d3ee" />
                <stop offset="50%" stopColor="#f5c16c" />
                <stop offset="100%" stopColor="#34d399" />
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

        {/* Holographic PR Cube Beacon */}
        <button
          type="button"
          className={`room-pr-cube-beacon${
            isPrArcStage ? ' is-arc-active' : ' is-docked'
          }`}
          data-testid="pr-handoff-pill"
          style={
            isPrArcStage && arcMid
              ? { left: `${arcMid.x}%`, top: `${arcMid.y}%` }
              : { left: '39%', top: '26%' }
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

        {/* Layer 2: All 10 Semi-Realistic 3D Normal Human Office Characters */}
        <div className="office-characters-layer">
          {PERMANENT_ORDER.map((loopId) => {
            const loop = loopById.get(loopId);
            const character = PERMANENT_OFFICE_CHARACTERS[loopId];
            if (!loop || !character) return null;

            const isStageActive =
              stageDef.activeRoles.includes(loop.id) ||
              workflow.activeRoles.includes(loop.id);

            const isClara = loop.id === CLARA_LOOP_ID;

            // Ambient strolling for Dev Lead & QA Lead during idle office mode
            let ambientPosOverride: CharacterCoordinate | undefined;
            if (
              !isClara &&
              isAmbientIdlePatrol &&
              character.ambientStrollWaypoints &&
              character.ambientStrollWaypoints.length > 0
            ) {
              const offset = character.roleKey === 'qa-lead' ? 1 : 0;
              ambientPosOverride =
                character.ambientStrollWaypoints[
                  (strollTick + offset) % character.ambientStrollWaypoints.length
                ];
            }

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
                isWebGLActive={isWebGLActive}
                buttonRef={registerBadgeRef(loop.id)}
                positionOverride={
                  isClara ? claraMotion.position : ambientPosOverride
                }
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

          {/* Active Dispatched Temporary Collaborators */}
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
                isWebGLActive={isWebGLActive}
                buttonRef={registerBadgeRef(collab.id)}
                onSelect={() => onSelectCollaborator(collab.id)}
              />
            );
          })}

          {/* Ambient On-Duty Station Presence for Non-Dispatched Execution Roles (keeps all 10 roles alive) */}
          {ambientResidents.map((resident) => {
            const pos = resident.ambientStationPosition;
            const depthZIndex = Math.round(pos.y * 0.45) + 3;
            return (
              <button
                key={`ambient-${resident.id}`}
                ref={registerBadgeRef(`ambient-${resident.id}`)}
                type="button"
                data-testid={`ambient-resident-${resident.roleKey}`}
                data-posture={resident.defaultPosture}
                className={`office-sprite is-ambient-resident accent-${resident.accent}${
                  isWebGLActive ? ' is-webgl-hud-badge' : ''
                }${resident.defaultPosture === 'seated' ? ' is-seated' : ''}`}
                style={{
                  left: `${pos.x}%`,
                  top: `${pos.y}%`,
                  zIndex: depthZIndex,
                }}
                aria-label={`${resident.name}，在岗值守（${resident.stationLabel}），点击查看所属主管详情`}
                onClick={() => onSelectLoop(resident.dispatchedByLoopId)}
              >
                {!isWebGLActive && (
                  <span className="sprite-figure-wrap">
                    <span className="sprite-floor-glow" aria-hidden="true" />
                    <span
                      className={`sprite-facing-wrap is-facing-${
                        resident.roleKey === 'qa-eng' ? 'left' : 'right'
                      }`}
                    >
                      <HumanCharacter3D
                        role={resident.roleKey}
                        posture={resident.defaultPosture}
                      />
                    </span>
                  </span>
                )}
                <span className="sprite-nameplate is-ambient">
                  <span className="sprite-name">{resident.name}</span>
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
