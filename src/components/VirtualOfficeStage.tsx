import '../styles/virtualOfficeStage.css';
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
  type KeyboardEvent as ReactKeyboardEvent,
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
  ExternalLink,
  FileCode2,
  GitCommitHorizontal,
  GitPullRequest,
  Keyboard,
  Loader2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Rocket,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  formatRoleOverheadBubble,
  getRoleDisplayName,
  resolveRoleStateForCharacter,
} from '../services/workflowState';
import { getRoleEmployeeCode } from '../../shared/loopRoster';
import { normalizeQueuedTasks } from '../../shared/workflowEngine';
import { useRovingTablist } from '../hooks/useRovingTablist';
import { getScrollRegionProps } from '../utils/accessibleScrollRegion';
import {
  CLARA_DEPARTMENT_RESPONSES,
  CLARA_LOOP_ID,
  CLARA_PATROL_LOOP,
  PERMANENT_OFFICE_CHARACTERS,
  TEMPORARY_COLLABORATORS,
  WORKFLOW_STAGES,
  type PermanentOfficeCharacter,
} from '../data/officeCharacters';
import type {
  GitHubCommitSummary,
  GitHubDataSource,
  GitHubFallbackReason,
} from '../types/github';
import { SHOW_GITHUB_UI, sanitizeDemoIdentity } from '../config/features';
import { formatRelativeTime } from '../services/github';
import { isSafeHttpUrl } from '../utils/storage';
import type { KanbanTask, LoopAgent } from '../types/stitch';
import type {
  ClaraDispatchIntent,
  ClaraLlmActivityState,
} from '../services/claraLlm';
import {
  getClaraLlmActivity,
  subscribeClaraLlmActivity,
} from '../services/claraActivityBus';
import { getStageProgress } from '../utils/metrics';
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
  createRandomBreakSeed,
  getNextBreakTickDelayMs,
  type OfficeActivityMode,
  type OfficeModeOverride,
} from '../three/socialBreakMode';
import {
  getOfficePropMemo,
  isNightChatterHour,
  type ClickableOfficePropId,
  type OfficePropMemoPayload,
} from '../three/officeEasterEggs';
import {
  buildRandomOfficeEvent,
  canTriggerRandomOfficeEvent,
  evaluateRandomOfficeEventBeat,
  getNextRandomEventCooldownMs,
  getRandomEventDurationMs,
  selectNextRandomOfficeEventId,
  type RandomOfficeEventFrame,
} from '../three/randomOfficeEvents';
import {
  getLifecyclePhaseById,
  getLifecyclePhaseIndex,
  LIFECYCLE_PHASES,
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
  type HandoffDialogueExchange,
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
import {
  createLazyClaraLlmPilotPanel,
  getClaraLlmPilotPanel,
} from './ClaraLlmPilotLoader';
import { ErrorBoundary } from './ErrorBoundary';
import type { HumanPosture } from './HumanCharacter3D';
import {
  createLazyHumanCharacter3D,
  createLazyOfficeDioramaSvg,
  getSyncOffice2DFallback,
} from './Office2DFallbackLoader';
import type { Office3DCharacterInput } from './Office3DCanvas';
import { Office3DSkeleton } from './Office3DSkeleton';
import { loadOffice3DCanvas } from './VirtualOfficeStageLoader';
import {
  AMBIENT_STROLL_INTERVAL_MS,
  CHARACTER_WALK_STEP_MS,
  CLARA_PATROL_INTERVAL_MS,
  CLARA_WALK_STEP_MS,
  PERMANENT_ORDER,
  buildCharacters3D,
  buildFocusedCharacterDetail,
  buildWallScreensSnapshot,
  getDriveModeLabel,
  resolveClaraMotion,
  resolveMobile2DSpritePositions,
  type Mobile2DSpriteInput,
} from './virtualOffice/officeStageHelpers';

export {
  buildWallScreensSnapshot,
  buildCharacters3D,
  buildFocusedCharacterDetail,
  getDriveModeLabel,
  resolveClaraMotion,
} from './virtualOffice/officeStageHelpers';
export type {
  BuildWallScreensSnapshotParams,
  BuildCharacters3DParams,
  BuildFocusedCharacterDetailParams,
  ClaraMotionState,
  FocusedCharacterDetail,
  ResolveClaraMotionParams,
} from './virtualOffice/officeStageHelpers';

const LazyOffice3DCanvas = lazy(() =>
  loadOffice3DCanvas().then((mod) => ({ default: mod.Office3DCanvas })),
);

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

function OfficeDioramaStaticStatus({
  stage,
  onRetry,
}: {
  stage: WorkflowStageId;
  onRetry?: () => void;
}) {
  const stageMeta =
    WORKFLOW_STAGES.find((item) => item.id === stage) ?? WORKFLOW_STAGES[0];
  return (
    <div
      className="office-diorama-static-fallback"
      role="status"
      aria-live="polite"
      data-testid="office-diorama-static-fallback"
    >
      <div className="office-diorama-static-badge">2D 降级静态视图</div>
      <p className="office-diorama-static-title">
        虚拟办公室 2D 图形模块加载失败（当前阶段：{stageMeta.label}）
      </p>
      <p className="office-diorama-static-desc">
        编排控制栏与其余看板卡片仍可正常操作，你可点击重试重新加载 2D 场景。
      </p>
      {onRetry && (
        <button
          type="button"
          className="error-boundary-btn error-boundary-btn-primary"
          onClick={onRetry}
          data-testid="office-diorama-static-retry"
        >
          重试加载 2D 视图
        </button>
      )}
    </div>
  );
}

function OfficeDioramaFallback({ stage }: { stage: WorkflowStageId }) {
  const [lazyState, setLazyState] = useState(() => ({
    Component: createLazyOfficeDioramaSvg(),
    attempt: 0,
  }));

  const handleRetryDiorama = useCallback(() => {
    setLazyState((prev) => ({
      Component: createLazyOfficeDioramaSvg(),
      attempt: prev.attempt + 1,
    }));
  }, []);

  const syncFallback = getSyncOffice2DFallback();
  if (syncFallback) {
    const SyncDiorama = syncFallback.OfficeDioramaSvg;
    return (
      <ErrorBoundary
        fallbackRender={({ retry }) => (
          <OfficeDioramaStaticStatus stage={stage} onRetry={retry} />
        )}
      >
        <SyncDiorama stage={stage} />
      </ErrorBoundary>
    );
  }
  const LazyDiorama = lazyState.Component;
  return (
    <ErrorBoundary
      key={`office-diorama-boundary-${lazyState.attempt}`}
      onRetry={handleRetryDiorama}
      fallbackRender={({ retry }) => (
        <OfficeDioramaStaticStatus stage={stage} onRetry={retry} />
      )}
    >
      <Suspense fallback={<Office3DSkeleton />}>
        <LazyDiorama stage={stage} />
      </Suspense>
    </ErrorBoundary>
  );
}

function HumanCharacterFallback({
  role,
  posture,
}: {
  role: PermanentOfficeCharacter['roleKey'] | (typeof TEMPORARY_COLLABORATORS)[number]['roleKey'];
  posture: HumanPosture;
}) {
  const [LazyHuman] = useState(() => createLazyHumanCharacter3D());
  const syncFallback = getSyncOffice2DFallback();
  if (syncFallback) {
    const SyncHuman = syncFallback.HumanCharacter3D;
    return <SyncHuman role={role} posture={posture} />;
  }
  return (
    <ErrorBoundary fallback={null}>
      <Suspense fallback={null}>
        <LazyHuman role={role} posture={posture} />
      </Suspense>
    </ErrorBoundary>
  );
}

export interface MobileHeroTelemetryMeta {
  repoFullName: string;
  defaultBranch: string;
  loopCount: number;
  githubSource: GitHubDataSource;
  githubLoading: boolean;
  githubFallbackReason: GitHubFallbackReason;
  githubErrorMessage?: string;
  latestCommit: GitHubCommitSummary | null;
  onRefreshGitHub: () => Promise<void> | void;
}

export interface VirtualOfficeStageProps {
  loops: LoopAgent[];
  tasks?: readonly KanbanTask[];
  selectedLoopId: string | 'ALL';
  selectedCollaboratorId: string | null;
  workflow: ResolvedWorkflowState;
  metrics?: OverviewMetricsData;
  githubSource?: GitHubDataSource;
  loopTelemetryById?: Map<string, DerivedLoopTelemetry>;
  isReplaying: boolean;
  hasManualOverride: boolean;
  officeModeOverride?: OfficeModeOverride;
  officeActivityMode?: OfficeActivityMode;
  onSetOfficeModeOverride?: (override: OfficeModeOverride) => void;
  claraSyncPulse?: boolean;
  taskCountByLoop: Map<string, number>;
  activePrNumber: number | null;
  activePrCiLabel: string;
  activePrCiTone: 'emerald' | 'cyan' | 'amber' | 'red';
  githubActionsSummary: string;
  onToggleReplay: () => void;
  onSelectLifecyclePhase?: (phaseId: LifecyclePhaseId) => void;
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
  onCreateLocalDraft?: (task: KanbanTask) => void;
  onRemoveLocalDraft?: (taskId: string) => void;
  onTaskDispatched?: () => void;
  enableRemoteDispatch?: boolean;
  isMobileViewport?: boolean;
  mobileTelemetryDrawerOpen?: boolean;
  onCloseMobileTelemetryDrawer?: () => void;
  mobileHeroMeta?: MobileHeroTelemetryMeta;
}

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

  const anchorClassName = `office-sprite-anchor accent-${character.accent}${
    isSelected ? ' is-selected' : ''
  }${isStageActive ? ' is-stage-active' : ''}${
    isGateRole ? ' is-gate-role' : ''
  }${isClaraCoordinator ? ' is-clara-coordinator' : ''}${
    isClaraCoordinator && isSyncPulsing ? ' is-sync-pulsing' : ''
  }${isClaraCoordinator && isWalking ? ' is-clara-walking' : ''}${
    isClaraCoordinator && claraMode === 'responding'
      ? ' is-clara-responding'
      : ''
  }`;

  return (
    <div
      className={anchorClassName}
      style={{
        left: `${pos.x}%`,
        top: `${pos.y}%`,
        zIndex: depthZIndex,
      }}
    >
      <span
        className={`sprite-speech-bubble${showBubble ? ' is-visible' : ''}`}
        data-testid={`office-character-bubble-${loop.id}`}
        aria-hidden="true"
      >
        <span className={`node-status-dot accent-${character.accent}`} />
        <span className="sprite-speech-text">{bubbleText}</span>
      </span>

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
        aria-pressed={isSelected}
        aria-label={formatLabelInName([character.displayName, taskCount])}
        aria-describedby={`office-character-desc-${loop.id}`}
        onClick={onSelect}
      >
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
        {`${loop.name} (${loop.employeeCode ?? getRoleEmployeeCode(loop.id) ?? ''})，${character.roleTitle}，${character.stationLabel}，${bubbleText}，${taskCount} 项任务，点击查看详情`}
      </span>
    </div>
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
    <div
      className={`office-sprite-anchor is-temp-collaborator accent-${collab.accent}${
        isSelected ? ' is-selected' : ''
      }${isExiting ? ' is-exiting' : ' is-stage-active'}`}
      style={{
        left: `${pos.x}%`,
        top: `${pos.y}%`,
        zIndex: depthZIndex,
      }}
    >
      <span
        className={`sprite-speech-bubble${isSelected ? ' is-visible' : ''}`}
        data-testid={`temp-collaborator-bubble-${collab.id}`}
        aria-hidden="true"
      >
        <span className="temp-bubble-tag">临时支援</span>
        <span className="sprite-speech-text">{bubble}</span>
      </span>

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
        aria-pressed={isSelected}
        aria-label={formatLabelInName(collab.name)}
        aria-describedby={`temp-collab-desc-${collab.id}`}
        onClick={onSelect}
      >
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
    </div>
  );
}

