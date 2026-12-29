import { PERMANENT_LOOP_IDS } from '../../../shared/loopRoster';
import {
  SHOW_GITHUB_UI,
  sanitizeDemoCopy,
  sanitizeDemoIdentity,
} from '../../config/features';
import { formatRelativeTime } from '../../services/github';
import {
  formatRoleOverheadBubble,
  getRoleDisplayName,
  resolveRoleStateForCharacter,
} from '../../services/workflowState';
import {
  CLARA_DEPARTMENT_RESPONSES,
  CLARA_LOOP_ID,
  CLARA_PATROL_LOOP,
  CLARA_PATROL_STATUS_BY_STAGE,
  CLARA_STAGE_TARGET_LOOP,
  PERMANENT_OFFICE_CHARACTERS,
  TEMPORARY_COLLABORATORS,
  WORKFLOW_STAGES,
  type TemporaryCollaborator,
} from '../../data/officeCharacters';
import type { LoopAgent } from '../../types/stitch';
import type { DerivedLoopTelemetry } from '../../utils/liveLoopMetrics';
import type { OverviewMetricsData } from '../../utils/metrics';
import type { WallScreensSnapshot } from '../../three/screenTextures';
import type {
  CharacterCoordinate,
  ResolvedWorkflowState,
  WorkflowStageId,
} from '../../types/workflow';
import {
  AMBIENT_STROLL_3D,
  CLARA_PATROL_3D,
  COLLABORATOR_STATIONS_3D,
  isStationSeated,
  PERMANENT_STATIONS_3D,
} from '../../three/officeLayout';
import {
  computeBreakCharacterState,
  type OfficeModeOverride,
} from '../../three/socialBreakMode';
import type { RandomOfficeEventFrame } from '../../three/randomOfficeEvents';
import { getReleaseCelebrationBubble } from '../../three/lifecycleChoreography';
import type { ActiveSpeechBubble } from '../../three/handoffDialogue';
import type { ClaraLlmActivityState } from '../../services/claraLlm';
import type { HumanRoleKey } from '../HumanCharacter3D';
import type { Office3DCharacterInput } from '../office3d/overlayLayout';

export const PERMANENT_ORDER = [...PERMANENT_LOOP_IDS];

export const CLARA_PATROL_INTERVAL_MS = 3200;
export const CLARA_WALK_STEP_MS = 1350;
export const CHARACTER_WALK_STEP_MS = 1050;
export const AMBIENT_STROLL_INTERVAL_MS = 5400;

export function getDriveModeLabel(mode: ResolvedWorkflowState['mode']): string {
  switch (mode) {
    case 'live_github':
      return SHOW_GITHUB_UI ? 'GitHub 实时驱动' : '实时状态驱动';
    case 'task_driven':
      return '新任务自动驱动';
    case 'replay':
      return '流程回放中';
    default:
      return '工作流实时状态';
  }
}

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
    requirementId: sanitizeDemoCopy(workflow.requirementId || 'AI-OFFICE') || 'AI-OFFICE',
    requirementTitle: sanitizeDemoCopy(workflow.requirementTitle || ''),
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
    isBreakMode,
  };
}

export interface ClaraMotionState {
  mode: 'responding' | 'patrolling';
  position: CharacterCoordinate;
  bubble: string;
  patrolStatus: string;
  targetLoopId: string | null;
  showTether: boolean;
  metaLabel: string;
}

export interface ResolveClaraMotionParams {
  summonedDepartmentId: string | null;
  isIssueAlert: boolean;
  isActiveHandoff: boolean;
  stage: WorkflowStageId;
  patrolIndex: number;
  claraSyncPulse: boolean;
}

