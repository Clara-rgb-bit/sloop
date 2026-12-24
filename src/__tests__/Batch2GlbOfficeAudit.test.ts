import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import { PERMANENT_OFFICE_CHARACTERS } from '../data/officeCharacters';
import {
  COLLABORATOR_STATIONS_3D,
  FURNITURE_AABBS,
  getContainingChairIds,
  isStationSeated,
  LOUNGE_ACCENT_CHAIR_SEAT_Y,
  LOUNGE_SOFA_SEAT_Y,
  MEETING_CHAIR_SEAT_Y,
  OFFICE_CHAIR_SEAT_Y,
  PERMANENT_STATIONS_3D,
  pointIntersectsFurniture,
  PROCEDURAL_SOFA_SEAT_Y,
  resolveSeatSurfaceY,
  type CharacterPoseType,
} from '../three/officeLayout';
import {
  computeClipCrossfadeSec,
  DEFAULT_CROSSFADE_SEC,
  FLAGSHIP_CHARACTER_CONFIGS,
  GlbSkinnedRigAdapter,
  SEAT_TRANSITION_CROSSFADE_SEC,
  WALK_TIMESCALE_MAX,
  WALK_TIMESCALE_MIN,
  WALK_TRANSITION_CROSSFADE_SEC,
  type OfficeAnimClipName,
} from '../three/rigAdapter';
import { normalizeCharacterPbrMaterials } from '../three/glbAssetLoader';
import {
  ALL_BREAK_CHARACTER_IDS,
  BREAK_TICK_MAX_MS,
  BREAK_TICK_MIN_MS,
  computeBreakCharacterState,
  FORMATION_EPOCH_MAX_TICKS,
  FORMATION_EPOCH_MIN_TICKS,
  getAllBreakZoneSlots,
  getNextBreakTickDelayMs,
  resolveBreakFormation,
  SOCIAL_BREAK_ZONES,
} from '../three/socialBreakMode';
import {
  buildRandomOfficeEvent,
  EVENT_COOLDOWN_MAX_MS,
  EVENT_COOLDOWN_MIN_MS,
  getNextRandomEventCooldownMs,
  RANDOM_OFFICE_EVENT_IDS,
} from '../three/randomOfficeEvents';
import {
  createOfficeScreenTextures,
  DEFAULT_WALL_SCREENS_SNAPSHOT,
} from '../three/screenTextures';
import { NAV_CONSTANTS } from '../three/characterNavigation';

const ALL_11_FLAGSHIP_ROLES: readonly HumanRoleKey[] = [
  'clara',
  'pm',
  'dev-lead',
  'qa-lead',
  'a11y',
  'perf',
  'sec',
  'artist',
  'dev-eng',
  'qa-eng',
  'ops',
] as const;