export function VirtualOfficeStage({
  loops,
  tasks = [],
  selectedLoopId,
  selectedCollaboratorId,
  workflow,
  metrics,
  githubSource = 'demo',
  loopTelemetryById,
  isReplaying,
  hasManualOverride,
  officeModeOverride = 'auto',
  officeActivityMode: officeActivityModeProp,
  onSetOfficeModeOverride,
  claraSyncPulse = false,
  taskCountByLoop,
  activePrNumber,
  activePrCiLabel,
  activePrCiTone,
  githubActionsSummary,
  onToggleReplay,
  onSelectLifecyclePhase,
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
  onCreateLocalDraft,
  onRemoveLocalDraft,
  onTaskDispatched,
  enableRemoteDispatch = SHOW_GITHUB_UI,
  isMobileViewport = false,
  mobileTelemetryDrawerOpen = false,
  onCloseMobileTelemetryDrawer,
  mobileHeroMeta,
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
  // Execution specialists not currently dispatched still occupy their ambient stations so all 11 roles remain alive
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
  const [breakSessionSeed, setBreakSessionSeed] = useState<number>(() =>
    createRandomBreakSeed(),
  );
  const [activeRandomEvent, setActiveRandomEvent] =
    useState<RandomOfficeEventFrame | null>(null);
  const randomEventStepRef = useRef(0);
  const [isClaraWalking, setIsClaraWalking] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() =>
    loadSoundPreference(),
  );
  const [showShortcutsHelp, setShowShortcutsHelp] = useState(false);
  const [showRosterPopover, setShowRosterPopover] = useState(false);
  const [showSubstepPopover, setShowSubstepPopover] = useState(false);
  const [isNightMode, setIsNightMode] = useState<boolean>(() =>
    isNightChatterHour(new Date().getHours()),
  );
  const [activePropMemo, setActivePropMemo] = useState<OfficePropMemoPayload | null>(null);
  const propMemoRollsRef = useRef<Record<ClickableOfficePropId, number>>({
    whiteboard: 0,
    pantry_cooler: 0,
    snack_shelf: 0,
  });
  const propMemoPopoverRef = useRef<HTMLDivElement | null>(null);
  const propMemoCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const substepAnchorRef = useRef<HTMLDivElement | null>(null);
  const substepTriggerRef = useRef<HTMLButtonElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageDimensions, setStageDimensions] = useState<{
    width: number;
    height: number;
  }>({ width: 0, height: 0 });
  const [cameraResetNonce, setCameraResetNonce] = useState(0);
  const [claraPilotLazyState, setClaraPilotLazyState] = useState(() => ({
    Component: getClaraLlmPilotPanel(),
    attempt: 0,
  }));
  const handleRetryClaraPilot = useCallback(() => {
    setClaraPilotLazyState((prev) => ({
      Component: createLazyClaraLlmPilotPanel(),
      attempt: prev.attempt + 1,
    }));
  }, []);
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

  const officeActivityMode: OfficeActivityMode =
    officeActivityModeProp ??
    (officeModeOverride === 'break' || workflow.lifecyclePhase === 'idle'
      ? 'break'
      : 'work');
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
        event.stopPropagation();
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
    if (onSelectLifecyclePhase) {
      onSelectLifecyclePhase(phaseId);
      return;
    }
    if (phaseId === 'idle') {
      onSetOfficeModeOverride?.('break');
      return;
    }
    if (phaseId === lifecyclePhase && !isReplaying && !isBreakMode) {
      return;
    }
    onSetOfficeModeOverride?.('auto');
    const targetDef = LIFECYCLE_PHASES.find((p) => p.id === phaseId);
    if (targetDef?.targetStage) {
      onSelectStage(targetDef.targetStage);
    }
  };

  const handleSelectSubstep = (stageId: WorkflowStageId) => {
    onSetOfficeModeOverride?.('auto');
    onSelectStage(stageId);
    setShowSubstepPopover(false);
    substepTriggerRef.current?.focus();
  };

  const isAmbientIdlePatrol =
    !isBreakMode && !summonedDepartmentId && !isIssueAlert && !isActiveHandoff;

  // Refresh randomized break session seed whenever entering Break Mode so groupings vary each break
  const prevBreakModeRef = useRef(isBreakMode);
  useEffect(() => {
    if (isBreakMode && !prevBreakModeRef.current) {
      setBreakSessionSeed(createRandomBreakSeed());
      setBreakTick(0);
    }
    prevBreakModeRef.current = isBreakMode;
  }, [isBreakMode]);

  // Rotate casual break-mode conversations, randomized cluster formations & corridor strolling
  // on jittered intervals (3.6s–5.6s) so social rhythm feels natural rather than metronomic
  useEffect(() => {
    if (!isBreakMode || isMotionPaused || prefersReducedMotion) return;
    let cancelled = false;
    let timerId = 0;

    const scheduleNextTick = () => {
      timerId = window.setTimeout(() => {
        if (cancelled) return;
        if (typeof document === 'undefined' || !document.hidden) {
          setBreakTick((prev) => prev + 1);
        }
        scheduleNextTick();
      }, getNextBreakTickDelayMs());
    };

    scheduleNextTick();
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [isBreakMode, isMotionPaused, prefersReducedMotion]);

  // Lightweight Random Office Events scheduler (Idle / Social Break Mode ONLY).
  // Immediately yields & clears whenever any real workflow stage, replay, alert, or pause arrives.
  const canRunRandomEvents = canTriggerRandomOfficeEvent({
    isBreakMode,
    isReplaying,
    isIssueAlert,
    workflowMode: workflow.mode,
    isMotionPaused,
    prefersReducedMotion,
  });

  useEffect(() => {
    if (!canRunRandomEvents) {
      setActiveRandomEvent((prev) => (prev === null ? prev : null));
      return;
    }

    let cancelled = false;
    const activeTimers: number[] = [];

    const clearAllTimers = () => {
      while (activeTimers.length > 0) {
        const id = activeTimers.pop();
        if (id !== undefined) window.clearTimeout(id);
      }
    };

    const scheduleNextEvent = () => {
      const cooldownMs = getNextRandomEventCooldownMs();
      const cooldownTimer = window.setTimeout(() => {
        if (cancelled) return;
        // Skip triggering while tab is hidden; reschedule cleanly
        if (typeof document !== 'undefined' && document.hidden) {
          scheduleNextEvent();
          return;
        }
        const step = randomEventStepRef.current++;
        const eventId = selectNextRandomOfficeEventId(step, breakSessionSeed);
        const durationMs = getRandomEventDurationMs();
        const event = buildRandomOfficeEvent(
          eventId,
          step,
          breakSessionSeed,
          durationMs,
        );

        setActiveRandomEvent(evaluateRandomOfficeEventBeat(event, 0));

        const beat1Timer = window.setTimeout(() => {
          if (cancelled) return;
          setActiveRandomEvent(evaluateRandomOfficeEventBeat(event, 1));
        }, Math.round(durationMs / 3));
        activeTimers.push(beat1Timer);

        const beat2Timer = window.setTimeout(() => {
          if (cancelled) return;
          setActiveRandomEvent(evaluateRandomOfficeEventBeat(event, 2));
        }, Math.round((durationMs * 2) / 3));
        activeTimers.push(beat2Timer);

        const endTimer = window.setTimeout(() => {
          if (cancelled) return;
          setActiveRandomEvent(null);
          scheduleNextEvent();
        }, durationMs);
        activeTimers.push(endTimer);
      }, cooldownMs);
      activeTimers.push(cooldownTimer);
    };

    scheduleNextEvent();

    return () => {
      cancelled = true;
      clearAllTimers();
      setActiveRandomEvent((prev) => (prev === null ? prev : null));
    };
  }, [canRunRandomEvents, breakSessionSeed]);

  useEffect(() => {
    if (!isAmbientIdlePatrol || isMotionPaused || prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setPatrolIndex((prev) => (prev + 1) % CLARA_PATROL_LOOP.length);
    }, CLARA_PATROL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isAmbientIdlePatrol, isMotionPaused, prefersReducedMotion]);

  const [webglReady, setWebglReady] = useState<boolean>(() => isWebGLAvailable());

  // Ambient strolling for Dev Lead & Test Lead is 2D-fallback-only (in 3D mode AMBIENT_STROLL_3D is empty)
  useEffect(() => {
    if (webglReady || !isAmbientIdlePatrol || isMotionPaused || prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setStrollTick((prev) => prev + 1);
    }, AMBIENT_STROLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [webglReady, isAmbientIdlePatrol, isMotionPaused, prefersReducedMotion]);

  const claraMotion = useMemo(
    () =>
      resolveClaraMotion({
        summonedDepartmentId,
        isIssueAlert,
        isActiveHandoff,
        stage: workflow.stage,
        patrolIndex,
        claraSyncPulse,
      }),
    [
      summonedDepartmentId,
      isIssueAlert,
      isActiveHandoff,
      workflow.stage,
      patrolIndex,
      claraSyncPulse,
    ],
  );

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
      _dispatchedByLoopId?: string,
    ) => {
      if (kind === 'permanent') {
        onSelectLoop(id);
      } else {
        onSelectCollaborator(id);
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
  const [claraLlmActivity, setClaraLlmActivity] = useState<ClaraLlmActivityState>(
    () => getClaraLlmActivity(),
  );
  const [customHandoffExchange, setCustomHandoffExchange] =
    useState<HandoffDialogueExchange | null>(null);

  useEffect(() => subscribeClaraLlmActivity(setClaraLlmActivity), []);

  const hasSavedClaraLlmConfig = useCallback((): boolean => {
    try {
      const raw = window.localStorage?.getItem('sloop_clara_llm_config_v1');
      if (!raw) return false;
      const parsed = JSON.parse(raw) as { baseUrl?: unknown; model?: unknown };
      return (
        typeof parsed.baseUrl === 'string' &&
        parsed.baseUrl.trim().length > 0 &&
        typeof parsed.model === 'string' &&
        parsed.model.trim().length > 0
      );
    } catch {
      return false;
    }
  }, []);

  const [claraDrawerTab, setClaraDrawerTab] = useState<'chat' | 'details'>(() =>
    hasSavedClaraLlmConfig() ? 'chat' : 'details',
  );
  const [claraOpenSettingsInitially, setClaraOpenSettingsInitially] =
    useState<boolean>(false);
  const prevDrawerFocusedIdRef = useRef<string | null>(null);

  const claraDrawerTabIds = useMemo(() => ['chat', 'details'] as const, []);
  const handleSelectClaraDrawerTab = useCallback((tabId: 'chat' | 'details') => {
    setClaraDrawerTab(tabId);
    if (tabId === 'chat') {
      setClaraOpenSettingsInitially(false);
    }
  }, []);
  const {
    registerTabRef: registerClaraTabRef,
    getTabIndex: getClaraTabIndex,
    handleTabKeyDown: handleClaraTabKeyDown,
  } = useRovingTablist<'chat' | 'details'>({
    tabIds: claraDrawerTabIds,
    activeTabId: claraDrawerTab,
    onSelectTab: handleSelectClaraDrawerTab,
  });

  const effectiveHandoffExchange = customHandoffExchange ?? handoffExchange;

  useEffect(() => {
    if (!effectiveHandoffExchange) {
      setActiveBeatBubbles((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }

    // Beat 1 (0ms): Sender speaks concise Chinese handoff/dispatch line
    setActiveBeatBubbles(evaluateHandoffExchange(effectiveHandoffExchange, 0).activeBubbles);

    // Beat 2 (RECEIVER_BEAT_DELAY_MS): Receiver pops up concise acknowledgment ("收到...")
    const receiverTimer = window.setTimeout(() => {
      setActiveBeatBubbles(
        evaluateHandoffExchange(effectiveHandoffExchange, RECEIVER_BEAT_DELAY_MS).activeBubbles,
      );
    }, RECEIVER_BEAT_DELAY_MS);

    // Sender finishes slightly after receiver responds
    const senderDismissTimer = window.setTimeout(() => {
      setActiveBeatBubbles(
        evaluateHandoffExchange(effectiveHandoffExchange, SENDER_BUBBLE_DURATION_MS).activeBubbles,
      );
    }, SENDER_BUBBLE_DURATION_MS);

    // Final auto-dismiss: both bubbles cleared cleanly (no lingering/stuck bubbles)
    const completeTimer = window.setTimeout(() => {
      setActiveBeatBubbles(
        evaluateHandoffExchange(effectiveHandoffExchange, EXCHANGE_TOTAL_DURATION_MS).activeBubbles,
      );
      if (customHandoffExchange && effectiveHandoffExchange.key === customHandoffExchange.key) {
        setCustomHandoffExchange(null);
      }
    }, EXCHANGE_TOTAL_DURATION_MS);

    return () => {
      window.clearTimeout(receiverTimer);
      window.clearTimeout(senderDismissTimer);
      window.clearTimeout(completeTimer);
    };
  }, [effectiveHandoffExchange, customHandoffExchange]);

  const handleConfirmClaraDispatch = useCallback(
    async (intent: ClaraDispatchIntent) => {
      const compactTitle =
        intent.title.length > 16 ? `${intent.title.slice(0, 15)}…` : intent.title;
      setCustomHandoffExchange({
        key: `clara-llm-dispatch-${Date.now()}-${intent.targetCharacterId}`,
        senderId: CLARA_LOOP_ID,
        receiverId: intent.targetCharacterId,
        senderLine: `派发：${compactTitle}`,
        receiverLine: '收到，马上跟进处理',
      });
      playBubblePop(soundEnabled);

      const localDraftId = `DRAFT-LLM-${Date.now().toString(36).slice(-4).toUpperCase()}`;
      const draftTask: KanbanTask = {
        id: localDraftId,
        title: intent.title,
        description: intent.summary,
        stage: 'discovery',
        priority: intent.priority,
        altitude: 'MEDIUM',
        loopId: intent.targetLoopId,
        insightSummary: `由 Clara 大模型试点派发给 ${intent.targetRoleName}（本地草稿）`,
        progress: getStageProgress('discovery'),
        updatedAt: '刚刚',
        isLocalDraft: true,
      };
      onCreateLocalDraft?.(draftTask);
      setStageAnnouncement(
        `Clara 已向 ${intent.targetRoleName} 派发任务「${intent.title}」并触发 3D 交接动画`,
      );

      if (enableRemoteDispatch) {
        let dispatchToken = '';
        try {
          dispatchToken =
            window.sessionStorage?.getItem('sloop_dispatch_token_v1')?.trim() ?? '';
        } catch {
          dispatchToken = '';
        }
        if (dispatchToken) {
          try {
            const response = await fetch('/api/workflow/dispatch', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${dispatchToken}`,
              },
              body: JSON.stringify({
                title: intent.title,
                description: intent.summary,
                priority: intent.priority,
                altitude: 'MEDIUM',
                loopId: intent.targetLoopId,
                targetRole: intent.targetRoleName,
              }),
            });
            if (response.status === 201) {
              let issueNumber: number | null = null;
              try {
                const payload = (await response.json()) as { issueNumber?: unknown };
                if (
                  typeof payload?.issueNumber === 'number' &&
                  Number.isFinite(payload.issueNumber)
                ) {
                  issueNumber = payload.issueNumber;
                }
              } catch {
                // Ignore response body parse errors after HTTP 201
              }
              onRemoveLocalDraft?.(localDraftId);
              onTaskDispatched?.();
              return {
                remoteDispatched: true,
                note: issueNumber
                  ? `已触发 3D 交接并同步派发（任务 #${issueNumber}）`
                  : '已触发 3D 交接并同步派发',
              };
            }
            if (response.status === 401) {
              try {
                window.sessionStorage?.removeItem('sloop_dispatch_token_v1');
              } catch {
                // Ignore sessionStorage errors in restricted browser environments
              }
              return {
                localDraftId,
                remoteDispatched: false,
                note: `远端派发失败（HTTP 401：派发令牌已失效并清除），已保留本地草稿 ${localDraftId}，请重新验证后重试`,
              };
            }
            return {
              localDraftId,
              remoteDispatched: false,
              note: `远端派发失败（HTTP ${response.status}），已保留本地草稿 ${localDraftId} 供重试`,
            };
          } catch {
            return {
              localDraftId,
              remoteDispatched: false,
              note: `远端派发网络异常，已保留本地草稿 ${localDraftId} 供重试`,
            };
          }
        }
      }

      return {
        localDraftId,
        remoteDispatched: false,
        note: `已触发 3D 交接并记录本地草稿 ${localDraftId}`,
      };
    },
    [
      enableRemoteDispatch,
      onCreateLocalDraft,
      onRemoveLocalDraft,
      onTaskDispatched,
      soundEnabled,
    ],
  );

  useEffect(() => {
    const syncNightMode = () => {
      const next = isNightChatterHour(new Date().getHours());
      setIsNightMode((prev) => (prev === next ? prev : next));
    };
    const timer = window.setInterval(syncNightMode, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const handleSelectOfficeProp = useCallback(
    (propId: ClickableOfficePropId) => {
      const nextRoll = propMemoRollsRef.current[propId] ?? 0;
      propMemoRollsRef.current[propId] = nextRoll + 1;
      const memo = getOfficePropMemo(propId, nextRoll);
      setShowRosterPopover(false);
      setShowShortcutsHelp(false);
      setActivePropMemo(memo);
      setStageAnnouncement(`${memo.title}：${memo.message}`);
      playBubblePop(soundEnabled);
    },
    [soundEnabled],
  );

  const claraQueuedTasks = useMemo(
    () =>
      normalizeQueuedTasks(workflow.queuedTasks).map((item) => {
        const cleanTitle = SHOW_GITHUB_UI
          ? item.title
          : sanitizeDemoIdentity(item.title) || item.title;
        const roleLabel = item.role
          ? SHOW_GITHUB_UI
            ? getRoleDisplayName(item.role)
            : sanitizeDemoIdentity(getRoleDisplayName(item.role)) ||
              getRoleDisplayName(item.role)
          : undefined;
        return {
          ...item,
          title: cleanTitle,
          roleLabel,
        };
      }),
    [workflow.queuedTasks],
  );

  // Build 3D character descriptors for Three.js WebGL scene
  const characters3D = useMemo<Office3DCharacterInput[]>(
    () =>
      buildCharacters3D({
        loopById,
        stage: workflow.stage,
        roles: workflow.roles,
        activeTempIds: stageDef.activeTempIds,
        claraMotion,
        summonedDepartmentId,
        isIssueAlert,
        isAmbientIdlePatrol,
        isBreakMode,
        isNightMode,
        isReleaseBeat,
        breakTick,
        breakSessionSeed,
        activeRandomEvent: canRunRandomEvents ? activeRandomEvent : null,
        activeBeatBubbles,
        strollTick,
        selectedLoopId,
        claraSyncPulse,
        taskCountByLoop,
        selectedCollaboratorId,
        officeModeOverride,
        isActiveHandoff,
        hasCustomHandoffExchange: Boolean(customHandoffExchange),
        claraLlmActivity,
        claraQueuedTaskCount: claraQueuedTasks.length,
      }),
    [
      loopById,
      workflow.stage,
      workflow.roles,
      stageDef.activeTempIds,
      claraMotion,
      summonedDepartmentId,
      isIssueAlert,
      isAmbientIdlePatrol,
      isBreakMode,
      isNightMode,
      isReleaseBeat,
      breakTick,
      breakSessionSeed,
      canRunRandomEvents,
      activeRandomEvent,
      activeBeatBubbles,
      strollTick,
      selectedLoopId,
      claraSyncPulse,
      taskCountByLoop,
      selectedCollaboratorId,
      officeModeOverride,
      isActiveHandoff,
      customHandoffExchange,
      claraLlmActivity,
      claraQueuedTasks.length,
    ],
  );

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
    if (
      selectedCollaboratorId &&
      TEMPORARY_COLLABORATORS.some((c) => c.id === selectedCollaboratorId)
    ) {
      return selectedCollaboratorId;
    }
    if (selectedLoopId !== 'ALL') return selectedLoopId;
    return null;
  }, [selectedCollaboratorId, selectedLoopId]);

  const focusedDetail = useMemo(
    () =>
      buildFocusedCharacterDetail({
        focusedCharacterId,
        activeTempCollaborators,
        loopById,
        loopTelemetryById,
        stage: workflow.stage,
        stageIndex: workflow.stageIndex,
        stageLabel: workflow.stageLabel,
        lifecyclePhase,
        isBreakMode,
        activeRoles: workflow.activeRoles,
        roles: workflow.roles,
        updatedAt: workflow.updatedAt,
        requirementId: workflow.requirementId,
        requirementTitle: workflow.requirementTitle,
        claraBubble: claraMotion.bubble,
      }),
    [
      focusedCharacterId,
      activeTempCollaborators,
      loopById,
      loopTelemetryById,
      workflow.stage,
      workflow.stageIndex,
      workflow.stageLabel,
      lifecyclePhase,
      isBreakMode,
      workflow.activeRoles,
      workflow.roles,
      workflow.updatedAt,
      workflow.requirementId,
      workflow.requirementTitle,
      claraMotion.bubble,
    ],
  );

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

  // Non-modal focus entry & restoration for RosterPopover, OfficeCharacterDrawer, and ShortcutsPopover.
  // RosterPopover is registered before OfficeCharacterDrawer so selecting a character closes the
  // roster first and then moves focus cleanly into the newly opened detail drawer.
  const drawerRef = useRef<HTMLElement | null>(null);
  const drawerCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const shortcutsAnchorRef = useRef<HTMLDivElement | null>(null);
  const shortcutsPopoverRef = useRef<HTMLDivElement | null>(null);
  const shortcutsCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const rosterAnchorRef = useRef<HTMLDivElement | null>(null);
  const rosterPopoverRef = useRef<HTMLDivElement | null>(null);
  const rosterCloseBtnRef = useRef<HTMLButtonElement | null>(null);

  useOverlayFocus({
    isOpen: showRosterPopover,
    containerRef: rosterPopoverRef,
    initialFocusRef: rosterCloseBtnRef,
    mode: 'non-modal',
  });

  useOverlayFocus({
    isOpen: Boolean(focusedDetail),
    containerRef: drawerRef,
    initialFocusRef: drawerCloseBtnRef,
    mode: 'non-modal',
  });

  const isClaraDrawerOpen = focusedDetail?.id === CLARA_LOOP_ID;
  const isClaraChatTabOpen = Boolean(isClaraDrawerOpen && claraDrawerTab === 'chat');

  useEffect(() => {
    const nextId = focusedDetail?.id ?? null;
    const prevId = prevDrawerFocusedIdRef.current;
    prevDrawerFocusedIdRef.current = nextId;
    if (nextId === CLARA_LOOP_ID && prevId !== CLARA_LOOP_ID) {
      setClaraDrawerTab(hasSavedClaraLlmConfig() ? 'chat' : 'details');
      setClaraOpenSettingsInitially(false);
    }
  }, [focusedDetail?.id, hasSavedClaraLlmConfig]);

  useOverlayFocus({
    isOpen: showShortcutsHelp,
    containerRef: shortcutsPopoverRef,
    initialFocusRef: shortcutsCloseBtnRef,
    mode: 'non-modal',
  });

  useOverlayFocus({
    isOpen: Boolean(activePropMemo),
    containerRef: propMemoPopoverRef,
    initialFocusRef: propMemoCloseBtnRef,
    mode: 'non-modal',
  });

  // Close the clickable office prop memo popover on outside pointer click
  useEffect(() => {
    if (!activePropMemo) return;
    const handlePointerDown = (event: MouseEvent | PointerEvent) => {
      if (
        propMemoPopoverRef.current &&
        !propMemoPopoverRef.current.contains(event.target as Node)
      ) {
        setActivePropMemo(null);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [activePropMemo]);

  // Close the shortcuts help popover on outside pointer click
  useEffect(() => {
    if (!showShortcutsHelp) return;
    const handlePointerDown = (event: MouseEvent | PointerEvent) => {
      if (
        shortcutsAnchorRef.current &&
        !shortcutsAnchorRef.current.contains(event.target as Node)
      ) {
        setShowShortcutsHelp(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [showShortcutsHelp]);

  // Close the roster popover on outside pointer click
  useEffect(() => {
    if (!showRosterPopover) return;
    const handlePointerDown = (event: MouseEvent | PointerEvent) => {
      if (
        rosterAnchorRef.current &&
        !rosterAnchorRef.current.contains(event.target as Node)
      ) {
        setShowRosterPopover(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [showRosterPopover]);

  // Measure the 2D stage container when !webglReady to apply mobile (< 720px) collision separation
  useEffect(() => {
    if (webglReady) return;
    const el = stageRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      setStageDimensions((prev) =>
        prev.width === rect.width && prev.height === rect.height
          ? prev
          : { width: rect.width, height: rect.height },
      );
    };

    updateSize();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => updateSize());
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [webglReady]);

  const rosterGroups = useMemo(() => {
    const permanent = characters3D.filter((c) => c.kind === 'permanent');
    const temp = characters3D.filter((c) => c.kind === 'temp');
    const ambient = characters3D.filter((c) => c.kind === 'ambient');
    const groups: Array<{
      id: 'permanent' | 'temp' | 'ambient';
      label: string;
      items: Office3DCharacterInput[];
    }> = [];
    if (permanent.length > 0) {
      groups.push({ id: 'permanent', label: '常驻团队', items: permanent });
    }
    if (temp.length > 0) {
      groups.push({ id: 'temp', label: '临时协作', items: temp });
    }
    if (ambient.length > 0) {
      groups.push({ id: 'ambient', label: '在岗值守', items: ambient });
    }
    return groups;
  }, [characters3D]);

  const handleSelectRosterCharacter = useCallback(
    (char: Office3DCharacterInput) => {
      handleSelect3DCharacter(char.id, char.kind, char.dispatchedByLoopId);
      if (char.kind === 'permanent') {
        const charInfo = PERMANENT_OFFICE_CHARACTERS[char.id];
        setStageAnnouncement(
          `已选中角色：${charInfo ? `${charInfo.displayName}（${charInfo.roleTitle}）` : char.displayName}`,
        );
      } else {
        const tempInfo = TEMPORARY_COLLABORATORS.find((c) => c.id === char.id);
        setStageAnnouncement(
          `已选中协作角色：${tempInfo ? `${tempInfo.name}（${tempInfo.roleTitle}）` : char.displayName}`,
        );
      }
      setShowRosterPopover(false);
    },
    [handleSelect3DCharacter],
  );

  const handleRosterPopoverKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const container = rosterPopoverRef.current;
      if (!container) return;
      const items = Array.from(
        container.querySelectorAll<HTMLButtonElement>('[data-roster-item="true"]'),
      );
      if (items.length === 0) return;
      const currentIdx = items.indexOf(
        document.activeElement as HTMLButtonElement,
      );

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        const nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % items.length;
        items[nextIdx].focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        const prevIdx =
          currentIdx <= 0 ? items.length - 1 : currentIdx - 1;
        items[prevIdx].focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        items[0].focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        items[items.length - 1].focus();
      }
    },
    [],
  );

  const mobile2DPositions = useMemo(() => {
    if (webglReady) return null;
    if (stageDimensions.width <= 0 || stageDimensions.width >= 720) {
      return null;
    }

    const inputs: Mobile2DSpriteInput[] = [];

    for (const loopId of PERMANENT_ORDER) {
      const loop = loopById.get(loopId);
      const character = PERMANENT_OFFICE_CHARACTERS[loopId];
      if (!loop || !character) continue;
      const isClara = loop.id === CLARA_LOOP_ID;
      let pos = character.stagePositions[workflow.stage];
      if (isClara) {
        pos = claraMotion.position;
      } else if (
        isAmbientIdlePatrol &&
        character.ambientStrollWaypoints &&
        character.ambientStrollWaypoints.length > 0
      ) {
        const offset = character.roleKey === 'qa-lead' ? 1 : 0;
        pos =
          character.ambientStrollWaypoints[
            (strollTick + offset) % character.ambientStrollWaypoints.length
          ];
      }
      inputs.push({
        id: `perm:${loop.id}`,
        x: pos.x,
        y: pos.y,
        isCompact: character.zone === 'gates',
      });
    }

    for (const collab of activeTempCollaborators) {
      const pos =
        collab.stagePositions[workflow.stage] ?? collab.entrancePosition;
      inputs.push({
        id: `temp:${collab.id}`,
        x: pos.x,
        y: pos.y,
        isCompact: true,
      });
    }

    for (const resident of ambientResidents) {
      const pos = resident.ambientStationPosition;
      inputs.push({
        id: `ambient:${resident.id}`,
        x: pos.x,
        y: pos.y,
        isCompact: true,
      });
    }

    return resolveMobile2DSpritePositions(
      inputs,
      stageDimensions.width,
      stageDimensions.height || 390,
    );
  }, [
    webglReady,
    stageDimensions.width,
    stageDimensions.height,
    loopById,
    workflow.stage,
    claraMotion.position,
    isAmbientIdlePatrol,
    strollTick,
    activeTempCollaborators,
    ambientResidents,
  ]);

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
        const tempInfo = TEMPORARY_COLLABORATORS.find((c) => c.id === slot.id);
        onSelectCollaborator(slot.id);
        setStageAnnouncement(
          `已选中协作角色：${tempInfo ? `${tempInfo.name}（${tempInfo.roleTitle}）` : slot.id}`,
        );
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

      // Do not intercept while a modal dialog (CreateTaskModal / TaskDetailDrawer) is open
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }

      const key = event.key;

      if (key === 'Escape') {
        if (showSubstepPopover) {
          event.preventDefault();
          setShowSubstepPopover(false);
          substepTriggerRef.current?.focus();
          return;
        }
        if (activePropMemo) {
          event.preventDefault();
          setActivePropMemo(null);
          return;
        }
        if (showRosterPopover) {
          event.preventDefault();
          setShowRosterPopover(false);
          return;
        }
        if (showShortcutsHelp) {
          event.preventDefault();
          setShowShortcutsHelp(false);
          return;
        }
        if (mobileTelemetryDrawerOpen && onCloseMobileTelemetryDrawer) {
          event.preventDefault();
          onCloseMobileTelemetryDrawer();
          setStageAnnouncement('已收起移动端状态与控制抽屉');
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
        setShowRosterPopover(false);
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

      if (key === '-') {
        event.preventDefault();
        focusSlot(10);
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
    activePropMemo,
    showSubstepPopover,
    showRosterPopover,
    showShortcutsHelp,
    mobileTelemetryDrawerOpen,
    onCloseMobileTelemetryDrawer,
    singleKeyShortcutsEnabled,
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
      {/* Live Workflow Broadcast Bar + Clara Sync/Patrol Indicator + Subtle Replay Toggle
          Desktop (> 768px): display:contents renders inline above stage unchanged.
          Mobile (<= 768px): collapsible dark-obsidian telemetry drawer toggled from header. */}
      <div
        id="office-mobile-telemetry-drawer"
        data-testid="mobile-telemetry-drawer"
        data-open={mobileTelemetryDrawerOpen ? 'true' : 'false'}
        role={isMobileViewport ? 'region' : undefined}
        aria-label={isMobileViewport ? '状态与控制抽屉' : undefined}
        hidden={isMobileViewport && !mobileTelemetryDrawerOpen ? true : undefined}
        className={`office-telemetry-drawer${
          mobileTelemetryDrawerOpen ? ' is-open' : ''
        }`}
      >
        {isMobileViewport && mobileHeroMeta && (
          <div className="mobile-drawer-hero-meta" data-testid="mobile-drawer-hero-meta">
            <div className="mobile-drawer-repo-row">
              <div className="repo-context-pill">
                <span className="mono-value text-cyan">
                  {SHOW_GITHUB_UI ? mobileHeroMeta.repoFullName : 'AI Office'}
                </span>
                <span className="pill-divider" aria-hidden="true">
                  ·
                </span>
                <span className="mono-value text-muted">
                  {SHOW_GITHUB_UI
                    ? `${mobileHeroMeta.defaultBranch} · ${mobileHeroMeta.loopCount} 角色协同 v3`
                    : `${mobileHeroMeta.loopCount} 角色协同 v3`}
                </span>
              </div>

              <div className="sync-status-cluster">
                <span
                  data-testid="github-data-source-badge"
                  className={`sync-status-badge ${
                    mobileHeroMeta.githubLoading
                      ? 'is-loading'
                      : mobileHeroMeta.githubSource === 'live'
                        ? 'is-live'
                        : 'is-demo'
                  }`}
                  title={
                    mobileHeroMeta.githubLoading
                      ? SHOW_GITHUB_UI
                        ? '正在拉取 Clara 工作流信号与 GitHub 公开数据'
                        : '正在拉取 Clara 工作流信号与实时数据'
                      : mobileHeroMeta.githubSource === 'live'
                        ? '由各部门同步至 Clara 后更新推送（页面聚焦时自动校验，支持手动刷新）'
                        : SHOW_GITHUB_UI
                          ? mobileHeroMeta.githubErrorMessage ??
                            '未获取到实时接口数据，已自动回退至本地演示模式'
                          : '未获取到实时接口数据，已自动回退至本地演示模式'
                  }
                >
                  {mobileHeroMeta.githubLoading ? (
                    <Loader2 size={11} className="spin-icon" aria-hidden="true" />
                  ) : (
                    <span className="sync-status-dot" aria-hidden="true" />
                  )}
                  <span>
                    {mobileHeroMeta.githubLoading
                      ? SHOW_GITHUB_UI
                        ? 'GitHub 同步中...'
                        : '同步中...'
                      : mobileHeroMeta.githubSource === 'live'
                        ? SHOW_GITHUB_UI
                          ? 'GitHub 实时同步'
                          : '实时同步'
                        : mobileHeroMeta.githubFallbackReason === 'rate_limited'
                          ? '本地演示模式 · 已限流'
                          : '本地演示模式'}
                  </span>
                </span>

                <button
                  type="button"
                  data-testid="github-refresh-btn"
                  className="sync-refresh-btn"
                  onClick={() => void mobileHeroMeta.onRefreshGitHub()}
                  disabled={mobileHeroMeta.githubLoading}
                  aria-label={SHOW_GITHUB_UI ? '刷新 GitHub 实时数据' : '刷新实时数据'}
                  title={
                    SHOW_GITHUB_UI
                      ? '立即拉取 Clara 推送的最新工作流信号与 GitHub 实时数据'
                      : '立即拉取 Clara 推送的最新工作流信号与实时数据'
                  }
                >
                  <RefreshCw
                    size={12}
                    className={mobileHeroMeta.githubLoading ? 'spin-icon' : undefined}
                    aria-hidden="true"
                  />
                  <span>刷新</span>
                </button>
              </div>
            </div>

            {mobileHeroMeta.latestCommit && (
              <div
                className="latest-commit-strip mobile-drawer-commit-strip"
                data-testid="github-latest-commit"
              >
                <GitCommitHorizontal
                  size={13}
                  className="text-violet"
                  aria-hidden="true"
                />
                <span className="mono-value text-cyan">
                  {mobileHeroMeta.latestCommit.shortSha}
                </span>
                <span className="latest-commit-msg">
                  {sanitizeDemoIdentity(mobileHeroMeta.latestCommit.message)}
                </span>
                <span className="latest-commit-meta">
                  {sanitizeDemoIdentity(mobileHeroMeta.latestCommit.author)} ·{' '}
                  {formatRelativeTime(mobileHeroMeta.latestCommit.date)}
                </span>
                {SHOW_GITHUB_UI && isSafeHttpUrl(mobileHeroMeta.latestCommit.url) && (
                  <a
                    href={mobileHeroMeta.latestCommit.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="latest-commit-link"
                    aria-label={`查看最新提交 ${mobileHeroMeta.latestCommit.shortSha}`}
                  >
                    <ExternalLink size={11} aria-hidden="true" />
                  </a>
                )}
              </div>
            )}
          </div>
        )}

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
            title={sanitizeDemoIdentity(workflow.activeTaskSummary)}
          >
            {workflow.requirementId}
            {workflow.signalMeta?.requestedBy
              ? ` · @${sanitizeDemoIdentity(workflow.signalMeta.requestedBy)}`
              : ''}
          </span>
          {workflow.requirementTitle && (
            <span
              className="office-req-title"
              data-testid="workflow-requirement-title"
              title={sanitizeDemoIdentity(workflow.requirementTitle)}
            >
              {sanitizeDemoIdentity(workflow.requirementTitle)}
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
            title={sanitizeDemoIdentity(workflow.broadcast)}
          >
            {sanitizeDemoIdentity(workflow.broadcast)}
          </span>
        </div>

        <div className="office-live-controls">
          {hasManualOverride && (
            <button
              type="button"
              className="office-subtle-btn"
              onClick={onClearStageOverride}
              title={
                SHOW_GITHUB_UI
                  ? '恢复由真实 GitHub 与工作流状态自动驱动'
                  : '恢复由实时工作流状态自动驱动'
              }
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

          <div ref={rosterAnchorRef} className="office-roster-anchor">
            <button
              type="button"
              data-testid="office-roster-toggle"
              className={`office-subtle-btn office-icon-toggle${showRosterPopover ? ' is-active' : ''}`}
              aria-expanded={showRosterPopover}
              aria-controls="office-roster-popover"
              title="查看并切换 3D 办公室所有成员"
              onClick={() => {
                setShowShortcutsHelp(false);
                setShowRosterPopover((prev) => !prev);
              }}
            >
              <Users size={11} aria-hidden="true" />
              <span>成员列表</span>
            </button>

            {showRosterPopover && (
              <div
                ref={rosterPopoverRef}
                id="office-roster-popover"
                role="region"
                aria-label="3D 办公室成员列表"
                data-testid="office-roster-popover"
                className="office-roster-popover"
                tabIndex={-1}
                onKeyDown={handleRosterPopoverKeyDown}
              >
                <div className="office-roster-header">
                  <strong>成员列表（{characters3D.length}）</strong>
                  <button
                    ref={rosterCloseBtnRef}
                    type="button"
                    className="office-shortcuts-close"
                    data-testid="office-roster-close-btn"
                    onClick={() => setShowRosterPopover(false)}
                    aria-label="关闭成员列表"
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </div>
                <div className="office-roster-groups">
                  {rosterGroups.map((group) => (
                    <div
                      key={group.id}
                      className="office-roster-group"
                      role="group"
                      aria-labelledby={`office-roster-group-${group.id}`}
                    >
                      <div
                        id={`office-roster-group-${group.id}`}
                        className="office-roster-group-title"
                      >
                        {group.label} · {group.items.length}
                      </div>
                      <div className="office-roster-list">
                        {group.items.map((char) => {
                          const isWorking = Boolean(
                            char.isWorkingRole ||
                              char.isSpeaking ||
                              char.kind === 'temp',
                          );
                          const permMeta =
                            char.kind === 'permanent'
                              ? PERMANENT_OFFICE_CHARACTERS[char.id]
                              : undefined;
                          const tempMeta =
                            char.kind !== 'permanent'
                              ? TEMPORARY_COLLABORATORS.find(
                                  (c) => c.id === char.id,
                                )
                              : undefined;
                          const roleMeta = permMeta ?? tempMeta;
                          const itemTitle = roleMeta
                            ? `${char.displayName} · ${roleMeta.roleTitle}（${roleMeta.stationLabel}）`
                            : char.displayName;
                          return (
                            <button
                              key={`${char.kind}-${char.id}`}
                              type="button"
                              data-roster-item="true"
                              data-testid={`office-roster-item-${char.id}`}
                              className={`office-roster-item accent-${char.accent}${char.isSelected ? ' is-selected' : ''}`}
                              title={itemTitle}
                              aria-pressed={char.isSelected}
                              aria-current={char.isSelected ? 'true' : undefined}
                              onClick={() => handleSelectRosterCharacter(char)}
                            >
                              <span
                                className={`node-status-dot accent-${char.accent}`}
                                aria-hidden="true"
                              />
                              <span className="office-roster-item-name">
                                {char.displayName}
                              </span>
                              <span
                                className={`office-roster-status${isWorking ? ' is-working' : ''}`}
                              >
                                {isWorking ? '工作中' : '待机'}
                              </span>
                              {typeof char.taskCount === 'number' && (
                                <span
                                  className="office-roster-count mono-value"
                                  aria-label={`${char.taskCount} 项任务`}
                                >
                                  {char.taskCount}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="office-shortcuts-anchor" ref={shortcutsAnchorRef}>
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
              onClick={() => {
                setShowRosterPopover(false);
                setShowShortcutsHelp((prev) => !prev);
              }}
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
                    <kbd className="inline-kbd">1-9 / 0 / -</kbd>
                    <span>
                      聚焦第 1–{PERMANENT_ORDER.length + TEMPORARY_COLLABORATORS.length} 位角色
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

        {isMobileViewport && handoffArc && arcMid && !isPrArcStage && (
          <div
            className={`mobile-drawer-handoff-pill accent-${handoffArc.accent}`}
            data-testid="mobile-drawer-handoff-pill"
          >
            <span className="artifact-icon-orb" aria-hidden="true">
              {handoffArc.artifactType === 'crystal' && <Diamond size={12} />}
              {handoffArc.artifactType === 'spec' && <FileCode2 size={12} />}
              {handoffArc.artifactType === 'deploy_beam' && <Rocket size={12} />}
            </span>
            <span className="mobile-drawer-handoff-label">{handoffArc.label}</span>
          </div>
        )}
      </div>
      </div>

      {/* Unified 3D WebGL Virtual Office Stage (with Graceful Non-WebGL Fallback) */}
      <div
        ref={stageRef}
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
                  wideRightDrawer={isClaraChatTabOpen}
                  hasHandoffPill={Boolean(handoffArc && arcMid && !isPrArcStage)}
                  reducedMotion={prefersReducedMotion}
                  isPaused={isMotionPaused}
                  onSelectCharacter={handleSelect3DCharacter}
                  onSelectOfficeProp={handleSelectOfficeProp}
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

        {activePropMemo && (
          <div
            ref={propMemoPopoverRef}
            className="office-prop-memo-popover"
            data-testid="office-prop-memo-popover"
            data-prop-id={activePropMemo.propId}
            role="dialog"
            aria-modal="false"
            aria-labelledby="office-prop-memo-title"
            aria-describedby="office-prop-memo-body"
          >
            <div className="office-prop-memo-header">
              <div className="office-prop-memo-heading">
                <span className="office-prop-memo-badge">{activePropMemo.badge}</span>
                <strong id="office-prop-memo-title" className="office-prop-memo-title">
                  {activePropMemo.title}
                </strong>
              </div>
              <button
                ref={propMemoCloseBtnRef}
                type="button"
                className="office-shortcuts-close"
                data-testid="office-prop-memo-close"
                onClick={() => setActivePropMemo(null)}
                aria-label="关闭办公室彩蛋便签 (Esc)"
                title="关闭 (Esc)"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
            <p className="office-prop-memo-subtitle">{activePropMemo.subtitle}</p>
            <p id="office-prop-memo-body" className="office-prop-memo-body">
              {activePropMemo.message}
            </p>
            <div className="office-prop-memo-actions">
              <button
                type="button"
                className="office-prop-memo-reroll"
                data-testid="office-prop-memo-reroll"
                onClick={() => handleSelectOfficeProp(activePropMemo.propId)}
              >
                <Sparkles size={11} aria-hidden="true" />
                <span>再抽一条</span>
              </button>
              <span className="office-prop-memo-hint">按 Esc 或点击空白关闭</span>
            </div>
          </div>
        )}

        {focusedDetail && (
          <aside
            ref={drawerRef}
            className={`office-3d-detail-drawer accent-${focusedDetail.accent}${isClaraChatTabOpen ? ' is-clara-chat' : ''}`}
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

            {isClaraDrawerOpen && (
              <div
                className="office-drawer-tabs"
                role="tablist"
                aria-label="Clara 视图切换"
                data-testid="clara-drawer-tablist"
              >
                <button
                  ref={registerClaraTabRef('chat')}
                  type="button"
                  role="tab"
                  id="clara-tab-chat"
                  aria-controls="clara-tabpanel-chat"
                  aria-selected={claraDrawerTab === 'chat'}
                  tabIndex={getClaraTabIndex('chat')}
                  className={`office-drawer-tab${claraDrawerTab === 'chat' ? ' is-active' : ''}`}
                  data-testid="clara-drawer-tab-chat"
                  onClick={() => handleSelectClaraDrawerTab('chat')}
                  onKeyDown={(event) => handleClaraTabKeyDown(event, 0)}
                >
                  对话
                </button>
                <button
                  ref={registerClaraTabRef('details')}
                  type="button"
                  role="tab"
                  id="clara-tab-details"
                  aria-controls="clara-tabpanel-details"
                  aria-selected={claraDrawerTab === 'details'}
                  tabIndex={getClaraTabIndex('details')}
                  className={`office-drawer-tab${claraDrawerTab === 'details' ? ' is-active' : ''}`}
                  data-testid="clara-drawer-tab-details"
                  onClick={() => handleSelectClaraDrawerTab('details')}
                  onKeyDown={(event) => handleClaraTabKeyDown(event, 1)}
                >
                  详情
                </button>
              </div>
            )}

            {isClaraChatTabOpen ? (
              <div
                id="clara-tabpanel-chat"
                role="tabpanel"
                aria-labelledby="clara-tab-chat"
                className="office-drawer-clara-chat-panel"
              >
                <ErrorBoundary
                  key={`clara-chat-boundary-${claraPilotLazyState.attempt}`}
                  fallbackRender={({ retry }) => (
                    <div
                      className="office-drawer-clara-fallback"
                      role="alert"
                      data-testid="clara-chat-error-fallback"
                    >
                      <p className="office-drawer-clara-fallback-title">
                        Clara 对话面板加载失败
                      </p>
                      <p className="office-drawer-clara-fallback-desc">
                        网络波动或模块加载异常，点击下方按钮即可重新加载。
                      </p>
                      <button
                        type="button"
                        className="error-boundary-btn error-boundary-btn-primary"
                        data-testid="clara-chat-retry-btn"
                        onClick={() => {
                          handleRetryClaraPilot();
                          retry();
                        }}
                      >
                        重试加载对话
                      </button>
                    </div>
                  )}
                >
                  <Suspense
                    fallback={
                      <div
                        className="office-drawer-clara-loading"
                        role="status"
                        aria-live="polite"
                        data-testid="clara-chat-loading"
                      >
                        正在加载 Clara 对话面板…
                      </div>
                    }
                  >
                    <claraPilotLazyState.Component
                      workflow={workflow}
                      tasks={tasks}
                      onLlmActivityChange={setClaraLlmActivity}
                      onConfirmDispatch={handleConfirmClaraDispatch}
                      openSettingsInitially={claraOpenSettingsInitially}
                    />
                  </Suspense>
                </ErrorBoundary>
              </div>
            ) : (
              <div
                id={isClaraDrawerOpen ? 'clara-tabpanel-details' : undefined}
                role={isClaraDrawerOpen ? 'tabpanel' : undefined}
                aria-labelledby={isClaraDrawerOpen ? 'clara-tab-details' : undefined}
                className="office-drawer-details-panel"
              >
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

                {isClaraDrawerOpen && (
                  <section
                    className="clara-queued-tasks"
                    data-testid="clara-queued-tasks-section"
                    aria-label="排期任务队列"
                  >
                    <div className="clara-queued-tasks-header">
                      <span className="clara-queued-tasks-title">排期任务队列</span>
                      <span
                        className="clara-queued-tasks-count mono-value"
                        data-testid="clara-queued-tasks-count"
                      >
                        {claraQueuedTasks.length}
                      </span>
                    </div>
                    {claraQueuedTasks.length === 0 ? (
                      <p
                        className="clara-queued-tasks-empty"
                        data-testid="clara-queued-tasks-empty"
                      >
                        当前暂无排期任务
                      </p>
                    ) : (
                      <ol
                        {...getScrollRegionProps({
                          className: 'clara-queued-tasks-list',
                          ariaLabel: 'Clara 排期任务队列',
                        })}
                        data-testid="clara-queued-tasks-list"
                      >
                        {claraQueuedTasks.map((item, idx) => (
                          <li
                            key={item.id ?? `qt-${idx}-${item.title}`}
                            className="clara-queued-task-item"
                            data-testid="clara-queued-task-item"
                          >
                            <span className="clara-queued-task-index mono-value">
                              #{idx + 1}
                            </span>
                            <span
                              className={`clara-queued-task-priority mono-value priority-${item.priority.toLowerCase()}`}
                            >
                              {item.priority}
                            </span>
                            <span
                              className="clara-queued-task-title"
                              title={item.title}
                            >
                              {item.title}
                            </span>
                            {item.roleLabel && (
                              <span className="clara-queued-task-role">
                                {item.roleLabel}
                              </span>
                            )}
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>
                )}

                <p className="office-drawer-desc">{focusedDetail.description}</p>

                <div className="office-drawer-metrics">
                  {focusedDetail.metrics.map((m) => (
                    <div key={m.label} className="office-drawer-metric">
                      <span className="office-drawer-metric-label">{m.label}</span>
                      <span className="office-drawer-metric-val mono-value">{m.value}</span>
                    </div>
                  ))}
                </div>

                {isClaraDrawerOpen && !hasSavedClaraLlmConfig() && (
                  <div
                    className="clara-details-byok-prompt"
                    data-testid="clara-details-byok-prompt"
                  >
                    <span className="clara-details-byok-text">
                      接入本机或兼容模型后即可与 Clara 对话
                    </span>
                    <button
                      type="button"
                      className="clara-llm-configure-pill"
                      data-testid="clara-details-configure-btn"
                      onClick={() => {
                        setClaraOpenSettingsInitially(true);
                        setClaraDrawerTab('chat');
                      }}
                    >
                      配置本地模型
                    </button>
                  </div>
                )}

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
              </div>
            )}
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
              {activePrNumber !== null ? `PR #${activePrNumber}` : '暂无活跃 PR'}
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

            const resolvedPosOverride =
              mobile2DPositions?.get(`perm:${loop.id}`) ??
              (isClara ? claraMotion.position : ambientPosOverride);

            const isClaraLlmActive2D =
              isClara && claraLlmActivity.status !== 'idle';
            const customBeatBubble2D = customHandoffExchange
              ? activeBeatBubbles[loop.id]
              : undefined;
            const claraQueueHint2D =
              isClara && !isBreakMode && !isReleaseBeat && claraQueuedTasks.length > 0
                ? `排期中 ${claraQueuedTasks.length} 项`
                : null;
            const resolvedBubble2D = isClaraLlmActive2D
              ? claraLlmActivity.bubbleText || 'Clara 正在思考…'
              : customBeatBubble2D
                ? customBeatBubble2D.text
                : formatted2D.isWorking
                  ? claraQueueHint2D
                    ? `${formatted2D.text} · ${claraQueueHint2D}`
                    : formatted2D.text
                  : claraQueueHint2D
                    ? claraQueueHint2D
                    : isClara
                      ? claraMotion.bubble
                      : undefined;

            return (
              <CharacterSprite
                key={loop.id}
                loop={loop}
                character={character}
                stage={workflow.stage}
                isSelected={selectedLoopId === loop.id}
                isStageActive={isStageActive}
                isClaraCoordinator={isClara}
                isSyncPulsing={claraSyncPulse || isClaraLlmActive2D}
                positionOverride={resolvedPosOverride}
                bubbleOverride={resolvedBubble2D}
                isWorkingRole={
                  formatted2D.isWorking ||
                  Boolean(customBeatBubble2D) ||
                  isClaraLlmActive2D
                }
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
            const rawPos =
              collab.stagePositions[workflow.stage] ?? collab.entrancePosition;
            const pos = mobile2DPositions?.get(`temp:${collab.id}`) ?? rawPos;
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

          {/* Ambient On-Duty Station Presence for Non-Dispatched Execution Roles (keeps all 11 roles alive) */}
          {ambientResidents.map((resident) => {
            const pos =
              mobile2DPositions?.get(`ambient:${resident.id}`) ??
              resident.ambientStationPosition;
            const isSelected = selectedCollaboratorId === resident.id;
            const depthZIndex = Math.round(pos.y * 0.45) + (isSelected ? 45 : 3);
            return (
              <div
                key={`ambient-${resident.id}`}
                className={`office-sprite-anchor is-ambient-resident accent-${resident.accent}${
                  isSelected ? ' is-selected' : ''
                }`}
                style={{
                  left: `${pos.x}%`,
                  top: `${pos.y}%`,
                  zIndex: depthZIndex,
                }}
              >
                <button
                  type="button"
                  data-testid={`ambient-resident-${resident.roleKey}`}
                  data-x={pos.x}
                  data-y={pos.y}
                  data-posture={resident.defaultPosture}
                  className={`office-sprite is-ambient-resident accent-${resident.accent}${
                    isSelected ? ' is-selected' : ''
                  }${
                    resident.defaultPosture === 'seated' ? ' is-seated' : ''
                  }`}
                  aria-pressed={isSelected}
                  aria-describedby={`ambient-resident-desc-${resident.id}`}
                  onClick={() => onSelectCollaborator(resident.id)}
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
                  {`在岗值守（${resident.stationLabel}），点击查看详情`}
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