export function resolveClaraMotion({
  summonedDepartmentId,
  isIssueAlert,
  isActiveHandoff,
  stage,
  patrolIndex,
  claraSyncPulse,
}: ResolveClaraMotionParams): ClaraMotionState {
  if (summonedDepartmentId) {
    const response = CLARA_DEPARTMENT_RESPONSES[summonedDepartmentId];
    return {
      mode: 'responding',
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
      mode: 'responding',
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
      mode: 'responding',
      position: claraChar.stagePositions[stage],
      bubble: claraChar.stageBubbles[stage],
      patrolStatus: CLARA_PATROL_STATUS_BY_STAGE[stage],
      targetLoopId: CLARA_STAGE_TARGET_LOOP[stage],
      showTether: false,
      metaLabel: claraSyncPulse ? '状态已同步 · 驱动切换' : '随叫随到 · 阶段协同',
    };
  }

  const waypoint =
    CLARA_PATROL_LOOP[patrolIndex % CLARA_PATROL_LOOP.length] ??
    CLARA_PATROL_LOOP[0];
  return {
    mode: 'patrolling',
    position: waypoint.position,
    bubble: waypoint.bubble,
    patrolStatus: waypoint.patrolStatus,
    targetLoopId: waypoint.targetLoopId,
    showTether: false,
    metaLabel: claraSyncPulse ? '状态已同步 · 巡检中' : '平时巡检溜达',
  };
}

export interface BuildCharacters3DParams {
  loopById: Map<string, LoopAgent>;
  stage: WorkflowStageId;
  roles: ResolvedWorkflowState['roles'];
  activeTempIds: readonly string[];
  claraMotion: Pick<ClaraMotionState, 'targetLoopId' | 'bubble'>;
  summonedDepartmentId: string | null;
  isIssueAlert: boolean;
  isAmbientIdlePatrol: boolean;
  isBreakMode: boolean;
  isNightMode?: boolean;
  isReleaseBeat: boolean;
  breakTick: number;
  breakSessionSeed?: number;
  activeRandomEvent?: RandomOfficeEventFrame | null;
  activeBeatBubbles: Record<string, ActiveSpeechBubble>;
  strollTick: number;
  selectedLoopId: string | 'ALL';
  claraSyncPulse: boolean;
  taskCountByLoop: Map<string, number>;
  selectedCollaboratorId: string | null;
  officeModeOverride: OfficeModeOverride;
  isActiveHandoff: boolean;
  hasCustomHandoffExchange?: boolean;
  claraLlmActivity?: ClaraLlmActivityState;
  claraQueuedTaskCount?: number;
}

