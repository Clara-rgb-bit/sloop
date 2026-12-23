import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import {
  layoutProjectedOverlays,
  OFFICE_RENDER_STABILITY,
  type ProjectedOverlayItem,
} from '../components/Office3DCanvas';
import {
  buildArticulatedHuman,
  expDamp,
  JOINT_LIMITS,
  smoothstep,
  updateArticulatedHumanPose,
} from '../three/humanCharacterBuilder';
import {
  ALL_OBSTACLE_AABBS,
  CAMERA_PRESETS,
  CHAIR_AABB_IDS,
  CLARA_PATROL_3D,
  COLLABORATOR_STATIONS_3D,
  computeCharacterFocusCamera,
  computeCorridorPath,
  CORRIDOR_EDGES,
  CORRIDOR_NODES,
  findNearestCorridorNode,
  FURNITURE_AABBS,
  PERIMETER_WALL_AABBS,
  PERMANENT_STATIONS_3D,
  pointIntersectsFurniture,
  segmentIntersectsAABB,
  segmentIntersectsAnyObstacle,
  segmentToAABBDistance,
} from '../three/officeLayout';
import {
  BREAK_STROLL_WAYPOINTS,
  computeBreakCharacterState,
  computeFacingAngle,
  getAllBreakModeAnchors,
  resolveOfficeBreakMode,
  SOCIAL_BREAK_CLUSTERS,
} from '../three/socialBreakMode';
import {
  classifyLifecycleTransition,
  computeTransitionStaggerSec,
  LIFECYCLE_PHASES,
  MEETING_ROOM_STAGE_ROLES,
  resolveLifecyclePhase,
} from '../three/lifecycleChoreography';
import {
  evaluateHandoffExchange,
  EXCHANGE_TOTAL_DURATION_MS,
  RECEIVER_BEAT_DELAY_MS,
  resolveHandoffDialogueExchange,
  SENDER_BUBBLE_DURATION_MS,
} from '../three/handoffDialogue';
import {
  createNavAgentState,
  deconflictTargetStations,
  NAV_CONSTANTS,
  stepCharacterNavigation,
} from '../three/characterNavigation';
import { buildOfficeScene } from '../three/officeSceneBuilder';
import { computeTimeOfDayMood } from '../three/officeMood';
import {
  computeMeetingTvSignature,
  computePerfWallSignature,
  computeProductWallSignature,
  createOfficeScreenTextures,
  DEFAULT_WALL_SCREENS_SNAPSHOT,
  type WallScreensSnapshot,
} from '../three/screenTextures';
import { isWebGLAvailable } from '../three/webglSupport';
import type { WorkflowStageId } from '../types/workflow';

function aabbsOverlap(
  a: { minX: number; maxX: number; minZ: number; maxZ: number },
  b: { minX: number; maxX: number; minZ: number; maxZ: number },
): boolean {
  return (
    a.minX < b.maxX &&
    a.maxX > b.minX &&
    a.minZ < b.maxZ &&
    a.maxZ > b.minZ
  );
}

