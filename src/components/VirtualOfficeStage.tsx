import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import {
  Activity,
  ArrowRightLeft,
  ArrowUpRight,
  Box,
  Check,
  ChevronDown,
  Clock,
  Diamond,
  FileCode2,
  GitPullRequest,
  Keyboard,
  Pause,
  Play,
  Radio,
  Rocket,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { PERMANENT_LOOP_IDS } from '../../shared/loopRoster';
import { formatRelativeTime } from '../services/github';
import {
  formatRoleOverheadBubble,
  getRoleDisplayName,
  resolveRoleStateForCharacter,
} from '../services/workflowState';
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
import type { GitHubDataSource } from '../types/github';
import type { LoopAgent } from '../types/stitch';
import {
  resolveGateTerminalPills,
  type DerivedLoopTelemetry,
} from '../utils/liveLoopMetrics';
import type { OverviewMetricsData } from '../utils/metrics';
import type { WallScreensSnapshot } from '../three/screenTextures';
import type {
  CharacterCoordinate,
  ResolvedWorkflowState,
  WorkflowStageId,
} from '../types/workflow';
import {
  AMBIENT_STROLL_3D,
  CLARA_PATROL_3D,
  COLLABORATOR_STATIONS_3D,
  PERMANENT_STATIONS_3D,
} from '../three/officeLayout';
import {
  computeBreakCharacterState,
  resolveOfficeBreakMode,
  type OfficeModeOverride,
} from '../three/socialBreakMode';
import {
  getLifecyclePhaseById,
  getLifecyclePhaseIndex,
  LIFECYCLE_PHASES,
  RELEASE_CELEBRATION_BUBBLES,
  RELEASE_WRAPUP_DURATION_MS,
  resolveLifecyclePhase,
  type LifecyclePhaseId,
} from '../three/lifecycleChoreography';
import {
  evaluateHandoffExchange,
  EXCHANGE_TOTAL_DURATION_MS,
  RECEIVER_BEAT_DELAY_MS,
  resolveHandoffDialogueExchange,
  SENDER_BUBBLE_DURATION_MS,
  type ActiveSpeechBubble,
} from '../three/handoffDialogue';
import { isWebGLAvailable } from '../three/webglSupport';
import { useOverlayFocus } from '../hooks/useOverlayFocus';
import { formatLabelInName } from '../utils/accessibleName';
import {
  loadSoundPreference,
  playBubblePop,
  playReleaseCelebration,
  playStageSwitch,
  saveSoundPreference,
} from '../utils/soundEffects';
import {
  loadMotionPausePreference,
  saveMotionPausePreference,
} from '../utils/motionPreference';
import { CharacterAvatarBadge } from './CharacterAvatarBadge';
import type { HumanPosture } from './HumanCharacter3D';
import {
  getSyncOffice2DFallback,
  LazyHumanCharacter3D,
  LazyOfficeDioramaSvg,
} from './Office2DFallbackLoader';
import type { Office3DCharacterInput } from './Office3DCanvas';
import { Office3DSkeleton } from './Office3DSkeleton';

const LazyOffice3DCanvas = lazy(() =>
  import('./Office3DCanvas').then((mod) => ({ default: mod.Office3DCanvas })),
);

export interface BuildWallScreensSnapshotParams {
  workflow: Pick<
    ResolvedWorkflowState,
    | 'stage'
    | 'stageIndex'
    | 'stageLabel'
    | 'lifecyclePhase'
    | 'roles'
    | 'activeRoles'
    | 'source'
    | 'requirementId'
    | 'requirementTitle'
    | 'ciStatus'
  >;
  stageDef: {
    label: string;
    activeRoles: string[];
  };
  metrics?: OverviewMetricsData;
  isBreakMode: boolean;
  activePrCiTone: 'emerald' | 'cyan' | 'amber' | 'red' | 'slate';
  activePrCiLabel: string;
}

/**
 * Pure builder for the event-driven wall screens snapshot (productWall, meetingTv, perfWall).
 * When a pre-PR stage is active without explicit per-role `workflow.roles` entries, falls back
 * to `workflow.activeRoles` (or `stageDef.activeRoles` when empty) so the Product Command Wall
 * reflects active loops instead of `0 / 8 LOOPS`.
 */
export function buildWallScreensSnapshot({
  workflow,
  stageDef,
  metrics,
  isBreakMode,
  activePrCiTone,
  activePrCiLabel,
}: BuildWallScreensSnapshotParams): WallScreensSnapshot {
  const canUseActiveRoleFallback =
    !isBreakMode &&
    workflow.lifecyclePhase !== 'idle' &&
    (workflow.stage as string) !== 'idle';
  const fallbackActiveRoleIds = canUseActiveRoleFallback
    ? workflow.activeRoles.length > 0
      ? workflow.activeRoles
      : stageDef.activeRoles
    : [];
  const fallbackActiveRoleSet = new Set(fallbackActiveRoleIds);

  const stageProgressFallback = Math.round(
    ((workflow.stageIndex + 1) / WORKFLOW_STAGES.length) * 100,
  );
  const fallbackStageLabel = workflow.stageLabel || stageDef.label;

  const roleStatuses = PERMANENT_ORDER.map((loopId) => {
    const char = PERMANENT_OFFICE_CHARACTERS[loopId];
    const roleState = resolveRoleStateForCharacter(
      workflow.roles,
      loopId,
      char?.roleKey,
    );
    const isWorkingFromRoleState = Boolean(roleState && roleState.stage !== 'idle');
    const isWorkingFromFallback =
      !roleState &&
      canUseActiveRoleFallback &&
      (fallbackActiveRoleSet.has(loopId) ||
        (char?.roleKey ? fallbackActiveRoleSet.has(char.roleKey) : false));
    const isWorking = isWorkingFromRoleState || isWorkingFromFallback;

    return {
      roleId: char?.roleKey ?? loopId,
      name: char?.displayName ?? loopId,
      isWorking,
      stageLabel: isWorking
        ? isWorkingFromRoleState && roleState
          ? roleState.stageLabel
          : fallbackStageLabel
        : '待命',
      progress: isWorking
        ? isWorkingFromRoleState && roleState
          ? roleState.progress
          : stageProgressFallback
        : 0,
    };
  });

  const activeWorkingRoles = roleStatuses.filter((r) => r.isWorking).length;
  const isSynced =
    workflow.source === 'live_github' ||
    workflow.source === 'edge_asset' ||
    Boolean(metrics?.isLiveMetrics);

  const overallProgress =
    activeWorkingRoles > 0
      ? Math.round(
          roleStatuses
            .filter((r) => r.isWorking)
            .reduce((sum, r) => sum + r.progress, 0) / activeWorkingRoles,
        )
      : metrics?.sprintProgress ?? stageProgressFallback;

  const latestBuildStatus: WallScreensSnapshot['latestBuildStatus'] =
    workflow.ciStatus === 'failing' || activePrCiTone === 'red'
      ? 'failing'
      : workflow.ciStatus === 'running' || activePrCiTone === 'cyan'
        ? 'running'
        : workflow.ciStatus === 'passing' || activePrCiTone === 'emerald'
          ? 'passing'
          : 'idle';

  return {
    requirementId: workflow.requirementId || 'SLOOP',
    requirementTitle: workflow.requirementTitle || '',
    overallProgress,
    prMergeRate: metrics?.prMergeRate ?? 0,
    openPrCount: metrics?.openPrCount ?? 0,
    mergedPrCount: metrics?.mergedPrCount ?? 0,
    activeWorkingRoles,
    totalRoles: roleStatuses.length,
    isSynced,
    roles: roleStatuses,
    stageLabel: isBreakMode ? '茶歇待机中' : workflow.stageLabel || stageDef.label,
    ciPassRate: metrics?.ciPassRate ?? (latestBuildStatus === 'failing' ? 0 : 100),
    latestBuildStatus,
    latestBuildLabel: activePrCiLabel || 'STANDBY',
    efficiencyIndex: metrics?.efficiencyIndex ?? 0,
    passingCiCount: metrics?.passingCiCount ?? 0,
    totalCiPipelines: metrics?.totalCiPipelines ?? 0,
  };
}

interface Office3DErrorBoundaryProps {
  onError: (error: Error) => void;
  fallback: ReactNode;
  children: ReactNode;
}

interface Office3DErrorBoundaryState {
  hasError: boolean;
}

class Office3DErrorBoundary extends Component<
  Office3DErrorBoundaryProps,
  Office3DErrorBoundaryState
> {
  state: Office3DErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): Office3DErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    this.props.onError(error);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

function OfficeDioramaFallback({ stage }: { stage: WorkflowStageId }) {
  const syncFallback = getSyncOffice2DFallback();
  if (syncFallback) {
    const SyncDiorama = syncFallback.OfficeDioramaSvg;
    return <SyncDiorama stage={stage} />;
  }
  return (
    <Suspense fallback={<Office3DSkeleton />}>
      <LazyOfficeDioramaSvg stage={stage} />
    </Suspense>
  );
}

function HumanCharacterFallback({
  role,
  posture,
}: {
  role: PermanentOfficeCharacter['roleKey'] | (typeof TEMPORARY_COLLABORATORS)[number]['roleKey'];
  posture: HumanPosture;
}) {
  const syncFallback = getSyncOffice2DFallback();
  if (syncFallback) {
    const SyncHuman = syncFallback.HumanCharacter3D;
    return <SyncHuman role={role} posture={posture} />;
  }
  return (
    <Suspense fallback={null}>
      <LazyHumanCharacter3D role={role} posture={posture} />
    </Suspense>
  );
}

interface VirtualOfficeStageProps {
  loops: LoopAgent[];
  selectedLoopId: string | 'ALL';
  selectedCollaboratorId: string | null;
  workflow: ResolvedWorkflowState;
  metrics?: OverviewMetricsData;
  githubSource?: GitHubDataSource;
  loopTelemetryById?: Map<string, DerivedLoopTelemetry>;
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
  singleKeyShortcutsEnabled?: boolean;
  onToggleSingleKeyShortcuts?: () => void;
  onSelectLoop: (loopId: string) => void;
  onSelectCollaborator: (collaboratorId: string) => void;
  onClearSelection?: () => void;
  onOpenInspectedTask?: () => void;
  inspectedTaskId?: string | null;
  onInspectPrHandoff?: () => void;
}

const PERMANENT_ORDER = [...PERMANENT_LOOP_IDS];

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
const BREAK_CHAT_INTERVAL_MS = 4600;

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
  enabled = true,
): CharacterMotionState {
  const [isWalking, setIsWalking] = useState(enabled && walkOnMount);
  const [facing, setFacing] = useState<'left' | 'right'>(initialFacing);
  const prevPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!enabled || !walkOnMount) return;
    const timer = window.setTimeout(() => {
      setIsWalking(false);
    }, walkDurationMs);
    return () => window.clearTimeout(timer);
    // Run only on mount when walkOnMount is enabled
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!enabled) {
      prevPosRef.current = { x, y };
      return;
    }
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
  }, [x, y, walkDurationMs, enabled]);

  return { isWalking: enabled ? isWalking : false, facing };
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
  isWorkingRole?: boolean;
  claraMode?: 'patrolling' | 'responding';
  claraTargetLoopId?: string | null;
  isClaraWalkingOverride?: boolean;
  renderSvgFigure?: boolean;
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
  isWorkingRole = false,
  claraMode,
  claraTargetLoopId,
  isClaraWalkingOverride,
  renderSvgFigure = true,
  taskCount,
  onSelect,
}: CharacterSpriteProps) {
  const pos = positionOverride ?? character.stagePositions[stage];
  const bubbleText = bubbleOverride ?? character.stageBubbles[stage];
  const isGateRole = character.zone === 'gates';
  const showBubble = isClaraCoordinator || isSelected || isWorkingRole;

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
    <>
      <button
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
          isSelected ? ' is-selected' : ''
        }${isStageActive ? ' is-stage-active' : ''}${
          isGateRole ? ' is-gate-role' : ''
        }${isWalking ? ' is-walking' : ''}${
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
        aria-label={formatLabelInName([character.displayName, taskCount])}
        aria-describedby={`office-character-desc-${loop.id}`}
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
          {renderSvgFigure && (
            <span className={`sprite-facing-wrap is-facing-${motion.facing}`}>
              <HumanCharacterFallback
                role={character.roleKey}
                posture={activePosture}
              />
            </span>
          )}
        </span>

        <span className="sprite-nameplate">
          <CharacterAvatarBadge
            roleKey={character.roleKey}
            accent={character.accent}
            label={`${loop.name} 2.5D 办公室成员`}
            className="sprite-nameplate-avatar"
          />
          <span className="sprite-name">{character.displayName}</span>{' '}
          <span className="sprite-task-count mono-value">{taskCount}</span>
        </span>
      </button>
      <span id={`office-character-desc-${loop.id}`} className="sr-only">
        {`${loop.name} (${loop.id})，${character.roleTitle}，${character.stationLabel}，${bubbleText}，${taskCount} 项任务，点击查看详情`}
      </span>
    </>
  );
}