export function buildCharacters3D({
  loopById,
  stage,
  roles,
  activeTempIds,
  claraMotion,
  summonedDepartmentId,
  isIssueAlert,
  isAmbientIdlePatrol,
  isBreakMode,
  isNightMode = false,
  isReleaseBeat,
  breakTick,
  breakSessionSeed = 0,
  activeRandomEvent = null,
  activeBeatBubbles,
  strollTick,
  selectedLoopId,
  claraSyncPulse,
  taskCountByLoop,
  selectedCollaboratorId,
  officeModeOverride,
  isActiveHandoff,
  hasCustomHandoffExchange = false,
  claraLlmActivity,
  claraQueuedTaskCount = 0,
}: BuildCharacters3DParams): Office3DCharacterInput[] {
  const list: Office3DCharacterInput[] = [];

  for (const loopId of PERMANENT_ORDER) {
    const loop = loopById.get(loopId);
    const character = PERMANENT_OFFICE_CHARACTERS[loopId];
    if (!loop || !character) continue;

    const isClara = loop.id === CLARA_LOOP_ID;
    let station =
      PERMANENT_STATIONS_3D[loopId]?.[stage] ??
      PERMANENT_STATIONS_3D[CLARA_LOOP_ID].intake_translate;
    let bubble = isClara ? claraMotion.bubble : character.stageBubbles[stage];
    let isSpeaking = false;
    let isWorkingRole = false;
    let speechBeatRole: ActiveSpeechBubble['role'] | undefined;
    let hasCoffeeCup = false;
    const roleState = resolveRoleStateForCharacter(
      roles,
      loop.id,
      character.roleKey,
    );

    if (isBreakMode) {
      const breakState = computeBreakCharacterState(loop.id, breakTick, breakSessionSeed, {
        isNightMode,
      });
      if (breakState) {
        station = breakState.station;
        bubble = breakState.bubble ?? bubble;
        isSpeaking = breakState.isSpeaking;
        hasCoffeeCup = breakState.hasCoffeeCup;
      }
      const eventOverride =
        !isIssueAlert && !isReleaseBeat
          ? activeRandomEvent?.overridesByCharId[loop.id]
          : undefined;
      if (eventOverride) {
        if (eventOverride.station) {
          station = eventOverride.station;
        } else if (eventOverride.pose) {
          const keepSeated = isStationSeated(station);
          station = {
            ...station,
            pose: eventOverride.pose,
            ...(keepSeated ? { isSeated: true } : {}),
          };
        }
        if (eventOverride.bubble) {
          bubble = eventOverride.bubble;
        }
        isSpeaking = eventOverride.isSpeaking;
        if (typeof eventOverride.hasCoffeeCup === 'boolean') {
          hasCoffeeCup = eventOverride.hasCoffeeCup;
        }
      }
    } else if (isReleaseBeat) {
      // Release wrap-up celebration beat at stations before staggered stand-up to Idle
      const wasSeated = isStationSeated(station);
      station = { ...station, pose: 'celebrate', ...(wasSeated ? { isSeated: true } : {}) };
      bubble = getReleaseCelebrationBubble(loop.id, breakTick + strollTick) ?? bubble;
      isSpeaking = isClara || loop.id === 'bJ12_be9kYk';
    } else if (isClara) {
      if (summonedDepartmentId || isIssueAlert) {
        if (claraMotion.targetLoopId && CLARA_PATROL_3D[claraMotion.targetLoopId]) {
          station = CLARA_PATROL_3D[claraMotion.targetLoopId];
        }
      } else if (
        isActiveHandoff ||
        stage === 'intake_translate' ||
        stage === 'pm_analysis' ||
        stage === 'pr_review' ||
        stage === 'deploy_release'
      ) {
        station = PERMANENT_STATIONS_3D[CLARA_LOOP_ID][stage];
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

    const isSeatedStation = isStationSeated(station);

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
      if (isClara && claraQueuedTaskCount > 0) {
        const queueHint = `排期中 ${claraQueuedTaskCount} 项`;
        bubble = isWorkingRole ? `${bubble} · ${queueHint}` : queueHint;
      }
    }

    // Apply transient sequential Q&A handoff bubble when active for this character
    const beatBubble =
      !isBreakMode || hasCustomHandoffExchange ? activeBeatBubbles[loop.id] : undefined;
    if (beatBubble) {
      bubble = beatBubble.text;
      isSpeaking = true;
      speechBeatRole = beatBubble.role;
    }

    const isClaraLlmActive =
      isClara && claraLlmActivity && claraLlmActivity.status !== 'idle';
    if (isClaraLlmActive) {
      bubble =
        claraLlmActivity.bubbleText ||
        (claraLlmActivity.status === 'thinking'
          ? 'Clara 正在思考…'
          : 'Clara 正在回复…');
      isSpeaking = true;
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
      isSeatedStation,
      isClara,
      isSyncPulsing: (!isBreakMode && isClara && claraSyncPulse) || Boolean(isClaraLlmActive),
      taskCount: taskCountByLoop.get(loop.id) ?? 0,
    });
  }

  // Keep persistent canonical 3D IDs for all 3 execution engineers across every stage
  // so rigs NEVER pop out/respawn or teleport between temp & ambient states.
  const activeTempIdSet = new Set(activeTempIds);
  for (const collab of TEMPORARY_COLLABORATORS) {
    const cfg = COLLABORATOR_STATIONS_3D[collab.id];
    if (!cfg) continue;
    const isActiveTemp = activeTempIdSet.has(collab.id);
    let station = isActiveTemp
      ? (cfg.stages[stage] ?? cfg.ambient)
      : cfg.ambient;
    let bubble: string | undefined = isActiveTemp
      ? (collab.stageBubbles[stage] ?? collab.statusBubble)
      : undefined;
    let isSpeaking = false;
    let isWorkingRole = false;
    let speechBeatRole: ActiveSpeechBubble['role'] | undefined;
    let hasCoffeeCup = false;
    const baseSeatedStation =
      isStationSeated(cfg.ambient) || isStationSeated(station);
    const roleState = resolveRoleStateForCharacter(
      roles,
      collab.id,
      collab.roleKey,
    );

    if (isBreakMode) {
      const breakState = computeBreakCharacterState(collab.id, breakTick, breakSessionSeed, {
        isNightMode,
      });
      if (breakState) {
        station = breakState.station;
        bubble = breakState.bubble ?? bubble;
        isSpeaking = breakState.isSpeaking;
        hasCoffeeCup = breakState.hasCoffeeCup;
      }
      const eventOverride =
        !isIssueAlert && !isReleaseBeat
          ? activeRandomEvent?.overridesByCharId[collab.id]
          : undefined;
      if (eventOverride) {
        if (eventOverride.station) {
          station = eventOverride.station;
        } else if (eventOverride.pose) {
          const keepSeated = isStationSeated(station);
          station = {
            ...station,
            pose: eventOverride.pose,
            ...(keepSeated ? { isSeated: true } : {}),
          };
        }
        if (eventOverride.bubble) {
          bubble = eventOverride.bubble;
        }
        isSpeaking = eventOverride.isSpeaking;
        if (typeof eventOverride.hasCoffeeCup === 'boolean') {
          hasCoffeeCup = eventOverride.hasCoffeeCup;
        }
      }
    } else if (isReleaseBeat) {
      station = {
        ...station,
        pose: 'celebrate',
        ...(baseSeatedStation ? { isSeated: true } : {}),
      };
      bubble = getReleaseCelebrationBubble(collab.id, breakTick + strollTick) ?? bubble;
      isSpeaking = collab.id === 'temp-ops-engineer';
    }
    const isSeatedStation = isStationSeated(station);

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

    const beatBubble =
      !isBreakMode || hasCustomHandoffExchange ? activeBeatBubbles[collab.id] : undefined;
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
      isSelected: selectedCollaboratorId === collab.id,
      isSpeaking,
      isWorkingRole,
      speechBeatRole,
      hasCoffeeCup,
      isSeatedStation,
      dispatchedByLoopId: collab.dispatchedByLoopId,
    });
  }

  return list;
}