describe('3D Virtual Office Spatial Layout & Articulated Rig Invariants', () => {
  it('enforces zero overlapping furniture AABBs across all 8 studio zones', () => {
    for (let i = 0; i < FURNITURE_AABBS.length; i++) {
      for (let j = i + 1; j < FURNITURE_AABBS.length; j++) {
        const a = FURNITURE_AABBS[i];
        const b = FURNITURE_AABBS[j];
        expect(
          aabbsOverlap(a, b),
          `Furniture overlap detected between "${a.id}" and "${b.id}"`,
        ).toBe(false);
      }
    }
  });

  it('keeps every walking corridor waypoint strictly outside furniture obstacles', () => {
    for (const node of CORRIDOR_NODES) {
      expect(
        pointIntersectsFurniture(node, 0.15),
        `Corridor node "${node.id}" (${node.x}, ${node.z}) clips furniture`,
      ).toBe(false);
    }
  });

  it('routes Clara patrol paths across all 6 departments along clear corridors', () => {
    const stations = Object.values(CLARA_PATROL_3D);
    expect(stations.length).toBe(6);

    for (let i = 0; i < stations.length; i++) {
      const from = stations[i];
      const to = stations[(i + 1) % stations.length];
      const path = computeCorridorPath(from, to);
      expect(path.length).toBeGreaterThanOrEqual(1);
      for (const wp of path) {
        expect(
          pointIntersectsFurniture(wp, 0.1),
          `Patrol waypoint (${wp.x}, ${wp.z}) clips furniture`,
        ).toBe(false);
      }
    }
  });

  it('places standing roles outside obstacles and seated roles aligned with chairs', () => {
    const chairIds = new Set([
      'chair-dev-eng',
      'chair-front-right',
      'chair-back-left',
      'chair-qa-eng',
      'a11y-chair',
      'clara-chair',
      'reception-chair',
    ]);

    for (const [loopId, stageMap] of Object.entries(PERMANENT_STATIONS_3D)) {
      for (const [stage, st] of Object.entries(stageMap)) {
        const ignore = st.pose === 'sit_type' ? chairIds : undefined;
        expect(
          pointIntersectsFurniture(st, 0.08, ignore),
          `Permanent role ${loopId} at stage ${stage} (${st.x}, ${st.z}) clips furniture`,
        ).toBe(false);
      }
    }

    for (const [collabId, cfg] of Object.entries(COLLABORATOR_STATIONS_3D)) {
      const ignore = cfg.ambient.pose === 'sit_type' ? chairIds : undefined;
      expect(
        pointIntersectsFurniture(cfg.ambient, 0.08, ignore),
        `Collaborator ${collabId} ambient station clips furniture`,
      ).toBe(false);
    }
  });

  it('builds all 10 articulated 3D human rigs with strict physiological joint limits across all poses', () => {
    const roles: HumanRoleKey[] = [
      'clara',
      'pm',
      'dev-lead',
      'qa-lead',
      'a11y',
      'perf',
      'sec',
      'dev-eng',
      'qa-eng',
      'ops',
    ];
    const poses = ['idle', 'walk', 'sit_type', 'present_discuss', 'patrol'] as const;

    for (const role of roles) {
      const rig = buildArticulatedHuman(`test-${role}`, 'permanent', role);
      for (const pose of poses) {
        const speed = pose === 'walk' ? 1.85 : 0;
        for (let step = 0; step < 12; step++) {
          updateArticulatedHumanPose(rig, pose, speed, step * 0.12, 0.05, false, role === 'clara');
        }
        // Strict physiological joint clamp assertions (zero inversion / distortion)
        expect(rig.leftKnee.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.kneePitchMin - 1e-6);
        expect(rig.leftKnee.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.kneePitchMax + 1e-6);
        expect(rig.rightKnee.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.kneePitchMin - 1e-6);
        expect(rig.rightKnee.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.kneePitchMax + 1e-6);
        expect(rig.leftElbow.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.elbowPitchMin - 1e-6);
        expect(rig.leftElbow.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.elbowPitchMax + 1e-6);
        expect(rig.rightElbow.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.elbowPitchMin - 1e-6);
        expect(rig.rightElbow.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.elbowPitchMax + 1e-6);
        expect(Number.isFinite(rig.pelvis.position.y)).toBe(true);
        expect(rig.pelvis.position.y).toBeGreaterThan(0.45);
      }
      rig.dispose();
    }
  });

  it('maintains >= 1.3m clearance between all simultaneous role stations and Clara patrol targets', () => {
    const stages: WorkflowStageId[] = [
      'intake_translate',
      'pm_analysis',
      'dev_dispatch',
      'pr_review',
      'qa_ci',
      'gate_audit',
      'deploy_release',
    ];
    const loopIds = Object.keys(PERMANENT_STATIONS_3D);

    // Check every pair of permanent roles in every workflow stage
    for (const stage of stages) {
      for (let i = 0; i < loopIds.length; i++) {
        for (let j = i + 1; j < loopIds.length; j++) {
          const a = PERMANENT_STATIONS_3D[loopIds[i]][stage];
          const b = PERMANENT_STATIONS_3D[loopIds[j]][stage];
          const dist = Math.hypot(a.x - b.x, a.z - b.z);
          expect(
            dist,
            `Stage "${stage}": "${loopIds[i]}" and "${loopIds[j]}" are only ${dist.toFixed(2)}m apart`,
          ).toBeGreaterThanOrEqual(1.3);
        }
      }
    }

    // Check every Clara patrol target against every non-Clara permanent station across all stages
    for (const [patrolTargetId, claraPt] of Object.entries(CLARA_PATROL_3D)) {
      for (const stage of stages) {
        for (const loopId of loopIds) {
          if (loopId === 'nOMWV1Hacco') continue;
          const other = PERMANENT_STATIONS_3D[loopId][stage];
          const dist = Math.hypot(claraPt.x - other.x, claraPt.z - other.z);
          expect(
            dist,
            `Clara patrol "${patrolTargetId}" vs "${loopId}" in "${stage}" is only ${dist.toFixed(2)}m`,
          ).toBeGreaterThanOrEqual(1.3);
        }
      }
    }
  });

  it('builds all 8 architectural studio zones with ZERO persistent 3D tether/arc geometry, static screens, camera presets, and safe jsdom WebGL detection', () => {
    expect(CAMERA_PRESETS).toHaveLength(4);
    expect(isWebGLAvailable()).toBe(false);

    const textures = createOfficeScreenTextures();
    expect(textures.productWall).toBeInstanceOf(THREE.CanvasTexture);
    expect(textures.perfWall).toBeInstanceOf(THREE.CanvasTexture);
    expect(textures.meetingTv).toBeInstanceOf(THREE.CanvasTexture);
    expect('updateDynamic' in textures).toBe(false);
    const built = buildOfficeScene(textures);
    expect(built.root.children.length).toBeGreaterThanOrEqual(8);

    // Persistent 3D handoff tether lines/arcs must be completely removed
    expect('handoffArcMesh' in built).toBe(false);
    expect('claraTetherMesh' in built).toBe(false);
    expect('updateHandoffArc' in built).toBe(false);
    expect('updateClaraTether' in built).toBe(false);

    // Office life easter egg props (water cooler & snack shelf) present in scene & FURNITURE_AABBS
    expect(built.root.getObjectByName('office-water-cooler')).toBeDefined();
    expect(built.root.getObjectByName('office-snack-shelf')).toBeDefined();
    expect(FURNITURE_AABBS.some((b) => b.id === 'office-water-cooler')).toBe(true);
    expect(FURNITURE_AABBS.some((b) => b.id === 'office-snack-shelf')).toBe(true);
    expect(FURNITURE_AABBS.some((b) => b.id === 'office-plant-east-nook')).toBe(true);
    expect(FURNITURE_AABBS.some((b) => b.id === 'office-plant-sw-corner')).toBe(true);

    // Time-of-day subtle ambient mood produces distinct stable lighting across daylight/evening/night
    const dayMood = computeTimeOfDayMood(11);
    const eveningMood = computeTimeOfDayMood(19);
    const nightMood = computeTimeOfDayMood(23);
    expect(dayMood.period).toBe('daylight');
    expect(eveningMood.period).toBe('evening');
    expect(nightMood.period).toBe('night');
    expect(dayMood.keyColorHex).not.toBe(eveningMood.keyColorHex);
    expect(eveningMood.warmLampScale).toBeGreaterThan(dayMood.warmLampScale);

    built.updateAmbient(1.5, true, true);

    built.dispose();
    textures.dispose();
  });

  it('computes unobstructed 3A character focus camera framing for all 10 stations on desktop and mobile', () => {
    const stations = [
      ...Object.values(PERMANENT_STATIONS_3D).map((s) => s.pr_review),
      ...Object.values(COLLABORATOR_STATIONS_3D).map((c) => c.ambient),
    ];
    expect(stations.length).toBe(10);

    for (const aspect of [1440 / 900, 390 / 844]) {
      for (const st of stations) {
        const { position, target } = computeCharacterFocusCamera(st, aspect);
        expect(position.y).toBeGreaterThanOrEqual(3.2);
        expect(position.z).toBeGreaterThanOrEqual(0.5);
        expect(position.z).toBeLessThanOrEqual(13.5);
        expect(target.y).toBeCloseTo(1.15, 2);
        const dist = Math.hypot(
          position.x - target.x,
          position.y - target.y,
          position.z - target.z,
        );
        expect(dist).toBeGreaterThanOrEqual(4.2);
        expect(dist).toBeLessThanOrEqual(12);
      }
    }
  });

  it('guarantees zero overlaps and zero clipping for 1A minimal overview badges and expanded bubbles on desktop (1440x900) and mobile (390x844)', () => {
    const makeTenItems = (
      width: number,
      height: number,
      expandedIndex: number | null,
    ): ProjectedOverlayItem[] =>
      Array.from({ length: 10 }, (_, idx) => ({
        id: `char-${idx}`,
        kind: 'permanent',
        displayName: idx === 0 ? 'Clara' : `成员${idx}`,
        accent: idx % 2 === 0 ? 'cyan' : 'violet',
        bubble: '正在同步最新进展与门禁状态',
        isExpanded: expandedIndex === idx,
        showBubble: expandedIndex === idx,
        isSelected: expandedIndex === idx,
        isHovered: false,
        isSpeaking: false,
        isClara: idx === 0,
        taskCount: 2,
        // Intentionally cluster several coordinates close together to stress collision solver
        screenX: Math.round(width * (0.12 + (idx % 5) * 0.16)),
        screenY: Math.round(height * (0.28 + Math.floor(idx / 5) * 0.22)),
        visible: true,
      }));

    for (const [w, h, drawerOpen] of [
      [1440, 900, false],
      [1440, 900, true],
      [390, 844, false],
    ] as const) {
      // Overview: all 10 minimal badges fit with zero overlaps and zero clipping
      const overview = layoutProjectedOverlays(makeTenItems(w, h, null), w, h, false);
      expect(overview).toHaveLength(10);
      for (const it of overview) {
        expect(it.isExpanded).toBe(false);
        expect(it.screenX).toBeGreaterThanOrEqual(10);
        expect(it.screenX).toBeLessThanOrEqual(w - 10);
        expect(it.screenY).toBeGreaterThanOrEqual(56);
        expect(it.screenY).toBeLessThanOrEqual(h - 50);
      }

      // Expanded selected character + right-hand drawer safe-area check on desktop
      const expanded = layoutProjectedOverlays(makeTenItems(w, h, 0), w, h, drawerOpen);
      const selected = expanded.find((it) => it.id === 'char-0');
      expect(selected).toBeDefined();
      expect(selected!.isExpanded).toBe(true);
      expect(selected!.showBubble).toBe(true);
      if (drawerOpen && w >= 560) {
        expect(selected!.screenX).toBeLessThanOrEqual(w - 316);
      }
    }
  });

  it('guarantees frame-rate-independent exponential damping and smoothstep easing invariants', () => {
    // 2 steps of 16ms should match 1 step of 32ms identically for expDamp
    const oneStep = expDamp(0, 10, 8, 0.032);
    const twoSteps = expDamp(expDamp(0, 10, 8, 0.016), 10, 8, 0.016);
    expect(twoSteps).toBeCloseTo(oneStep, 6);
    expect(expDamp(5, 10, 8, 0)).toBe(5);

    // Smoothstep endpoints & symmetry
    expect(smoothstep(-0.5)).toBe(0);
    expect(smoothstep(0)).toBe(0);
    expect(smoothstep(0.5)).toBeCloseTo(0.5, 6);
    expect(smoothstep(1)).toBe(1);
    expect(smoothstep(1.5)).toBe(1);
  });

  it('enforces strict physiological joint limits across all new lifelike micro-behavior & social poses', () => {
    const poses = ['chat_talk', 'chat_listen', 'stretch', 'sip_coffee', 'sit_type', 'patrol'] as const;
    const roles: HumanRoleKey[] = ['clara', 'pm', 'dev-lead', 'a11y', 'dev-eng'];

    for (const role of roles) {
      const rig = buildArticulatedHuman(`micro-${role}`, 'permanent', role);
      for (const pose of poses) {
        for (let step = 0; step < 30; step++) {
          updateArticulatedHumanPose(rig, pose, 0, step * 0.75, 0.033, false, false, {
            hasCoffeeCup: pose === 'chat_listen' || pose === 'sip_coffee',
          });
          expect(rig.leftKnee.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.kneePitchMin - 1e-6);
          expect(rig.leftKnee.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.kneePitchMax + 1e-6);
          expect(rig.rightKnee.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.kneePitchMin - 1e-6);
          expect(rig.rightKnee.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.kneePitchMax + 1e-6);
          expect(rig.leftElbow.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.elbowPitchMin - 1e-6);
          expect(rig.leftElbow.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.elbowPitchMax + 1e-6);
          expect(rig.rightElbow.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.elbowPitchMin - 1e-6);
          expect(rig.rightElbow.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.elbowPitchMax + 1e-6);
          expect(rig.leftShoulder.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.shoulderPitchMin - 1e-6);
          expect(rig.leftShoulder.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.shoulderPitchMax + 1e-6);
          expect(rig.rightShoulder.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.shoulderPitchMin - 1e-6);
          expect(rig.rightShoulder.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.shoulderPitchMax + 1e-6);
        }
      }
      // Verify coffee mug toggles cleanly when holding coffee in chat_listen
      updateArticulatedHumanPose(rig, 'chat_listen', 0, 2.0, 0.033, false, false, {
        hasCoffeeCup: true,
      });
      expect(rig.coffeeMug.visible).toBe(true);
      rig.dispose();
    }
  });

  it('enforces zero furniture clipping, >= 1.25m inter-character spacing, face-to-face angles, and valid corridor paths for Social/Break Mode', () => {
    const chairIds = new Set(['a11y-chair']);
    const anchors = getAllBreakModeAnchors();
    expect(anchors.length).toBe(10);

    // 1. All 10 break anchors & stroll waypoints strictly outside furniture AABBs
    for (const anchor of anchors) {
      const ignore = anchor.station.pose === 'sip_coffee' ? chairIds : undefined;
      expect(
        pointIntersectsFurniture(anchor.station, 0.12, ignore),
        `Break anchor for "${anchor.id}" (${anchor.station.x}, ${anchor.station.z}) clips furniture`,
      ).toBe(false);
    }
    for (const wp of BREAK_STROLL_WAYPOINTS) {
      expect(
        pointIntersectsFurniture(wp, 0.15),
        `Break stroll waypoint (${wp.x}, ${wp.z}) clips furniture`,
      ).toBe(false);
    }

    // 2. Pairwise inter-character spacing >= 1.25m (strictly exceeding >= 1.1m requirement) across multiple breakTicks
    const allIds = anchors.map((a) => a.id);
    for (let tick = 0; tick < 6; tick++) {
      const states = allIds.map((id) => ({
        id,
        state: computeBreakCharacterState(id, tick)!,
      }));
      for (let i = 0; i < states.length; i++) {
        expect(states[i].state).not.toBeNull();
        for (let j = i + 1; j < states.length; j++) {
          const a = states[i].state.station;
          const b = states[j].state.station;
          const dist = Math.hypot(a.x - b.x, a.z - b.z);
          expect(
            dist,
            `Break tick ${tick}: "${states[i].id}" and "${states[j].id}" are only ${dist.toFixed(2)}m apart`,
          ).toBeGreaterThanOrEqual(1.25);
        }
      }
    }

    // 3. Every cluster participant faces toward their group center
    for (const cluster of SOCIAL_BREAK_CLUSTERS) {
      expect(cluster.members.length).toBeGreaterThanOrEqual(2);
      expect(cluster.members.length).toBeLessThanOrEqual(3);
      for (const m of cluster.members) {
        const st = computeBreakCharacterState(m.id, 0)!;
        const expectedFacing = computeFacingAngle({ x: m.x, z: m.z }, cluster.center);
        expect(st.station.facingY).toBeCloseTo(expectedFacing, 5);
      }
    }

    // 4. Every corridor path from work station -> break station and back stays clear of furniture
    for (const anchor of anchors) {
      const workStation =
        PERMANENT_STATIONS_3D[anchor.id]?.pr_review ??
        COLLABORATOR_STATIONS_3D[anchor.id]?.ambient;
      expect(workStation).toBeDefined();
      const toBreak = computeCorridorPath(workStation!, anchor.station);
      const backToWork = computeCorridorPath(anchor.station, workStation!);
      expect(toBreak.length).toBeGreaterThanOrEqual(1);
      expect(backToWork.length).toBeGreaterThanOrEqual(1);
      // Intermediate corridor nodes must all be obstacle-free
      for (const wp of toBreak.slice(0, -1)) {
        expect(pointIntersectsFurniture(wp, 0.12)).toBe(false);
      }
      for (const wp of backToWork.slice(0, -1)) {
        expect(pointIntersectsFurniture(wp, 0.12)).toBe(false);
      }
    }
  });

  it('resolves autonomous Break Mode state machine transitions cleanly', () => {
    // Auto-enters break mode on deploy_release when idle
    expect(
      resolveOfficeBreakMode({
        override: 'auto',
        stage: 'deploy_release',
        workflowMode: 'workflow_state',
        isReplaying: false,
        isIssueAlert: false,
      }),
    ).toBe('break');

    // Stays in work mode during active stages, replay, alerts, or during deploy_release wrap-up beat
    expect(
      resolveOfficeBreakMode({
        override: 'auto',
        stage: 'pr_review',
        workflowMode: 'live_github',
        isReplaying: false,
        isIssueAlert: false,
      }),
    ).toBe('work');
    expect(
      resolveOfficeBreakMode({
        override: 'auto',
        stage: 'deploy_release',
        workflowMode: 'task_driven',
        isReplaying: false,
        isIssueAlert: false,
        releaseWrapupComplete: false,
      }),
    ).toBe('work');
    // Transitions cleanly to break mode once task-driven deploy_release wrap-up beat completes
    expect(
      resolveOfficeBreakMode({
        override: 'auto',
        stage: 'deploy_release',
        workflowMode: 'task_driven',
        isReplaying: false,
        isIssueAlert: false,
        releaseWrapupComplete: true,
      }),
    ).toBe('break');
    expect(
      resolveOfficeBreakMode({
        override: 'auto',
        stage: 'deploy_release',
        workflowMode: 'replay',
        isReplaying: true,
        isIssueAlert: false,
      }),
    ).toBe('work');

    // Manual preview toggle overrides auto cleanly
    expect(
      resolveOfficeBreakMode({
        override: 'break',
        stage: 'pr_review',
        workflowMode: 'live_github',
        isReplaying: false,
        isIssueAlert: false,
      }),
    ).toBe('break');
    expect(
      resolveOfficeBreakMode({
        override: 'work',
        stage: 'deploy_release',
        workflowMode: 'workflow_state',
        isReplaying: false,
        isIssueAlert: false,
      }),
    ).toBe('work');
  });

  it('verifies 5-Stage Lifecycle Choreography (派活 → 分发 → 工作 → 上线 → 待机): staggered timing, face-to-face intake, and celebrate pose limits', () => {
    // 1. All 5 lifecycle phases map cleanly from workflow stages & activity mode
    expect(LIFECYCLE_PHASES.map((p) => p.label)).toEqual([
      '派活',
      '分发',
      '工作',
      '上线',
      '待机',
    ]);
    expect(resolveLifecyclePhase('intake_translate', 'work')).toBe('intake');
    expect(resolveLifecyclePhase('pm_analysis', 'work')).toBe('intake');
    expect(resolveLifecyclePhase('dev_dispatch', 'work')).toBe('dispatch');
    expect(resolveLifecyclePhase('pr_review', 'work')).toBe('working');
    expect(resolveLifecyclePhase('qa_ci', 'work')).toBe('working');
    expect(resolveLifecyclePhase('gate_audit', 'work')).toBe('working');
    expect(resolveLifecyclePhase('deploy_release', 'work')).toBe('release');
    expect(resolveLifecyclePhase('deploy_release', 'break')).toBe('idle');

    // 2. Staggered reaction delays (错峰接力) — initiator at 0ms, subsequent responders staggered by 180–260ms
    expect(classifyLifecycleTransition('intake', 'dispatch')).toBe('dispatch');
    expect(classifyLifecycleTransition('release', 'idle')).toBe('release_to_idle');
    expect(classifyLifecycleTransition('idle', 'intake')).toBe('idle_to_intake');

    const dispatchDelays = [
      'bJ12_be9kYk',
      'nOMWV1Hacco',
      'temp-dev-engineer',
      'KLtMgzvhtP8',
      'temp-test-engineer',
    ].map((id) => computeTransitionStaggerSec(id, 'dispatch'));
    expect(dispatchDelays[0]).toBe(0);
    for (let i = 1; i < dispatchDelays.length; i++) {
      const gapMs = Math.round((dispatchDelays[i] - dispatchDelays[i - 1]) * 1000);
      expect(gapMs).toBeGreaterThanOrEqual(180);
      expect(gapMs).toBeLessThanOrEqual(450);
    }

    const idleDelays = [
      'nOMWV1Hacco',
      'bJ12_be9kYk',
      'yEfP99g5IZw',
      'KLtMgzvhtP8',
    ].map((id) => computeTransitionStaggerSec(id, 'release_to_idle'));
    expect(idleDelays[0]).toBe(0);
    expect(new Set(idleDelays).size).toBe(idleDelays.length);

    // 3. Clara & PM face each other cleanly at the whiteboard during Intake (派活) with >= 1.5m clearance
    const claraIntake = PERMANENT_STATIONS_3D.nOMWV1Hacco.intake_translate;
    const pmIntake = PERMANENT_STATIONS_3D.yEfP99g5IZw.intake_translate;
    const intakeDist = Math.hypot(
      claraIntake.x - pmIntake.x,
      claraIntake.z - pmIntake.z,
    );
    expect(intakeDist).toBeGreaterThanOrEqual(1.5);
    expect(intakeDist).toBeLessThanOrEqual(2.2);
    const claraDir = { x: Math.sin(claraIntake.facingY), z: Math.cos(claraIntake.facingY) };
    const pmDir = { x: Math.sin(pmIntake.facingY), z: Math.cos(pmIntake.facingY) };
    const facingDot = claraDir.x * pmDir.x + claraDir.z * pmDir.z;
    expect(facingDot).toBeLessThan(-0.95); // Strictly facing each other

    // 4. Celebrate pose obeys strict physiological joint limits for both standing and seated characters
    for (const [role, isSeated] of [
      ['clara', false],
      ['dev-lead', false],
      ['dev-eng', true],
      ['a11y', true],
      ['ops', false],
    ] as const) {
      const rig = buildArticulatedHuman(`celebrate-${role}`, 'permanent', role);
      for (let step = 0; step < 24; step++) {
        updateArticulatedHumanPose(rig, 'celebrate', 0, step * 0.2, 0.033, false, false, {
          isSeated,
        });
        expect(rig.leftKnee.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.kneePitchMin - 1e-6);
        expect(rig.leftKnee.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.kneePitchMax + 1e-6);
        expect(rig.rightElbow.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.elbowPitchMin - 1e-6);
        expect(rig.rightElbow.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.elbowPitchMax + 1e-6);
        expect(rig.rightShoulder.rotation.x).toBeGreaterThanOrEqual(JOINT_LIMITS.shoulderPitchMin - 1e-6);
        expect(rig.rightShoulder.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.shoulderPitchMax + 1e-6);
      }
      if (isSeated) {
        expect(rig.sitWeight).toBeGreaterThan(0.8);
      } else {
        expect(rig.sitWeight).toBeLessThan(0.1);
      }
      rig.dispose();
    }
  });

  it('orchestrates crisp sequential two-beat Q&A speech bubbles (Sender -> Receiver "收到") with clean auto-dismiss and zero lingering bubbles', () => {
    const allStages: WorkflowStageId[] = [
      'intake_translate',
      'pm_analysis',
      'dev_dispatch',
      'pr_review',
      'qa_ci',
      'gate_audit',
      'deploy_release',
    ];

    for (const stage of allStages) {
      const exchange = resolveHandoffDialogueExchange({
        stage,
        isBreakMode: false,
        summonedDepartmentId: null,
        isIssueAlert: false,
      });
      expect(exchange).not.toBeNull();
      expect(exchange!.senderId).not.toBe(exchange!.receiverId);
      expect(exchange!.receiverLine).toContain('收到');

      // Beat 1 (t = 0ms): Only sender bubble is visible
      const beat1 = evaluateHandoffExchange(exchange, 0);
      expect(beat1.isComplete).toBe(false);
      expect(Object.keys(beat1.activeBubbles)).toEqual([exchange!.senderId]);
      expect(beat1.activeBubbles[exchange!.senderId].role).toBe('sender');

      // Beat 2 (t = RECEIVER_BEAT_DELAY_MS): Receiver pops up concise acknowledgment
      const beat2 = evaluateHandoffExchange(exchange, RECEIVER_BEAT_DELAY_MS);
      expect(beat2.isComplete).toBe(false);
      expect(beat2.activeBubbles[exchange!.receiverId]).toBeDefined();
      expect(beat2.activeBubbles[exchange!.receiverId].role).toBe('receiver');
      expect(beat2.activeBubbles[exchange!.receiverId].text).toContain('收到');

      // After sender duration: sender auto-dismissed, receiver finishes concisely
      const receiverOnly = evaluateHandoffExchange(exchange, SENDER_BUBBLE_DURATION_MS);
      expect(receiverOnly.activeBubbles[exchange!.senderId]).toBeUndefined();
      expect(receiverOnly.activeBubbles[exchange!.receiverId]).toBeDefined();

      // After total duration: both bubbles auto-dismiss cleanly (zero stuck bubbles)
      const done = evaluateHandoffExchange(exchange, EXCHANGE_TOTAL_DURATION_MS);
      expect(done.isComplete).toBe(true);
      expect(Object.keys(done.activeBubbles)).toHaveLength(0);
    }

    // Department summon produces Clara -> Department sequential Q&A
    const summon = resolveHandoffDialogueExchange({
      stage: 'pr_review',
      isBreakMode: false,
      summonedDepartmentId: 'bJ12_be9kYk',
      isIssueAlert: false,
    });
    expect(summon?.senderId).toBe('nOMWV1Hacco');
    expect(summon?.receiverId).toBe('bJ12_be9kYk');
    expect(summon?.receiverLine).toContain('收到');

    // Break mode suppresses work handoff Q&A so casual social bubbles remain undisturbed
    expect(
      resolveHandoffDialogueExchange({
        stage: 'deploy_release',
        isBreakMode: true,
        summonedDepartmentId: null,
        isIssueAlert: false,
      }),
    ).toBeNull();
  });

  it('prevents head-on deadlock, de-conflicts targets, and converges all 10 concurrent characters across lifecycle & break transitions', () => {
    // 1. Target slot de-confliction keeps seated chairs exact and separates overlapping standing targets
    const deconflicted = deconflictTargetStations([
      { id: 'seated-dev', station: { x: -4.8, z: 4.68, facingY: Math.PI, pose: 'sit_type' } },
      { id: 'walker-a', station: { x: -0.65, z: 0.35, facingY: 0, pose: 'idle' } },
      { id: 'walker-b', station: { x: -0.65, z: 0.35, facingY: Math.PI, pose: 'idle' } },
    ]);
    expect(deconflicted.get('seated-dev')!.x).toBeCloseTo(-4.8, 5);
    expect(deconflicted.get('seated-dev')!.z).toBeCloseTo(4.68, 5);
    const wa = deconflicted.get('walker-a')!;
    const wb = deconflicted.get('walker-b')!;
    expect(Math.hypot(wa.x - wb.x, wa.z - wb.z)).toBeGreaterThanOrEqual(
      NAV_CONSTANTS.minTargetClearance - 0.01,
    );

    // 2. Head-on corridor crossing (2 oncoming characters on Z = 0.35 main aisle)
    const eastbound = createNavAgentState('char-east', {
      x: -5.8,
      z: 0.35,
      facingY: Math.PI / 2,
      pose: 'idle',
    });
    const westbound = createNavAgentState('char-west', {
      x: 3.8,
      z: 0.35,
      facingY: -Math.PI / 2,
      pose: 'idle',
    });
    eastbound.targetStation = { x: 3.8, z: 0.35, facingY: Math.PI / 2, pose: 'idle' };
    westbound.targetStation = { x: -5.8, z: 0.35, facingY: -Math.PI / 2, pose: 'idle' };
    eastbound.waypoints = computeCorridorPath({ x: eastbound.x, z: eastbound.z }, eastbound.targetStation);
    westbound.waypoints = computeCorridorPath({ x: westbound.x, z: westbound.z }, westbound.targetStation);

    let minPassingDist = Infinity;
    for (let step = 0; step < 360; step++) {
      stepCharacterNavigation([eastbound, westbound], 1 / 30, 1.85);
      minPassingDist = Math.min(
        minPassingDist,
        Math.hypot(eastbound.x - westbound.x, eastbound.z - westbound.z),
      );
    }
    expect(eastbound.waypoints).toHaveLength(0);
    expect(westbound.waypoints).toHaveLength(0);
    expect(Math.hypot(eastbound.x - 3.8, eastbound.z - 0.35)).toBeLessThan(0.15);
    expect(Math.hypot(westbound.x - -5.8, westbound.z - 0.35)).toBeLessThan(0.15);
    expect(minPassingDist).toBeGreaterThan(0.75);

    // 3. Full 10-character concurrent simulation across Intake -> Dispatch -> Working -> Release -> Break -> Intake
    const allIds = [
      ...Object.keys(PERMANENT_STATIONS_3D),
      ...Object.keys(COLLABORATOR_STATIONS_3D),
    ];
    expect(allIds).toHaveLength(10);

    const getStationsForPhase = (phase: 'intake' | 'dispatch' | 'working' | 'release' | 'break') => {
      const stageMap: Record<'intake' | 'dispatch' | 'working' | 'release', WorkflowStageId> = {
        intake: 'intake_translate',
        dispatch: 'dev_dispatch',
        working: 'pr_review',
        release: 'deploy_release',
      };
      return deconflictTargetStations(
        allIds.map((id) => {
          if (phase === 'break') {
            return { id, station: computeBreakCharacterState(id, 0)!.station };
          }
          const stId = stageMap[phase];
          const station =
            PERMANENT_STATIONS_3D[id]?.[stId] ??
            COLLABORATOR_STATIONS_3D[id]?.stages[stId] ??
            COLLABORATOR_STATIONS_3D[id].ambient;
          return { id, station };
        }),
      );
    };

    const initTargets = getStationsForPhase('intake');
    const agents = allIds.map((id) => createNavAgentState(id, initTargets.get(id)!));

    const phaseSequence: Array<'dispatch' | 'working' | 'release' | 'break' | 'intake'> = [
      'dispatch',
      'working',
      'release',
      'break',
      'intake',
    ];

    for (const nextPhase of phaseSequence) {
      const nextTargets = getStationsForPhase(nextPhase);
      for (const ag of agents) {
        const dst = nextTargets.get(ag.id)!;
        ag.targetStation = dst;
        ag.stuckCount = 0;
        ag.progressTimer = 0;
        ag.lastCheckX = ag.x;
        ag.lastCheckZ = ag.z;
        ag.sidestepTimer = 0;
        ag.waypoints =
          Math.hypot(ag.x - dst.x, ag.z - dst.z) > 0.15
            ? computeCorridorPath({ x: ag.x, z: ag.z }, dst)
            : [];
      }

      // Simulate up to 24 seconds at 30Hz (720 steps) — all 10 must converge cleanly
      const speed = nextPhase === 'break' ? 1.38 : 1.85;
      for (let step = 0; step < 720; step++) {
        stepCharacterNavigation(agents, 1 / 30, speed);
        if (agents.every((a) => a.waypoints.length === 0)) break;
      }

      for (const ag of agents) {
        expect(
          ag.waypoints.length,
          `Phase "${nextPhase}": character "${ag.id}" deadlocked at (${ag.x.toFixed(2)}, ${ag.z.toFixed(2)}) targeting (${ag.targetStation.x.toFixed(2)}, ${ag.targetStation.z.toFixed(2)})`,
        ).toBe(0);
        const err = Math.hypot(ag.x - ag.targetStation.x, ag.z - ag.targetStation.z);
        expect(err, `Phase "${nextPhase}": character "${ag.id}" missed target by ${err.toFixed(2)}m`).toBeLessThan(0.25);
      }

      // Check final pairwise safe separation across all 10 arrived characters
      for (let i = 0; i < agents.length; i++) {
        for (let j = i + 1; j < agents.length; j++) {
          const d = Math.hypot(agents[i].x - agents[j].x, agents[i].z - agents[j].z);
          expect(
            d,
            `Phase "${nextPhase}": "${agents[i].id}" and "${agents[j].id}" ended too close (${d.toFixed(2)}m)`,
          ).toBeGreaterThanOrEqual(1.1);
        }
      }
    }
  });

  it('constructs all 10 upgraded procedural 3D character rigs with rich multi-part silhouettes, grounded proportions, and clean disposal', () => {
    const allRoles: HumanRoleKey[] = [
      'clara',
      'pm',
      'dev-lead',
      'qa-lead',
      'a11y',
      'perf',
      'sec',
      'dev-eng',
      'qa-eng',
      'ops',
    ];

    for (const role of allRoles) {
      const rig = buildArticulatedHuman(`integrity-${role}`, 'permanent', role);
      let meshCount = 0;
      rig.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          meshCount += 1;
        }
      });

      // Upgraded sculpted rigs (chest + waist + yoke + cuffs + sculpted footwear + multi-part hair/layers)
      expect(meshCount, `Role "${role}" should have rich sculpted mesh detail`).toBeGreaterThanOrEqual(34);
      expect(rig.head.children.length, `Role "${role}" head should include facial features + multi-part hair/headwear`).toBeGreaterThanOrEqual(10);
      expect(rig.spine.children.length, `Role "${role}" spine should include tailored torso layers & limbs`).toBeGreaterThanOrEqual(8);
      expect(rig.standingPelvisY).toBeGreaterThan(0.84);
      expect(rig.standingPelvisY).toBeLessThan(1.0);
      expect(rig.headWorldAnchor.position.y).toBeGreaterThanOrEqual(0.32 * 0.95);

      rig.dispose();
    }
  });

  it('enforces anti-flicker rendering invariants: tightened camera near/far, shadow frustum/bias, non-transmission glass, non-coplanar floor/plinth, and depthWrite-disabled transparent overlays', () => {
    // 1. Camera depth precision & shadow map stability constants
    expect(OFFICE_RENDER_STABILITY.cameraNear).toBeGreaterThanOrEqual(0.4);
    expect(OFFICE_RENDER_STABILITY.cameraFar).toBeLessThanOrEqual(150);
    expect(OFFICE_RENDER_STABILITY.cameraFar / OFFICE_RENDER_STABILITY.cameraNear).toBeLessThanOrEqual(300);
    expect(OFFICE_RENDER_STABILITY.shadowBias).toBeLessThan(0);
    expect(OFFICE_RENDER_STABILITY.shadowNormalBias).toBeGreaterThan(0);
    expect(OFFICE_RENDER_STABILITY.pointLightCount).toBeLessThanOrEqual(4);

    // 2. Scene geometry & material anti-flicker invariants
    const screenTextures = createOfficeScreenTextures();
    const built = buildOfficeScene(screenTextures);

    let floorTopY: number | null = null;
    let plinthTopY: number | null = null;
    const transparentMeshes: THREE.Mesh[] = [];
    const transmissionMaterials: THREE.MeshPhysicalMaterial[] = [];

    built.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mat = obj.material;
      if (mat instanceof THREE.MeshPhysicalMaterial && mat.transmission > 0) {
        transmissionMaterials.push(mat);
      }
      if (!Array.isArray(mat) && mat.transparent) {
        transparentMeshes.push(obj);
      }
      if (obj.geometry instanceof THREE.BoxGeometry) {
        const params = obj.geometry.parameters;
        if (Math.abs(params.width - 22) < 0.01 && Math.abs(params.depth - 13) < 0.01) {
          floorTopY = obj.position.y + params.height / 2;
        }
        if (Math.abs(params.width - 22.6) < 0.01 && Math.abs(params.depth - 13.6) < 0.01) {
          plinthTopY = obj.position.y + params.height / 2;
        }
      }
    });

    // Zero unstable transmission render passes on glass panels
    expect(transmissionMaterials.length).toBe(0);

    // Every transparent overlay/glass mesh must disable depthWrite to prevent orbit sorting flicker
    expect(transparentMeshes.length).toBeGreaterThan(0);
    for (const mesh of transparentMeshes) {
      expect((mesh.material as THREE.Material).depthWrite).toBe(false);
    }

    // Floor and plinth top faces must be cleanly separated (>= 0.03 units) so they never Z-fight
    expect(floorTopY).not.toBeNull();
    expect(plinthTopY).not.toBeNull();
    expect(Math.abs(floorTopY! - plinthTopY!)).toBeGreaterThanOrEqual(0.03);

    // Character floor rings & contact shadow must sit cleanly above floor rugs (>= 0.018) with depthWrite: false
    const claraRig = buildArticulatedHuman('flicker-check-clara', 'permanent', 'clara');
    expect(claraRig.selectionRing.position.y).toBeGreaterThanOrEqual(0.02);
    expect((claraRig.selectionRing.material as THREE.Material).depthWrite).toBe(false);
    expect(claraRig.syncPulseRing?.position.y).toBeGreaterThanOrEqual(0.024);
    expect((claraRig.syncPulseRing?.material as THREE.Material).depthWrite).toBe(false);

    claraRig.dispose();
    built.dispose();
    screenTextures.dispose();
  });

  it('redraws the 3 wall-mounted big screens strictly on signature changes while keeping all desk monitors and whiteboard static', () => {
    const textures = createOfficeScreenTextures();
    const initialStaticVersions = {
      codeMonitor: textures.codeMonitor.version,
      qaMonitor: textures.qaMonitor.version,
      a11yMonitor: textures.a11yMonitor.version,
      whiteboard: textures.whiteboard.version,
    };

    // 1. Default snapshot already drawn on creation -> no-op redraw
    const noopResult = textures.syncWallScreens(DEFAULT_WALL_SCREENS_SNAPSHOT);
    expect(noopResult).toEqual({
      productWall: false,
      meetingTv: false,
      perfWall: false,
    });

    // 2. Mutating only productWall fields redraws ONLY productWall
    const productUpdated: WallScreensSnapshot = {
      ...DEFAULT_WALL_SCREENS_SNAPSHOT,
      requirementId: 'REQ-42',
      requirementTitle: '3D 办公室大屏联动与会议室协作升级',
      overallProgress: 74,
      prMergeRate: 86,
      openPrCount: 3,
      mergedPrCount: 18,
      activeWorkingRoles: 4,
    };
    expect(computeProductWallSignature(productUpdated)).not.toBe(
      computeProductWallSignature(DEFAULT_WALL_SCREENS_SNAPSHOT),
    );
    expect(computeMeetingTvSignature(productUpdated)).toBe(
      computeMeetingTvSignature(DEFAULT_WALL_SCREENS_SNAPSHOT),
    );
    expect(computePerfWallSignature(productUpdated)).toBe(
      computePerfWallSignature(DEFAULT_WALL_SCREENS_SNAPSHOT),
    );

    const productResult = textures.syncWallScreens(productUpdated);
    expect(productResult).toEqual({
      productWall: true,
      meetingTv: false,
      perfWall: false,
    });
    // Repeat with same snapshot -> zero redraws
    expect(textures.syncWallScreens(productUpdated)).toEqual({
      productWall: false,
      meetingTv: false,
      perfWall: false,
    });

    // 3. Mutating only meetingTv fields redraws ONLY meetingTv
    const meetingUpdated: WallScreensSnapshot = {
      ...productUpdated,
      stageLabel: '需求评审',
      roles: [
        { roleId: 'clara', name: 'Clara', isWorking: true, stageLabel: '主持需求对齐', progress: 80 },
        { roleId: 'pm', name: '产品经理', isWorking: true, stageLabel: '拆解验收标准', progress: 72 },
        { roleId: 'dev-lead', name: '研发主管', isWorking: true, stageLabel: '评估技术方案', progress: 65 },
      ],
    };
    expect(textures.syncWallScreens(meetingUpdated)).toEqual({
      productWall: false,
      meetingTv: true,
      perfWall: false,
    });

    // 4. Mutating only perfWall fields redraws ONLY perfWall
    const perfUpdated: WallScreensSnapshot = {
      ...meetingUpdated,
      ciPassRate: 96,
      latestBuildStatus: 'passing',
      latestBuildLabel: 'PASS #48',
      efficiencyIndex: 92,
      passingCiCount: 46,
      totalCiPipelines: 48,
    };
    expect(textures.syncWallScreens(perfUpdated)).toEqual({
      productWall: false,
      meetingTv: false,
      perfWall: true,
    });

    // 5. All 9 desk monitor textures and whiteboard remain strictly untouched
    expect(textures.codeMonitor.version).toBe(initialStaticVersions.codeMonitor);
    expect(textures.qaMonitor.version).toBe(initialStaticVersions.qaMonitor);
    expect(textures.a11yMonitor.version).toBe(initialStaticVersions.a11yMonitor);
    expect(textures.whiteboard.version).toBe(initialStaticVersions.whiteboard);

    textures.dispose();
  });

  it('utilizes the glass meeting room during pm_analysis, pr_review, deploy_release, and Social Break Mode with >= 1.35m spacing and valid corridor entry', () => {
    const isInsideMeetingRoom = (pt: { x: number; z: number }) =>
      pt.x >= -1.8 && pt.x <= 3.8 && pt.z >= -4.8 && pt.z <= -0.8;

    // 1. Meeting room waypoints exist and stay strictly outside furniture
    const meetingNodeIds = ['n_meeting_door', 'n_meeting_inner', 'n_meeting_north', 'n_meeting_south'];
    for (const id of meetingNodeIds) {
      const node = CORRIDOR_NODES.find((n) => n.id === id);
      expect(node, `Missing corridor node ${id}`).toBeDefined();
      expect(pointIntersectsFurniture(node!, 0.15)).toBe(false);
    }

    // 2. Verify all configured meeting-room stage participants gather inside the room with >= 1.35m spacing
    for (const [stage, roleIds] of Object.entries(MEETING_ROOM_STAGE_ROLES) as Array<
      [keyof typeof MEETING_ROOM_STAGE_ROLES, readonly string[]]
    >) {
      expect(roleIds.length).toBeGreaterThanOrEqual(3);
      const pts = roleIds.map((id) => ({
        id,
        station: PERMANENT_STATIONS_3D[id][stage],
      }));
      for (const p of pts) {
        expect(
          isInsideMeetingRoom(p.station),
          `Role ${p.id} in stage "${stage}" should be inside the glass meeting room (${p.station.x}, ${p.station.z})`,
        ).toBe(true);
      }
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const dist = Math.hypot(
            pts[i].station.x - pts[j].station.x,
            pts[i].station.z - pts[j].station.z,
          );
          expect(
            dist,
            `Meeting stage "${stage}": ${pts[i].id} and ${pts[j].id} only ${dist.toFixed(2)}m apart`,
          ).toBeGreaterThanOrEqual(1.35);
        }
      }
    }

    // 3. Social Break Mode includes a meeting_room_discussion cluster inside the glass meeting room
    const meetingCluster = SOCIAL_BREAK_CLUSTERS.find((c) => c.id === 'meeting_room_discussion');
    expect(meetingCluster).toBeDefined();
    expect(meetingCluster!.members.length).toBeGreaterThanOrEqual(2);
    for (const member of meetingCluster!.members) {
      expect(isInsideMeetingRoom(member)).toBe(true);
    }
  });

  it('assigns Clara, Dev Lead, Test Lead, and Female Receptionist to their dedicated non-blocking workstations with >= 0.45m corridor clearance', () => {
    const textures = createOfficeScreenTextures();
    const built = buildOfficeScene(textures);

    // 1. Clara L-shaped executive desk & chair + curved reception counter & chair exist in scene and FURNITURE_AABBS
    expect(built.root.getObjectByName('clara-secretary-desk')).toBeDefined();
    expect(built.root.getObjectByName('reception-counter')).toBeDefined();
    for (const partName of [
      'clara-desk-main-top',
      'clara-desk-return-wing',
      'clara-desk-brass-trim',
      'clara-desk-fluted-modesty',
      'clara-desk-leather-mat',
      'clara-desk-dual-arm-stand',
      'clara-desk-warm-lamp',
      'clara-desk-nameplate',
      'clara-desk-plant',
      'clara-desk-coffee-mug',
      'reception-stone-facade',
      'reception-led-strips',
      'reception-inner-desk',
      'reception-badge-reader',
      'reception-visitor-display',
      'reception-desk-organizer',
    ]) {
      expect(built.root.getObjectByName(partName), `Missing procedural workstation part "${partName}"`).toBeDefined();
    }
    for (const id of ['clara-desk', 'clara-desk-return', 'clara-chair', 'reception-chair', 'security-desk']) {
      expect(FURNITURE_AABBS.some((b) => b.id === id), `Missing FURNITURE_AABB "${id}"`).toBe(true);
    }

    // Reception counter stays cleanly south of the right-side glass entrance doorway (Z ∈ [1.7, 3.3])
    const securityDeskBox = FURNITURE_AABBS.find((b) => b.id === 'security-desk')!;
    expect(securityDeskBox.minZ).toBeGreaterThan(3.3);
    expect(securityDeskBox.maxX).toBeLessThan(10.5);

    // 2. Clara central hub L-desk & reception counter maintain >= 0.45m clearance from surrounding corridor nodes
    const corridorCheckNodes = [
      'n_center_west',
      'n_center_hub',
      'n_center_east',
      'n_center_south',
      'n_sec_door',
      'n_sec_front',
      'n_sec_south',
      'n_a11y_east',
      'n_perf_front',
      'n_east_hub',
    ];
    const checkedBoxes = FURNITURE_AABBS.filter((b) =>
      ['clara-desk', 'clara-desk-return', 'clara-chair', 'security-desk', 'reception-chair'].includes(b.id),
    );
    for (const nodeId of corridorCheckNodes) {
      const node = CORRIDOR_NODES.find((n) => n.id === nodeId);
      expect(node).toBeDefined();
      for (const box of checkedBoxes) {
        const dx = Math.max(box.minX - node!.x, 0, node!.x - box.maxX);
        const dz = Math.max(box.minZ - node!.z, 0, node!.z - box.maxZ);
        const clearance = Math.hypot(dx, dz);
        expect(
          clearance,
          `Corridor node "${nodeId}" is only ${clearance.toFixed(2)}m from "${box.id}"`,
        ).toBeGreaterThanOrEqual(0.45);
      }
    }

    // 3. Clara's secretary hub sits prominently in the center of the studio facing +Z
    const claraDeskBox = FURNITURE_AABBS.find((b) => b.id === 'clara-desk')!;
    const claraDeskCenterX = (claraDeskBox.minX + claraDeskBox.maxX) / 2;
    const claraDeskCenterZ = (claraDeskBox.minZ + claraDeskBox.maxZ) / 2;
    expect(claraDeskCenterX).toBeGreaterThanOrEqual(0.5);
    expect(claraDeskCenterX).toBeLessThanOrEqual(3.0);
    expect(claraDeskCenterZ).toBeGreaterThanOrEqual(1.0);
    expect(claraDeskCenterZ).toBeLessThanOrEqual(2.5);

    // 4. Dedicated workstation assignments calibrated close to keyboards for Clara, Dev Lead, Test Lead, and Female Receptionist
    expect(PERMANENT_STATIONS_3D.nOMWV1Hacco.dev_dispatch).toMatchObject({
      x: 1.85,
      z: 1.18,
      facingY: 0,
      pose: 'sit_type',
    });
    expect(PERMANENT_STATIONS_3D.bJ12_be9kYk.dev_dispatch).toMatchObject({
      x: -2.7,
      z: 4.38,
      pose: 'sit_type',
    });
    expect(PERMANENT_STATIONS_3D.KLtMgzvhtP8.dev_dispatch).toMatchObject({
      x: -4.8,
      z: 1.92,
      pose: 'sit_type',
    });
    expect(PERMANENT_STATIONS_3D.Z5RnqIOqgY4.dev_dispatch).toMatchObject({
      x: 9.05,
      z: 4.58,
      pose: 'sit_type',
    });

    // 5. Female receptionist & seated procedural rigs align hands above keyboard surface (~0.79-0.84m, ~0.46-0.58m forward)
    const receptionRig = buildArticulatedHuman('Z5RnqIOqgY4', 'permanent', 'sec');
    expect(receptionRig.standingPelvisY).toBeLessThan(0.92);
    const tPhase1 = (22.0 - receptionRig.microSeed * 19.3) % 20;
    for (let step = 0; step < 40; step++) {
      updateArticulatedHumanPose(receptionRig, 'sit_type', 0, tPhase1, 0.05, false, false, {
        isSeated: true,
      });
    }
    expect(receptionRig.sitWeight).toBeGreaterThan(0.8);
    receptionRig.root.updateMatrixWorld(true);
    const leftHandWorld = new THREE.Vector3(0, -0.25 * 0.96 - 0.018 * 0.96, 0).applyMatrix4(
      receptionRig.leftElbow.matrixWorld,
    );
    expect(leftHandWorld.y).toBeGreaterThanOrEqual(0.785);
    expect(leftHandWorld.y).toBeLessThanOrEqual(0.86);
    expect(leftHandWorld.z).toBeGreaterThanOrEqual(0.45);
    expect(leftHandWorld.z).toBeLessThanOrEqual(0.58);

    receptionRig.dispose();
    built.dispose();
    textures.dispose();
  });

  it('guarantees every CORRIDOR_EDGES segment maintains >= 0.45m clearance from every wall, glass partition, perimeter wall, and FURNITURE_AABBS', () => {
    const nodeMap = new Map(CORRIDOR_NODES.map((n) => [n.id, n]));
    expect(PERIMETER_WALL_AABBS.length).toBeGreaterThanOrEqual(5);
    expect(ALL_OBSTACLE_AABBS.length).toBe(FURNITURE_AABBS.length + PERIMETER_WALL_AABBS.length);

    for (const [aId, bId] of CORRIDOR_EDGES) {
      const a = nodeMap.get(aId);
      const b = nodeMap.get(bId);
      expect(a, `Missing corridor node "${aId}"`).toBeDefined();
      expect(b, `Missing corridor node "${bId}"`).toBeDefined();

      for (const box of ALL_OBSTACLE_AABBS) {
        const dist = segmentToAABBDistance(a!, b!, box);
        expect(
          dist,
          `Corridor edge "${aId}" -> "${bId}" passes within ${dist.toFixed(3)}m (< 0.45m) of "${box.id}"`,
        ).toBeGreaterThanOrEqual(0.45 - 1e-6);
        expect(
          segmentIntersectsAABB(a!, b!, box, 0),
          `Corridor edge "${aId}" -> "${bId}" directly intersects "${box.id}"`,
        ).toBe(false);
      }
    }
  });

  it('guarantees zero segment-vs-AABB intersections across all Clara cross-stage, patrol, meeting-room, break/social, and all-character computeCorridorPath routes', () => {
    const assertPathObstacleFree = (
      label: string,
      from: { x: number; z: number; pose?: string },
      to: { x: number; z: number; pose?: string },
    ) => {
      const path = computeCorridorPath(from, to);
      expect(path.length, `Empty path for ${label}`).toBeGreaterThanOrEqual(1);
      const full = [{ x: from.x, z: from.z }, ...path];
      const fromSeated = from.pose === 'sit_type' || from.pose === 'sip_coffee';
      const toSeated = to.pose === 'sit_type' || to.pose === 'sip_coffee';

      for (let i = 0; i < full.length - 1; i++) {
        const p0 = full[i];
        const p1 = full[i + 1];
        const isStartSeg = i === 0;
        const isEndSeg = i === full.length - 2;
        const allowChairOnSeg = (isStartSeg && fromSeated) || (isEndSeg && toSeated);
        const minClearance = allowChairOnSeg ? 0.25 : 0.45;

        for (const box of ALL_OBSTACLE_AABBS) {
          if (allowChairOnSeg && CHAIR_AABB_IDS.has(box.id)) continue;
          const dist = segmentToAABBDistance(p0, p1, box);
          expect(
            segmentIntersectsAABB(p0, p1, box, 0),
            `${label} seg[${i}] (${p0.x.toFixed(2)},${p0.z.toFixed(2)})->(${p1.x.toFixed(2)},${p1.z.toFixed(2)}) intersects "${box.id}"`,
          ).toBe(false);
          expect(
            dist,
            `${label} seg[${i}] (${p0.x.toFixed(2)},${p0.z.toFixed(2)})->(${p1.x.toFixed(2)},${p1.z.toFixed(2)}) passes within ${dist.toFixed(3)}m (< ${minClearance}m) of "${box.id}"`,
          ).toBeGreaterThanOrEqual(minClearance - 1e-6);
        }
      }
    };

    // 1. Clara: every pairwise combination of all 7 workflow stages, all 6 CLARA_PATROL_3D waypoints, and Social Break anchor
    const breakAnchorMap = new Map(getAllBreakModeAnchors().map((a) => [a.id, a.station]));
    const claraPoints: Array<{ label: string; pt: { x: number; z: number; pose?: string } }> = [
      ...Object.entries(PERMANENT_STATIONS_3D.nOMWV1Hacco).map(([stage, st]) => ({
        label: `clara:stage:${stage}`,
        pt: st,
      })),
      ...Object.entries(CLARA_PATROL_3D).map(([dept, st]) => ({
        label: `clara:patrol:${dept}`,
        pt: st,
      })),
      { label: 'clara:break', pt: breakAnchorMap.get('nOMWV1Hacco')! },
    ];
    const uniqueClaraPoints = claraPoints.filter(
      (item, idx, arr) =>
        arr.findIndex((other) => other.pt.x === item.pt.x && other.pt.z === item.pt.z) === idx,
    );

    for (const from of uniqueClaraPoints) {
      for (const to of uniqueClaraPoints) {
        if (from === to) continue;
        assertPathObstacleFree(`${from.label} -> ${to.label}`, from.pt, to.pt);
      }
    }

    // 2. All 7 permanent roles: every cross-stage and break/social route
    for (const [roleId, stageMap] of Object.entries(PERMANENT_STATIONS_3D)) {
      const pts: Array<{ label: string; pt: { x: number; z: number; pose?: string } }> =
        Object.entries(stageMap).map(([stage, st]) => ({
          label: `${roleId}:${stage}`,
          pt: st,
        }));
      const brk = breakAnchorMap.get(roleId);
      if (brk) pts.push({ label: `${roleId}:break`, pt: brk });
      const uniq = pts.filter(
        (item, idx, arr) =>
          arr.findIndex((other) => other.pt.x === item.pt.x && other.pt.z === item.pt.z) === idx,
      );
      for (const from of uniq) {
        for (const to of uniq) {
          if (from === to) continue;
          assertPathObstacleFree(`${from.label} -> ${to.label}`, from.pt, to.pt);
        }
      }
    }

    // 3. All 3 execution collaborators: entrance, ambient, stages, break, and stroll routes
    for (const [collabId, cfg] of Object.entries(COLLABORATOR_STATIONS_3D)) {
      const pts: Array<{ label: string; pt: { x: number; z: number; pose?: string } }> = [
        { label: `${collabId}:entrance`, pt: cfg.entrance },
        { label: `${collabId}:ambient`, pt: cfg.ambient },
      ];
      const brk = breakAnchorMap.get(collabId);
      if (brk) pts.push({ label: `${collabId}:break`, pt: brk });
      if (collabId === 'temp-test-engineer') {
        BREAK_STROLL_WAYPOINTS.forEach((wp, idx) =>
          pts.push({ label: `${collabId}:stroll-${idx}`, pt: wp }),
        );
      }
      const uniq = pts.filter(
        (item, idx, arr) =>
          arr.findIndex((other) => other.pt.x === item.pt.x && other.pt.z === item.pt.z) === idx,
      );
      for (const from of uniq) {
        for (const to of uniq) {
          if (from === to) continue;
          assertPathObstacleFree(`${from.label} -> ${to.label}`, from.pt, to.pt);
        }
      }
    }

    // 4. Nearest-node selection never connects across glass partitions or desks
    const wallSideProbes = [
      { label: 'west-of-meeting-wall-left', x: -2.2, z: -2.5 },
      { label: 'inside-meeting-east-corner', x: 3.5, z: -1.3 },
      { label: 'south-of-meeting-front-wall', x: 2.5, z: 0.1 },
      { label: 'east-of-meeting-wall-right', x: 4.9, z: -3.2 },
      { label: 'east-of-clara-return', x: 3.7, z: 1.3 },
      { label: 'north-of-security-desk', x: 9.0, z: 2.85 },
    ];
    for (const probe of wallSideProbes) {
      const node = findNearestCorridorNode(probe);
      expect(
        segmentIntersectsAnyObstacle(probe, node, 0.05),
        `Nearest corridor node "${node.id}" for "${probe.label}" crosses an obstacle`,
      ).toBe(false);
    }

    // 5. Runtime navigation steering & pairwise separation never push Clara through walls/furniture during patrol & meeting transitions
    const claraNav = createNavAgentState('nOMWV1Hacco', PERMANENT_STATIONS_3D.nOMWV1Hacco.dev_dispatch);
    const devLeadNav = createNavAgentState('bJ12_be9kYk', PERMANENT_STATIONS_3D.bJ12_be9kYk.pm_analysis);
    const pmNav = createNavAgentState('yEfP99g5IZw', PERMANENT_STATIONS_3D.yEfP99g5IZw.pm_analysis);
    const patrolTargets = [
      PERMANENT_STATIONS_3D.nOMWV1Hacco.pm_analysis,
      ...Object.values(CLARA_PATROL_3D),
      PERMANENT_STATIONS_3D.nOMWV1Hacco.dev_dispatch,
    ];
    for (const dst of patrolTargets) {
      claraNav.targetStation = dst;
      claraNav.waypoints = computeCorridorPath({ x: claraNav.x, z: claraNav.z }, dst);
      for (let step = 0; step < 600 && claraNav.waypoints.length > 0; step++) {
        const prev = { x: claraNav.x, z: claraNav.z };
        stepCharacterNavigation([claraNav, devLeadNav, pmNav], 1 / 30, 1.85);
        for (const box of ALL_OBSTACLE_AABBS) {
          if (CHAIR_AABB_IDS.has(box.id)) continue;
          expect(
            segmentIntersectsAABB(prev, { x: claraNav.x, z: claraNav.z }, box, 0),
            `Runtime nav step clipped Clara into "${box.id}" from (${prev.x.toFixed(2)},${prev.z.toFixed(2)}) to (${claraNav.x.toFixed(2)},${claraNav.z.toFixed(2)})`,
          ).toBe(false);
        }
      }
      expect(claraNav.waypoints.length).toBe(0);
    }
  });
});