function createMockMixamoSkeleton(heightM = 1.72): {
  scene: THREE.Group;
  bones: Map<string, THREE.Object3D>;
} {
  const scene = new THREE.Group();
  const armature = new THREE.Group();
  armature.name = 'Armature';
  scene.add(armature);

  // Invisible bounding box mesh so Box3 height normalization works deterministically
  const boundsMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, heightM, 0.24),
    new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.05 }),
  );
  boundsMesh.position.y = heightM * 0.5;
  scene.add(boundsMesh);

  const bones = new Map<string, THREE.Object3D>();
  const addBone = (name: string, parent: THREE.Object3D, x: number, y: number, z: number) => {
    const b = new THREE.Object3D();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    bones.set(name, b);
    return b;
  };

  const hips = addBone('mixamorigHips', armature, 0, 0.94, 0);
  const spine = addBone('mixamorigSpine', hips, 0, 0.1, 0);
  const spine1 = addBone('mixamorigSpine1', spine, 0, 0.12, 0);
  const spine2 = addBone('mixamorigSpine2', spine1, 0, 0.14, 0);
  const neck = addBone('mixamorigNeck', spine2, 0, 0.14, 0);
  addBone('mixamorigHead', neck, 0, 0.1, 0);

  const lShoulder = addBone('mixamorigLeftShoulder', spine2, 0.06, 0.1, 0);
  const lArm = addBone('mixamorigLeftArm', lShoulder, 0.12, 0, 0);
  const lForeArm = addBone('mixamorigLeftForeArm', lArm, 0.26, 0, 0);
  addBone('mixamorigLeftHand', lForeArm, 0.24, 0, 0);

  const rShoulder = addBone('mixamorigRightShoulder', spine2, -0.06, 0.1, 0);
  const rArm = addBone('mixamorigRightArm', rShoulder, -0.12, 0, 0);
  const rForeArm = addBone('mixamorigRightForeArm', rArm, -0.26, 0, 0);
  addBone('mixamorigRightHand', rForeArm, -0.24, 0, 0);

  const lUpLeg = addBone('mixamorigLeftUpLeg', hips, 0.09, -0.05, 0);
  const lLeg = addBone('mixamorigLeftLeg', lUpLeg, 0, -0.42, 0);
  const lFoot = addBone('mixamorigLeftFoot', lLeg, 0, -0.4, 0);
  addBone('mixamorigLeftToeBase', lFoot, 0, -0.04, 0.1);

  const rUpLeg = addBone('mixamorigRightUpLeg', hips, -0.09, -0.05, 0);
  const rLeg = addBone('mixamorigRightLeg', rUpLeg, 0, -0.42, 0);
  const rFoot = addBone('mixamorigRightFoot', rLeg, 0, -0.4, 0);
  addBone('mixamorigRightToeBase', rFoot, 0, -0.04, 0.1);

  scene.updateMatrixWorld(true);
  return { scene, bones };
}