interface TempCollaboratorSpriteProps {
  collab: (typeof TEMPORARY_COLLABORATORS)[number];
  pos: CharacterCoordinate;
  bubble: string;
  isSelected: boolean;
  isExiting: boolean;
  renderSvgFigure?: boolean;
  onSelect: () => void;
}

function TempCollaboratorSprite({
  collab,
  pos,
  bubble,
  isSelected,
  isExiting,
  renderSvgFigure = true,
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
    <>
      <button
        type="button"
        data-testid={`temp-collaborator-${collab.id}`}
        data-x={pos.x}
        data-y={pos.y}
        data-walking={motion.isWalking ? 'true' : 'false'}
        data-facing={motion.facing}
        data-posture={activePosture}
        data-role-key={collab.roleKey}
        className={`office-sprite is-temp-collaborator accent-${collab.accent}${
          isSelected ? ' is-selected' : ''
        }${isExiting ? ' is-exiting' : ' is-stage-active'}${
          motion.isWalking ? ' is-walking' : ''
        }${activePosture === 'seated' ? ' is-seated' : ''}`}
        style={{
          left: `${pos.x}%`,
          top: `${pos.y}%`,
          zIndex: depthZIndex,
        }}
        aria-pressed={isSelected}
        aria-label={formatLabelInName(collab.name)}
        aria-describedby={`temp-collab-desc-${collab.id}`}
        onClick={onSelect}
      >
        <span
          className={`sprite-speech-bubble${isSelected ? ' is-visible' : ''}`}
          aria-hidden="true"
        >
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
          {renderSvgFigure && (
            <span className={`sprite-facing-wrap is-facing-${motion.facing}`}>
              <HumanCharacterFallback role={collab.roleKey} posture={activePosture} />
            </span>
          )}
        </span>

        <span className="sprite-nameplate is-temp">
          <CharacterAvatarBadge
            roleKey={collab.roleKey}
            accent={collab.accent}
            label={`${collab.name} 2.5D 临时协作者`}
            className="sprite-nameplate-avatar"
          />
          <span className="sprite-name">{collab.name}</span>
        </span>
      </button>
      <span id={`temp-collab-desc-${collab.id}`} className="sr-only">
        {`临时协作者，由${collab.dispatchedByName}派发，${bubble}`}
      </span>
    </>
  );
}