export interface FocusedCharacterDetail {
  id: string;
  roleKey: HumanRoleKey;
  name: string;
  roleTitle: string;
  stationLabel: string;
  accent: 'cyan' | 'violet' | 'emerald' | 'amber';
  bubble: string;
  description: string;
  progress: number;
  stageLabel: string;
  isIdle: boolean;
  taskLabel: string;
  handoffFromName: string | null;
  statusSummary: string;
  updatedTime: string;
  prNumber: number | null;
  metrics: Array<{ label: string; value: string }>;
}

export interface BuildFocusedCharacterDetailParams {
  focusedCharacterId: string | null;
  activeTempCollaborators: readonly TemporaryCollaborator[];
  loopById: Map<string, LoopAgent>;
  loopTelemetryById?: Map<string, DerivedLoopTelemetry>;
  stage: WorkflowStageId;
  stageIndex?: number;
  stageLabel?: string;
  lifecyclePhase?: ResolvedWorkflowState['lifecyclePhase'];
  isBreakMode?: boolean;
  activeRoles?: readonly string[];
  roles: ResolvedWorkflowState['roles'];
  updatedAt: string;
  requirementId: string;
  requirementTitle: string;
  claraBubble: string;
}

export function buildFocusedCharacterDetail({
  focusedCharacterId,
  activeTempCollaborators,
  loopById,
  loopTelemetryById,
  stage,
  stageIndex,
  stageLabel: workflowStageLabel,
  lifecyclePhase,
  isBreakMode = false,
  activeRoles,
  roles,
  updatedAt,
  requirementId,
  requirementTitle,
  claraBubble,
}: BuildFocusedCharacterDetailParams): FocusedCharacterDetail | null {
  if (!focusedCharacterId) return null;

  const stageDef =
    WORKFLOW_STAGES.find((item) => item.id === stage) ?? WORKFLOW_STAGES[0];
  const resolvedStageIndex =
    typeof stageIndex === 'number'
      ? stageIndex
      : WORKFLOW_STAGES.findIndex((item) => item.id === stage);
  const normalizedStageIndex = resolvedStageIndex >= 0 ? resolvedStageIndex : 0;
  const stageProgressFallback = Math.round(
    ((normalizedStageIndex + 1) / WORKFLOW_STAGES.length) * 100,
  );
  const fallbackStageLabel = workflowStageLabel || stageDef.label;
  const canUseActiveRoleFallback =
    !isBreakMode &&
    lifecyclePhase !== 'idle' &&
    (stage as string) !== 'idle';
  const fallbackActiveRoleIds = canUseActiveRoleFallback
    ? activeRoles && activeRoles.length > 0
      ? activeRoles
      : stageDef.activeRoles
    : [];
  const fallbackActiveRoleSet = new Set(fallbackActiveRoleIds);

  const collab = TEMPORARY_COLLABORATORS.find((c) => c.id === focusedCharacterId);
  if (collab) {
    const isActiveInStage = activeTempCollaborators.some(
      (c) => c.id === collab.id,
    );
    const roleState = resolveRoleStateForCharacter(
      roles,
      collab.id,
      collab.roleKey,
    );
    const isWorkingFromRoleState = Boolean(roleState && roleState.stage !== 'idle');
    const isWorkingFromFallback =
      !roleState &&
      canUseActiveRoleFallback &&
      (isActiveInStage ||
        fallbackActiveRoleSet.has(collab.id) ||
        fallbackActiveRoleSet.has(collab.roleKey));
    const isWorking = isWorkingFromRoleState || isWorkingFromFallback;
    const isIdle = !isWorking;
    const progress = isWorking
      ? isWorkingFromRoleState && roleState
        ? roleState.progress
        : stageProgressFallback
      : 0;
    const stageLabel = isWorking
      ? isWorkingFromRoleState && roleState
        ? roleState.stageLabel
        : fallbackStageLabel
      : isBreakMode
        ? '茶歇待机'
        : '在岗待命';
    const taskLabel = roleState?.taskTitle
      ? roleState.taskId
        ? `${roleState.taskId} · ${roleState.taskTitle}`
        : roleState.taskTitle
      : roleState?.taskId
        ? roleState.taskId
        : isWorking
          ? requirementTitle
            ? requirementId
              ? `${requirementId} · ${requirementTitle}`
              : requirementTitle
            : `${collab.taskId} · ${collab.subtaskTitle}`
          : '暂无进行中任务';
    const statusSummary =
      roleState?.statusText ||
      (isWorking
        ? collab.stageBubbles[stage] || collab.statusBubble
        : isBreakMode
          ? '茶歇待机中'
          : `在岗值守 · 待命支援 ${collab.dispatchedByName}`);
    const handoffFromName = roleState?.from
      ? getRoleDisplayName(roleState.from)
      : isWorking
        ? collab.dispatchedByName
        : null;
    const updatedTime = formatRelativeTime(roleState?.updatedAt ?? updatedAt);

    return {
      id: collab.id,
      roleKey: collab.roleKey,
      name: collab.name,
      roleTitle: collab.roleTitle,
      stationLabel: collab.stationLabel,
      accent: collab.accent,
      bubble: isWorking
        ? `${stageLabel} · ${progress}%`
        : isBreakMode
          ? '茶歇待机中'
          : '在岗待命',
      description: isWorking
        ? `临时支援子任务：${collab.subtaskTitle}（派发自 ${collab.dispatchedByName}）`
        : `在岗值守中（归属 ${collab.dispatchedByName} 调度，随时响应派发支援）`,
      progress,
      stageLabel,
      isIdle,
      taskLabel: sanitizeDemoIdentity(taskLabel),
      handoffFromName,
      statusSummary: sanitizeDemoIdentity(statusSummary),
      updatedTime,
      prNumber: roleState?.prNumber ?? null,
      metrics: isWorking
        ? [
            { label: '协作状态', value: stageLabel },
            { label: '关联任务', value: roleState?.taskId ?? (requirementId || collab.taskId) },
          ]
        : [
            { label: '协作状态', value: stageLabel },
            { label: '归属主管', value: collab.dispatchedByName },
          ],
    };
  }

  const loop = loopById.get(focusedCharacterId);
  const character = PERMANENT_OFFICE_CHARACTERS[focusedCharacterId];
  if (!loop || !character) return null;
  const isClara = loop.id === CLARA_LOOP_ID;
  const roleState = resolveRoleStateForCharacter(
    roles,
    loop.id,
    character.roleKey,
  );
  const isWorkingFromRoleState = Boolean(roleState && roleState.stage !== 'idle');
  const isWorkingFromFallback =
    !roleState &&
    canUseActiveRoleFallback &&
    (fallbackActiveRoleSet.has(loop.id) ||
      fallbackActiveRoleSet.has(character.roleKey));
  const isWorking = isWorkingFromRoleState || isWorkingFromFallback;
  const isIdle = !isWorking;
  const progress = isWorking
    ? isWorkingFromRoleState && roleState
      ? roleState.progress
      : stageProgressFallback
    : 0;
  const stageLabel = isWorking
    ? isWorkingFromRoleState && roleState
      ? roleState.stageLabel
      : fallbackStageLabel
    : '待命';
  const taskLabel = roleState?.taskTitle
    ? roleState.taskId
      ? `${roleState.taskId} · ${roleState.taskTitle}`
      : roleState.taskTitle
    : roleState?.taskId
      ? roleState.taskId
      : !isIdle && requirementTitle
        ? requirementId
          ? `${requirementId} · ${requirementTitle}`
          : requirementTitle
        : !isIdle && requirementId
          ? requirementId
          : '暂无进行中任务';
  const statusSummary =
    roleState?.statusText ||
    (isClara ? claraBubble : character.stageBubbles[stage]);
  const handoffFromName = roleState?.from
    ? getRoleDisplayName(roleState.from)
    : null;
  const updatedTime = formatRelativeTime(roleState?.updatedAt ?? updatedAt);

  return {
    id: loop.id,
    roleKey: character.roleKey,
    name: loop.name,
    roleTitle: character.roleTitle,
    stationLabel: character.stationLabel,
    accent: character.accent,
    bubble: !isIdle
      ? `${stageLabel} · ${progress}%`
      : isClara
        ? claraBubble
        : character.stageBubbles[stage],
    description: sanitizeDemoCopy(loop.responsibility),
    progress,
    stageLabel,
    isIdle,
    taskLabel: sanitizeDemoIdentity(taskLabel),
    handoffFromName,
    statusSummary: sanitizeDemoIdentity(statusSummary),
    updatedTime,
    prNumber: roleState?.prNumber ?? null,
    metrics: (loopTelemetryById?.get(loop.id)?.metrics ?? loop.metrics).slice(0, 3),
  };
}