describe('Batch 2 — Dimension 1: 11-Character GLB Unification, Seated Alignment & Crossfades', () => {
  it('covers resolveSeatSurfaceY across all 11 roles workstations, meeting room chairs, lounge sofa, and accent chair', () => {
    // 1. Every seated permanent workstation resolves to OFFICE_CHAIR_SEAT_Y (0.48 m)
    for (const [loopId, stages] of Object.entries(PERMANENT_STATIONS_3D)) {
      for (const [stageId, station] of Object.entries(stages)) {
        if (!isStationSeated(station)) continue;
        expect(
          resolveSeatSurfaceY(station, true),
          `${loopId}.${stageId} GLB seat height`,
        ).toBe(OFFICE_CHAIR_SEAT_Y);
        expect(
          resolveSeatSurfaceY(station, false),
          `${loopId}.${stageId} procedural seat height`,
        ).toBe(OFFICE_CHAIR_SEAT_Y);
      }
    }

    // 2. Every seated temp collaborator station resolves to OFFICE_CHAIR_SEAT_Y (0.48 m)
    for (const [collabId, cfg] of Object.entries(COLLABORATOR_STATIONS_3D)) {
      const stations = [cfg.ambient, ...Object.values(cfg.stages)].filter(Boolean);
      for (const st of stations) {
        if (!st || !isStationSeated(st)) continue;
        expect(resolveSeatSurfaceY(st, true), `${collabId} GLB seat height`).toBe(
          OFFICE_CHAIR_SEAT_Y,
        );
        expect(resolveSeatSurfaceY(st, false), `${collabId} procedural seat height`).toBe(
          OFFICE_CHAIR_SEAT_Y,
        );
      }
    }

    // 3. Lounge sofa seats & accent chair resolve accurately for GLB vs procedural fallback
    const loungeZone = SOCIAL_BREAK_ZONES.find((z) => z.id === 'lounge_coffee')!;
    expect(resolveSeatSurfaceY(loungeZone.slots[0], true)).toBe(LOUNGE_SOFA_SEAT_Y);
    expect(resolveSeatSurfaceY(loungeZone.slots[0], false)).toBe(PROCEDURAL_SOFA_SEAT_Y);
    expect(resolveSeatSurfaceY(loungeZone.slots[1], true)).toBe(LOUNGE_SOFA_SEAT_Y);
    expect(resolveSeatSurfaceY(loungeZone.slots[1], false)).toBe(PROCEDURAL_SOFA_SEAT_Y);
    expect(resolveSeatSurfaceY(loungeZone.slots[2], true)).toBe(LOUNGE_ACCENT_CHAIR_SEAT_Y);
    expect(resolveSeatSurfaceY(loungeZone.slots[2], false)).toBe(OFFICE_CHAIR_SEAT_Y);

    // 4. All 6 meeting room conference chairs resolve to MEETING_CHAIR_SEAT_Y (0.45 m) with GLB
    for (const cx of [0.7, 1.5, 2.3]) {
      for (const cz of [-4.05, -1.95]) {
        expect(resolveSeatSurfaceY({ x: cx, z: cz }, true)).toBe(MEETING_CHAIR_SEAT_Y);
        expect(resolveSeatSurfaceY({ x: cx, z: cz }, false)).toBe(OFFICE_CHAIR_SEAT_Y);
      }
    }
  });

  it('smoothly damps vertical seat delta on stand-up from lower chairs without a single-frame pop', () => {
    const { scene } = createMockMixamoSkeleton(1.68);
    const adapter = new GlbSkinnedRigAdapter(
      'nOMWV1Hacco',
      'permanent',
      FLAGSHIP_CHARACTER_CONFIGS.clara!,
      scene,
    );
    const standingY = scene.position.y;

    // Settle fully on the 0.45 m lounge accent chair (delta = -0.03 m)
    for (let i = 0; i < 40; i++) {
      adapter.updatePose('chat_listen', 0, i * 0.05, 0.05, false, false, {
        isSeated: true,
        seatSurfaceY: LOUNGE_ACCENT_CHAIR_SEAT_Y,
      });
    }
    const seatedY = scene.position.y;
    expect(seatedY).toBeCloseTo(standingY - 0.03, 3);

    // First 16ms frame after standing up: vertical change must be gradual (< 0.006m), never a 0.03m pop!
    adapter.updatePose('idle', 0, 2.016, 0.016, false, false, {
      isSeated: false,
      seatSurfaceY: OFFICE_CHAIR_SEAT_Y,
    });
    const firstStandFrameJump = Math.abs(scene.position.y - seatedY);
    expect(firstStandFrameJump).toBeLessThan(0.006);
    expect(scene.position.y).toBeLessThan(standingY - 0.02);

    // After 1.5s of standing, returns smoothly to exact standingY
    for (let i = 0; i < 30; i++) {
      adapter.updatePose('idle', 0, 2.1 + i * 0.05, 0.05, false, false, {
        isSeated: false,
        seatSurfaceY: OFFICE_CHAIR_SEAT_Y,
      });
    }
    expect(scene.position.y).toBeCloseTo(standingY, 3);
    adapter.dispose();
  });

  it('enforces smooth crossfade invariants, finite bone poses, and zero handheld mugs across all 11 GLB rigs', () => {
    // Verify strict "前台" naming preserved on sec
    expect(PERMANENT_OFFICE_CHARACTERS.Z5RnqIOqgY4.displayName).toBe('前台');
    expect(DEFAULT_WALL_SCREENS_SNAPSHOT.roles.some((r) => r.name === '前台')).toBe(true);

    // Verify crossfade duration matrix across key state transitions
    const pairs: Array<[OfficeAnimClipName, OfficeAnimClipName, number]> = [
      ['Idle_Loop', 'Walk_Loop', WALK_TRANSITION_CROSSFADE_SEC],
      ['Walk_Formal_Loop', 'Idle_Loop', WALK_TRANSITION_CROSSFADE_SEC],
      ['Idle_Loop', 'Sitting_Idle_Loop', SEAT_TRANSITION_CROSSFADE_SEC],
      ['Sitting_Idle_Loop', 'Walk_Loop', SEAT_TRANSITION_CROSSFADE_SEC],
      ['Sitting_Talking_Loop', 'Idle_Talking_Loop', SEAT_TRANSITION_CROSSFADE_SEC],
      ['Sitting_Idle_Loop', 'Sitting_Talking_Loop', DEFAULT_CROSSFADE_SEC],
      ['Idle_Loop', 'Idle_Talking_Loop', DEFAULT_CROSSFADE_SEC],
    ];
    for (const [fromClip, toClip, expected] of pairs) {
      expect(computeClipCrossfadeSec(fromClip, toClip)).toBe(expected);
    }

    // Exercise all 11 flagship GLB rigs through full lifecycle + break state sequence
    const sequence: Array<{
      pose: CharacterPoseType;
      speed: number;
      isSeated: boolean;
      seatY: number;
    }> = [
      { pose: 'idle', speed: 0, isSeated: false, seatY: OFFICE_CHAIR_SEAT_Y },
      { pose: 'walk', speed: 1.35, isSeated: false, seatY: OFFICE_CHAIR_SEAT_Y },
      { pose: 'sit_type', speed: 0, isSeated: true, seatY: OFFICE_CHAIR_SEAT_Y },
      { pose: 'chat_talk', speed: 0, isSeated: true, seatY: LOUNGE_ACCENT_CHAIR_SEAT_Y },
      { pose: 'stretch', speed: 0, isSeated: true, seatY: LOUNGE_SOFA_SEAT_Y },
      { pose: 'idle', speed: 0, isSeated: false, seatY: OFFICE_CHAIR_SEAT_Y },
      { pose: 'present_discuss', speed: 0, isSeated: false, seatY: OFFICE_CHAIR_SEAT_Y },
      { pose: 'sip_coffee', speed: 0, isSeated: false, seatY: OFFICE_CHAIR_SEAT_Y },
      { pose: 'celebrate', speed: 0, isSeated: false, seatY: OFFICE_CHAIR_SEAT_Y },
    ];

    for (const role of ALL_11_FLAGSHIP_ROLES) {
      const config = FLAGSHIP_CHARACTER_CONFIGS[role];
      expect(config, `Missing FLAGSHIP_CHARACTER_CONFIGS entry for ${role}`).toBeDefined();
      const { scene, bones } = createMockMixamoSkeleton(config!.targetHeightM);
      const adapter = new GlbSkinnedRigAdapter(`test-${role}`, 'permanent', config!, scene);

      expect(adapter.getCoffeeMugMesh()).toBeNull();

      let t = 0;
      for (const step of sequence) {
        for (let f = 0; f < 10; f++) {
          t += 0.04;
          adapter.updatePose(step.pose, step.speed, t, 0.04, false, false, {
            hasCoffeeCup: true, // even if passed, must remain strictly empty-handed
            isSeated: step.isSeated,
            seatSurfaceY: step.seatY,
            glanceYawOffset: 0.15,
            nodPitchOffset: 0.05,
            stretchBoost: step.pose === 'stretch' ? 0.35 : 0,
            waveWeight: step.pose === 'idle' ? 0.4 : 0,
          });
        }
        if (step.pose === 'walk') {
          const ts = adapter.getActiveTimeScale();
          expect(ts).toBeGreaterThanOrEqual(WALK_TIMESCALE_MIN);
          expect(ts).toBeLessThanOrEqual(WALK_TIMESCALE_MAX);
        }
        for (const [boneName, bone] of bones.entries()) {
          const q = bone.quaternion;
          expect(
            Number.isFinite(q.x) &&
              Number.isFinite(q.y) &&
              Number.isFinite(q.z) &&
              Number.isFinite(q.w),
            `${role} ${step.pose} ${boneName} produced non-finite quaternion`,
          ).toBe(true);
          expect(q.length()).toBeCloseTo(1, 3);
        }
      }

      expect(adapter.getCoffeeMugMesh()).toBeNull();
      adapter.dispose();
    }
  });

  it('calibrates character PBR materials consistently (normalScale cap, albedo tame, untextured roughness/metalness guard)', () => {
    const group = new THREE.Group();
    const texturedMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(1, 1, 1),
      map: new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1),
      normalMap: new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1),
      normalScale: new THREE.Vector2(0.85, -0.85),
      envMapIntensity: 1.4,
      emissiveIntensity: 1.2,
    });
    const glossyUntexturedMat = new THREE.MeshStandardMaterial({
      roughness: 0.18,
      metalness: 0.72,
      envMapIntensity: 0.2,
    });
    group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), texturedMat));
    group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), glossyUntexturedMat));

    normalizeCharacterPbrMaterials(group, { anisotropy: 4 });

    expect(texturedMat.color.r).toBeCloseTo(0.92, 2);
    expect(Math.abs(texturedMat.normalScale.x)).toBeLessThanOrEqual(0.62);
    expect(Math.abs(texturedMat.normalScale.y)).toBeLessThanOrEqual(0.62);
    expect(texturedMat.envMapIntensity).toBeLessThanOrEqual(0.85);
    expect(texturedMat.emissiveIntensity).toBeLessThanOrEqual(0.5);
    expect(texturedMat.map?.anisotropy).toBeGreaterThanOrEqual(4);

    expect(glossyUntexturedMat.roughness).toBeGreaterThanOrEqual(0.55);
    expect(glossyUntexturedMat.metalness).toBeLessThanOrEqual(0.25);
    expect(glossyUntexturedMat.envMapIntensity).toBeGreaterThanOrEqual(0.6);

    texturedMat.map?.dispose();
    texturedMat.normalMap?.dispose();
    texturedMat.dispose();
    glossyUntexturedMat.dispose();
  });
});

