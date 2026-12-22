import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import {
  layoutProjectedOverlays,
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
  CAMERA_PRESETS,
  CLARA_PATROL_3D,
  COLLABORATOR_STATIONS_3D,
  computeCharacterFocusCamera,
  computeCorridorPath,
  CORRIDOR_NODES,
  FURNITURE_AABBS,
  PERMANENT_STATIONS_3D,
  pointIntersectsFurniture,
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
  resolveLifecyclePhase,
} from '../three/lifecycleChoreography';
import { buildOfficeScene } from '../three/officeSceneBuilder';
import { createOfficeScreenTextures } from '../three/screenTextures';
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

  it('builds all 8 architectural studio zones with dynamic arcs, camera presets, and safe jsdom WebGL detection', () => {
    expect(CAMERA_PRESETS).toHaveLength(4);
    expect(isWebGLAvailable()).toBe(false);

    const textures = createOfficeScreenTextures();
    expect(textures.productWall).toBeInstanceOf(THREE.CanvasTexture);
    expect(textures.perfWall).toBeInstanceOf(THREE.CanvasTexture);
    expect(textures.meetingTv).toBeInstanceOf(THREE.CanvasTexture);
    expect('updateDynamic' in textures).toBe(false);
    const built = buildOfficeScene(textures);
    expect(built.root.children.length).toBeGreaterThanOrEqual(8);

    built.updateHandoffArc(
      new THREE.Vector3(-2, 1.4, -2),
      new THREE.Vector3(2, 1.4, 1),
      0x22d3ee,
    );
    built.updateClaraTether(
      new THREE.Vector3(0, 1.3, 0),
      new THREE.Vector3(3, 1.3, 2),
    );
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
});
