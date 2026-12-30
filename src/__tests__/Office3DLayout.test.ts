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
  getContainingChairIds,
  isStationSeated,
  LOUNGE_ACCENT_CHAIR_SEAT_Y,
  LOUNGE_SOFA_SEAT_Y,
  MEETING_CHAIR_SEAT_Y,
  NAVIGATION_OBSTACLES,
  OFFICE_CHAIR_SEAT_Y,
  PERMANENT_STATIONS_3D,
  pointIntersectsFurniture,
  PROCEDURAL_SOFA_SEAT_Y,
  resolveSeatSurfaceY,
  segmentIntersectsObstacles,
} from '../three/officeLayout';
import { computeAnalyticGlbPlacement } from '../three/glbAssetLoader';
import {
  CONTACT_SHADOW_Y,
  createInstancedCharacterContactShadows,
  FLAGSHIP_CHARACTER_CONFIGS,
  GlbSkinnedRigAdapter,
} from '../three/rigAdapter';
import { ProceduralRigAdapter } from '../three/proceduralRigAdapter';
import {
  BREAK_ARTIST_CHILL_STATION,
  BREAK_DESK_CHILL_STATION,
  BREAK_SECONDARY_STROLL_WAYPOINTS,
  BREAK_STROLL_WAYPOINTS,
  computeBreakCharacterState,
  computeFacingAngle,
  getAllBreakModeAnchors,
  getAllBreakZoneSlots,
  resolveBreakFormation,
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
  shouldRenderSeatedPose,
  stepCharacterNavigation,
} from '../three/characterNavigation';
import {
  buildRandomOfficeEvent,
  evaluateRandomOfficeEventBeat,
  RANDOM_OFFICE_EVENT_IDS,
  type RandomOfficeEventId,
} from '../three/randomOfficeEvents';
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

  it('routes Clara patrol paths across all 7 non-Clara departments along clear corridors', () => {
    const stations = Object.values(CLARA_PATROL_3D);
    expect(stations.length).toBe(7);
    expect(CLARA_PATROL_3D['5lVbOYZ1IK4']).toBeDefined();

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

  it('faces Artist directly from Clara Artist patrol waypoint and never faces away from any department workstation', () => {
    const normalizeDelta = (delta: number): number => {
      let d = delta;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      return d;
    };

    const artistPatrol = CLARA_PATROL_3D['5lVbOYZ1IK4'];
    const artistStation = PERMANENT_STATIONS_3D['5lVbOYZ1IK4'].dev_dispatch;
    const expectedArtistBearing = Math.atan2(
      artistStation.x - artistPatrol.x,
      artistStation.z - artistPatrol.z,
    );
    expect(Math.abs(normalizeDelta(artistPatrol.facingY - expectedArtistBearing))).toBeLessThanOrEqual(0.1);

    for (const [loopId, patrol] of Object.entries(CLARA_PATROL_3D)) {
      const station = PERMANENT_STATIONS_3D[loopId]?.dev_dispatch;
      expect(station, `Missing primary station for patrol target ${loopId}`).toBeDefined();
      const bearing = Math.atan2(station.x - patrol.x, station.z - patrol.z);
      const absDelta = Math.abs(normalizeDelta(patrol.facingY - bearing));
      expect(
        absDelta,
        `Clara patrol for ${loopId} faces away from workstation (delta=${absDelta.toFixed(3)} rad)`,
      ).toBeLessThanOrEqual(0.2);
    }

    const a11yGate = PERMANENT_STATIONS_3D.Up1trh_F8Hw.gate_audit;
    const claraGate = PERMANENT_STATIONS_3D.nOMWV1Hacco.gate_audit;
    const expectedA11yGateBearing = Math.atan2(
      claraGate.x - a11yGate.x,
      claraGate.z - a11yGate.z,
    );
    expect(
      Math.abs(normalizeDelta(a11yGate.facingY - expectedA11yGateBearing)),
      'Web Accessibility gate_audit station must face Clara',
    ).toBeLessThanOrEqual(0.1);
  });

  it('places standing roles outside obstacles and seated roles aligned with chairs', () => {
    const chairIds = new Set([
      'chair-dev-eng',
      'chair-front-right',
      'chair-back-left',
      'chair-qa-eng',
      'meeting-chair-n1',
      'meeting-chair-n2',
      'meeting-chair-n3',
      'meeting-chair-s1',
      'meeting-chair-s2',
      'meeting-chair-s3',
      'a11y-chair',
      'clara-chair',
      'artist-chair',
      'perf-chair',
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

  it('builds all 11 articulated 3D human rigs with strict physiological joint limits across all poses', () => {
    const roles: HumanRoleKey[] = [
      'clara',
      'pm',
      'dev-lead',
      'qa-lead',
      'artist',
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

  it('computes unobstructed 3A character focus camera framing for all 11 stations on desktop and mobile', () => {
    const stations = [
      ...Object.values(PERMANENT_STATIONS_3D).map((s) => s.pr_review),
      ...Object.values(COLLABORATOR_STATIONS_3D).map((c) => c.ambient),
    ];
    expect(stations.length).toBe(11);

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

  it('omits non-expanded compact badges and lays out expanded tags with zero clipping on desktop (1440x900) and mobile (390x844)', () => {
    const makeTenItems = (
      width: number,
      height: number,
      expandedIndices: ReadonlySet<number>,
    ): ProjectedOverlayItem[] =>
      Array.from({ length: 10 }, (_, idx) => {
        const isExpanded = expandedIndices.has(idx);
        return {
          id: `char-${idx}`,
          kind: 'permanent',
          displayName: idx === 0 ? 'Clara' : `成员${idx}`,
          accent: idx % 2 === 0 ? 'cyan' : 'violet',
          bubble: '正在同步最新进展与门禁状态',
          isExpanded,
          showBubble: isExpanded,
          isSelected: idx === 0 && isExpanded,
          isHovered: idx === 1 && isExpanded,
          isSpeaking: false,
          isWorkingRole: idx === 2 && isExpanded,
          isClara: idx === 0,
          taskCount: 2,
          // Intentionally cluster several coordinates close together to stress collision solver
          screenX: Math.round(width * (0.12 + (idx % 5) * 0.16)),
          screenY: Math.round(height * (0.28 + Math.floor(idx / 5) * 0.22)),
          visible: true,
        };
      });

    for (const [w, h, drawerOpen] of [
      [1440, 900, false],
      [1440, 900, true],
      [390, 844, false],
    ] as const) {
      // Overview: when no characters are expanded, non-expanded compact badges are omitted completely
      const overview = layoutProjectedOverlays(makeTenItems(w, h, new Set()), w, h, false);
      expect(overview).toEqual([]);

      // Expanded selected + hovered + working characters lay out cleanly and respect desktop drawer safe area
      const expanded = layoutProjectedOverlays(
        makeTenItems(w, h, new Set([0, 1, 2])),
        w,
        h,
        drawerOpen,
      );
      expect(expanded.length).toBeGreaterThanOrEqual(2);
      for (const it of expanded) {
        expect(it.isExpanded).toBe(true);
        expect(it.screenX).toBeGreaterThanOrEqual(10);
        expect(it.screenX).toBeLessThanOrEqual(w - 10);
        expect(it.screenY).toBeGreaterThanOrEqual(56);
        expect(it.screenY).toBeLessThanOrEqual(h - 50);
      }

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
      // Verify handheld coffee mug remains permanently hidden even when hasCoffeeCup is passed
      updateArticulatedHumanPose(rig, 'chat_listen', 0, 2.0, 0.033, false, false, {
        hasCoffeeCup: true,
      });
      expect(rig.coffeeMug.visible).toBe(false);
      expect(rig.coffeeMug.children).toHaveLength(0);
      rig.dispose();
    }
  });

  it('enforces zero furniture clipping, >= 1.25m inter-character spacing, face-to-face angles, and valid corridor paths for Social/Break Mode', () => {
    const anchors = getAllBreakModeAnchors();
    expect(anchors.length).toBe(11);

    // 1. All 18 candidate zone slots & stroll waypoints stay clear of non-seat obstacles
    //    (seated lounge sofa/chair slots ignore CHAIR_AABB_IDS just like seated desk chairs)
    for (const anchor of anchors) {
      const ignore = isStationSeated(anchor.station) ? CHAIR_AABB_IDS : undefined;
      expect(
        pointIntersectsFurniture(anchor.station, 0.12, ignore),
        `Break anchor for "${anchor.id}" (${anchor.station.x}, ${anchor.station.z}) clips furniture`,
      ).toBe(false);
    }
    for (const slot of getAllBreakZoneSlots()) {
      const ignore = slot.station.isSeated ? CHAIR_AABB_IDS : undefined;
      expect(
        pointIntersectsFurniture(slot.station, 0.12, ignore),
        `Break zone slot "${slot.label}" (${slot.station.x}, ${slot.station.z}) clips furniture`,
      ).toBe(false);
    }
    for (const wp of BREAK_STROLL_WAYPOINTS) {
      expect(
        pointIntersectsFurniture(wp, 0.15),
        `Break stroll waypoint (${wp.x}, ${wp.z}) clips furniture`,
      ).toBe(false);
    }

    // 2. Pairwise inter-character spacing >= 1.25m across multiple epochs & random seeds
    const allIds = anchors.map((a) => a.id);
    for (const seed of [0, 42, 1337]) {
      for (let tick = 0; tick < 24; tick++) {
        const states = allIds.map((id) => ({
          id,
          state: computeBreakCharacterState(id, tick, seed)!,
        }));
        for (let i = 0; i < states.length; i++) {
          expect(states[i].state).not.toBeNull();
          for (let j = i + 1; j < states.length; j++) {
            const a = states[i].state.station;
            const b = states[j].state.station;
            const dist = Math.hypot(a.x - b.x, a.z - b.z);
            expect(
              dist,
              `Break seed=${seed} tick=${tick}: "${states[i].id}" and "${states[j].id}" are only ${dist.toFixed(2)}m apart`,
            ).toBeGreaterThanOrEqual(1.25);
          }
        }
      }
    }

    // 3. Every active randomized cluster participant faces toward their active group center
    for (const seed of [0, 42]) {
      for (const tick of [0, 7, 15]) {
        const formation = resolveBreakFormation(tick, seed);
        for (const cluster of formation.clusters) {
          expect(cluster.members.length).toBeGreaterThanOrEqual(2);
          expect(cluster.members.length).toBeLessThanOrEqual(3);
          for (const m of cluster.members) {
            const st = computeBreakCharacterState(m.id, tick, seed)!;
            const expectedFacing = computeFacingAngle({ x: m.x, z: m.z }, cluster.center);
            expect(st.station.facingY).toBeCloseTo(expectedFacing, 5);
          }
        }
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

  it('seats lounge_coffee break-mode characters cleanly on the velvet sofa & lounge chair facing the coffee table', () => {
    const sofaBox = FURNITURE_AABBS.find((b) => b.id === 'lounge-sofa')!;
    const loungeChairBox = FURNITURE_AABBS.find((b) => b.id === 'lounge-chair')!;
    const coffeeTableBox = FURNITURE_AABBS.find((b) => b.id === 'lounge-coffee-table')!;
    expect(sofaBox).toBeDefined();
    expect(loungeChairBox).toBeDefined();
    expect(coffeeTableBox).toBeDefined();
    expect(CHAIR_AABB_IDS.has('lounge-sofa')).toBe(true);
    expect(CHAIR_AABB_IDS.has('lounge-chair')).toBe(true);

    const loungeSlots = getAllBreakZoneSlots().filter((s) =>
      s.label.startsWith('lounge_coffee:'),
    );
    expect(loungeSlots).toHaveLength(3);

    // Every lounge slot is seated, inside either the sofa or lounge chair, clear of the coffee table,
    // and faces forward toward the coffee table center (-7.85, 1.0)
    const tableCenter = { x: -7.85, z: 1.0 };
    let sofaSeatCount = 0;
    let chairSeatCount = 0;
    for (const { label, station } of loungeSlots) {
      expect(station.isSeated, `${label} must be seated`).toBe(true);
      expect(
        pointIntersectsFurniture(station, 0.12, CHAIR_AABB_IDS),
        `${label} must not clip coffee table, planter, or walls`,
      ).toBe(false);

      const inSofa =
        station.x >= sofaBox.minX + 0.45 &&
        station.x <= sofaBox.maxX - 0.15 &&
        station.z >= sofaBox.minZ + 0.5 &&
        station.z <= sofaBox.maxZ - 0.5;
      const inChair =
        station.x >= loungeChairBox.minX &&
        station.x <= loungeChairBox.maxX &&
        station.z >= loungeChairBox.minZ &&
        station.z <= loungeChairBox.maxZ;
      expect(inSofa || inChair, `${label} must align cleanly on sofa or lounge chair`).toBe(true);
      if (inSofa) {
        sofaSeatCount++;
        // Sofa seats must face generally +X toward the coffee table (sin(facingY) > 0.7), never sideways into backrest
        expect(Math.sin(station.facingY)).toBeGreaterThan(0.7);
      }
      if (inChair) {
        chairSeatCount++;
        // Lounge accent chair faces -X across the coffee table toward the sofa
        expect(Math.sin(station.facingY)).toBeLessThan(-0.9);
      }
      expect(station.facingY).toBeCloseTo(computeFacingAngle(station, tableCenter), 5);
    }
    expect(sofaSeatCount).toBe(2);
    expect(chairSeatCount).toBe(1);

    // Verify active formations propagate isSeated=true and deconflictTargetStations preserves exact seat coords
    const formation = resolveBreakFormation(0, 7);
    const loungeCluster = formation.clusters.find((c) => c.id === 'lounge_coffee')!;
    expect(loungeCluster.members.length).toBeGreaterThanOrEqual(2);
    const entries = loungeCluster.members.map((m) => ({
      id: m.id,
      station: computeBreakCharacterState(m.id, 0, 7)!.station,
    }));
    const resolved = deconflictTargetStations(entries);
    for (const { id, station } of entries) {
      expect(station.isSeated).toBe(true);
      expect(resolved.get(id)!.x).toBeCloseTo(station.x, 5);
      expect(resolved.get(id)!.z).toBeCloseTo(station.z, 5);
      const agent = createNavAgentState(id, station);
      expect(agent.isSeated).toBe(true);
    }

    // Verify procedural human rigs sit cleanly during seated chat_talk and chat_listen within joint limits
    const rig = buildArticulatedHuman('lounge-proc-test', 'permanent', 'pm');
    for (const pose of ['chat_talk', 'chat_listen'] as const) {
      for (let step = 0; step < 30; step++) {
        updateArticulatedHumanPose(rig, pose, 0, step * 0.08, 0.04, false, false, {
          isSeated: true,
          hasCoffeeCup: pose === 'chat_listen',
        });
      }
      expect(rig.sitWeight).toBeGreaterThan(0.95);
      expect(rig.pelvis.position.y).toBeGreaterThan(0.49);
      expect(rig.pelvis.position.y).toBeLessThan(0.55);
      expect(rig.leftHip.rotation.x).toBeLessThan(-1.35);
      expect(rig.leftKnee.rotation.x).toBeGreaterThan(1.35);
      expect(rig.leftKnee.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.kneePitchMax + 1e-6);
    }
    rig.dispose();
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
      stepCharacterNavigation([eastbound, westbound], 1 / 30, 1.48);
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

    // 3. Realistic 11-character concurrent simulation at production speeds (1.48 work / 1.12 break),
    //    staggered reaction delays, 280ms stand-up delays, multi-seed breaks, all 5 random office events,
    //    and 60fps / 30fps / 12.5fps (dt=0.08) stepping with strict per-frame invariants.
    const allIds = [
      ...Object.keys(PERMANENT_STATIONS_3D),
      ...Object.keys(COLLABORATOR_STATIONS_3D),
    ];
    expect(allIds).toHaveLength(11);

    const PROD_WORK_SPEED = 1.48;
    const PROD_BREAK_SPEED = 1.12;
    const STANDUP_DELAY_SEC = 0.28;

    type StressPhase =
      | { kind: 'stage'; stage: WorkflowStageId; label: string }
      | { kind: 'break'; tick: number; seed: number; label: string }
      | { kind: 'event'; eventId: RandomOfficeEventId; tick: number; seed: number; label: string };

    const getStationsForPhase = (phase: StressPhase) => {
      if (phase.kind === 'stage') {
        return deconflictTargetStations(
          allIds.map((id) => {
            const station =
              PERMANENT_STATIONS_3D[id]?.[phase.stage] ??
              COLLABORATOR_STATIONS_3D[id]?.stages[phase.stage] ??
              COLLABORATOR_STATIONS_3D[id].ambient;
            return { id, station };
          }),
        );
      }

      const baseBreakById = new Map(
        allIds.map((id) => [
          id,
          computeBreakCharacterState(id, phase.tick, phase.seed)!.station,
        ]),
      );

      if (phase.kind === 'event') {
        const evt = buildRandomOfficeEvent(phase.eventId, 0, phase.seed, 15_000);
        const frame = evaluateRandomOfficeEventBeat(evt, 1);
        for (const [charId, override] of Object.entries(frame.overridesByCharId)) {
          if (override.station) {
            baseBreakById.set(charId, override.station);
          } else if (override.pose && baseBreakById.has(charId)) {
            baseBreakById.set(charId, { ...baseBreakById.get(charId)!, pose: override.pose });
          }
        }
      }

      return deconflictTargetStations(
        allIds.map((id) => ({ id, station: baseBreakById.get(id)! })),
      );
    };

    const resolvePhaseLifecycle = (phase: StressPhase) =>
      phase.kind === 'stage' ? resolveLifecyclePhase(phase.stage, 'work') : 'idle';

    const stressSequence: StressPhase[] = [
      { kind: 'stage', stage: 'pm_analysis', label: 'pm_analysis' },
      { kind: 'stage', stage: 'dev_dispatch', label: 'dev_dispatch' },
      { kind: 'stage', stage: 'pr_review', label: 'pr_review' },
      { kind: 'stage', stage: 'qa_ci', label: 'qa_ci' },
      { kind: 'stage', stage: 'gate_audit', label: 'gate_audit' },
      { kind: 'stage', stage: 'deploy_release', label: 'deploy_release' },
      { kind: 'break', tick: 0, seed: 0, label: 'break(t=0,s=0)' },
      { kind: 'break', tick: 6, seed: 7, label: 'break(t=6,s=7)' },
      { kind: 'break', tick: 12, seed: 42, label: 'break(t=12,s=42)' },
      ...RANDOM_OFFICE_EVENT_IDS.map((eventId, idx) => ({
        kind: 'event' as const,
        eventId,
        tick: idx % 2 === 0 ? 6 : 12,
        seed: idx % 2 === 0 ? 7 : 42,
        label: `event(${eventId})`,
      })),
      { kind: 'stage', stage: 'pm_analysis', label: 'return:pm_analysis' },
      { kind: 'stage', stage: 'dev_dispatch', label: 'return:dev_dispatch' },
      { kind: 'break', tick: 6, seed: 42, label: 'break(t=6,s=42)' },
      { kind: 'stage', stage: 'intake_translate', label: 'return:intake_translate' },
    ];
    expect(stressSequence).toHaveLength(13 + RANDOM_OFFICE_EVENT_IDS.length);

    const fpsConfigs = [
      { label: '60fps', dt: 1 / 60 },
      { label: '30fps', dt: 1 / 30 },
      { label: '12.5fps', dt: 0.08 },
    ] as const;

    const nonChairBoxes = FURNITURE_AABBS.filter((b) => !CHAIR_AABB_IDS.has(b.id));
    const chairBoxes = FURNITURE_AABBS.filter((b) => CHAIR_AABB_IDS.has(b.id));

    for (const fps of fpsConfigs) {
      const initPhase: StressPhase = { kind: 'stage', stage: 'intake_translate', label: 'init' };
      const initTargets = getStationsForPhase(initPhase);
      let prevLifecycle = resolvePhaseLifecycle(initPhase);

      const sims = allIds.map((id) => ({
        nav: createNavAgentState(id, initTargets.get(id)!),
        pendingStation: null as (typeof PERMANENT_STATIONS_3D)[string][WorkflowStageId] | null,
        reactionDelayRemaining: 0,
        standupDelayRemaining: 0,
        startChairIds: getContainingChairIds(initTargets.get(id)!, 0.22),
        targetChairIds: isStationSeated(initTargets.get(id)!)
          ? getContainingChairIds(initTargets.get(id)!, 0.22)
          : new Set<string>(),
      }));

      let midAirSeatedFrames = 0;
      let earlySettleAborts = 0;
      let furniturePenetrations = 0;
      let overlapViolations = 0;

      for (const nextPhase of stressSequence) {
        const nextLifecycle = resolvePhaseLifecycle(nextPhase);
        const transition = classifyLifecycleTransition(prevLifecycle, nextLifecycle);
        if (transition !== 'steady') {
          prevLifecycle = nextLifecycle;
        }
        const nextTargets = getStationsForPhase(nextPhase);

        for (const sim of sims) {
          const dst = nextTargets.get(sim.nav.id)!;
          const refStation = sim.pendingStation ?? sim.nav.targetStation;
          const stationChanged =
            Math.hypot(refStation.x - dst.x, refStation.z - dst.z) > 0.15 ||
            refStation.pose !== dst.pose ||
            Math.abs(refStation.facingY - dst.facingY) > 0.08;

          sim.startChairIds = getContainingChairIds(sim.nav, 0.22);
          sim.targetChairIds = isStationSeated(dst)
            ? getContainingChairIds(dst, 0.22)
            : new Set<string>();

          if (stationChanged) {
            const staggerSec =
              transition !== 'steady'
                ? computeTransitionStaggerSec(sim.nav.id, transition)
                : 0;
            if (staggerSec > 0.01) {
              sim.pendingStation = dst;
              sim.reactionDelayRemaining = staggerSec;
            } else {
              sim.pendingStation = null;
              sim.reactionDelayRemaining = 0;
              const moved = Math.hypot(sim.nav.x - dst.x, sim.nav.z - dst.z) > 0.15;
              const wasSeated = sim.nav.isSeated;
              sim.nav.targetStation = dst;
              sim.nav.stuckCount = 0;
              sim.nav.progressTimer = 0;
              sim.nav.lastCheckX = sim.nav.x;
              sim.nav.lastCheckZ = sim.nav.z;
              sim.nav.sidestepTimer = 0;
              sim.nav.yieldBackoffTimer = 0;
              sim.nav.backoffRetryCount = 0;
              sim.nav.waypoints = moved
                ? computeCorridorPath({ x: sim.nav.x, z: sim.nav.z }, dst)
                : [];
              if (moved && wasSeated) {
                sim.standupDelayRemaining = Math.max(sim.standupDelayRemaining, STANDUP_DELAY_SEC);
              }
            }
          }
        }

        const speed = nextPhase.kind === 'stage' ? PROD_WORK_SPEED : PROD_BREAK_SPEED;
        const maxSteps = Math.ceil(32 / fps.dt);
        const navAgents = sims.map((s) => s.nav);
        const prevWpCounts = new Map<string, number>(
          sims.map((s) => [s.nav.id, s.nav.waypoints.length]),
        );

        for (let step = 0; step < maxSteps; step++) {
          for (const sim of sims) {
            if (sim.pendingStation) {
              // While awaiting reactionDelayRemaining, committed pose must remain valid
              const distCommitted = Math.hypot(
                sim.nav.targetStation.x - sim.nav.x,
                sim.nav.targetStation.z - sim.nav.z,
              );
              const rendersSeated = shouldRenderSeatedPose(
                isStationSeated(sim.nav.targetStation),
                sim.nav,
              );
              if ((sim.nav.isSeated || rendersSeated) && distCommitted > 0.35) {
                midAirSeatedFrames += 1;
              }

              sim.reactionDelayRemaining -= fps.dt;
              if (sim.reactionDelayRemaining <= 0) {
                const dst = sim.pendingStation;
                sim.pendingStation = null;
                sim.reactionDelayRemaining = 0;
                const moved = Math.hypot(sim.nav.x - dst.x, sim.nav.z - dst.z) > 0.15;
                const wasSeated = sim.nav.isSeated;
                sim.nav.targetStation = dst;
                sim.nav.stuckCount = 0;
                sim.nav.progressTimer = 0;
                sim.nav.lastCheckX = sim.nav.x;
                sim.nav.lastCheckZ = sim.nav.z;
                sim.nav.sidestepTimer = 0;
                sim.nav.yieldBackoffTimer = 0;
                sim.nav.backoffRetryCount = 0;
                sim.nav.waypoints = moved
                  ? computeCorridorPath({ x: sim.nav.x, z: sim.nav.z }, dst)
                  : [];
                if (moved && wasSeated) {
                  sim.standupDelayRemaining = Math.max(
                    sim.standupDelayRemaining,
                    STANDUP_DELAY_SEC,
                  );
                }
              }
            }

            if (sim.standupDelayRemaining > 0) {
              sim.standupDelayRemaining = Math.max(0, sim.standupDelayRemaining - fps.dt);
              sim.nav.isStandingUp = true;
            } else {
              sim.nav.isStandingUp = false;
            }
          }

          stepCharacterNavigation(navAgents, fps.dt, speed);

          for (const sim of sims) {
            const ag = sim.nav;
            const distToTarget = Math.hypot(
              ag.targetStation.x - ag.x,
              ag.targetStation.z - ag.z,
            );
            const prevWp = prevWpCounts.get(ag.id) ?? 0;
            if (prevWp > 0 && ag.waypoints.length === 0 && distToTarget > 0.35) {
              earlySettleAborts += 1;
            }
            prevWpCounts.set(ag.id, ag.waypoints.length);

            const rendersSeated = shouldRenderSeatedPose(
              isStationSeated(ag.targetStation),
              ag,
            );
            if ((ag.isSeated || rendersSeated) && distToTarget > 0.35) {
              midAirSeatedFrames += 1;
            }

            // Furniture penetration check (solid furniture + unrelated chairs)
            for (const box of nonChairBoxes) {
              if (
                ag.x > box.minX &&
                ag.x < box.maxX &&
                ag.z > box.minZ &&
                ag.z < box.maxZ
              ) {
                furniturePenetrations += 1;
              }
            }
            for (const box of chairBoxes) {
              if (sim.startChairIds.has(box.id) || sim.targetChairIds.has(box.id)) continue;
              if (
                ag.x > box.minX &&
                ag.x < box.maxX &&
                ag.z > box.minZ &&
                ag.z < box.maxZ
              ) {
                furniturePenetrations += 1;
              }
            }
          }

          for (let i = 0; i < navAgents.length; i++) {
            for (let j = i + 1; j < navAgents.length; j++) {
              const d = Math.hypot(
                navAgents[i].x - navAgents[j].x,
                navAgents[i].z - navAgents[j].z,
              );
              if (d < 0.45) {
                overlapViolations += 1;
              }
            }
          }

          if (
            sims.every(
              (s) =>
                s.pendingStation === null &&
                s.standupDelayRemaining === 0 &&
                s.nav.waypoints.length === 0 &&
                Math.hypot(
                  s.nav.x - s.nav.targetStation.x,
                  s.nav.z - s.nav.targetStation.z,
                ) <= 0.16,
            )
          ) {
            break;
          }
        }

        for (const sim of sims) {
          const ag = sim.nav;
          expect(
            ag.waypoints.length,
            `[${fps.label}] Phase "${nextPhase.label}": character "${ag.id}" deadlocked at (${ag.x.toFixed(2)}, ${ag.z.toFixed(2)}) targeting (${ag.targetStation.x.toFixed(2)}, ${ag.targetStation.z.toFixed(2)})`,
          ).toBe(0);
          const err = Math.hypot(ag.x - ag.targetStation.x, ag.z - ag.targetStation.z);
          expect(
            err,
            `[${fps.label}] Phase "${nextPhase.label}": character "${ag.id}" missed target by ${err.toFixed(2)}m`,
          ).toBeLessThanOrEqual(0.25);
        }

        // Check final pairwise safe separation across all 11 arrived characters
        for (let i = 0; i < navAgents.length; i++) {
          for (let j = i + 1; j < navAgents.length; j++) {
            const d = Math.hypot(
              navAgents[i].x - navAgents[j].x,
              navAgents[i].z - navAgents[j].z,
            );
            expect(
              d,
              `[${fps.label}] Phase "${nextPhase.label}": "${navAgents[i].id}" and "${navAgents[j].id}" ended too close (${d.toFixed(2)}m)`,
            ).toBeGreaterThanOrEqual(1.1);
          }
        }
      }

      expect(midAirSeatedFrames, `[${fps.label}] Expected 0 mid-air seated frames`).toBe(0);
      expect(earlySettleAborts, `[${fps.label}] Expected 0 early-settle aborts`).toBe(0);
      expect(furniturePenetrations, `[${fps.label}] Expected 0 furniture penetrations`).toBe(0);
      expect(overlapViolations, `[${fps.label}] Expected 0 pairwise overlaps < 0.45m`).toBe(0);
    }
  }, 20_000);

  it('settles blocked return-to-home, caps Level-2 stuck reroutes, and preserves heading at near-zero velocity', () => {
    // 1. Blocked return-to-home must not walk in place forever when an obstacle sits between agent and targetStation
    const blockedHomeStation = {
      x: 1.0,
      z: -2.8, // Inside the meeting room table AABB so return step toward it is blocked
      facingY: 1.25,
      pose: 'present_discuss' as const,
    };
    const blockedAgent = createNavAgentState('blocked-home', {
      ...blockedHomeStation,
      x: 1.0,
      z: -1.1,
    });
    blockedAgent.targetStation = blockedHomeStation;
    blockedAgent.waypoints = [];
    blockedAgent.currentSpeed = 1.0;

    // Position right next to the meeting table edge (maxZ = -2.3, margin = 0.14 -> -2.16) so cand lands inside the AABB
    blockedAgent.x = 1.0;
    blockedAgent.z = -2.15;
    const blockedRes = stepCharacterNavigation([blockedAgent], 1 / 30, 1.8);
    const blockedStep = blockedRes.get('blocked-home')!;
    expect(blockedStep.pose).toBe('present_discuss');
    expect(blockedStep.desiredHeading).toBeCloseTo(1.25, 3);
    expect(blockedAgent.currentSpeed).toBeLessThan(1.0);

    // 2. Level-2 stuck recovery relocates routing to the nearest unobstructed corridor node
    //    instead of unconditionally clearing waypoints while far from targetStation
    const stuckStation = {
      x: 1.0,
      z: -2.8,
      facingY: -0.75,
      pose: 'present_discuss' as const,
    };
    const stuckAgent = createNavAgentState('stuck-cap', {
      ...stuckStation,
      x: 1.0,
      z: -1.78,
    });
    stuckAgent.targetStation = stuckStation;
    stuckAgent.waypoints = [{ x: 1.0, z: -2.8 }];
    stuckAgent.stuckCount = NAV_CONSTANTS.maxStuckReroutes;
    stuckAgent.progressTimer = NAV_CONSTANTS.stuckCheckWindowSec;
    stuckAgent.lastCheckX = stuckAgent.x;
    stuckAgent.lastCheckZ = stuckAgent.z;

    const stuckRes = stepCharacterNavigation([stuckAgent], 1 / 30, 1.8);
    expect(stuckAgent.waypoints.length).toBeGreaterThan(0);
    expect(stuckAgent.stuckCount).toBe(0);
    expect(stuckAgent.isSeated).toBe(false);
    expect(stuckAgent.yieldBackoffTimer).toBeGreaterThan(0);
    expect(stuckAgent.yieldBackoffTimer).toBeLessThanOrEqual(NAV_CONSTANTS.yieldBackoffMaxSec);
    expect(stuckAgent.backoffRetryCount).toBe(1);
    expect(stuckRes.get('stuck-cap')?.pose).toBe('walk');

    // Subsequent step during bounded yield/backoff pauses cleanly without clearing waypoints or sitting
    const yieldRes = stepCharacterNavigation([stuckAgent], 1 / 30, 1.8);
    expect(stuckAgent.waypoints.length).toBeGreaterThan(0);
    expect(stuckAgent.isSeated).toBe(false);
    expect(yieldRes.get('stuck-cap')?.pose).toBe('idle');

    // 3. Near-zero velocity preserves current facingY instead of snapping to atan2(0, 0) === 0
    const headingAgent = createNavAgentState('heading-stable', {
      x: 0.0,
      z: 0.35,
      facingY: 2.35,
      pose: 'idle',
    });
    headingAgent.facingY = 2.35;
    headingAgent.waypoints = [{ x: 2.0, z: 0.35 }];
    // Place a blocker directly ahead so avoidance cancels forward velocity
    const blocker = createNavAgentState('blocker', {
      x: 0.5,
      z: 0.35,
      facingY: 0,
      pose: 'sit_type',
    });
    const headingRes = stepCharacterNavigation([headingAgent, blocker], 1 / 30, 0);
    const headingStep = headingRes.get('heading-stable')!;
    expect(headingStep.pose).toBe('walk');
    expect(headingStep.desiredHeading).toBeCloseTo(2.35, 3);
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
      let totalTriangles = 0;
      const countTriangles = (group: THREE.Object3D): number => {
        let tris = 0;
        group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const g = obj.geometry;
            tris += g.index ? g.index.count / 3 : (g.getAttribute('position')?.count ?? 0) / 3;
          }
        });
        return tris;
      };
      rig.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          meshCount += 1;
        }
      });
      totalTriangles = countTriangles(rig.root);

      // Merged bone-group rigs preserve full sculpted geometry detail while keeping mesh count batched
      expect(meshCount, `Role "${role}" should batch static sub-meshes per bone group`).toBeGreaterThanOrEqual(11);
      expect(meshCount, `Role "${role}" should stay within merged mesh budget`).toBeLessThanOrEqual(22);
      expect(totalTriangles, `Role "${role}" should preserve rich sculpted geometry`).toBeGreaterThanOrEqual(1200);
      expect(countTriangles(rig.head), `Role "${role}" head should preserve facial + hair geometry`).toBeGreaterThanOrEqual(300);
      expect(countTriangles(rig.spine), `Role "${role}" spine should preserve tailored torso + limb geometry`).toBeGreaterThanOrEqual(400);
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

    // Character floor rings & contact shadow must sit cleanly above floor rugs (<= 0.014)
    // in strict vertical order: rug <= 0.014 < contact-shadow < selectionRing < syncPulseRing
    const maxRugY = 0.014;
    const claraRig = buildArticulatedHuman('flicker-check-clara', 'permanent', 'clara');
    const procRig = new ProceduralRigAdapter('flicker-check-proc-clara', 'permanent', 'clara');
    const mockModel = new THREE.Group();
    const bodyMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 1.68, 0.3),
      new THREE.MeshStandardMaterial(),
    );
    bodyMesh.position.y = 0.84;
    mockModel.add(bodyMesh);
    const flagshipRig = new GlbSkinnedRigAdapter(
      'flicker-check-flagship-clara',
      'permanent',
      FLAGSHIP_CHARACTER_CONFIGS.clara!,
      mockModel,
    );

    // Per-character contact shadows are consolidated into a single InstancedMesh at CONTACT_SHADOW_Y
    expect(procRig.root.getObjectByName('contact-shadow')).toBeUndefined();
    expect(flagshipRig.root.getObjectByName('contact-shadow')).toBeUndefined();
    const instancedShadows = createInstancedCharacterContactShadows(11);
    const flagshipSelectionRing = flagshipRig.root.getObjectByName('selection-ring') as THREE.Mesh;
    const flagshipSyncPulseRing = flagshipRig.root.getObjectByName('sync-pulse-ring') as THREE.Mesh;

    expect(CONTACT_SHADOW_Y).toBeGreaterThanOrEqual(0.018);
    expect(CONTACT_SHADOW_Y).toBeGreaterThan(maxRugY);

    expect(instancedShadows.mesh).toBeInstanceOf(THREE.InstancedMesh);
    expect(instancedShadows.mesh.position.y).toBeGreaterThanOrEqual(0.018);
    expect(instancedShadows.mesh.position.y).toBeGreaterThan(maxRugY);
    expect(instancedShadows.mesh.renderOrder).toBe(1);
    expect(instancedShadows.material.depthWrite).toBe(false);
    expect(instancedShadows.material.polygonOffset).toBe(true);

    expect(claraRig.selectionRing.position.y).toBeGreaterThanOrEqual(0.02);
    expect(claraRig.selectionRing.position.y).toBeGreaterThan(instancedShadows.mesh.position.y);
    expect((claraRig.selectionRing.material as THREE.Material).depthWrite).toBe(false);
    expect(claraRig.syncPulseRing?.position.y).toBeGreaterThanOrEqual(0.024);
    expect(claraRig.syncPulseRing!.position.y).toBeGreaterThan(claraRig.selectionRing.position.y);
    expect((claraRig.syncPulseRing?.material as THREE.Material).depthWrite).toBe(false);

    expect(flagshipSelectionRing).toBeInstanceOf(THREE.Mesh);
    expect(flagshipSelectionRing.position.y).toBeGreaterThanOrEqual(0.02);
    expect(flagshipSelectionRing.position.y).toBeGreaterThan(instancedShadows.mesh.position.y);
    expect(flagshipSelectionRing.renderOrder).toBe(2);
    const flagshipSelMat = flagshipSelectionRing.material as THREE.MeshBasicMaterial;
    expect(flagshipSelMat.depthWrite).toBe(false);
    expect(flagshipSelMat.polygonOffset).toBe(true);

    expect(flagshipSyncPulseRing).toBeInstanceOf(THREE.Mesh);
    expect(flagshipSyncPulseRing.position.y).toBeGreaterThanOrEqual(0.024);
    expect(flagshipSyncPulseRing.position.y).toBeGreaterThan(flagshipSelectionRing.position.y);
    expect(flagshipSyncPulseRing.renderOrder).toBe(3);
    const flagshipPulseMat = flagshipSyncPulseRing.material as THREE.MeshBasicMaterial;
    expect(flagshipPulseMat.depthWrite).toBe(false);
    expect(flagshipPulseMat.polygonOffset).toBe(true);

    instancedShadows.dispose();
    flagshipRig.dispose();
    procRig.dispose();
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

    // 1. Clara L-shaped executive desk & chair + artist creative desk & chair + modern curved reception counter & chair exist in scene and FURNITURE_AABBS
    expect(built.root.getObjectByName('clara-secretary-desk')).toBeDefined();
    expect(built.root.getObjectByName('clara-nameplate')).toBeDefined();
    expect(built.root.getObjectByName('clara-desk-lamp')).toBeDefined();
    expect(built.root.getObjectByName('clara-dual-monitor-arm')).toBeDefined();
    expect(built.root.getObjectByName('clara-leather-mat')).toBeDefined();
    expect(built.root.getObjectByName('clara-coffee-mug')).toBeDefined();
    expect(built.root.getObjectByName('clara-desk-plant')).toBeDefined();
    expect(built.root.getObjectByName('artist-creative-desk')).toBeDefined();
    expect(built.root.getObjectByName('reception-counter')).toBeDefined();
    expect(built.root.getObjectByName('reception-rfid-reader')).toBeDefined();
    expect(built.root.getObjectByName('reception-visitor-display')).toBeDefined();
    expect(built.root.getObjectByName('reception-desk-organizer')).toBeDefined();
    for (const id of [
      'clara-desk',
      'clara-desk-wing',
      'clara-chair',
      'artist-desk',
      'artist-chair',
      'reception-chair',
      'security-desk',
    ]) {
      expect(FURNITURE_AABBS.some((b) => b.id === id), `Missing FURNITURE_AABB "${id}"`).toBe(true);
    }

    // 2. Clara central hub L-desk (+ wing), artist creative desk & curved reception counter maintain >= 0.45m clearance from surrounding corridor nodes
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
      [
        'clara-desk',
        'clara-desk-wing',
        'clara-chair',
        'artist-desk',
        'artist-chair',
        'security-desk',
        'reception-chair',
      ].includes(b.id),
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
    expect(PERMANENT_STATIONS_3D['5lVbOYZ1IK4'].dev_dispatch).toMatchObject({
      x: 5.85,
      z: 4.58,
      facingY: Math.PI,
      pose: 'sit_type',
    });
    // Front-row alignment check: artist-desk & artist-chair align on Z with a11y & reception
    const artistDeskBox = FURNITURE_AABBS.find((b) => b.id === 'artist-desk')!;
    const a11yDeskBox = FURNITURE_AABBS.find((b) => b.id === 'a11y-desk')!;
    const artistChairBox = FURNITURE_AABBS.find((b) => b.id === 'artist-chair')!;
    const a11yChairBox = FURNITURE_AABBS.find((b) => b.id === 'a11y-chair')!;
    expect(artistDeskBox.minZ).toBe(a11yDeskBox.minZ);
    expect(artistDeskBox.maxZ).toBe(a11yDeskBox.maxZ);
    expect(artistChairBox.minZ).toBe(a11yChairBox.minZ);
    expect(artistChairBox.maxZ).toBe(a11yChairBox.maxZ);

    // 5. Female receptionist & female artist seated procedural rigs align hands above keyboard/pen-tablet surface (~0.79-0.86m, ~0.45-0.58m forward)
    for (const [charId, roleKey] of [
      ['Z5RnqIOqgY4', 'sec'],
      ['5lVbOYZ1IK4', 'artist'],
    ] as const) {
      const seatedRig = buildArticulatedHuman(charId, 'permanent', roleKey);
      expect(seatedRig.standingPelvisY).toBeLessThan(0.92);
      const tPhase1 = (22.0 - seatedRig.microSeed * 19.3) % 20;
      for (let step = 0; step < 40; step++) {
        updateArticulatedHumanPose(seatedRig, 'sit_type', 0, tPhase1, 0.05, false, false, {
          isSeated: true,
        });
      }
      expect(seatedRig.sitWeight).toBeGreaterThan(0.8);
      seatedRig.root.updateMatrixWorld(true);
      const leftHandWorld = new THREE.Vector3(0, -0.25 * 0.96 - 0.018 * 0.96, 0).applyMatrix4(
        seatedRig.leftElbow.matrixWorld,
      );
      expect(leftHandWorld.y).toBeGreaterThanOrEqual(0.785);
      expect(leftHandWorld.y).toBeLessThanOrEqual(0.86);
      expect(leftHandWorld.z).toBeGreaterThanOrEqual(0.45);
      expect(leftHandWorld.z).toBeLessThanOrEqual(0.58);
      seatedRig.dispose();
    }

    built.dispose();
    textures.dispose();
  });

  it('guarantees every CORRIDOR_EDGES segment has zero intersection with any wall, glass partition, perimeter wall, or FURNITURE_AABBS', () => {
    const nodeMap = new Map(CORRIDOR_NODES.map((n) => [n.id, n]));
    expect(CORRIDOR_EDGES.length).toBeGreaterThanOrEqual(25);
    expect(NAVIGATION_OBSTACLES.length).toBeGreaterThan(FURNITURE_AABBS.length);

    for (const [fromId, toId] of CORRIDOR_EDGES) {
      const a = nodeMap.get(fromId);
      const b = nodeMap.get(toId);
      expect(a, `Missing corridor node "${fromId}"`).toBeDefined();
      expect(b, `Missing corridor node "${toId}"`).toBeDefined();
      expect(
        segmentIntersectsObstacles(a!, b!, 0.16),
        `Corridor edge "${fromId}" (${a!.x}, ${a!.z}) -> "${toId}" (${b!.x}, ${b!.z}) intersects a wall or furniture AABB`,
      ).toBe(false);
    }
  });

  it('guarantees zero wall/partition/furniture segment intersections across ALL cross-stage, patrol, meeting-room, and break paths for Clara and all 8 permanent characters', () => {
    const stages: WorkflowStageId[] = [
      'intake_translate',
      'pm_analysis',
      'dev_dispatch',
      'pr_review',
      'qa_ci',
      'gate_audit',
      'deploy_release',
    ];

    const assertPathCollisionFree = (
      label: string,
      from: { x: number; z: number },
      to: { x: number; z: number },
    ) => {
      const waypoints = computeCorridorPath(from, to);
      expect(waypoints.length, `${label}: empty path`).toBeGreaterThanOrEqual(1);
      const fullPts = [{ x: from.x, z: from.z }, ...waypoints];
      for (let i = 0; i < fullPts.length - 1; i++) {
        const p0 = fullPts[i];
        const p1 = fullPts[i + 1];
        // Ignore chair AABBs ONLY on the very first or very last segment (standing up / sitting down);
        // walls, glass partitions, perimeter walls, and all desks/counters are NEVER ignored.
        const ignoreChairs =
          i === 0 || i === fullPts.length - 2 ? CHAIR_AABB_IDS : undefined;
        expect(
          segmentIntersectsObstacles(p0, p1, 0.12, ignoreChairs),
          `${label}: segment #${i} (${p0.x.toFixed(2)}, ${p0.z.toFixed(2)}) -> (${p1.x.toFixed(2)}, ${p1.z.toFixed(2)}) clips a wall/partition/furniture AABB`,
        ).toBe(false);
      }
    };

    // 1. Line-of-sight entry node check across meeting room glass partition
    const insideMeetingNode = findNearestCorridorNode({ x: 1.5, z: -1.35 });
    expect(insideMeetingNode.z).toBeLessThan(-0.6); // Must stay inside meeting room, never jump glass wall
    const outsideMeetingNode = findNearestCorridorNode({ x: 1.85, z: 1.18 });
    expect(outsideMeetingNode.z).toBeGreaterThan(-0.5); // Must stay outside meeting room

    // 2. Every cross-stage transition for all 8 permanent characters (including Clara & 美工妹子)
    expect(Object.keys(PERMANENT_STATIONS_3D).length).toBe(8);
    for (const [loopId, stageMap] of Object.entries(PERMANENT_STATIONS_3D)) {
      for (const sA of stages) {
        for (const sB of stages) {
          if (sA === sB) continue;
          assertPathCollisionFree(
            `Permanent ${loopId} stage ${sA} -> ${sB}`,
            stageMap[sA],
            stageMap[sB],
          );
        }
      }
    }

    // 3. Every Clara patrol leg (between all patrol targets + from/to Clara's desk and meeting room)
    const patrolEntries = Object.entries(CLARA_PATROL_3D);
    expect(patrolEntries.length).toBe(7);
    for (let i = 0; i < patrolEntries.length; i++) {
      const [idA, ptA] = patrolEntries[i];
      const [idB, ptB] = patrolEntries[(i + 1) % patrolEntries.length];
      assertPathCollisionFree(`Clara patrol ${idA} -> ${idB}`, ptA, ptB);
      assertPathCollisionFree(
        `Clara desk -> patrol ${idA}`,
        PERMANENT_STATIONS_3D.nOMWV1Hacco.dev_dispatch,
        ptA,
      );
      assertPathCollisionFree(
        `Clara patrol ${idA} -> meeting`,
        ptA,
        PERMANENT_STATIONS_3D.nOMWV1Hacco.pm_analysis,
      );
    }

    // 4. Every work <-> social/break transition for all 8 permanent characters
    for (const [loopId, stageMap] of Object.entries(PERMANENT_STATIONS_3D)) {
      const breakState = computeBreakCharacterState(loopId, 0);
      expect(breakState).not.toBeNull();
      for (const s of stages) {
        assertPathCollisionFree(
          `${loopId} stage ${s} -> break`,
          stageMap[s],
          breakState!.station,
        );
        assertPathCollisionFree(
          `${loopId} break -> stage ${s}`,
          breakState!.station,
          stageMap[s],
        );
      }
    }
  });

  it('guarantees zero overlap and zero clipping for clustered expanded working/selected/hovered tags on desktop (1280x800) and mobile (390x844)', () => {
    const makeClusteredExpanded = (width: number, height: number): ProjectedOverlayItem[] => [
      {
        id: 'selected-0',
        kind: 'permanent',
        displayName: 'Clara',
        accent: 'violet',
        bubble: '正在巡检',
        isExpanded: true,
        showBubble: true,
        isSelected: true,
        isHovered: false,
        isSpeaking: false,
        isWorkingRole: true,
        isClara: true,
        taskCount: 3,
        screenX: Math.round(width * 0.5),
        screenY: Math.round(height * 0.48),
        visible: true,
      },
      {
        id: 'hovered-1',
        kind: 'permanent',
        displayName: '产品经理',
        accent: 'cyan',
        isExpanded: true,
        showBubble: false,
        isSelected: false,
        isHovered: true,
        isSpeaking: false,
        isWorkingRole: false,
        screenX: Math.round(width * 0.5 + 8),
        screenY: Math.round(height * 0.48 + 4),
        visible: true,
      },
      {
        id: 'working-2',
        kind: 'permanent',
        displayName: '开发主力',
        accent: 'emerald',
        isExpanded: true,
        showBubble: false,
        isSelected: false,
        isHovered: false,
        isSpeaking: false,
        isWorkingRole: true,
        screenX: Math.round(width * 0.5 - 8),
        screenY: Math.round(height * 0.48 - 4),
        visible: true,
      },
      {
        id: 'idle-3',
        kind: 'permanent',
        displayName: '美工妹子',
        accent: 'amber',
        isExpanded: false,
        showBubble: false,
        isSelected: false,
        isHovered: false,
        isSpeaking: false,
        isWorkingRole: false,
        screenX: Math.round(width * 0.35),
        screenY: Math.round(height * 0.4),
        visible: true,
      },
    ];

    for (const [w, h] of [
      [1280, 800],
      [390, 844],
    ] as const) {
      const isCompact = w < 560;
      const laidOut = layoutProjectedOverlays(makeClusteredExpanded(w, h), w, h, false);
      expect(laidOut.find((it) => it.id === 'idle-3')).toBeUndefined();
      expect(laidOut.length).toBeGreaterThanOrEqual(2);

      const boxOf = (it: ProjectedOverlayItem) => {
        const nameCharW = isCompact ? 9.5 : 11;
        const pillW = Math.min(
          isCompact ? 124 : 156,
          36 + it.displayName.length * nameCharW + (typeof it.taskCount === 'number' ? 22 : 0),
        );
        const bubbleW =
          it.showBubble && it.bubble
            ? Math.min(isCompact ? 164 : 212, 26 + it.bubble.length * (isCompact ? 9.5 : 10.5))
            : 0;
        const boxW = Math.max(pillW, bubbleW) + 8;
        const boxH = it.showBubble ? (isCompact ? 52 : 60) : (isCompact ? 26 : 30);
        return {
          left: it.screenX - boxW * 0.5,
          right: it.screenX + boxW * 0.5,
          top: it.screenY - boxH,
          bottom: it.screenY,
        };
      };

      for (let i = 0; i < laidOut.length; i++) {
        const a = laidOut[i];
        const aBox = boxOf(a);
        expect(aBox.left).toBeGreaterThanOrEqual(0);
        expect(aBox.right).toBeLessThanOrEqual(w);
        expect(aBox.top).toBeGreaterThanOrEqual(0);
        expect(aBox.bottom).toBeLessThanOrEqual(h);

        for (let j = i + 1; j < laidOut.length; j++) {
          const b = laidOut[j];
          const bBox = boxOf(b);
          const overlaps =
            aBox.left < bBox.right &&
            aBox.right > bBox.left &&
            aBox.top < bBox.bottom &&
            aBox.bottom > bBox.top;
          expect(
            overlaps,
            `Viewport ${w}x${h}: expanded tags "${a.id}" and "${b.id}" overlap`,
          ).toBe(false);
        }
      }
    }
  });

  it('grounds lounge, meeting, a11y, artist, and reception zones with non-overlapping polygonOffset floor inlays >= 0.004m', () => {
    const textures = createOfficeScreenTextures();
    const built = buildOfficeScene(textures);
    const expectedNames = [
      'lounge-area-rug',
      'meeting-room-rug',
      'a11y-zone-inlay',
      'artist-zone-inlay',
      'reception-zone-inlay',
    ];
    const boxes: Array<{ name: string; minX: number; maxX: number; minZ: number; maxZ: number }> = [
      // Existing desk island rug & entrance welcome mat
      { name: 'island-rug', minX: -6.3, maxX: -1.1, minZ: 0.95, maxZ: 5.35 },
      { name: 'entrance-mat', minX: 9.825, maxX: 10.775, minZ: 1.775, maxZ: 3.225 },
    ];

    built.root.updateMatrixWorld(true);
    for (const name of expectedNames) {
      const obj = built.root.getObjectByName(name);
      expect(obj, `Expected floor inlay "${name}" to exist`).toBeInstanceOf(THREE.Mesh);
      const mesh = obj as THREE.Mesh;
      expect(mesh.castShadow).toBe(false);
      expect(mesh.receiveShadow).toBe(true);
      expect(mesh.position.y).toBeGreaterThanOrEqual(0.004);
      const mat = mesh.material as THREE.MeshStandardMaterial;
      expect(mat.polygonOffset).toBe(true);

      const b = new THREE.Box3().setFromObject(mesh);
      expect(b.max.y).toBeGreaterThanOrEqual(0.004);
      boxes.push({ name, minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z });
    }

    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        expect(
          aabbsOverlap(boxes[i], boxes[j]),
          `Floor inlay overlap between "${boxes[i].name}" and "${boxes[j].name}"`,
        ).toBe(false);
      }
    }

    built.dispose();
    textures.dispose();
  });

  it('keeps standing sip_coffee upright in open aisles and requires every seated break waypoint to overlap a chair AABB', () => {
    const chairBoxes = FURNITURE_AABBS.filter((b) => CHAIR_AABB_IDS.has(b.id));
    const overlapsAnyChair = (pt: { x: number; z: number }) =>
      chairBoxes.some(
        (b) => pt.x >= b.minX && pt.x <= b.maxX && pt.z >= b.minZ && pt.z <= b.maxZ,
      );

    // BREAK_DESK_CHILL_STATION sits inside a11y-chair and is explicitly seated
    expect(isStationSeated(BREAK_DESK_CHILL_STATION)).toBe(true);
    expect(overlapsAnyChair(BREAK_DESK_CHILL_STATION)).toBe(true);

    // Open-aisle sip_coffee spots must NOT be seated
    expect(isStationSeated(BREAK_ARTIST_CHILL_STATION)).toBe(false);
    expect(overlapsAnyChair(BREAK_ARTIST_CHILL_STATION)).toBe(false);
    const aisleSipWp = BREAK_SECONDARY_STROLL_WAYPOINTS[2];
    expect(aisleSipWp.pose).toBe('sip_coffee');
    expect(isStationSeated(aisleSipWp)).toBe(false);
    expect(overlapsAnyChair(aisleSipWp)).toBe(false);

    // Every seated break waypoint/slot/anchor must sit inside a CHAIR_AABB_IDS box
    const allBreakStations = [
      ...getAllBreakZoneSlots().map((s) => ({ label: s.label, station: s.station })),
      ...BREAK_STROLL_WAYPOINTS.map((st, idx) => ({ label: `stroll[${idx}]`, station: st })),
      ...BREAK_SECONDARY_STROLL_WAYPOINTS.map((st, idx) => ({
        label: `secondary-stroll[${idx}]`,
        station: st,
      })),
      { label: 'desk-chill', station: BREAK_DESK_CHILL_STATION },
      { label: 'artist-chill', station: BREAK_ARTIST_CHILL_STATION },
      ...getAllBreakModeAnchors(0).map((a) => ({ label: `anchor:${a.id}`, station: a.station })),
      ...getAllBreakModeAnchors(42).map((a) => ({ label: `anchor42:${a.id}`, station: a.station })),
    ];
    for (const item of allBreakStations) {
      if (isStationSeated(item.station)) {
        expect(
          overlapsAnyChair(item.station),
          `Seated break station "${item.label}" (${item.station.x}, ${item.station.z}) does not overlap any CHAIR_AABB_IDS box`,
        ).toBe(true);
      }
    }

    // Procedural rig with standing sip_coffee stays upright across full 20s cycle (including cyclePos >= 10)
    const standingRig = buildArticulatedHuman('test-standing-sip', 'permanent', 'artist');
    for (let t = 0; t <= 20; t += 0.5) {
      updateArticulatedHumanPose(standingRig, 'sip_coffee', 0, t, 0.05, false, false, {
        hasCoffeeCup: true,
        isSeated: false,
      });
      expect(standingRig.sitWeight).toBe(0);
      expect(standingRig.pelvis.position.y).toBeCloseTo(standingRig.standingPelvisY, 1);
      expect(standingRig.leftHip.rotation.x).toBeCloseTo(0, 5);
      expect(standingRig.rightHip.rotation.x).toBeCloseTo(0, 5);
      expect(standingRig.leftKnee.rotation.x).toBeCloseTo(0, 5);
      expect(standingRig.rightKnee.rotation.x).toBeCloseTo(0, 5);
      expect(standingRig.coffeeMug.visible).toBe(false);
      expect(standingRig.coffeeMug.children).toHaveLength(0);
    }
    standingRig.dispose();

    // Procedural rig with seated sip_coffee converges cleanly to seated posture
    const seatedRig = buildArticulatedHuman('test-seated-sip', 'permanent', 'a11y');
    for (let i = 0; i < 20; i++) {
      updateArticulatedHumanPose(seatedRig, 'sip_coffee', 0, i * 0.1, 0.05, false, false, {
        hasCoffeeCup: true,
        isSeated: true,
      });
    }
    expect(seatedRig.sitWeight).toBeGreaterThan(0.9);
    expect(seatedRig.pelvis.position.y).toBeLessThan(0.6);
    expect(seatedRig.leftKnee.rotation.x).toBeGreaterThan(1.0);
    seatedRig.dispose();
  });

  it('prevents Artist pen tablet keyboard overlap and grounds lounge divider plants on top of planterBox (>= 0.42m)', () => {
    const textures = createOfficeScreenTextures();
    const built = buildOfficeScene(textures);
    built.root.updateMatrixWorld(true);

    // 1. Artist pen tablet must not overlap any proceduralKeyboards spot (which spawns mech-keyboard.glb)
    const penTablet = built.root.getObjectByName('artist-pen-tablet-body');
    expect(penTablet).toBeInstanceOf(THREE.Mesh);
    const tabletBox = new THREE.Box3().setFromObject(penTablet!);
    const tabletXZ = {
      minX: tabletBox.min.x,
      maxX: tabletBox.max.x,
      minZ: tabletBox.min.z,
      maxZ: tabletBox.max.z,
    };
    for (const kb of built.proceduralKeyboards) {
      const kbXZ = {
        minX: kb.x - 0.2,
        maxX: kb.x + 0.2,
        minZ: kb.z - 0.08,
        maxZ: kb.z + 0.08,
      };
      expect(
        aabbsOverlap(tabletXZ, kbXZ),
        `Keyboard spot at (${kb.x}, ${kb.z}) overlaps Artist pen tablet`,
      ).toBe(false);
    }

    // 2. Lounge divider planterBox spans Y in [0, 0.42] and both plants on it start at y >= 0.42
    const planterBox = built.root.getObjectByName('lounge-planter-box');
    expect(planterBox).toBeInstanceOf(THREE.Mesh);
    const planterBounds = new THREE.Box3().setFromObject(planterBox!);
    expect(planterBounds.max.y).toBeCloseTo(0.42, 3);

    const dividerPlants = built.proceduralPlants.filter(
      (spot) =>
        spot.x >= planterBounds.min.x &&
        spot.x <= planterBounds.max.x &&
        spot.z >= planterBounds.min.z &&
        spot.z <= planterBounds.max.z,
    );
    expect(dividerPlants.length).toBe(2);
    for (const spot of dividerPlants) {
      expect(spot.groundY).toBeGreaterThanOrEqual(0.42);
      expect(spot.group.position.y).toBeGreaterThanOrEqual(0.42);
      const plantBounds = new THREE.Box3().setFromObject(spot.group);
      expect(plantBounds.min.y).toBeGreaterThanOrEqual(0.42 - 1e-4);
    }

    // Floor-grounded plants remain at y = 0
    const floorPlants = built.proceduralPlants.filter((spot) => !dividerPlants.includes(spot));
    expect(floorPlants.length).toBeGreaterThanOrEqual(4);
    for (const spot of floorPlants) {
      expect(spot.groundY ?? 0).toBe(0);
      expect(spot.group.position.y).toBe(0);
    }

    built.dispose();
    textures.dispose();
  });

  it('aligns procedural seated pelvis height and sofa/chair cushion elevations across every seat type without floating', () => {
    // 1. Workstation desk chairs (4-seat island, Clara, Artist, Receptionist, A11y, Perf) -> 0.48m
    const deskChairs = [
      { x: -4.8, z: 4.38 },
      { x: -2.7, z: 4.38 },
      { x: -4.8, z: 1.92 },
      { x: -2.7, z: 1.92 },
      { x: 1.85, z: 1.18 },
      { x: 5.85, z: 3.43 },
      { x: 1.95, z: 4.58 },
      { x: 6.1, z: -0.62 },
      { x: 9.05, z: 4.58 },
    ];
    for (const seat of deskChairs) {
      expect(resolveSeatSurfaceY(seat, true)).toBe(OFFICE_CHAIR_SEAT_Y);
      expect(resolveSeatSurfaceY(seat, false)).toBe(OFFICE_CHAIR_SEAT_Y);
    }

    // 2. Lounge sofa seats sit squarely over the velvet sofa cushion (north seat X ∈ [-9.95, -9.40],
    //    south extended chaise seat X ∈ [-9.95, -9.28] so shins/feet clear the -9.10 chaise front edge)
    const loungeSlots = getAllBreakZoneSlots().filter((s) => s.label.startsWith('lounge_coffee:'));
    const sofaSlots = loungeSlots.filter((s) => s.station.x < -8.8);
    expect(sofaSlots).toHaveLength(2);
    for (const { station } of sofaSlots) {
      expect(station.x).toBeGreaterThanOrEqual(-9.95);
      expect(station.x).toBeLessThanOrEqual(station.z >= 1.3 ? -9.28 : -9.4);
      expect(resolveSeatSurfaceY(station, true)).toBe(LOUNGE_SOFA_SEAT_Y);
      expect(resolveSeatSurfaceY(station, false)).toBe(PROCEDURAL_SOFA_SEAT_Y);
    }

    // 3. Lounge accent chair and meeting room chairs resolve to upgraded SheenChair seat height (0.45m)
    expect(resolveSeatSurfaceY({ x: -6.75, z: 1.0 }, true)).toBe(LOUNGE_ACCENT_CHAIR_SEAT_Y);
    expect(resolveSeatSurfaceY({ x: -6.75, z: 1.0 }, false)).toBe(OFFICE_CHAIR_SEAT_Y);
    for (const cx of [0.7, 1.5, 2.3]) {
      expect(resolveSeatSurfaceY({ x: cx, z: -4.05 }, true)).toBe(MEETING_CHAIR_SEAT_Y);
      expect(resolveSeatSurfaceY({ x: cx, z: -1.95 }, true)).toBe(MEETING_CHAIR_SEAT_Y);
    }

    // 4. SheenChair GLB placement with targetHeight=0.86 yields an ergonomic ~0.45m cushion top (not 0.25m)
    const sheenLocalBox = new THREE.Box3(
      new THREE.Vector3(-0.4139, 0, -0.2759),
      new THREE.Vector3(0.4124, 0.6862, 0.2935),
    );
    const { fittedBox } = computeAnalyticGlbPlacement(
      sheenLocalBox,
      { minX: -6.75 - 0.36, maxX: -6.75 + 0.36, minZ: 1.0 - 0.36, maxZ: 1.0 + 0.36 },
      { groundY: 0, rotationY: -Math.PI / 2, maxHeight: 0.92, targetHeight: 0.86, padding: 0.01 },
    );
    expect(fittedBox.min.y).toBeCloseTo(0, 4);
    expect(fittedBox.max.y).toBeCloseTo(0.86, 3);
    const sheenSeatTopY = 0.3581 * (0.86 / 0.6862);
    expect(sheenSeatTopY).toBeGreaterThanOrEqual(0.44);
    expect(sheenSeatTopY).toBeLessThanOrEqual(0.46);

    // 5. Procedural rigs track seatSurfaceY accurately across every seated pose and seat height
    const rig = buildArticulatedHuman('seat-align-proc', 'permanent', 'qa-lead');
    for (const seatY of [OFFICE_CHAIR_SEAT_Y, PROCEDURAL_SOFA_SEAT_Y, LOUNGE_ACCENT_CHAIR_SEAT_Y]) {
      for (const pose of ['sit_type', 'sip_coffee', 'chat_talk', 'chat_listen', 'stretch', 'celebrate', 'idle'] as const) {
        for (let step = 0; step < 40; step++) {
          updateArticulatedHumanPose(rig, pose, 0, step * 0.05, 0.04, false, false, {
            isSeated: true,
            seatSurfaceY: seatY,
          });
        }
        // Pelvis center rests +0.055m above cushion top (±0.015m for breathing) and stays centered on cushion
        expect(rig.pelvis.position.y, `${pose} @ seatY=${seatY}`).toBeGreaterThan(seatY + 0.04);
        expect(rig.pelvis.position.y, `${pose} @ seatY=${seatY}`).toBeLessThan(seatY + 0.07);
        expect(rig.pelvis.position.z, `${pose} @ seatY=${seatY}`).toBeLessThanOrEqual(0.05);
      }
    }
    rig.dispose();
  });

  it('keeps the directional shadow frustum tightly fitted around all 8 office floor/wall bounds', () => {
    expect(OFFICE_RENDER_STABILITY.shadowNear).toBeGreaterThanOrEqual(9);
    expect(OFFICE_RENDER_STABILITY.shadowFar).toBeLessThanOrEqual(34);
    expect(OFFICE_RENDER_STABILITY.shadowFar - OFFICE_RENDER_STABILITY.shadowNear).toBeLessThanOrEqual(25);
    expect(OFFICE_RENDER_STABILITY.shadowExtentX).toBeLessThanOrEqual(12.5);
    expect(OFFICE_RENDER_STABILITY.shadowExtentY).toBeLessThanOrEqual(9.5);

    const lightCam = new THREE.OrthographicCamera(
      -OFFICE_RENDER_STABILITY.shadowExtentX,
      OFFICE_RENDER_STABILITY.shadowExtentX,
      OFFICE_RENDER_STABILITY.shadowExtentY,
      -OFFICE_RENDER_STABILITY.shadowExtentY,
      OFFICE_RENDER_STABILITY.shadowNear,
      OFFICE_RENDER_STABILITY.shadowFar,
    );
    lightCam.position.set(11.5, 16.5, 9.5);
    lightCam.lookAt(0, 0, 0);
    lightCam.updateMatrixWorld(true);
    lightCam.updateProjectionMatrix();

    // Every floor corner (y = 0) and wall top corner (y = 3.8) must stay inside [near, far]
    for (const x of [-11, 11]) {
      for (const z of [-6.5, 6.5]) {
        for (const y of [0, 3.8]) {
          const p = new THREE.Vector3(x, y, z).project(lightCam);
          expect(p.z, `Corner (${x},${y},${z}) clipped by shadow near/far`).toBeGreaterThanOrEqual(-1);
          expect(p.z, `Corner (${x},${y},${z}) clipped by shadow near/far`).toBeLessThanOrEqual(1);
          if (y === 0) {
            expect(Math.abs(p.x), `Floor corner (${x},0,${z}) outside shadow X extent`).toBeLessThanOrEqual(1);
            expect(Math.abs(p.y), `Floor corner (${x},0,${z}) outside shadow Y extent`).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });

  it('grounds pantry candy tin on top snack shelf without snack overlap and connects lounge reading lamp clear of sofa', () => {
    const textures = createOfficeScreenTextures();
    const built = buildOfficeScene(textures);
    built.root.updateMatrixWorld(true);

    // 1. Pantry candy tin rests flush at y = 1.32 inside top board bounds and never overlaps snack instances
    const pantryDecor = built.root.getObjectByName('newyear-pantry-decor');
    expect(pantryDecor).toBeDefined();
    const tinBox = new THREE.Box3().setFromObject(pantryDecor!);
    expect(tinBox.min.y).toBeCloseTo(1.32, 3);
    expect(tinBox.min.x).toBeGreaterThanOrEqual(-2.55 - 0.46);
    expect(tinBox.max.x).toBeLessThanOrEqual(-2.55 + 0.46);
    expect(tinBox.min.z).toBeGreaterThanOrEqual(-5.9 - 0.28);
    expect(tinBox.max.z).toBeLessThanOrEqual(-5.9 + 0.28);

    const snackShelf = built.root.getObjectByName('office-snack-shelf');
    expect(snackShelf).toBeDefined();
    const instMat = new THREE.Matrix4();
    const worldMat = new THREE.Matrix4();
    for (const instName of ['snack-shelf-boxes-instanced', 'snack-shelf-jars-instanced']) {
      const inst = built.root.getObjectByName(instName) as THREE.InstancedMesh | undefined;
      expect(inst).toBeInstanceOf(THREE.InstancedMesh);
      inst!.geometry.computeBoundingBox();
      const localGeoBox = inst!.geometry.boundingBox!;
      for (let i = 0; i < inst!.count; i++) {
        inst!.getMatrixAt(i, instMat);
        worldMat.multiplyMatrices(inst!.matrixWorld, instMat);
        const itemBox = localGeoBox.clone().applyMatrix4(worldMat);
        expect(
          tinBox.intersectsBox(itemBox),
          `newyear-pantry-decor overlaps ${instName}[${i}]`,
        ).toBe(false);
      }
    }

    // 2. Lounge reading lamp base clears lounge-sofa AABB & procedural-lounge-sofa, and arm connects pole to shade
    const lampGroup = built.root.getObjectByName('lounge-reading-lamp');
    expect(lampGroup).toBeDefined();
    const lampBase = built.root.getObjectByName('lounge-lamp-base');
    const lampPole = built.root.getObjectByName('lounge-lamp-pole');
    const lampArm = built.root.getObjectByName('lounge-lamp-arm');
    const lampShade = built.root.getObjectByName('lounge-lamp-shade');
    expect(lampBase).toBeDefined();
    expect(lampPole).toBeDefined();
    expect(lampArm).toBeDefined();
    expect(lampShade).toBeDefined();

    const baseBox = new THREE.Box3().setFromObject(lampBase!);
    const sofaAabb = FURNITURE_AABBS.find((b) => b.id === 'lounge-sofa')!;
    expect(baseBox.max.z).toBeLessThan(sofaAabb.minZ);
    const procSofa = built.root.getObjectByName('procedural-lounge-sofa')!;
    const procSofaBox = new THREE.Box3().setFromObject(procSofa);
    expect(baseBox.intersectsBox(procSofaBox)).toBe(false);

    const poleBox = new THREE.Box3().setFromObject(lampPole!);
    const armBox = new THREE.Box3().setFromObject(lampArm!);
    const shadeBox = new THREE.Box3().setFromObject(lampShade!);
    expect(armBox.intersectsBox(poleBox)).toBe(true);
    expect(armBox.intersectsBox(shadeBox)).toBe(true);

    built.dispose();
    textures.dispose();
  });

  it('keeps colonnade New Year lanterns clear of glassFrontRight and anchors merged suspension cords to headers', () => {
    const textures = createOfficeScreenTextures();
    const built = buildOfficeScene(textures);
    built.root.updateMatrixWorld(true);

    const bodies = built.root.getObjectByName('newyear-lanterns-instanced') as THREE.InstancedMesh;
    const trims = built.root.getObjectByName('newyear-lantern-trims-instanced') as THREE.InstancedMesh;
    expect(bodies).toBeInstanceOf(THREE.InstancedMesh);
    expect(trims).toBeInstanceOf(THREE.InstancedMesh);
    expect(bodies.count).toBe(6);
    expect(trims.count).toBe(6);

    bodies.geometry.computeBoundingBox();
    trims.geometry.computeBoundingBox();
    const bodyLocalBox = bodies.geometry.boundingBox!;
    const trimLocalBox = trims.geometry.boundingBox!;
    const instMat = new THREE.Matrix4();
    const worldMat = new THREE.Matrix4();

    // First 4 instances are colonnade lanterns (must clear glassFrontRight at z = -0.575 and reach beamFront bottom y = 3.03)
    for (let i = 0; i < 4; i++) {
      bodies.getMatrixAt(i, instMat);
      worldMat.multiplyMatrices(bodies.matrixWorld, instMat);
      const bodyBox = bodyLocalBox.clone().applyMatrix4(worldMat);
      expect(bodyBox.min.z, `Colonnade lantern ${i} clips glassFrontRight`).toBeGreaterThan(-0.575);

      trims.getMatrixAt(i, instMat);
      worldMat.multiplyMatrices(trims.matrixWorld, instMat);
      const trimBox = trimLocalBox.clone().applyMatrix4(worldMat);
      expect(trimBox.max.y, `Colonnade lantern ${i} cord does not reach beamFront`).toBeGreaterThanOrEqual(3.03);
    }

    // Last 2 instances are entrance lanterns (cord must reach doorTopStrip bottom y = 2.515 without protruding above 2.565)
    for (let i = 4; i < 6; i++) {
      trims.getMatrixAt(i, instMat);
      worldMat.multiplyMatrices(trims.matrixWorld, instMat);
      const trimBox = trimLocalBox.clone().applyMatrix4(worldMat);
      expect(trimBox.max.y, `Entrance lantern ${i} cord does not reach doorTopStrip`).toBeGreaterThanOrEqual(2.515);
      expect(trimBox.max.y, `Entrance lantern ${i} cord protrudes above doorTopStrip`).toBeLessThanOrEqual(2.566);
    }

    built.dispose();
    textures.dispose();
  });

  it('keeps desktop projected speech bubbles clear of the top-center handoff pill keep-out rect while preserving mobile layout', () => {
    const keepOutRect = { left: 604, right: 836, top: 65, bottom: 113 };
    const desktopItems: ProjectedOverlayItem[] = [
      {
        id: 'perf',
        kind: 'permanent',
        displayName: '性能专家',
        accent: 'amber',
        bubble: '跑分第一，写 CSS 照样翻车',
        isExpanded: true,
        showBubble: true,
        isSelected: false,
        isHovered: false,
        isSpeaking: true,
        screenX: 720,
        screenY: 116,
        visible: true,
      },
      {
        id: 'clara',
        kind: 'permanent',
        displayName: 'Clara',
        accent: 'violet',
        bubble: '收到，安排研发推进',
        isExpanded: true,
        showBubble: true,
        isSelected: true,
        isHovered: false,
        isSpeaking: true,
        screenX: 720,
        screenY: 112,
        visible: true,
      },
    ];

    const laidOut = layoutProjectedOverlays(desktopItems, 1440, 744, false, undefined, [keepOutRect]);
    expect(laidOut.length).toBeGreaterThanOrEqual(1);
    for (const item of laidOut) {
      // Bottom-anchored bubble height is 60px on desktop
      const top = item.screenY - 60;
      const bottom = item.screenY;
      const overlapsVertically = bottom > keepOutRect.top && top < keepOutRect.bottom;
      expect(
        overlapsVertically,
        `Bubble for ${item.id} (${top}..${bottom}) overlapped handoff pill keep-out (${keepOutRect.top}..${keepOutRect.bottom})`,
      ).toBe(false);
    }

    // Compact mobile layout without desktop keep-out rect remains unchanged
    const mobileItem: ProjectedOverlayItem[] = [
      {
        id: 'clara',
        kind: 'permanent',
        displayName: 'Clara',
        accent: 'violet',
        bubble: '收到',
        isExpanded: true,
        showBubble: true,
        isSelected: true,
        isHovered: false,
        isSpeaking: true,
        screenX: 195,
        screenY: 140,
        visible: true,
      },
    ];
    const mobileWithoutKeepOut = layoutProjectedOverlays(mobileItem, 390, 520, false);
    expect(mobileWithoutKeepOut[0].screenY).toBe(140);
  });

  it('maintains 3D geometry invariants: zero Clara L-desk opaque coplanar Y-overlaps, lanterns clear of glassFrontRight, and pantry tin grounded on top snack shelf', () => {
    const textures = createOfficeScreenTextures();
    const built = buildOfficeScene(textures);
    built.root.updateMatrixWorld(true);

    // 1. Clara L-desk opaque coplanar Y-face overlap check (excluding polygonOffset materials)
    const claraDeskNames = new Set([
      'clara-main-top',
      'clara-wing-top',
      'clara-cantilever-body',
      'clara-cantilever-support',
      'clara-underdesk-glow',
      'clara-modesty-back',
    ]);
    const claraBoxes: Array<{ name: string; box: THREE.Box3 }> = [];
    built.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !claraDeskNames.has(obj.name)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const hasPolygonOffset = mats.some((m) => m && m.polygonOffset === true);
      const isTransparent = mats.some((m) => m && m.transparent === true);
      if (hasPolygonOffset || isTransparent) return;

      const box = new THREE.Box3().setFromObject(obj);
      claraBoxes.push({ name: obj.name, box });
    });

    expect(claraBoxes.length).toBe(claraDeskNames.size);

    const Y_EPS = 0.0015;
    const XZ_OVERLAP_EPS = 0.002;
    for (let i = 0; i < claraBoxes.length; i += 1) {
      for (let j = i + 1; j < claraBoxes.length; j += 1) {
        const a = claraBoxes[i];
        const b = claraBoxes[j];
        const overlapX = Math.min(a.box.max.x, b.box.max.x) - Math.max(a.box.min.x, b.box.min.x);
        const overlapZ = Math.min(a.box.max.z, b.box.max.z) - Math.max(a.box.min.z, b.box.min.z);
        if (overlapX <= XZ_OVERLAP_EPS || overlapZ <= XZ_OVERLAP_EPS) continue;

        // Two opaque boxes sharing the same top (max.y) or bottom (min.y) plane with XZ overlap
        // produce same-normal coplanar z-fighting. Vertically stacked contact (a.min.y === b.max.y)
        // has opposite normals and is intentional structural support.
        const sharesCoplanarSameFaceY =
          Math.abs(a.box.max.y - b.box.max.y) < Y_EPS ||
          Math.abs(a.box.min.y - b.box.min.y) < Y_EPS;

        expect(
          sharesCoplanarSameFaceY,
          `Opaque coplanar Y-face overlap detected between "${a.name}" and "${b.name}" (overlapX=${overlapX.toFixed(4)}, overlapZ=${overlapZ.toFixed(4)})`,
        ).toBe(false);
      }
    }

    // 2. Meeting-room lanterns (newyear-lanterns-instanced) must not intersect glassFrontRight
    const lanternsMesh = built.root.getObjectByName('newyear-lanterns-instanced');
    expect(lanternsMesh).toBeInstanceOf(THREE.InstancedMesh);
    const lanternInstanced = lanternsMesh as THREE.InstancedMesh;
    lanternInstanced.geometry.computeBoundingBox();
    const lanternBaseBox = lanternInstanced.geometry.boundingBox!;

    // glassFrontRight spans X[0.270, 4.280], Y[0.020, 3.010], Z[-0.625, -0.575]
    const glassFrontRightObj = built.root.getObjectByName('meeting-glass-front-right');
    const glassFrontRightBox = glassFrontRightObj
      ? new THREE.Box3().setFromObject(glassFrontRightObj)
      : new THREE.Box3(
          new THREE.Vector3(0.27, 0.02, -0.625),
          new THREE.Vector3(4.28, 3.01, -0.575),
        );

    const instanceMatrix = new THREE.Matrix4();
    const worldMatrix = new THREE.Matrix4();
    for (let i = 0; i < lanternInstanced.count; i += 1) {
      lanternInstanced.getMatrixAt(i, instanceMatrix);
      worldMatrix.multiplyMatrices(lanternInstanced.matrixWorld, instanceMatrix);
      const instanceBox = lanternBaseBox.clone().applyMatrix4(worldMatrix);
      expect(
        instanceBox.intersectsBox(glassFrontRightBox),
        `Lantern instance [${i}] intersects glassFrontRight`,
      ).toBe(false);
    }

    // 3. Pantry candy tin (newyear-pantry-decor) must rest within 0.005m of top snack shelf board
    const pantryDecor = built.root.getObjectByName('newyear-pantry-decor');
    const snackBoards = built.root.getObjectByName('snack-shelf-boards-instanced');
    expect(pantryDecor).toBeTruthy();
    expect(snackBoards).toBeInstanceOf(THREE.InstancedMesh);

    const pantryBox = new THREE.Box3().setFromObject(pantryDecor!);
    const boardsInstanced = snackBoards as THREE.InstancedMesh;
    boardsInstanced.geometry.computeBoundingBox();
    const boardBaseBox = boardsInstanced.geometry.boundingBox!;
    let topShelfY = -Infinity;
    for (let i = 0; i < boardsInstanced.count; i += 1) {
      boardsInstanced.getMatrixAt(i, instanceMatrix);
      worldMatrix.multiplyMatrices(boardsInstanced.matrixWorld, instanceMatrix);
      const boardBox = boardBaseBox.clone().applyMatrix4(worldMatrix);
      if (boardBox.max.y > topShelfY) {
        topShelfY = boardBox.max.y;
      }
    }

    expect(Math.abs(pantryBox.min.y - topShelfY)).toBeLessThanOrEqual(0.005);

    built.dispose();
    textures.dispose();
  });

  it('keeps Dev Lead meeting waypoints and south meeting aisle clear of SheenChair backrest and front-right glass wall', () => {
    const sheenChairBackrestZ = -1.6;
    const frontRightWall = FURNITURE_AABBS.find((b) => b.id === 'meeting-wall-front-right');
    expect(frontRightWall).toBeDefined();

    for (const stage of ['pm_analysis', 'pr_review', 'deploy_release'] as const) {
      const wp = PERMANENT_STATIONS_3D.bJ12_be9kYk[stage];
      expect(wp.facingY).toBeCloseTo(Math.PI, 4);
      // Standing at z = -1.10 provides >= 0.45 m clearance from SheenChair backrest (z = -1.60)
      expect(
        wp.z - sheenChairBackrestZ,
        `Dev Lead ${stage} waypoint too close to SheenChair backrest`,
      ).toBeGreaterThanOrEqual(0.45);
      // And >= 0.35 m clearance north of meeting-wall-front-right (minZ = -0.70)
      expect(
        frontRightWall!.minZ - wp.z,
        `Dev Lead ${stage} waypoint too close to meeting-wall-front-right`,
      ).toBeGreaterThanOrEqual(0.35);
      expect(pointIntersectsFurniture(wp, 0.15)).toBe(false);
    }

    const nSouth = CORRIDOR_NODES.find((n) => n.id === 'n_meeting_south');
    const nDoor = CORRIDOR_NODES.find((n) => n.id === 'n_meeting_door');
    expect(nSouth).toBeDefined();
    expect(nDoor).toBeDefined();
    expect(nSouth!.z - sheenChairBackrestZ).toBeGreaterThanOrEqual(0.45);
    expect(frontRightWall!.minZ - nSouth!.z).toBeGreaterThanOrEqual(0.35);
    expect(segmentIntersectsObstacles(nSouth!, nDoor!, 0.08)).toBe(false);

    // Sample the exit segment over chair-s1/s2 X span [0.42, 1.78] and confirm clearance from z = -1.60
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const sx = nSouth!.x + (nDoor!.x - nSouth!.x) * t;
      const sz = nSouth!.z + (nDoor!.z - nSouth!.z) * t;
      if (sx >= 0.42 && sx <= 1.78) {
        expect(
          sz - sheenChairBackrestZ,
          `Exit segment at x=${sx.toFixed(2)} clips SheenChair backrest`,
        ).toBeGreaterThanOrEqual(0.3);
      }
    }
  });

  it('frames entrance doorway, reception counter, and server racks cleanly inside the gates camera preset frustum at 1440x900', () => {
    const gatesPreset = CAMERA_PRESETS.find((p) => p.id === 'gates');
    expect(gatesPreset).toBeDefined();

    const aspect = 1440 / 900;
    const camera = new THREE.PerspectiveCamera(42, aspect, 0.25, 90);
    camera.position.set(
      gatesPreset!.position.x,
      gatesPreset!.position.y,
      gatesPreset!.position.z,
    );
    camera.lookAt(gatesPreset!.target.x, gatesPreset!.target.y, gatesPreset!.target.z);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();

    const landmarks: Array<{ name: string; pos: [number, number, number] }> = [
      { name: 'entrance-doorway', pos: [10.9, 1.25, 2.5] },
      { name: 'reception-counter', pos: [9.05, 0.55, 3.82] },
      { name: 'server-racks', pos: [9.05, 1.22, -5.2] },
    ];

    for (const lm of landmarks) {
      const ndc = new THREE.Vector3(...lm.pos).project(camera);
      expect(
        Math.abs(ndc.x),
        `${lm.name} horizontal NDC=${ndc.x.toFixed(3)} exceeds safe viewport margin`,
      ).toBeLessThanOrEqual(0.88);
      expect(
        Math.abs(ndc.y),
        `${lm.name} vertical NDC=${ndc.y.toFixed(3)} exceeds safe viewport margin`,
      ).toBeLessThanOrEqual(0.88);
      expect(ndc.z, `${lm.name} is behind camera or beyond far plane`).toBeGreaterThan(-1);
      expect(ndc.z, `${lm.name} is beyond far plane`).toBeLessThan(1);
    }
  });
});