export interface Mobile2DSpriteInput {
  id: string;
  x: number;
  y: number;
  isCompact?: boolean;
}

const MOBILE_2D_BREAKPOINT_PX = 720;
const MOBILE_2D_SEPARATION_GAP_PX = 4;
const MOBILE_2D_MAX_ITERATIONS = 48;

/**
 * Deterministic narrow-viewport (< 720px) collision-separation pass for 2D
 * fallback sprites so every interactive sprite button maintains >= 24x24 CSS px
 * unobscured target area and >= 24px spacing (WCAG 2.2 SC 2.5.8, C42).
 */
export function resolveMobile2DSpritePositions(
  items: readonly Mobile2DSpriteInput[],
  stageWidth: number,
  stageHeight: number,
): Map<string, CharacterCoordinate> {
  const result = new Map<string, CharacterCoordinate>();
  if (
    items.length === 0 ||
    stageWidth <= 0 ||
    stageHeight <= 0 ||
    stageWidth >= MOBILE_2D_BREAKPOINT_PX
  ) {
    for (const item of items) {
      result.set(item.id, { x: item.x, y: item.y });
    }
    return result;
  }

  const nodes = items.map((item, index) => {
    const w = item.isCompact ? 62 : 70;
    const h = item.isCompact ? 72 : 80;
    const minX = Math.min(stageWidth * 0.45, w * 0.5 + 4);
    const maxX = Math.max(minX, stageWidth - w * 0.5 - 4);
    const minY = Math.min(stageHeight * 0.45, h * 0.78 + 4);
    const maxY = Math.max(minY, stageHeight - h * 0.22 - 4);
    const clampX = (v: number) => Math.max(minX, Math.min(maxX, v));
    const clampY = (v: number) => Math.max(minY, Math.min(maxY, v));
    return {
      id: item.id,
      index,
      px: clampX((item.x / 100) * stageWidth),
      py: clampY((item.y / 100) * stageHeight),
      w,
      h,
      minX,
      maxX,
      minY,
      maxY,
    };
  });

  for (let iter = 0; iter < MOBILE_2D_MAX_ITERATIONS; iter += 1) {
    let moved = false;
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const a = nodes[i];
        const b = nodes[j];
        const dx = b.px - a.px;
        const dy = b.py - a.py;
        const reqX = (a.w + b.w) * 0.5 + MOBILE_2D_SEPARATION_GAP_PX;
        const reqY = (a.h + b.h) * 0.5 + MOBILE_2D_SEPARATION_GAP_PX;
        const overlapX = reqX - Math.abs(dx);
        const overlapY = reqY - Math.abs(dy);

        if (overlapX > 0.25 && overlapY > 0.25) {
          moved = true;
          if (overlapX <= overlapY) {
            const sign = dx === 0 ? (a.index % 2 === 0 ? 1 : -1) : dx > 0 ? 1 : -1;
            const shift = overlapX * 0.5 + 0.5;
            a.px = Math.max(a.minX, Math.min(a.maxX, a.px - sign * shift));
            b.px = Math.max(b.minX, Math.min(b.maxX, b.px + sign * shift));
          } else {
            const sign = dy === 0 ? (a.index % 2 === 0 ? 1 : -1) : dy > 0 ? 1 : -1;
            const shift = overlapY * 0.5 + 0.5;
            a.py = Math.max(a.minY, Math.min(a.maxY, a.py - sign * shift));
            b.py = Math.max(b.minY, Math.min(b.maxY, b.py + sign * shift));
          }
        }
      }
    }
    if (!moved) break;
  }

  for (const node of nodes) {
    result.set(node.id, {
      x: Math.round(((node.px / stageWidth) * 100) * 100) / 100,
      y: Math.round(((node.py / stageHeight) * 100) * 100) / 100,
    });
  }

  return result;
}