describe('Batch 2 — Dimension 2: 11-Character Social Break Distribution, Calm Pacing & 8-Loop Wall Screens', () => {
  it('distributes all 11 characters (including artist, sec/前台 & 3 temp collaborators) across break zones with zero pile-ups or furniture clipping', () => {
    expect(ALL_BREAK_CHARACTER_IDS).toHaveLength(11);
    expect(ALL_BREAK_CHARACTER_IDS).toContain('5lVbOYZ1IK4'); // artist
    expect(ALL_BREAK_CHARACTER_IDS).toContain('Z5RnqIOqgY4'); // sec / 前台
    expect(ALL_BREAK_CHARACTER_IDS).toContain('temp-dev-engineer');
    expect(ALL_BREAK_CHARACTER_IDS).toContain('temp-test-engineer');
    expect(ALL_BREAK_CHARACTER_IDS).toContain('temp-ops-engineer');

    // Verify all 18 candidate break slots & stroll waypoints are obstacle-free (ignoring only own chair/sofa)
    for (const slot of getAllBreakZoneSlots()) {
      const ownChairs = isStationSeated(slot.station)
        ? getContainingChairIds(slot.station)
        : undefined;
      expect(
        pointIntersectsFurniture(slot.station, NAV_CONSTANTS.furnitureMargin, ownChairs),
        `Break slot "${slot.label}" clips furniture`,
      ).toBe(false);
    }

    // Track zone visits across 12 epochs for all 11 characters to verify balanced distribution (no frozen character)
    const visitedZonesByChar = new Map<string, Set<string>>();
    for (const id of ALL_BREAK_CHARACTER_IDS) {
      visitedZonesByChar.set(id, new Set());
    }

    for (let epochTick = 0; epochTick < 140; epochTick += 12) {
      const formation = resolveBreakFormation(epochTick, 7);
      const assignedIds = new Set<string>();
      const positions: Array<{ id: string; x: number; z: number }> = [];

      // Every zone has 2-3 members (no empty zone, no pile-up)
      expect(formation.clusters).toHaveLength(4);
      for (const cluster of formation.clusters) {
        expect(cluster.members.length).toBeGreaterThanOrEqual(2);
        expect(cluster.members.length).toBeLessThanOrEqual(3);
      }

      for (const id of ALL_BREAK_CHARACTER_IDS) {
        const state = computeBreakCharacterState(id, epochTick, 7);
        expect(state, `Missing break state for ${id} at tick ${epochTick}`).not.toBeNull();
        expect(state!.hasCoffeeCup).toBe(false);
        assignedIds.add(id);
        positions.push({ id, x: state!.station.x, z: state!.station.z });
        visitedZonesByChar.get(id)!.add(state!.clusterId ?? 'stroll');
      }

      expect(assignedIds.size).toBe(11);

      // Pairwise clearance >= 1.20m across all 11 simultaneous break positions
      for (let i = 0; i < positions.length; i++) {
        for (let j = i + 1; j < positions.length; j++) {
          const dist = Math.hypot(
            positions[i].x - positions[j].x,
            positions[i].z - positions[j].z,
          );
          expect(
            dist,
            `Pile-up between ${positions[i].id} and ${positions[j].id} at tick ${epochTick} (${dist.toFixed(2)}m)`,
          ).toBeGreaterThanOrEqual(1.2);
        }
      }
    }

    // Every one of the 11 characters visits at least 2 distinct zones/stroll states across epochs (zero frozen characters)
    for (const [id, zones] of visitedZonesByChar.entries()) {
      expect(
        zones.size,
        `Character ${id} appears frozen in only ${zones.size} break zone`,
      ).toBeGreaterThanOrEqual(2);
    }
  });

  it('preserves calm, unhurried social-break & random-event pacing and zero handheld cups in all events', () => {
    expect(BREAK_TICK_MIN_MS).toBeGreaterThanOrEqual(7_000);
    expect(BREAK_TICK_MAX_MS).toBeGreaterThanOrEqual(BREAK_TICK_MIN_MS);
    expect(FORMATION_EPOCH_MIN_TICKS).toBeGreaterThanOrEqual(10);
    expect(FORMATION_EPOCH_MAX_TICKS).toBeGreaterThanOrEqual(FORMATION_EPOCH_MIN_TICKS);
    expect(EVENT_COOLDOWN_MIN_MS).toBeGreaterThanOrEqual(45_000);
    expect(EVENT_COOLDOWN_MAX_MS).toBeGreaterThanOrEqual(EVENT_COOLDOWN_MIN_MS);

    expect(getNextBreakTickDelayMs(() => 0)).toBe(BREAK_TICK_MIN_MS);
    expect(getNextBreakTickDelayMs(() => 1)).toBe(BREAK_TICK_MAX_MS);
    expect(getNextRandomEventCooldownMs(() => 0)).toBe(EVENT_COOLDOWN_MIN_MS);
    expect(getNextRandomEventCooldownMs(() => 1)).toBe(EVENT_COOLDOWN_MAX_MS);

    for (const eventId of RANDOM_OFFICE_EVENT_IDS) {
      const ev = buildRandomOfficeEvent(eventId, 0, 42);
      for (const [charId, hasCup] of Object.entries(ev.coffeeCupByParticipant)) {
        expect(hasCup, `Event ${eventId} assigned handheld cup to ${charId}`).toBe(false);
      }
      for (const [charId, station] of Object.entries(ev.stationByParticipant)) {
        if (!station) continue;
        const ownChairs = isStationSeated(station)
          ? getContainingChairIds(station)
          : undefined;
        expect(
          pointIntersectsFurniture(station, NAV_CONSTANTS.furnitureMargin, ownChairs),
          `Event ${eventId} station for ${charId} clips furniture`,
        ).toBe(false);
      }
    }
  });

  it('keeps event-driven 8-Loop wall screens strictly dirty-checked with zero redundant redraws', () => {
    expect(DEFAULT_WALL_SCREENS_SNAPSHOT.roles).toHaveLength(8);
    expect(FURNITURE_AABBS.length).toBeGreaterThan(20);

    const textures = createOfficeScreenTextures(DEFAULT_WALL_SCREENS_SNAPSHOT);
    // Identical snapshot triggers 0 redraws
    expect(textures.syncWallScreens(DEFAULT_WALL_SCREENS_SNAPSHOT)).toEqual({
      productWall: false,
      meetingTv: false,
      perfWall: false,
    });

    // Updating the 8th role (前台 / security) triggers ONLY meetingTv redraw
    const eighthRoleUpdated = {
      ...DEFAULT_WALL_SCREENS_SNAPSHOT,
      roles: DEFAULT_WALL_SCREENS_SNAPSHOT.roles.map((r, idx) =>
        idx === 7 ? { ...r, isWorking: true, stageLabel: '门禁巡检', progress: 88 } : r,
      ),
    };
    expect(textures.syncWallScreens(eighthRoleUpdated)).toEqual({
      productWall: false,
      meetingTv: true,
      perfWall: false,
    });
    // Repeat identical snapshot -> 0 redraws
    expect(textures.syncWallScreens(eighthRoleUpdated)).toEqual({
      productWall: false,
      meetingTv: false,
      perfWall: false,
    });

    textures.dispose();
  });
});