export function VirtualOfficeStage({
  loops,
  selectedLoopId,
  selectedCollaboratorId,
  workflow,
  metrics,
  githubSource = 'demo',
  loopTelemetryById,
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
  singleKeyShortcutsEnabled = true,
  onToggleSingleKeyShortcuts,
  onSelectLoop,
  onSelectCollaborator,
  onClearSelection,
  onOpenInspectedTask,
  inspectedTaskId = null,
  onInspectPrHandoff,
}: VirtualOfficeStageProps) {
  const stageDef =
    WORKFLOW_STAGES.find((item) => item.id === workflow.stage) ??
    WORKFLOW_STAGES[0];
  const loopById = useMemo(
    () => new Map(loops.map((loop) => [loop.id, loop])),
    [loops],
  );

  const activeTempCollaborators = useMemo(
    () =>
      TEMPORARY_COLLABORATORS.filter((collab) =>
        stageDef.activeTempIds.includes(collab.id),
      ),
    [stageDef.activeTempIds],
  );
  // Execution specialists not currently dispatched still occupy their ambient stations so all 10 roles remain alive
  const ambientResidents = useMemo(
    () =>
      TEMPORARY_COLLABORATORS.filter(
        (collab) => !stageDef.activeTempIds.includes(collab.id),
      ),
    [stageDef.activeTempIds],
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

  // Clara animation state machine + ambient strolling tick + autonomous Social/Break Mode
  const [patrolIndex, setPatrolIndex] = useState(0);
  const [strollTick, setStrollTick] = useState(0);
  const [breakTick, setBreakTick] = useState(0);
  const [officeModeOverride, setOfficeModeOverride] =
    useState<OfficeModeOverride>('auto');
  const [releaseWrapupComplete, setReleaseWrapupComplete] = useState(false);
  const [isClaraWalking, setIsClaraWalking] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() =>
    loadSoundPreference(),
  );
  const [showShortcutsHelp, setShowShortcutsHelp] = useState(false);
  const [showSubstepPopover, setShowSubstepPopover] = useState(false);
  const substepAnchorRef = useRef<HTMLDivElement | null>(null);
  const substepTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [cameraResetNonce, setCameraResetNonce] = useState(0);
  const [stageAnnouncement, setStageAnnouncement] = useState('');
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [isMotionPaused, setIsMotionPaused] = useState<boolean>(() => {
    const saved = loadMotionPausePreference();
    if (saved !== null) return saved;
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    return false;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
      if (loadMotionPausePreference() === null) {
        setIsMotionPaused(event.matches);
      }
    };
    setPrefersReducedMotion(mq.matches);
    mq.addEventListener?.('change', handleChange);
    return () => mq.removeEventListener?.('change', handleChange);
  }, []);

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

  // Seamlessly return to work when a new task triggers or replay starts
  useEffect(() => {
    if (workflow.mode === 'task_driven' || isReplaying) {
      setOfficeModeOverride('auto');
    }
  }, [workflow.mode, isReplaying]);

  // Play a smooth "上线 (Release / Live)" wrap-up celebration beat on deploy_release
  // before smoothly transitioning characters (with staggered timing) into "待机 (Idle / Social Break Mode)".
  useEffect(() => {
    if (workflow.stage !== 'deploy_release' || isIssueAlert) {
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
  }, [workflow.stage, isIssueAlert, officeModeOverride]);

  const officeActivityMode = resolveOfficeBreakMode({
    override: officeModeOverride,
    stage: workflow.stage,
    workflowMode: workflow.mode,
    isReplaying,
    isIssueAlert,
    releaseWrapupComplete,
  });
  const isBreakMode = officeActivityMode === 'break';
  const lifecyclePhase: LifecyclePhaseId = resolveLifecyclePhase(
    workflow.stage,
    officeActivityMode,
  );
  const activeLifecyclePhase = getLifecyclePhaseById(lifecyclePhase);
  const lifecyclePhaseIndex = getLifecyclePhaseIndex(lifecyclePhase);
  const isReleaseBeat = lifecyclePhase === 'release';

  const activePhaseChildStages = useMemo(
    () =>
      activeLifecyclePhase.childStages
        .map((id) => WORKFLOW_STAGES.find((stage) => stage.id === id))
        .filter((stage): stage is (typeof WORKFLOW_STAGES)[number] => Boolean(stage)),
    [activeLifecyclePhase.childStages],
  );

  const gateTerminals = useMemo(
    () => resolveGateTerminalPills(workflow.gateway, githubSource),
    [workflow.gateway, githubSource],
  );

  // Close sub-step popover on outside click or Escape
  useEffect(() => {
    if (!showSubstepPopover) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        substepAnchorRef.current &&
        !substepAnchorRef.current.contains(event.target as Node)
      ) {
        setShowSubstepPopover(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setShowSubstepPopover(false);
        substepTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showSubstepPopover]);

  // Close sub-step popover if switching to idle (no child stages)
  useEffect(() => {
    if (activePhaseChildStages.length === 0 && showSubstepPopover) {
      setShowSubstepPopover(false);
    }
  }, [activePhaseChildStages.length, showSubstepPopover]);

  const handleSelectLifecyclePhase = (phaseId: LifecyclePhaseId) => {
    setShowSubstepPopover(false);
    if (phaseId === 'idle') {
      setOfficeModeOverride('break');
      return;
    }
    setOfficeModeOverride('auto');
    if (phaseId === 'release') {
      setReleaseWrapupComplete(false);
    }
    const targetDef = LIFECYCLE_PHASES.find((p) => p.id === phaseId);
    if (targetDef?.targetStage && targetDef.targetStage !== workflow.stage) {
      onSelectStage(targetDef.targetStage);
    }
  };

  const handleSelectSubstep = (stageId: WorkflowStageId) => {
    setOfficeModeOverride('auto');
    if (stageId === 'deploy_release') {
      setReleaseWrapupComplete(false);
    }
    onSelectStage(stageId);
    setShowSubstepPopover(false);
    substepTriggerRef.current?.focus();
  };

  const isAmbientIdlePatrol =
    !isBreakMode && !summonedDepartmentId && !isIssueAlert && !isActiveHandoff;

  // Rotate casual break-mode conversations & leisurely corridor strolling
  useEffect(() => {
    if (!isBreakMode || isMotionPaused || prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      setBreakTick((prev) => prev + 1);
    }, BREAK_CHAT_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isBreakMode, isMotionPaused, prefersReducedMotion]);

  useEffect(() => {
    if (!isAmbientIdlePatrol || isMotionPaused || prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      setPatrolIndex((prev) => (prev + 1) % CLARA_PATROL_LOOP.length);
    }, CLARA_PATROL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isAmbientIdlePatrol, isMotionPaused, prefersReducedMotion]);

  // Ambient strolling for Dev Lead & Test Lead during routine office mode
  useEffect(() => {
    if (!isAmbientIdlePatrol || isMotionPaused || prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      setStrollTick((prev) => prev + 1);
    }, AMBIENT_STROLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isAmbientIdlePatrol, isMotionPaused, prefersReducedMotion]);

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

  const [webglReady, setWebglReady] = useState<boolean>(() => isWebGLAvailable());
  const handleWebGLFatalError = useCallback(() => {
    setWebglReady(false);
  }, []);
  const prevClaraPosRef = useRef<string | null>(null);
  const claraPosSignature = `${claraMotion.position.x},${claraMotion.position.y}`;

  // 2D sprite walking timer is only needed in non-WebGL fallback mode; in 3D mode Office3DCanvas drives walking directly.
  useEffect(() => {
    if (webglReady) {
      prevClaraPosRef.current = claraPosSignature;
      return;
    }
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
  }, [claraPosSignature, webglReady]);

  const claraTetherTargetPos =
    claraMotion.showTether && claraMotion.targetLoopId
      ? PERMANENT_OFFICE_CHARACTERS[claraMotion.targetLoopId]?.stagePositions[
          workflow.stage
        ] ?? null
      : null;

  const claraPatrolStatus = claraMotion.patrolStatus;

  const handleSelect3DCharacter = useCallback(
    (
      id: string,
      kind: 'permanent' | 'temp' | 'ambient',
      dispatchedByLoopId?: string,
    ) => {
      if (kind === 'permanent') {
        onSelectLoop(id);
      } else if (kind === 'temp') {
        onSelectCollaborator(id);
      } else if (dispatchedByLoopId) {
        onSelectLoop(dispatchedByLoopId);
      }
    },
    [onSelectLoop, onSelectCollaborator],
  );

  // Crisp sequential two-beat Q&A speech bubble exchange (Sender -> Receiver "收到" -> Auto-dismiss)
  const handoffExchange = useMemo(
    () =>
      resolveHandoffDialogueExchange({
        stage: workflow.stage,
        isBreakMode,
        summonedDepartmentId,
        isIssueAlert,
        lastHandoff: workflow.lastHandoff,
      }),
    [
      workflow.stage,
      workflow.lastHandoff,
      isBreakMode,
      summonedDepartmentId,
      isIssueAlert,
    ],
  );

  const [activeBeatBubbles, setActiveBeatBubbles] = useState<
    Record<string, ActiveSpeechBubble>
  >({});

  useEffect(() => {
    if (!handoffExchange) {
      setActiveBeatBubbles({});
      return;
    }

    // Beat 1 (0ms): Sender speaks concise Chinese handoff/dispatch line
    setActiveBeatBubbles(evaluateHandoffExchange(handoffExchange, 0).activeBubbles);

    // Beat 2 (RECEIVER_BEAT_DELAY_MS): Receiver pops up concise acknowledgment ("收到...")
    const receiverTimer = window.setTimeout(() => {
      setActiveBeatBubbles(
        evaluateHandoffExchange(handoffExchange, RECEIVER_BEAT_DELAY_MS).activeBubbles,
      );
    }, RECEIVER_BEAT_DELAY_MS);

    // Sender finishes slightly after receiver responds
    const senderDismissTimer = window.setTimeout(() => {
      setActiveBeatBubbles(
        evaluateHandoffExchange(handoffExchange, SENDER_BUBBLE_DURATION_MS).activeBubbles,
      );
    }, SENDER_BUBBLE_DURATION_MS);

    // Final auto-dismiss: both bubbles cleared cleanly (no lingering/stuck bubbles)
    const completeTimer = window.setTimeout(() => {
      setActiveBeatBubbles(
        evaluateHandoffExchange(handoffExchange, EXCHANGE_TOTAL_DURATION_MS).activeBubbles,
      );
    }, EXCHANGE_TOTAL_DURATION_MS);

    return () => {
      window.clearTimeout(receiverTimer);
      window.clearTimeout(senderDismissTimer);
      window.clearTimeout(completeTimer);
    };
  }, [handoffExchange]);

  // Build 3D character descriptors for Three.js WebGL scene
  const characters3D = useMemo<Office3DCharacterInput[]>(() => {
    const list: Office3DCharacterInput[] = [];

    for (const loopId of PERMANENT_ORDER) {
      const loop = loopById.get(loopId);
      const character = PERMANENT_OFFICE_CHARACTERS[loopId];
      if (!loop || !character) continue;

      const isClara = loop.id === CLARA_LOOP_ID;
      let station =
        PERMANENT_STATIONS_3D[loopId]?.[workflow.stage] ??
        PERMANENT_STATIONS_3D[CLARA_LOOP_ID].intake_translate;
      let bubble = isClara ? claraMotion.bubble : character.stageBubbles[workflow.stage];
      let isSpeaking = false;
      let isWorkingRole = false;
      let speechBeatRole: ActiveSpeechBubble['role'] | undefined;
      let hasCoffeeCup = false;
      const roleState = resolveRoleStateForCharacter(
        workflow.roles,
        loop.id,
        character.roleKey,
      );

      if (isBreakMode) {
        const breakState = computeBreakCharacterState(loop.id, breakTick);
        if (breakState) {
          station = breakState.station;
          bubble = breakState.bubble ?? bubble;
          isSpeaking = breakState.isSpeaking;
          hasCoffeeCup = breakState.hasCoffeeCup;
        }
      } else if (isReleaseBeat) {
        // Release wrap-up celebration beat at stations before staggered stand-up to Idle
        station = { ...station, pose: 'celebrate' };
        bubble = RELEASE_CELEBRATION_BUBBLES[loop.id] ?? bubble;
        isSpeaking = isClara || loop.id === 'bJ12_be9kYk';
      } else if (isClara) {
        if (summonedDepartmentId || isIssueAlert) {
          if (claraMotion.targetLoopId && CLARA_PATROL_3D[claraMotion.targetLoopId]) {
            station = CLARA_PATROL_3D[claraMotion.targetLoopId];
          }
        } else if (
          isActiveHandoff ||
          workflow.stage === 'intake_translate' ||
          workflow.stage === 'pm_analysis' ||
          workflow.stage === 'pr_review' ||
          workflow.stage === 'deploy_release'
        ) {
          station = PERMANENT_STATIONS_3D[CLARA_LOOP_ID][workflow.stage];
        } else if (officeModeOverride === 'work') {
          // When explicitly in Work Mode without active patrol, Clara sits cleanly at her dedicated secretary desk
          station = PERMANENT_STATIONS_3D[CLARA_LOOP_ID].dev_dispatch;
        } else if (claraMotion.targetLoopId && CLARA_PATROL_3D[claraMotion.targetLoopId]) {
          station = CLARA_PATROL_3D[claraMotion.targetLoopId];
        }
      } else if (isAmbientIdlePatrol && AMBIENT_STROLL_3D[loopId]?.length) {
        const strolls = AMBIENT_STROLL_3D[loopId];
        const offset = character.roleKey === 'qa-lead' ? 1 : 0;
        station = strolls[(strollTick + offset) % strolls.length];
      }

      const isSeatedStation =
        station.pose === 'sit_type' || station.pose === 'sip_coffee';

      if (!isBreakMode && !isReleaseBeat) {
        const formattedRoleBubble = formatRoleOverheadBubble(
          roleState,
          bubble,
          isBreakMode,
        );
        if (formattedRoleBubble.isWorking) {
          bubble = formattedRoleBubble.text;
          isWorkingRole = true;
        }
      }

      // Apply transient sequential Q&A handoff bubble when active for this character
      const beatBubble = !isBreakMode ? activeBeatBubbles[loop.id] : undefined;
      if (beatBubble) {
        bubble = beatBubble.text;
        isSpeaking = true;
        speechBeatRole = beatBubble.role;
      }

      list.push({
        id: loop.id,
        kind: 'permanent',
        roleKey: character.roleKey,
        displayName: character.displayName,
        accent: character.accent,
        station,
        bubble,
        isSelected: selectedLoopId === loop.id,
        isSpeaking,
        isWorkingRole,
        speechBeatRole,
        hasCoffeeCup,
        isSeatedStation: !isBreakMode && isSeatedStation,
        isClara,
        isSyncPulsing: !isBreakMode && isClara && claraSyncPulse,
        taskCount: taskCountByLoop.get(loop.id) ?? 0,
      });
    }

    // Keep persistent canonical 3D IDs for all 3 execution engineers across every stage
    // so rigs NEVER pop out/respawn or teleport between temp & ambient states.
    const activeTempIdSet = new Set(stageDef.activeTempIds);
    for (const collab of TEMPORARY_COLLABORATORS) {
      const cfg = COLLABORATOR_STATIONS_3D[collab.id];
      if (!cfg) continue;
      const isActiveTemp = activeTempIdSet.has(collab.id);
      let station = isActiveTemp
        ? (cfg.stages[workflow.stage] ?? cfg.ambient)
        : cfg.ambient;
      let bubble: string | undefined = isActiveTemp
        ? (collab.stageBubbles[workflow.stage] ?? collab.statusBubble)
        : undefined;
      let isSpeaking = false;
      let isWorkingRole = false;
      let speechBeatRole: ActiveSpeechBubble['role'] | undefined;
      let hasCoffeeCup = false;
      const isSeatedStation =
        cfg.ambient.pose === 'sit_type' || station.pose === 'sit_type';
      const roleState = resolveRoleStateForCharacter(
        workflow.roles,
        collab.id,
        collab.roleKey,
      );

      if (isBreakMode) {
        const breakState = computeBreakCharacterState(collab.id, breakTick);
        if (breakState) {
          station = breakState.station;
          bubble = breakState.bubble ?? bubble;
          isSpeaking = breakState.isSpeaking;
          hasCoffeeCup = breakState.hasCoffeeCup;
        }
      } else if (isReleaseBeat) {
        station = { ...station, pose: 'celebrate' };
        bubble = RELEASE_CELEBRATION_BUBBLES[collab.id] ?? bubble;
        isSpeaking = collab.id === 'temp-ops-engineer';
      }

      if (!isBreakMode && !isReleaseBeat) {
        const formattedRoleBubble = formatRoleOverheadBubble(
          roleState,
          bubble ?? '',
          isBreakMode,
        );
        if (formattedRoleBubble.isWorking) {
          bubble = formattedRoleBubble.text;
          isWorkingRole = true;
        }
      }

      const beatBubble = !isBreakMode ? activeBeatBubbles[collab.id] : undefined;
      if (beatBubble) {
        bubble = beatBubble.text;
        isSpeaking = true;
        speechBeatRole = beatBubble.role;
      }

      list.push({
        id: collab.id,
        kind: isActiveTemp ? 'temp' : 'ambient',
        roleKey: collab.roleKey,
        displayName: collab.name,
        accent: collab.accent,
        station,
        bubble,
        isSelected: isActiveTemp && selectedCollaboratorId === collab.id,
        isSpeaking,
        isWorkingRole,
        speechBeatRole,
        hasCoffeeCup,
        isSeatedStation: !isBreakMode && isSeatedStation,
        dispatchedByLoopId: collab.dispatchedByLoopId,
      });
    }

    return list;
  }, [
    loopById,
    workflow.stage,
    workflow.roles,
    stageDef.activeTempIds,
    claraMotion.targetLoopId,
    claraMotion.bubble,
    summonedDepartmentId,
    isIssueAlert,
    isAmbientIdlePatrol,
    isBreakMode,
    isReleaseBeat,
    breakTick,
    activeBeatBubbles,
    strollTick,
    selectedLoopId,
    claraSyncPulse,
    taskCountByLoop,
    selectedCollaboratorId,
    officeModeOverride,
    isActiveHandoff,
  ]);

  // Event-driven snapshot for the 3 wall-mounted big screens (productWall, meetingTv, perfWall).
  // Recomputed only when workflow/metrics/roles change; Office3DCanvas checks per-screen signatures.
  const wallScreensSnapshot = useMemo<WallScreensSnapshot>(
    () =>
      buildWallScreensSnapshot({
        workflow,
        stageDef,
        metrics,
        isBreakMode,
        activePrCiTone,
        activePrCiLabel,
      }),
    [
      workflow,
      stageDef,
      metrics,
      isBreakMode,
      activePrCiTone,
      activePrCiLabel,
    ],
  );

  const focusedCharacterId = useMemo(() => {
    if (selectedCollaboratorId) return selectedCollaboratorId;
    if (selectedLoopId !== 'ALL') return selectedLoopId;
    return null;
  }, [selectedCollaboratorId, selectedLoopId]);

  const focusedDetail = useMemo(() => {
    if (!focusedCharacterId) return null;
    const collab = activeTempCollaborators.find((c) => c.id === focusedCharacterId);
    if (collab) {
      const roleState = resolveRoleStateForCharacter(
        workflow.roles,
        collab.id,
        collab.roleKey,
      );
      const progress = roleState ? roleState.progress : 50;
      const stageLabel = roleState ? roleState.stageLabel : '执行中';
      const taskLabel = roleState?.taskTitle
        ? roleState.taskId
          ? `${roleState.taskId} · ${roleState.taskTitle}`
          : roleState.taskTitle
        : `${collab.taskId} · ${collab.subtaskTitle}`;
      const statusSummary =
        roleState?.statusText ||
        collab.stageBubbles[workflow.stage] ||
        collab.statusBubble;
      const handoffFromName = roleState?.from
        ? getRoleDisplayName(roleState.from)
        : collab.dispatchedByName;
      const updatedTime = formatRelativeTime(
        roleState?.updatedAt ?? workflow.updatedAt,
      );

      return {
        id: collab.id,
        roleKey: collab.roleKey,
        name: collab.name,
        roleTitle: collab.roleTitle,
        stationLabel: collab.stationLabel,
        accent: collab.accent,
        bubble:
          roleState && roleState.stage !== 'idle'
            ? `${stageLabel} · ${progress}%`
            : (collab.stageBubbles[workflow.stage] ?? collab.statusBubble),
        description: `临时支援子任务：${collab.subtaskTitle}（派发自 ${collab.dispatchedByName}）`,
        progress,
        stageLabel,
        isIdle: roleState ? roleState.stage === 'idle' : false,
        taskLabel,
        handoffFromName,
        statusSummary,
        updatedTime,
        prNumber: roleState?.prNumber ?? null,
        metrics: [
          { label: '协作状态', value: stageLabel },
          { label: '关联任务', value: roleState?.taskId ?? collab.taskId },
        ],
      };
    }
    const loop = loopById.get(focusedCharacterId);
    const character = PERMANENT_OFFICE_CHARACTERS[focusedCharacterId];
    if (!loop || !character) return null;
    const isClara = loop.id === CLARA_LOOP_ID;
    const roleState = resolveRoleStateForCharacter(
      workflow.roles,
      loop.id,
      character.roleKey,
    );
    const isIdle = !roleState || roleState.stage === 'idle';
    const progress = roleState ? roleState.progress : 0;
    const stageLabel = roleState ? roleState.stageLabel : '待命';
    const taskLabel = roleState?.taskTitle
      ? roleState.taskId
        ? `${roleState.taskId} · ${roleState.taskTitle}`
        : roleState.taskTitle
      : roleState?.taskId
        ? roleState.taskId
        : !isIdle && workflow.requirementTitle
          ? `${workflow.requirementId} · ${workflow.requirementTitle}`
          : '暂无进行中任务';
    const statusSummary =
      roleState?.statusText ||
      (isClara ? claraMotion.bubble : character.stageBubbles[workflow.stage]);
    const handoffFromName = roleState?.from
      ? getRoleDisplayName(roleState.from)
      : null;
    const updatedTime = formatRelativeTime(
      roleState?.updatedAt ?? workflow.updatedAt,
    );

    return {
      id: loop.id,
      roleKey: character.roleKey,
      name: loop.name,
      roleTitle: character.roleTitle,
      stationLabel: character.stationLabel,
      accent: character.accent,
      bubble:
        !isIdle && roleState
          ? `${stageLabel} · ${progress}%`
          : isClara
            ? claraMotion.bubble
            : character.stageBubbles[workflow.stage],
      description: loop.responsibility,
      progress,
      stageLabel,
      isIdle,
      taskLabel,
      handoffFromName,
      statusSummary,
      updatedTime,
      prNumber: roleState?.prNumber ?? null,
      metrics: (loopTelemetryById?.get(loop.id)?.metrics ?? loop.metrics).slice(0, 3),
    };
  }, [
    focusedCharacterId,
    activeTempCollaborators,
    loopById,
    loopTelemetryById,
    workflow.stage,
    workflow.roles,
    workflow.updatedAt,
    workflow.requirementId,
    workflow.requirementTitle,
    claraMotion.bubble,
  ]);

  const isHoloActive =
    workflow.stage === 'intake_translate' ||
    workflow.stage === 'pm_analysis' ||
    workflow.stage === 'deploy_release';

  const handleToggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      saveSoundPreference(next);
      setStageAnnouncement(next ? '已开启办公室轻柔提示音' : '已静音办公室提示音');
      if (next) {
        playBubblePop(true);
      }
      return next;
    });
  };

  const handleToggleMotionPause = () => {
    setIsMotionPaused((prev) => {
      const next = !prev;
      saveMotionPausePreference(next);
      setStageAnnouncement(
        next ? '已暂停 3D 虚拟办公室动画' : '已恢复 3D 虚拟办公室动画',
      );
      return next;
    });
  };

  // Micro-sound triggers (only active when user explicitly unmutes)
  const prevStageForSoundRef = useRef<WorkflowStageId>(workflow.stage);
  useEffect(() => {
    if (prevStageForSoundRef.current !== workflow.stage) {
      prevStageForSoundRef.current = workflow.stage;
      if (workflow.stage === 'deploy_release') {
        playReleaseCelebration(soundEnabled);
      } else {
        playStageSwitch(soundEnabled);
      }
    }
  }, [workflow.stage, soundEnabled]);

  const prevReleaseBeatRef = useRef(isReleaseBeat);
  useEffect(() => {
    if (!prevReleaseBeatRef.current && isReleaseBeat) {
      playReleaseCelebration(soundEnabled);
    }
    prevReleaseBeatRef.current = isReleaseBeat;
  }, [isReleaseBeat, soundEnabled]);

  const activeBubbleSignature = useMemo(
    () =>
      Object.values(activeBeatBubbles)
        .map((b) => `${b.characterId}:${b.text}`)
        .sort()
        .join('|'),
    [activeBeatBubbles],
  );
  const prevBubbleSigRef = useRef(activeBubbleSignature);
  useEffect(() => {
    if (
      activeBubbleSignature &&
      activeBubbleSignature !== prevBubbleSigRef.current
    ) {
      playBubblePop(soundEnabled);
    }
    prevBubbleSigRef.current = activeBubbleSignature;
  }, [activeBubbleSignature, soundEnabled]);

  // Non-modal focus entry & restoration for OfficeCharacterDrawer and ShortcutsPopover
  const drawerRef = useRef<HTMLElement | null>(null);
  const drawerCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const shortcutsPopoverRef = useRef<HTMLDivElement | null>(null);
  const shortcutsCloseBtnRef = useRef<HTMLButtonElement | null>(null);

  useOverlayFocus({
    isOpen: Boolean(focusedDetail),
    containerRef: drawerRef,
    initialFocusRef: drawerCloseBtnRef,
    mode: 'non-modal',
  });

  useOverlayFocus({
    isOpen: showShortcutsHelp,
    containerRef: shortcutsPopoverRef,
    initialFocusRef: shortcutsCloseBtnRef,
    mode: 'non-modal',
  });

  // Global keyboard shortcuts for camera & character switching (ignored inside inputs/modals)
  useEffect(() => {
    const allCharacterSlots: Array<{ id: string; kind: 'permanent' | 'temp'; dispatchedByLoopId?: string }> = [
      ...PERMANENT_ORDER.map((id) => ({ id, kind: 'permanent' as const })),
      ...TEMPORARY_COLLABORATORS.map((c) => ({
        id: c.id,
        kind: 'temp' as const,
        dispatchedByLoopId: c.dispatchedByLoopId,
      })),
    ];

    const focusSlot = (slotIndex: number) => {
      const slot = allCharacterSlots[slotIndex];
      if (!slot) return;
      if (slot.kind === 'permanent') {
        onSelectLoop(slot.id);
        const charInfo = PERMANENT_OFFICE_CHARACTERS[slot.id];
        setStageAnnouncement(
          `已选中角色：${charInfo ? `${charInfo.displayName}（${charInfo.roleTitle}）` : slot.id}`,
        );
      } else {
        const isActiveTemp = stageDef.activeTempIds.includes(slot.id);
        const tempInfo = TEMPORARY_COLLABORATORS.find((c) => c.id === slot.id);
        if (isActiveTemp) {
          onSelectCollaborator(slot.id);
          setStageAnnouncement(
            `已选中协作角色：${tempInfo ? `${tempInfo.name}（${tempInfo.roleTitle}）` : slot.id}`,
          );
        } else if (slot.dispatchedByLoopId) {
          onSelectLoop(slot.dispatchedByLoopId);
          const ownerInfo = PERMANENT_OFFICE_CHARACTERS[slot.dispatchedByLoopId];
          setStageAnnouncement(
            `已选中调度负责人：${ownerInfo ? `${ownerInfo.displayName}（${ownerInfo.roleTitle}）` : slot.dispatchedByLoopId}`,
          );
        }
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);
      if (isEditable) return;

      // Do not intercept while a modal dialog (CommandPalette / CreateTaskModal / TaskDetailDrawer) is open
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }

      const key = event.key;

      if (key === 'Escape') {
        if (showShortcutsHelp) {
          event.preventDefault();
          setShowShortcutsHelp(false);
          return;
        }
        if (focusedCharacterId && onClearSelection) {
          event.preventDefault();
          onClearSelection();
          setStageAnnouncement('已关闭角色详情并复位全景视角');
        }
        return;
      }

      // Guard all single-character shortcuts per WCAG 2.2 SC 2.1.4
      if (!singleKeyShortcutsEnabled) {
        return;
      }

      if (key === '?') {
        event.preventDefault();
        setShowShortcutsHelp((prev) => !prev);
        return;
      }

      const lower = key.toLowerCase();
      if (lower === 'm') {
        event.preventDefault();
        setSoundEnabled((prev) => {
          const next = !prev;
          saveSoundPreference(next);
          setStageAnnouncement(next ? '已开启办公室轻柔提示音' : '已静音办公室提示音');
          if (next) playBubblePop(true);
          return next;
        });
        return;
      }

      if (lower === 'p') {
        event.preventDefault();
        setIsMotionPaused((prev) => {
          const next = !prev;
          saveMotionPausePreference(next);
          setStageAnnouncement(
            next ? '已暂停 3D 虚拟办公室动画' : '已恢复 3D 虚拟办公室动画',
          );
          return next;
        });
        return;
      }

      if (lower === 'r') {
        event.preventDefault();
        setCameraResetNonce((n) => n + 1);
        onClearSelection?.();
        setStageAnnouncement('已复位 3D 全景视角');
        return;
      }

      if (key === '[' || key === ']') {
        event.preventDefault();
        const currentIdx = focusedCharacterId
          ? PERMANENT_ORDER.indexOf(focusedCharacterId)
          : -1;
        const delta = key === ']' ? 1 : -1;
        const nextIdx =
          currentIdx === -1
            ? key === ']'
              ? 0
              : PERMANENT_ORDER.length - 1
            : (currentIdx + delta + PERMANENT_ORDER.length) % PERMANENT_ORDER.length;
        const nextId = PERMANENT_ORDER[nextIdx];
        onSelectLoop(nextId);
        const charInfo = PERMANENT_OFFICE_CHARACTERS[nextId];
        setStageAnnouncement(
          `已切换至角色：${charInfo ? `${charInfo.displayName}（${charInfo.roleTitle}）` : nextId}`,
        );
        return;
      }

      if (/^[0-9]$/.test(key)) {
        event.preventDefault();
        const digit = Number(key);
        const slotIndex = digit === 0 ? 9 : digit - 1;
        focusSlot(slotIndex);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    focusedCharacterId,
    onClearSelection,
    onSelectCollaborator,
    onSelectLoop,
    showShortcutsHelp,
    singleKeyShortcutsEnabled,
    stageDef.activeTempIds,
  ]);

  return (
    <div className="virtual-office-wrapper">
      <div
        className="sr-only"
        role="status"
        aria-live="polite"
        data-testid="office-a11y-announcer"
      >
        {stageAnnouncement}
      </div>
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
          <span
            className="office-req-chip mono-value"
            data-testid="workflow-requirement-chip"
            title={workflow.activeTaskSummary}
          >
            {workflow.requirementId}
            {workflow.signalMeta?.requestedBy
              ? ` · @${workflow.signalMeta.requestedBy}`
              : ''}
          </span>
          {workflow.requirementTitle && (
            <span
              className="office-req-title"
              data-testid="workflow-requirement-title"
              title={workflow.requirementTitle}
            >
              {workflow.requirementTitle}
            </span>
          )}
          <span
            className="office-dept-chip"
            data-testid="workflow-active-department"
            title={`当前负责部门：${workflow.activeDepartment} · 最近同步：${workflow.lastSyncedAt}`}
          >
            {isBreakMode ? '全员茶歇待机' : workflow.activeDepartment}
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
            data-testid="office-sound-toggle"
            className={`office-subtle-btn office-icon-toggle${soundEnabled ? ' is-active' : ''}`}
            aria-pressed={soundEnabled}
            aria-describedby="office-sound-toggle-hint"
            title={
              soundEnabled
                ? singleKeyShortcutsEnabled
                  ? '提示音已开启 · 按 M 静音'
                  : '提示音已开启'
                : singleKeyShortcutsEnabled
                  ? '默认静音 · 按 M 开启轻柔提示音'
                  : '默认静音'
            }
            onClick={handleToggleSound}
          >
            {soundEnabled ? (
              <Volume2 size={11} aria-hidden="true" />
            ) : (
              <VolumeX size={11} aria-hidden="true" />
            )}
            <span>{soundEnabled ? '音效开' : '静音'}</span>
          </button>
          <span id="office-sound-toggle-hint" className="sr-only">
            {soundEnabled ? '关闭办公室提示音' : '开启办公室提示音'}
            {singleKeyShortcutsEnabled ? '，快捷键 M' : ''}
          </span>

          <button
            type="button"
            data-testid="office-motion-toggle"
            className={`office-subtle-btn office-icon-toggle${isMotionPaused ? ' is-active' : ''}`}
            aria-pressed={isMotionPaused}
            aria-describedby="office-motion-toggle-hint"
            title={
              isMotionPaused
                ? singleKeyShortcutsEnabled
                  ? '动画已暂停 · 按 P 恢复动画'
                  : '动画已暂停 · 点击恢复动画'
                : singleKeyShortcutsEnabled
                  ? '暂停办公室持续动画 · 快捷键 P'
                  : '暂停办公室持续动画'
            }
            onClick={handleToggleMotionPause}
          >
            {isMotionPaused ? (
              <Play size={11} aria-hidden="true" />
            ) : (
              <Pause size={11} aria-hidden="true" />
            )}
            <span>{isMotionPaused ? '恢复动画' : '暂停动画'}</span>
          </button>
          <span id="office-motion-toggle-hint" className="sr-only">
            {isMotionPaused
              ? '恢复 3D 虚拟办公室角色巡逻与环境动画'
              : '暂停 3D 虚拟办公室角色巡逻与环境动画'}
            {singleKeyShortcutsEnabled ? '，快捷键 P' : ''}
          </span>

          <div className="office-shortcuts-anchor">
            <button
              type="button"
              data-testid="office-shortcuts-toggle"
              className={`office-subtle-btn office-icon-toggle${showShortcutsHelp ? ' is-active' : ''}`}
              aria-expanded={showShortcutsHelp}
              aria-controls="office-shortcuts-popover"
              aria-label={formatLabelInName(
                '?',
                singleKeyShortcutsEnabled
                  ? '查看 3D 办公室键盘快捷键'
                  : '查看 3D 办公室键盘快捷键（单键快捷键已关闭）',
              )}
              title={
                singleKeyShortcutsEnabled
                  ? '键盘快捷键说明 (?)'
                  : '键盘快捷键说明（单键快捷键已关闭）'
              }
              onClick={() => setShowShortcutsHelp((prev) => !prev)}
            >
              <Keyboard size={11} aria-hidden="true" />
              <span className="mono-value">?</span>
            </button>

            {showShortcutsHelp && (
              <div
                ref={shortcutsPopoverRef}
                id="office-shortcuts-popover"
                role="region"
                aria-label="3D 办公室快捷键说明"
                data-testid="office-shortcuts-popover"
                className="office-shortcuts-popover"
                tabIndex={-1}
              >
                <div className="office-shortcuts-header">
                  <strong>快捷键指南</strong>
                  <button
                    ref={shortcutsCloseBtnRef}
                    type="button"
                    className="office-shortcuts-close"
                    data-testid="office-shortcuts-close-btn"
                    onClick={() => setShowShortcutsHelp(false)}
                    aria-label="关闭快捷键说明"
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </div>
                {onToggleSingleKeyShortcuts && (
                  <div className="office-shortcuts-pref-row">
                    <button
                      type="button"
                      data-testid="office-shortcuts-enable-toggle"
                      className={`office-subtle-btn office-shortcuts-pref-btn${singleKeyShortcutsEnabled ? ' is-active' : ''}`}
                      aria-pressed={singleKeyShortcutsEnabled}
                      onClick={onToggleSingleKeyShortcuts}
                    >
                      <span>
                        {singleKeyShortcutsEnabled
                          ? '单键快捷键：已开启'
                          : '单键快捷键：已关闭'}
                      </span>
                    </button>
                  </div>
                )}
                <ul
                  className={`office-shortcuts-list${singleKeyShortcutsEnabled ? '' : ' is-single-key-disabled'}`}
                >
                  <li className={singleKeyShortcutsEnabled ? undefined : 'is-inactive'}>
                    <kbd className="inline-kbd">1-9 / 0</kbd>
                    <span>
                      聚焦第 1–10 位角色
                      {!singleKeyShortcutsEnabled && '（已停用）'}
                    </span>
                  </li>
                  <li className={singleKeyShortcutsEnabled ? undefined : 'is-inactive'}>
                    <kbd className="inline-kbd">[ / ]</kbd>
                    <span>
                      上一位 / 下一位成员
                      {!singleKeyShortcutsEnabled && '（已停用）'}
                    </span>
                  </li>
                  <li className={singleKeyShortcutsEnabled ? undefined : 'is-inactive'}>
                    <kbd className="inline-kbd">R</kbd>
                    <span>
                      复位 3D 全景视角
                      {!singleKeyShortcutsEnabled && '（已停用）'}
                    </span>
                  </li>
                  <li className={singleKeyShortcutsEnabled ? undefined : 'is-inactive'}>
                    <kbd className="inline-kbd">M</kbd>
                    <span>
                      开关轻柔提示音
                      {!singleKeyShortcutsEnabled && '（已停用）'}
                    </span>
                  </li>
                  <li className={singleKeyShortcutsEnabled ? undefined : 'is-inactive'}>
                    <kbd className="inline-kbd">P</kbd>
                    <span>
                      暂停 / 恢复办公室动画
                      {!singleKeyShortcutsEnabled && '（已停用）'}
                    </span>
                  </li>
                  <li>
                    <kbd className="inline-kbd">⌘K</kbd>
                    <span>快速命令面板（始终可用）</span>
                  </li>
                  <li>
                    <kbd className="inline-kbd">Esc</kbd>
                    <span>关闭详情 / 取消聚焦（始终可用）</span>
                  </li>
                </ul>
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="office-replay-toggle"
            className={`office-subtle-btn${isReplaying ? ' is-active' : ''}`}
            aria-pressed={isReplaying}
            onClick={onToggleReplay}
            title="切换 5 阶段全流程动画回放"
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

      {/* Unified 3D WebGL Virtual Office Stage (with Graceful Non-WebGL Fallback) */}
      <div
        className={`virtual-office-stage stage-${workflow.stage}${
          webglReady ? ' is-webgl-3d' : ''
        }${isBreakMode ? ' is-break-mode' : ''}${
          isReleaseBeat ? ' is-release-beat' : ''
        }${isMotionPaused ? ' is-motion-paused' : ''}`}
        data-testid="virtual-office-stage"
        data-stage={workflow.stage}
        data-office-mode={officeActivityMode}
        data-lifecycle-phase={lifecyclePhase}
        data-renderer={webglReady ? 'threejs-webgl' : 'svg-fallback'}
        data-render-mode={webglReady ? 'webgl3d' : 'fallback2d'}
        data-motion-paused={isMotionPaused ? 'true' : 'false'}
        role="region"
        aria-label="需求全流程驱动的 Three.js 3D 虚拟办公室主舞台"
      >
        {webglReady ? (
          <>
            <Office3DErrorBoundary
              onError={handleWebGLFatalError}
              fallback={<OfficeDioramaFallback stage={workflow.stage} />}
            >
              <Suspense fallback={<Office3DSkeleton />}>
                <LazyOffice3DCanvas
                  characters={characters3D}
                  wallScreensSnapshot={wallScreensSnapshot}
                  isEntranceActive={showEntranceGlow && !isBreakMode}
                  isHoloActive={isHoloActive && !isBreakMode}
                  isBreakMode={isBreakMode}
                  lifecyclePhase={lifecyclePhase}
                  focusedCharacterId={focusedCharacterId}
                  cameraResetNonce={cameraResetNonce}
                  hasRightDrawerOpen={Boolean(focusedDetail)}
                  reducedMotion={prefersReducedMotion}
                  isPaused={isMotionPaused}
                  onSelectCharacter={handleSelect3DCharacter}
                  onResetFocus={onClearSelection}
                  onFatalError={handleWebGLFatalError}
                />
              </Suspense>
            </Office3DErrorBoundary>

            {/* 3A: Frosted-glass Right-Hand Character Detail Drawer on Focus */}
          </>
        ) : (
          /* Graceful Non-WebGL Fallback (lazy-loaded only when !webglReady) */
          <OfficeDioramaFallback stage={workflow.stage} />
        )}

        {focusedDetail && (
          <aside
            ref={drawerRef}
            className={`office-3d-detail-drawer accent-${focusedDetail.accent}`}
            data-testid="office-character-drawer"
            role="region"
            aria-labelledby="office-drawer-title"
            tabIndex={0}
          >
            <div className="office-drawer-header">
              <div className="office-drawer-identity">
                <CharacterAvatarBadge
                  roleKey={focusedDetail.roleKey}
                  accent={focusedDetail.accent}
                  label={`${focusedDetail.name} 角色徽章`}
                  className="office-drawer-avatar"
                />
                <div className="office-drawer-titles">
                  <strong id="office-drawer-title" className="office-drawer-name">
                    {focusedDetail.name}
                  </strong>
                  <span className="office-drawer-role">{focusedDetail.roleTitle}</span>
                </div>
              </div>
              <button
                ref={drawerCloseBtnRef}
                type="button"
                className="office-drawer-close"
                data-testid="office-drawer-close-btn"
                onClick={onClearSelection}
                aria-label="关闭详情并复位全景视角 (Esc)"
                title="关闭并复位全景 (Esc)"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>

            <div className="office-drawer-station-row">
              <span className={`node-status-dot accent-${focusedDetail.accent}`} />
              <span className="office-drawer-station">{focusedDetail.stationLabel}</span>
            </div>

            {/* Single Continuous Real-Time Task Progress Card (Deterministic, Zero Fake Timers) */}
            <div className="office-drawer-progress-card">
              <div className="office-drawer-progress-top">
                <span
                  className={`office-drawer-stage-pill${focusedDetail.isIdle ? ' is-idle' : ''}`}
                  data-testid="drawer-stage-label"
                >
                  {focusedDetail.stageLabel}
                </span>
                <span
                  className="office-drawer-progress-pct mono-value"
                  data-testid="drawer-progress-pct"
                >
                  {focusedDetail.progress}%
                </span>
              </div>

              <div
                className="office-drawer-progress-track"
                role="progressbar"
                data-testid="drawer-progress-bar"
                aria-label={`${focusedDetail.name} 当前任务推进进度`}
                aria-valuenow={focusedDetail.progress}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className={`office-drawer-progress-fill accent-${focusedDetail.accent}`}
                  style={{ width: `${focusedDetail.progress}%` }}
                />
              </div>

              <div
                className="office-drawer-task-info"
                data-testid="drawer-task-info"
                title={focusedDetail.taskLabel}
              >
                {focusedDetail.taskLabel}
              </div>

              {focusedDetail.handoffFromName && (
                <div
                  className="office-drawer-handoff-badge"
                  data-testid="drawer-handoff-from"
                >
                  <ArrowRightLeft size={11} aria-hidden="true" />
                  <span>交接自 {focusedDetail.handoffFromName}</span>
                </div>
              )}

              <p
                className="office-drawer-status-summary"
                data-testid="drawer-status-summary"
              >
                {focusedDetail.statusSummary}
              </p>

              <div
                className="office-drawer-updated-time"
                data-testid="drawer-updated-time"
              >
                <Clock size={11} aria-hidden="true" />
                <span>最近更新 · {focusedDetail.updatedTime}</span>
              </div>
            </div>

            <p className="office-drawer-desc">{focusedDetail.description}</p>

            <div className="office-drawer-metrics">
              {focusedDetail.metrics.map((m) => (
                <div key={m.label} className="office-drawer-metric">
                  <span className="office-drawer-metric-label">{m.label}</span>
                  <span className="office-drawer-metric-val mono-value">{m.value}</span>
                </div>
              ))}
            </div>

            <div className="office-drawer-actions">
              {onOpenInspectedTask && inspectedTaskId && (
                <button
                  type="button"
                  className="office-drawer-primary-btn"
                  onClick={onOpenInspectedTask}
                >
                  <span>查看 {inspectedTaskId} 详情</span>
                  <ArrowUpRight size={12} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className="office-drawer-reset-btn"
                onClick={onClearSelection}
              >
                <RotateCcw size={11} aria-hidden="true" />
                <span>复位全景</span>
              </button>
            </div>
          </aside>
        )}

        {/* Subtle Architectural HUD Badges */}
        <span
          className="room-ci-hud mono-value"
          data-testid="office-gates-ci-summary"
        >
          <ShieldCheck size={11} aria-hidden="true" />
          <span>{githubActionsSummary}</span>
        </span>

        {!webglReady && (
          <>
            {/* Far-Right Entrance Security Portal Glow */}
            <div
              className={`room-entrance-portal${showEntranceGlow ? ' is-active' : ''}`}
              aria-hidden="true"
            >
              <span className="entrance-portal-beam" />
            </div>

            {/* Center Glass Conference Room Subtle Table Sync Projection */}
            <div
              className={`room-holo-table${isHoloActive ? ' is-active' : ''}`}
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
              {gateTerminals.map((terminal, idx) => (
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
          </>
        )}

        {/* Floating Holographic Handoff Artifact Pill */}
        {handoffArc && arcMid && !isPrArcStage && (
          <div
            className={`room-handoff-artifact accent-${handoffArc.accent}`}
            data-testid="workflow-handoff-artifact"
            style={
              webglReady
                ? { left: '50%', top: '12%' }
                : { left: `${arcMid.x}%`, top: `${arcMid.y}%` }
            }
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
        <span id="pr-handoff-beacon-hint" className="sr-only">
          点击跳转至实时 PR 代码流查看详情
        </span>
        <button
          type="button"
          className={`room-pr-cube-beacon${
            isPrArcStage ? ' is-arc-active' : ' is-docked'
          }${webglReady ? ' is-webgl-docked' : ''}`}
          data-testid="pr-handoff-pill"
          style={
            webglReady
              ? { left: '16px', top: '16px', transform: 'none' }
              : isPrArcStage && arcMid
                ? { left: `${arcMid.x}%`, top: `${arcMid.y}%` }
                : { left: '39%', top: '26%' }
          }
          onClick={onInspectPrHandoff}
          aria-describedby="pr-handoff-beacon-hint"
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

        {/* Layer 2: Non-WebGL 2D Fallback Character Sprites (skipped in WebGL mode to avoid duplicate tab stops) */}
        {!webglReady && (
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

            const roleState2D = resolveRoleStateForCharacter(
              workflow.roles,
              loop.id,
              character.roleKey,
            );
            const baseBubble2D = isClara
              ? claraMotion.bubble
              : character.stageBubbles[workflow.stage];
            const formatted2D = formatRoleOverheadBubble(
              roleState2D,
              baseBubble2D,
              isBreakMode,
            );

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
                positionOverride={
                  isClara ? claraMotion.position : ambientPosOverride
                }
                bubbleOverride={
                  formatted2D.isWorking
                    ? formatted2D.text
                    : isClara
                      ? claraMotion.bubble
                      : undefined
                }
                isWorkingRole={formatted2D.isWorking}
                claraMode={isClara ? claraMotion.mode : undefined}
                claraTargetLoopId={
                  isClara ? claraMotion.targetLoopId : undefined
                }
                isClaraWalkingOverride={isClara ? isClaraWalking : undefined}
                renderSvgFigure={!webglReady}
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
                renderSvgFigure={!webglReady}
                onSelect={() => onSelectCollaborator(collab.id)}
              />
            );
          })}

          {/* Ambient On-Duty Station Presence for Non-Dispatched Execution Roles (keeps all 10 roles alive) */}
          {ambientResidents.map((resident) => {
            const pos = resident.ambientStationPosition;
            const depthZIndex = Math.round(pos.y * 0.45) + 3;
            return (
              <div key={`ambient-${resident.id}`} style={{ display: 'contents' }}>
                <button
                  type="button"
                  data-testid={`ambient-resident-${resident.roleKey}`}
                  data-posture={resident.defaultPosture}
                  className={`office-sprite is-ambient-resident accent-${resident.accent}${
                    resident.defaultPosture === 'seated' ? ' is-seated' : ''
                  }`}
                  style={{
                    left: `${pos.x}%`,
                    top: `${pos.y}%`,
                    zIndex: depthZIndex,
                  }}
                  aria-describedby={`ambient-resident-desc-${resident.id}`}
                  onClick={() => onSelectLoop(resident.dispatchedByLoopId)}
                >
                  {!webglReady && (
                    <span className="sprite-figure-wrap">
                      <span className="sprite-floor-glow" aria-hidden="true" />
                      <span
                        className={`sprite-facing-wrap is-facing-${
                          resident.roleKey === 'qa-eng' ? 'left' : 'right'
                        }`}
                      >
                        <HumanCharacterFallback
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
                <span id={`ambient-resident-desc-${resident.id}`} className="sr-only">
                  {`在岗值守（${resident.stationLabel}），点击查看所属主管详情`}
                </span>
              </div>
            );
          })}
        </div>
        )}
      </div>

      {/* Unified 5-Stage Lifecycle Choreography Navigation Bar with Active Sub-Step Selector */}
      <nav
        className="workflow-progress-bar"
        data-testid="workflow-progress-bar"
        aria-label="5 阶段生命周期与子步骤导航栏"
      >
        <div
          className="lifecycle-choreography-bar"
          data-testid="lifecycle-choreography-bar"
          role="group"
          aria-label="5 阶段平滑生命周期：派活、分发、工作、上线、待机"
        >
          <span className="lifecycle-choreo-title">全流程节拍</span>
          <ol className="lifecycle-phase-track">
            {LIFECYCLE_PHASES.map((phase, idx) => {
              const isCurrent = phase.id === lifecyclePhase;
              const isCompleted = idx < lifecyclePhaseIndex;
              return (
                <li
                  key={phase.id}
                  className={`lifecycle-phase-item phase-${phase.id}${
                    isCurrent ? ' is-current' : ''
                  }${isCompleted ? ' is-completed' : ''}`}
                >
                  <button
                    type="button"
                    data-testid={`lifecycle-phase-${phase.id}`}
                    className="lifecycle-phase-btn"
                    aria-current={isCurrent ? 'step' : undefined}
                    onClick={() => handleSelectLifecyclePhase(phase.id)}
                    title={`${phase.stepNumber}. ${phase.label} (${phase.enLabel}) · ${phase.subtitle}`}
                  >
                    <span className="lifecycle-phase-dot" aria-hidden="true" />
                    <span className="lifecycle-phase-label">{phase.label}</span>
                  </button>
                  {idx < LIFECYCLE_PHASES.length - 1 && (
                    <span
                      className={`lifecycle-phase-arrow${
                        isCompleted ? ' is-completed' : ''
                      }`}
                      aria-hidden="true"
                    >
                      →
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          <span
            className="lifecycle-phase-subtitle"
            data-testid="lifecycle-phase-subtitle"
          >
            {activeLifecyclePhase.subtitle}
          </span>
        </div>

        <div className="workflow-progress-header">
          <div className="workflow-progress-left-cluster">
            <span className="workflow-progress-current">
              <Sparkles size={12} className="text-cyan" aria-hidden="true" />
              <span>
                阶段 {activeLifecyclePhase.stepNumber}/5 · {activeLifecyclePhase.label}
              </span>
            </span>

            {activePhaseChildStages.length > 0 && (
              <div className="workflow-substep-anchor" ref={substepAnchorRef}>
                <button
                  ref={substepTriggerRef}
                  type="button"
                  data-testid="workflow-substep-trigger"
                  className={`workflow-substep-pill${showSubstepPopover ? ' is-open' : ''}`}
                  aria-expanded={showSubstepPopover}
                  aria-controls="workflow-substep-popover"
                  aria-haspopup="true"
                  onClick={() => setShowSubstepPopover((prev) => !prev)}
                  title={`查看或切换「${activeLifecyclePhase.label}」阶段下的细粒度子步骤`}
                >
                  <span className="workflow-substep-label">
                    子步骤：{stageDef.shortLabel}
                  </span>
                  {activePhaseChildStages.length > 1 && (
                    <span className="workflow-substep-count mono-value">
                      {activePhaseChildStages.findIndex(
                        (s) => s.id === workflow.stage,
                      ) + 1}
                      /{activePhaseChildStages.length}
                    </span>
                  )}
                  <ChevronDown
                    size={12}
                    className={`workflow-substep-chevron${showSubstepPopover ? ' is-rotated' : ''}`}
                    aria-hidden="true"
                  />
                </button>

                {showSubstepPopover && (
                  <div
                    id="workflow-substep-popover"
                    data-testid="workflow-substep-popover"
                    className="workflow-substep-popover"
                    role="region"
                    aria-label={`${activeLifecyclePhase.label}阶段子步骤列表`}
                  >
                    <div className="workflow-substep-popover-header">
                      <span>{activeLifecyclePhase.label} · 工程子步骤</span>
                    </div>
                    <ol className="workflow-substep-list">
                      {activePhaseChildStages.map((item) => {
                        const isCurrent = item.id === workflow.stage;
                        const isCompleted =
                          item.stepNumber < stageDef.stepNumber;
                        return (
                          <li key={item.id} className="workflow-substep-item">
                            <button
                              type="button"
                              data-testid={`workflow-stage-${item.id}`}
                              className={`workflow-substep-option${
                                isCurrent ? ' is-current' : ''
                              }${isCompleted ? ' is-completed' : ''}`}
                              aria-current={isCurrent ? 'step' : undefined}
                              onClick={() => handleSelectSubstep(item.id)}
                            >
                              <span className="workflow-substep-dot mono-value">
                                {isCompleted ? (
                                  <Check size={10} aria-hidden="true" />
                                ) : (
                                  item.stepNumber
                                )}
                              </span>
                              <span className="workflow-substep-option-text">
                                <strong>{item.shortLabel}</strong>
                                <span className="workflow-substep-option-meta">
                                  {item.handoffLabel}
                                </span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}
              </div>
            )}
          </div>

          <span
            className="workflow-handoff-direction mono-value"
            data-testid="workflow-handoff-direction"
          >
            {isBreakMode
              ? '待机休整 · 茶歇社交'
              : isReleaseBeat
                ? '上线收尾 · 全绿庆祝 ✓'
                : stageDef.handoffLabel}
          </span>
        </div>
      </nav>
    </div>
  );
}
