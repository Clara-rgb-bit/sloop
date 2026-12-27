import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildOfficeScene } from '../three/officeSceneBuilder';
import { isLoungeSeatPosition } from '../three/officeLayout';
import {
  computeMeetingTvSignature,
  computePerfWallSignature,
  computeProductWallSignature,
  createOfficeScreenTextures,
  DEFAULT_WALL_SCREENS_SNAPSHOT,
} from '../three/screenTextures';
import {
  A11Y_LOOP_ID,
  BREAK_STROLL_BUBBLES,
  computeBreakCharacterState,
  computeFacingAngle,
  CP_COVERUP_CONVERSATIONS,
  CP_SECRET_ROMANCE_CONVERSATIONS,
  CRUSH_PAIR_IDS,
  OPS_CHAR_ID,
  OPS_CRUSH_SOLO_THOUGHTS,
  OPS_SEC_CRUSH_CONVERSATIONS,
  PERF_LOOP_ID,
  resolveBreakFormation,
  ROMANCE_CP_IDS,
  SEC_LOOP_ID,
  SOCIAL_BREAK_ZONES,
} from '../three/socialBreakMode';
import {
  computeIndividualMicroHabitInto,
  CP_PASSERBY_PROXIMITY_M,
  CRUSH_PASSERBY_PROXIMITY_M,
  createMicroHabitScratch,
  hasNearbyConversationPartner,
  PasserbyReactivityTracker,
  type ConversationPartnerSnapshot,
  type PasserbyAgentSnapshot,
} from '../three/socialMicroHabits';
import {
  computeClipCrossfadeSec,
  computeLowerSeatKneeLiftRad,
  CROSSED_LEGS_TALK_COOLDOWN_SEC,
  CROSSED_LEGS_WINDOW_SEC,
  FLAGSHIP_CHARACTER_CONFIGS,
  GlbSkinnedRigAdapter,
  resolveNonSoloPose,
  SEATED_POSTURE_CROSSFADE_SEC,
  selectOfficeAnimClip,
  shouldPreferCrossedLegs,
  type OfficeAnimClipName,
} from '../three/rigAdapter';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import {
  buildRandomOfficeEvent,
  evaluateRandomOfficeEventBeat,
  getAllRandomEventBubbles,
  RANDOM_OFFICE_EVENT_IDS,
} from '../three/randomOfficeEvents';
import {
  FURNITURE_AABBS,
  LOUNGE_ACCENT_CHAIR_SEAT_Y,
  OFFICE_CHAIR_SEAT_Y,
  PERMANENT_STATIONS_3D,
  resolveSeatSurfaceY,
} from '../three/officeLayout';
import { computeAnalyticGlbPlacement } from '../three/glbAssetLoader';
import { CLARA_LOOP_ID, PERMANENT_OFFICE_CHARACTERS } from '../data/officeCharacters';
import {
  resolveEffectiveSpeakingOverlay,
  syncOverlaySpeakingDom,
  type TagDomStyleCache,
} from '../components/office3d/overlayLayout';
import { buildBoneLookup, buildRoleCustomClips } from '../three/mixamoAnimationFactory';

describe('Batch 2.5 — Clara Workstation Scheme A (Rugless Smoked Oak)', () => {
  it('upgrades Clara desk with rugless architectural trim, cantilevered cabinet, curved dual monitors, ring lamp, and recessed glow without adding lights', () => {
    const textures = createOfficeScreenTextures();
    const built = buildOfficeScene(textures);

    const claraDesk = built.root.getObjectByName('clara-secretary-desk');
    expect(claraDesk).toBeDefined();

    // Scheme A named elements must exist
    for (const partName of [
      'clara-titanium-edge-trim',
      'clara-cantilever-cabinet',
      'clara-curved-monitors',
      'clara-desk-lamp',
      'clara-underdesk-glow',
      'clara-floor-arch-trim',
      'clara-dual-monitor-arm',
      'clara-nameplate',
      'clara-leather-mat',
      'clara-coffee-mug',
      'clara-desk-plant',
    ]) {
      expect(
        built.root.getObjectByName(partName),
        `Clara workstation part ${partName} should exist`,
      ).toBeDefined();
    }

    // Rugless anchor: no outer rug mesh under Clara's desk
    let hasClaraRug = false;
    built.root.traverse((obj) => {
      if (obj.name.toLowerCase().includes('clara') && obj.name.toLowerCase().includes('rug')) {
        hasClaraRug = true;
      }
    });
    expect(hasClaraRug).toBe(false);

    // Zero new real-time lights added inside Clara's desk
    let deskLights = 0;
    claraDesk?.traverse((obj) => {
      if (obj instanceof THREE.Light) deskLights += 1;
    });
    expect(deskLights).toBe(0);

    // Preserves Clara's seated station coordinates and seat surface height
    const claraStation = PERMANENT_STATIONS_3D[CLARA_LOOP_ID].dev_dispatch;
    expect(claraStation.x).toBeCloseTo(1.85, 2);
    expect(claraStation.z).toBeCloseTo(1.18, 2);
    expect(resolveSeatSurfaceY(claraStation)).toBeCloseTo(0.48, 2);

    // Preserves Receptionist naming ("前台")
    expect(PERMANENT_OFFICE_CHARACTERS['Z5RnqIOqgY4'].displayName).toBe('前台');

    // Clara desk AABB stays bounded and clear of reception & dev island
    const claraAabb = FURNITURE_AABBS.find((b) => b.id === 'clara-desk');
    expect(claraAabb).toBeDefined();
    expect(claraAabb!.minX).toBeGreaterThanOrEqual(0.5);
    expect(claraAabb!.maxX).toBeLessThanOrEqual(3.5);

    built.dispose();
    textures.dispose();
  });

  it('eliminates coplanar Z-fighting and volumetric overlaps across Clara L-desk junctions', () => {
    const textures = createOfficeScreenTextures();
    const built = buildOfficeScene(textures);
    built.root.updateMatrixWorld(true);

    const mainTop = built.root.getObjectByName('clara-main-top') as THREE.Mesh | undefined;
    const wingTop = built.root.getObjectByName('clara-wing-top') as THREE.Mesh | undefined;
    const cantileverBody = built.root.getObjectByName('clara-cantilever-body') as THREE.Mesh | undefined;
    const cantileverSupport = built.root.getObjectByName('clara-cantilever-support') as THREE.Mesh | undefined;
    const modestyBack = built.root.getObjectByName('clara-modesty-back') as THREE.Mesh | undefined;
    const underDeskGlow = built.root.getObjectByName('clara-underdesk-glow') as THREE.Mesh | undefined;

    expect(mainTop).toBeInstanceOf(THREE.Mesh);
    expect(wingTop).toBeInstanceOf(THREE.Mesh);
    expect(cantileverBody).toBeInstanceOf(THREE.Mesh);
    expect(cantileverSupport).toBeInstanceOf(THREE.Mesh);
    expect(modestyBack).toBeInstanceOf(THREE.Mesh);
    expect(underDeskGlow).toBeInstanceOf(THREE.Mesh);

    const eps = 1e-4;
    const hasVolumetricOverlap = (a: THREE.Box3, b: THREE.Box3): boolean =>
      Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x) > eps &&
      Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y) > eps &&
      Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z) > eps;

    // 1. Main top & wing top meet cleanly at X = 2.860 with zero volumetric overlap
    const mainTopBox = new THREE.Box3().setFromObject(mainTop!);
    const wingTopBox = new THREE.Box3().setFromObject(wingTop!);
    expect(hasVolumetricOverlap(mainTopBox, wingTopBox)).toBe(false);
    expect(mainTopBox.max.x).toBeCloseTo(2.86, 4);
    expect(wingTopBox.min.x).toBeCloseTo(2.86, 4);

    // 2. Modesty back sits strictly behind cantileverBody with no coplanar top or Z penetration
    const modestyBox = new THREE.Box3().setFromObject(modestyBack!);
    const bodyBox = new THREE.Box3().setFromObject(cantileverBody!);
    expect(hasVolumetricOverlap(modestyBox, bodyBox)).toBe(false);
    expect(modestyBox.min.z).toBeGreaterThan(bodyBox.max.z);
    expect(modestyBox.max.y).toBeLessThan(bodyBox.max.y);

    // 3. Every triangle of merged clara-underdesk-glow clears cantileverSupport cleanly (no overlap or coplanar Y = 0.190)
    const supportBox = new THREE.Box3().setFromObject(cantileverSupport!);
    const glowPos = underDeskGlow!.geometry.getAttribute('position');
    const v = new THREE.Vector3();
    for (let i = 0; i < glowPos.count; i++) {
      v.fromBufferAttribute(glowPos, i).applyMatrix4(underDeskGlow!.matrixWorld);
      const insideX = v.x > supportBox.min.x - eps && v.x < supportBox.max.x + eps;
      const insideZ = v.z > supportBox.min.z - eps && v.z < supportBox.max.z + eps;
      const insideOrCoplanarY = v.y >= supportBox.min.y - eps && v.y <= supportBox.max.y + eps;
      expect(
        insideX && insideZ && insideOrCoplanarY,
        `underDeskGlow vertex ${i} (${v.x.toFixed(3)}, ${v.y.toFixed(3)}, ${v.z.toFixed(3)}) overlaps cantileverSupport`,
      ).toBe(false);
    }

    built.dispose();
    textures.dispose();
  });
});

describe('Batch 2.5 — Underground Office Romance Easter Egg (perf × a11y)', () => {
  it('increases perf × a11y co-location in pantry/lounge during break mode while leaving dev-lead × artist as normal colleagues', () => {
    expect(ROMANCE_CP_IDS).toEqual([PERF_LOOP_ID, A11Y_LOOP_ID]);

    let sameClusterCount = 0;
    const totalSamples = 60;
    for (let i = 0; i < totalSamples; i++) {
      const f = resolveBreakFormation(i * 12, 100 + i * 7);
      const perfCluster = f.clusters.find((c) => c.members.some((m) => m.id === PERF_LOOP_ID));
      const a11yCluster = f.clusters.find((c) => c.members.some((m) => m.id === A11Y_LOOP_ID));
      if (perfCluster && a11yCluster && perfCluster === a11yCluster) {
        sameClusterCount += 1;
      }
    }
    // Elevated co-location vs uniform random (~10%), yet still varied (< 95%)
    expect(sameClusterCount).toBeGreaterThanOrEqual(15);
    expect(sameClusterCount).toBeLessThan(totalSamples);
  });

  it('routes perf × a11y clusters to secret-romance (2-person) or perf-vs-a11y cover-up (3-person) lines, all <= 22 chars', () => {
    const allCpLines = [
      ...CP_SECRET_ROMANCE_CONVERSATIONS,
      ...CP_COVERUP_CONVERSATIONS,
    ].flatMap((c) => c.lines);
    expect(allCpLines.length).toBeGreaterThanOrEqual(24);
    for (const line of allCpLines) {
      expect(line.length).toBeGreaterThan(0);
      expect(line.length).toBeLessThanOrEqual(22);
    }

    const secretSet = new Set(CP_SECRET_ROMANCE_CONVERSATIONS.flatMap((c) => c.lines));
    const coverupSet = new Set(CP_COVERUP_CONVERSATIONS.flatMap((c) => c.lines));

    let sawSecret = false;
    let sawCoverup = false;
    for (let seed = 1; seed <= 80 && (!sawSecret || !sawCoverup); seed++) {
      const f = resolveBreakFormation(0, seed);
      const cpCluster = f.clusters.find(
        (c) =>
          c.members.some((m) => m.id === PERF_LOOP_ID) &&
          c.members.some((m) => m.id === A11Y_LOOP_ID),
      );
      if (!cpCluster) continue;
      for (let tick = 0; tick < 6; tick++) {
        const perfState = computeBreakCharacterState(PERF_LOOP_ID, tick, seed);
        const a11yState = computeBreakCharacterState(A11Y_LOOP_ID, tick, seed);
        for (const b of [perfState?.bubble, a11yState?.bubble]) {
          if (!b) continue;
          if (cpCluster.members.length === 2 && secretSet.has(b)) sawSecret = true;
          if (cpCluster.members.length >= 3 && coverupSet.has(b)) sawCoverup = true;
        }
      }
    }
    expect(sawSecret).toBe(true);
    expect(sawCoverup).toBe(true);

    // Verify former pair (dev-lead × artist) never triggers secret-romance or cover-up pools
    const formerPairIds = ['bJ12_be9kYk', '5lVbOYZ1IK4'] as const;
    for (let seed = 1; seed <= 40; seed++) {
      for (let tick = 0; tick < 4; tick++) {
        const dState = computeBreakCharacterState(formerPairIds[0], tick, seed);
        const aState = computeBreakCharacterState(formerPairIds[1], tick, seed);
        if (dState?.isSpeaking && dState.bubble) {
          expect(secretSet.has(dState.bubble)).toBe(false);
          expect(coverupSet.has(dState.bubble)).toBe(false);
        }
        if (aState?.isSpeaking && aState.bubble) {
          expect(secretSet.has(aState.bubble)).toBe(false);
          expect(coverupSet.has(aState.bubble)).toBe(false);
        }
      }
    }
  });

  it('triggers subtle perf × a11y passerby eye-contact/light-wave in break mode (even when one is seated), disables in work mode, and does not treat dev-lead × artist as CP', () => {
    const makeActors = (idA: string, idB: string): PasserbyAgentSnapshot[] => [
      {
        id: idA,
        x: 0,
        z: 0,
        facingY: 0,
        currentSpeed: 0,
        isSeated: true,
      },
      {
        id: idB,
        x: CP_PASSERBY_PROXIMITY_M - 0.3,
        z: 0,
        facingY: Math.PI,
        currentSpeed: 0.9,
        isSeated: false,
      },
    ];

    const breakTracker = new PasserbyReactivityTracker();
    breakTracker.step(makeActors(PERF_LOOP_ID, A11Y_LOOP_ID), 10, 0.016, false, true);
    const scratchPerf = createMicroHabitScratch();
    const scratchA11y = createMicroHabitScratch();
    expect(breakTracker.readReactionInto(PERF_LOOP_ID, scratchPerf)).toBe(true);
    expect(breakTracker.readReactionInto(A11Y_LOOP_ID, scratchA11y)).toBe(true);

    // Work mode: instant override — CP passerby reactivity is strictly disabled
    const workTracker = new PasserbyReactivityTracker();
    workTracker.step(makeActors(PERF_LOOP_ID, A11Y_LOOP_ID), 10, 0.016, false, false);
    expect(workTracker.readReactionInto(PERF_LOOP_ID, createMicroHabitScratch())).toBe(false);
    expect(workTracker.readReactionInto(A11Y_LOOP_ID, createMicroHabitScratch())).toBe(false);

    // Former pair (dev-lead × artist) no longer gets CP seated/extended passerby treatment
    const formerTracker = new PasserbyReactivityTracker();
    formerTracker.step(makeActors('bJ12_be9kYk', '5lVbOYZ1IK4'), 10, 0.016, false, true);
    expect(formerTracker.readReactionInto('bJ12_be9kYk', createMicroHabitScratch())).toBe(false);
    expect(formerTracker.readReactionInto('5lVbOYZ1IK4', createMicroHabitScratch())).toBe(false);
  });

  it('includes secret_pantry_note and newyear_candy_share random office events with perf × a11y, zero handheld mugs, and <= 22 char bubbles', () => {
    expect(RANDOM_OFFICE_EVENT_IDS).toContain('secret_pantry_note');
    expect(RANDOM_OFFICE_EVENT_IDS).toContain('newyear_candy_share');

    for (const eventId of ['secret_pantry_note', 'newyear_candy_share'] as const) {
      const ev = buildRandomOfficeEvent(eventId, 1, 42, 15_000);
      expect(ev.participantIds).toContain(PERF_LOOP_ID);
      expect(ev.participantIds).toContain(A11Y_LOOP_ID);
      expect(ev.participantIds.length).toBeGreaterThanOrEqual(2);
      for (const hasCup of Object.values(ev.coffeeCupByParticipant)) {
        expect(hasCup).toBe(false);
      }
      const frame = evaluateRandomOfficeEventBeat(ev, 0);
      const overrides = Object.values(frame.overridesByCharId);
      expect(overrides.some((o) => o.isSpeaking && o.bubble)).toBe(true);
      for (const o of overrides) {
        expect(Boolean(o.hasCoffeeCup)).toBe(false);
        if (o.bubble) expect(o.bubble.length).toBeLessThanOrEqual(22);
      }
    }

    for (const line of getAllRandomEventBubbles()) {
      expect(line.length).toBeGreaterThan(0);
      expect(line.length).toBeLessThanOrEqual(22);
    }
  });
});

describe('Hidden One-Sided Office Crush Easter Egg (ops → sec)', () => {
  it('biases ops toward sec / pantry_corridor in break mode while keeping formation diversity', () => {
    expect(CRUSH_PAIR_IDS).toEqual([OPS_CHAR_ID, SEC_LOOP_ID]);

    let sameClusterCount = 0;
    let opsInPantryCount = 0;
    const totalSamples = 100;
    for (let i = 0; i < totalSamples; i++) {
      const f = resolveBreakFormation(i * 12, 200 + i * 11);
      const opsCluster = f.clusters.find((c) => c.members.some((m) => m.id === OPS_CHAR_ID));
      const secCluster = f.clusters.find((c) => c.members.some((m) => m.id === SEC_LOOP_ID));
      if (opsCluster && secCluster && opsCluster === secCluster) {
        sameClusterCount += 1;
      }
      if (opsCluster?.id === 'pantry_corridor') {
        opsInPantryCount += 1;
      }
    }
    // One-sided crush elevates co-occurrence (~18-28%) over uniform random (~10%) while staying varied
    expect(sameClusterCount).toBeGreaterThanOrEqual(16);
    expect(sameClusterCount).toBeLessThan(totalSamples);
    expect(opsInPantryCount).toBeGreaterThanOrEqual(14);
  });

  it('routes ops × sec cluster turns to awkward/oblivious crush banter and includes subtle coworker gossip (all <= 22 chars)', () => {
    const crushSet = new Set(OPS_SEC_CRUSH_CONVERSATIONS.flatMap((c) => c.lines));
    expect(OPS_SEC_CRUSH_CONVERSATIONS.length).toBeGreaterThanOrEqual(5);
    for (const line of crushSet) {
      expect(line.length).toBeGreaterThan(0);
      expect(line.length).toBeLessThanOrEqual(22);
    }

    let sawCrushDialogue = false;
    for (let seed = 1; seed <= 80 && !sawCrushDialogue; seed++) {
      const f = resolveBreakFormation(0, seed);
      const shared = f.clusters.find(
        (c) =>
          c.members.some((m) => m.id === OPS_CHAR_ID) &&
          c.members.some((m) => m.id === SEC_LOOP_ID),
      );
      if (!shared) continue;
      for (let tick = 0; tick < 12; tick++) {
        const opsState = computeBreakCharacterState(OPS_CHAR_ID, tick, seed);
        const secState = computeBreakCharacterState(SEC_LOOP_ID, tick, seed);
        if (opsState?.bubble && crushSet.has(opsState.bubble)) sawCrushDialogue = true;
        if (secState?.bubble && crushSet.has(secState.bubble)) sawCrushDialogue = true;
      }
    }
    expect(sawCrushDialogue).toBe(true);

    // Subtle coworker gossip about ops patrolling reception Wi-Fi
    const allBreakLines = [
      ...SOCIAL_BREAK_ZONES.flatMap((z) => z.conversations.flatMap((c) => c.lines)),
      ...BREAK_STROLL_BUBBLES,
    ];
    expect(allBreakLines.some((line) => line.includes('运维') && line.includes('前台'))).toBe(true);
  });

  it('triggers one-sided lingering glance ONLY on ops (not sec) at extended/seated range in break mode, and blocks through walls or work mode', () => {
    const makeActors = (opsX = CRUSH_PASSERBY_PROXIMITY_M - 0.25, opsZ = 0, secX = 0, secZ = 0): PasserbyAgentSnapshot[] => [
      {
        id: SEC_LOOP_ID,
        x: secX,
        z: secZ,
        facingY: 0,
        currentSpeed: 0,
        isSeated: true,
      },
      {
        id: OPS_CHAR_ID,
        x: opsX,
        z: opsZ,
        facingY: -Math.PI / 2,
        currentSpeed: 0.85,
        isSeated: false,
      },
    ];

    // Break mode: ops glances & lingers (waveWeight === 0), while seated sec stays oblivious
    const breakTracker = new PasserbyReactivityTracker();
    breakTracker.step(makeActors(), 10, 0.016, false, true);
    const scratchOps = createMicroHabitScratch();
    const scratchSec = createMicroHabitScratch();
    expect(breakTracker.readReactionInto(OPS_CHAR_ID, scratchOps)).toBe(true);
    expect(scratchOps.waveWeight).toBe(0);
    expect(breakTracker.readReactionInto(SEC_LOOP_ID, scratchSec)).toBe(false);

    // Work mode: disabled immediately
    const workTracker = new PasserbyReactivityTracker();
    workTracker.step(makeActors(), 10, 0.016, false, false);
    expect(workTracker.readReactionInto(OPS_CHAR_ID, createMicroHabitScratch())).toBe(false);
    expect(workTracker.readReactionInto(SEC_LOOP_ID, createMicroHabitScratch())).toBe(false);

    // Blocked by meeting-room glass partition (z = -0.75 between z = -1.2 and z = -0.2 at x = 1.0)
    const wallTracker = new PasserbyReactivityTracker();
    wallTracker.step(makeActors(1.0, -0.2, 1.0, -1.2), 10, 0.016, false, true);
    expect(wallTracker.readReactionInto(OPS_CHAR_ID, createMicroHabitScratch())).toBe(false);
  });

  it('keeps ops solo crush thoughts in calm non-talking poses with zero mugs and <= 22 chars', () => {
    const soloSet = new Set(OPS_CRUSH_SOLO_THOUGHTS);
    expect(OPS_CRUSH_SOLO_THOUGHTS.length).toBeGreaterThanOrEqual(6);
    for (const thought of OPS_CRUSH_SOLO_THOUGHTS) {
      expect(thought.length).toBeGreaterThan(0);
      expect(thought.length).toBeLessThanOrEqual(22);
    }

    let sawOpsSolo = false;
    for (let seed = 1; seed <= 120 && !sawOpsSolo; seed++) {
      const f = resolveBreakFormation(0, seed);
      if (!f.strollers.some((s) => s.id === OPS_CHAR_ID)) continue;
      sawOpsSolo = true;
      for (let tick = 0; tick < 8; tick++) {
        const state = computeBreakCharacterState(OPS_CHAR_ID, tick, seed);
        expect(state).not.toBeNull();
        expect(state!.hasCoffeeCup).toBe(false);
        expect(['idle', 'stretch']).toContain(state!.station.pose);
        expect(state!.station.pose).not.toBe('chat_talk');
        expect(state!.station.pose).not.toBe('present_discuss');
        expect(state!.station.pose).not.toBe('celebrate');
        expect(soloSet.has(state!.bubble ?? '')).toBe(true);
        // Verify rig clip selection never triggers talking gestures when solo
        expect(selectOfficeAnimClip(state!.station.pose, 'male', 0, false, false)).toBe('Idle_Loop');
      }
    }
    expect(sawOpsSolo).toBe(true);
  });
});

describe('Batch 2.5 — Lightweight New Year Festive Atmosphere', () => {
  it('adds static New Year 3D decor with 0 shadow casters, 0 new lights, and supports reducedMotion ambient updates', () => {
    const textures = createOfficeScreenTextures();
    const built = buildOfficeScene(textures);

    const decor = built.root.getObjectByName('newyear-festive-decor');
    expect(decor).toBeDefined();

    let decorShadowCasters = 0;
    let decorLights = 0;
    decor?.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.castShadow) decorShadowCasters += 1;
      if (obj instanceof THREE.Light) decorLights += 1;
    });
    expect(decorShadowCasters).toBe(0);
    expect(decorLights).toBe(0);

    for (const name of [
      'newyear-lanterns-instanced',
      'newyear-fairy-lights-instanced',
      'newyear-reception-decor',
      'newyear-lounge-kumquat',
      'newyear-pantry-decor',
    ]) {
      expect(built.root.getObjectByName(name), `${name} should exist`).toBeDefined();
    }

    expect(() => built.updateAmbient(1.5, true, true, false)).not.toThrow();
    expect(() => built.updateAmbient(1.5, true, true, true)).not.toThrow();

    built.dispose();
    textures.dispose();
  });

  it('triggers event-driven wall-screen redraws only when isBreakMode toggles (strict dirty-checking)', () => {
    const textures = createOfficeScreenTextures();

    const workSnap = { ...DEFAULT_WALL_SCREENS_SNAPSHOT, isBreakMode: false };
    const breakSnap = { ...DEFAULT_WALL_SCREENS_SNAPSHOT, isBreakMode: true };

    expect(computeProductWallSignature(workSnap)).not.toBe(
      computeProductWallSignature(breakSnap),
    );
    expect(computeMeetingTvSignature(workSnap)).not.toBe(
      computeMeetingTvSignature(breakSnap),
    );
    expect(computePerfWallSignature(workSnap)).not.toBe(
      computePerfWallSignature(breakSnap),
    );

    const first = textures.syncWallScreens(workSnap);
    const repeatWork = textures.syncWallScreens(workSnap);
    expect(repeatWork).toEqual({ productWall: false, meetingTv: false, perfWall: false });

    const toBreak = textures.syncWallScreens(breakSnap);
    expect(toBreak).toEqual({ productWall: true, meetingTv: true, perfWall: true });

    const repeatBreak = textures.syncWallScreens(breakSnap);
    expect(repeatBreak).toEqual({ productWall: false, meetingTv: false, perfWall: false });

    expect(typeof first.productWall).toBe('boolean');
    textures.dispose();
  });

  it('includes New Year banter and coworker gossip in break dialogue pools (all <= 22 chars)', () => {
    const allBreakLines = [
      ...SOCIAL_BREAK_ZONES.flatMap((z) => z.conversations.flatMap((c) => c.lines)),
      ...BREAK_STROLL_BUBBLES,
    ];

    const hasNewYearLine = allBreakLines.some(
      (line) => line.includes('新年') || line.includes('灯笼') || line.includes('年糖') || line.includes('金桔'),
    );
    const hasGossipLine = allBreakLines.some(
      (line) => line.includes('悄悄') || line.includes('偷偷') || line.includes('留甜点') || line.includes('眼色'),
    );

    expect(hasNewYearLine).toBe(true);
    expect(hasGossipLine).toBe(true);
    for (const line of allBreakLines) {
      expect(line.length).toBeLessThanOrEqual(22);
    }
  });
});

function createMinimalRigSceneForSoloTest(): {
  scene: THREE.Group;
  clips: Map<OfficeAnimClipName, THREE.AnimationClip>;
} {
  const scene = new THREE.Group();
  const rootBone = new THREE.Bone();
  rootBone.name = 'mixamorigHips';
  const spine = new THREE.Bone();
  spine.name = 'mixamorigSpine';
  const head = new THREE.Bone();
  head.name = 'mixamorigHead';
  rootBone.add(spine);
  spine.add(head);
  scene.add(rootBone);

  const clipNames: OfficeAnimClipName[] = [
    'Idle_Loop',
    'Walk_Loop',
    'Walk_Formal_Loop',
    'Idle_Talking_Loop',
    'Sitting_Idle_Loop',
    'Sitting_Talking_Loop',
    'Sitting_Stretch_Loop',
    'Interact',
    'Dance_Loop',
  ];
  const clips = new Map<OfficeAnimClipName, THREE.AnimationClip>();
  for (const name of clipNames) {
    const track = new THREE.QuaternionKeyframeTrack(
      'mixamorigSpine.quaternion',
      [0, 1],
      [0, 0, 0, 1, 0, 0, 0, 1],
    );
    clips.set(name, new THREE.AnimationClip(name, 1, [track]));
  }
  return { scene, clips };
}

describe('Batch 2.5 — Strict "No Solo Talking Gestures" Rule (Never Talk to Air)', () => {
  it('downgrades chat_talk, present_discuss, and seated celebrate to non-talking clips when solo across all genders', () => {
    for (const gender of ['female', 'male'] as const) {
      // Standing solo character — even with chat_talk or present_discuss input — must resolve to Idle_Loop
      expect(selectOfficeAnimClip('chat_talk', gender, 0, false, false)).toBe('Idle_Loop');
      expect(selectOfficeAnimClip('present_discuss', gender, 0, false, false)).toBe('Idle_Loop');
      expect(selectOfficeAnimClip('idle', gender, 0, false, false)).toBe('Idle_Loop');

      // Seated solo character — even with chat_talk, present_discuss, or celebrate — must resolve to Sitting_Idle_Loop
      expect(selectOfficeAnimClip('chat_talk', gender, 0, true, false)).toBe('Sitting_Idle_Loop');
      expect(selectOfficeAnimClip('present_discuss', gender, 0, true, false)).toBe(
        'Sitting_Idle_Loop',
      );
      expect(selectOfficeAnimClip('celebrate', gender, 0, true, false)).toBe('Sitting_Idle_Loop');
      expect(selectOfficeAnimClip('idle', gender, 0, true, false)).toBe('Sitting_Idle_Loop');

      // With a real conversation partner present, talking clips still work normally
      expect(selectOfficeAnimClip('chat_talk', gender, 0, false, true)).toBe('Idle_Talking_Loop');
      expect(selectOfficeAnimClip('present_discuss', gender, 0, false, true)).toBe(
        'Idle_Talking_Loop',
      );
      expect(selectOfficeAnimClip('chat_talk', gender, 0, true, true)).toBe('Sitting_Talking_Loop');
    }

    expect(resolveNonSoloPose('chat_talk', false)).toBe('idle');
    expect(resolveNonSoloPose('present_discuss', false)).toBe('idle');
    expect(resolveNonSoloPose('chat_talk', true)).toBe('chat_talk');
    expect(resolveNonSoloPose('present_discuss', true)).toBe('present_discuss');
  });

  it('requires an actual nearby non-typing partner in world space before permitting talking clips', () => {
    // 1. Solo character alone at reception / lounge / pantry / corner (nearest person > 3.25m away)
    const soloCorner: ConversationPartnerSnapshot[] = [
      { id: 'yEfP99g5IZw', x: -7.1, z: -3.6, currentSpeed: 0, pose: 'present_discuss' },
      { id: 'KLtMgzvhtP8', x: -4.8, z: 1.92, currentSpeed: 0, pose: 'idle' },
    ];
    expect(hasNearbyConversationPartner(soloCorner, 0)).toBe(false);

    // 2. Character standing near a colleague who is silently seated typing at their desk (`sit_type`)
    const nearDeskWorker: ConversationPartnerSnapshot[] = [
      { id: '6q03Q_Kh-H4', x: 6.1, z: 0.35, currentSpeed: 0, pose: 'present_discuss' },
      { id: '5lVbOYZ1IK4', x: 5.85, z: 3.43, currentSpeed: 0, pose: 'sit_type' },
    ];
    expect(hasNearbyConversationPartner(nearDeskWorker, 0)).toBe(false);

    // 3. Multi-person lounge cluster (sofa-to-chair across coffee table at 2.90m)
    const loungePair: ConversationPartnerSnapshot[] = [
      { id: 'nOMWV1Hacco', x: -9.58, z: 0.36, currentSpeed: 0, pose: 'chat_talk' },
      { id: 'bJ12_be9kYk', x: -6.75, z: 1.0, currentSpeed: 0, pose: 'chat_listen' },
    ];
    expect(hasNearbyConversationPartner(loungePair, 0)).toBe(true);
    expect(hasNearbyConversationPartner(loungePair, 1)).toBe(true);

    // 4. Close pass-by encounter vs fast-walking colleague outside close encounter range
    const closePassby: ConversationPartnerSnapshot[] = [
      { id: 'bJ12_be9kYk', x: 6.2, z: 2.0, currentSpeed: 0, pose: 'chat_talk' },
      { id: '5lVbOYZ1IK4', x: 7.5, z: 2.0, currentSpeed: 1.0, pose: 'walk' },
    ];
    expect(hasNearbyConversationPartner(closePassby, 0)).toBe(true);

    const distantWalker: ConversationPartnerSnapshot[] = [
      { id: 'bJ12_be9kYk', x: 6.2, z: 2.0, currentSpeed: 0, pose: 'chat_talk' },
      { id: '5lVbOYZ1IK4', x: 9.0, z: 2.0, currentSpeed: 1.0, pose: 'walk' },
    ];
    expect(hasNearbyConversationPartner(distantWalker, 0)).toBe(false);
  });

  it('guarantees all 11 character GLB rigs resolve solo chat_talk/present_discuss to Idle_Loop or Sitting_Idle_Loop (never *_Talking_Loop)', () => {
    const allRoles = Object.keys(FLAGSHIP_CHARACTER_CONFIGS) as HumanRoleKey[];
    expect(allRoles).toHaveLength(11);

    for (const role of allRoles) {
      const cfg = FLAGSHIP_CHARACTER_CONFIGS[role]!;
      const { scene, clips } = createMinimalRigSceneForSoloTest();
      const adapter = new GlbSkinnedRigAdapter(
        `test-${role}`,
        'permanent',
        cfg,
        scene,
        { scene: new THREE.Group(), clips: Array.from(clips.values()) },
      );

      // Solo standing with chat_talk and present_discuss (simulating solo speech bubble / status text)
      adapter.updatePose('chat_talk', 0, 1.0, 0.033, false, false, {
        isSeated: false,
        hasConversationPartner: false,
      });
      expect(adapter.getActiveClipName()).toBe('Idle_Loop');
      expect(adapter.getActiveClipName()).not.toContain('Talking');

      adapter.updatePose('present_discuss', 0, 1.5, 0.033, false, false, {
        isSeated: false,
        hasConversationPartner: false,
      });
      expect(adapter.getActiveClipName()).toBe('Idle_Loop');
      expect(adapter.getActiveClipName()).not.toContain('Talking');

      // Solo seated with chat_talk and present_discuss
      adapter.updatePose('chat_talk', 0, 2.0, 0.033, false, false, {
        isSeated: true,
        hasConversationPartner: false,
      });
      expect(adapter.getActiveClipName()).toBe('Sitting_Idle_Loop');
      expect(adapter.getActiveClipName()).not.toContain('Talking');

      adapter.updatePose('present_discuss', 0, 2.5, 0.033, false, false, {
        isSeated: true,
        hasConversationPartner: false,
      });
      expect(adapter.getActiveClipName()).toBe('Sitting_Idle_Loop');
      expect(adapter.getActiveClipName()).not.toContain('Talking');

      // With a nearby partner, talking clips are allowed
      adapter.updatePose('chat_talk', 0, 3.0, 0.033, false, false, {
        isSeated: true,
        hasConversationPartner: true,
      });
      expect(adapter.getActiveClipName()).toBe('Sitting_Talking_Loop');

      adapter.dispose();
    }
  });

  it('suppresses solo idle wave gestures when no conversation partner is nearby', () => {
    const scratch = createMicroHabitScratch();
    for (const role of ['clara', 'sec', 'artist', 'pm', 'a11y'] as const) {
      let maxSoloWave = 0;
      for (let t = 0; t < 15; t += 0.25) {
        computeIndividualMicroHabitInto(
          `solo-${role}`,
          role,
          t,
          'idle',
          true, // even with a solo status/thought bubble overhead
          0,
          false,
          scratch,
          false,
        );
        if (scratch.waveWeight > maxSoloWave) {
          maxSoloWave = scratch.waveWeight;
        }
      }
      expect(maxSoloWave).toBe(0);
    }
  });
});

describe('Batch 3 — Lounge Sofa / Accent-Chair Relaxed Seated Pose (No Air-Typing Away From Desks)', () => {
  it('identifies lounge sofa and accent chair seats while excluding workstation chairs', () => {
    // Lounge velvet sofa slots & lounge accent chair
    expect(isLoungeSeatPosition({ x: -9.58, z: 0.36 })).toBe(true);
    expect(isLoungeSeatPosition({ x: -9.58, z: 1.62 })).toBe(true);
    expect(isLoungeSeatPosition({ x: -6.75, z: 1.0 })).toBe(true);

    // Workstation chairs (Clara, Dev Lead, A11y, Artist, Reception) remain workstation seats
    expect(isLoungeSeatPosition({ x: 1.85, z: 1.18 })).toBe(false);
    expect(isLoungeSeatPosition({ x: -2.7, z: 4.38 })).toBe(false);
    expect(isLoungeSeatPosition({ x: 1.95, z: 4.58 })).toBe(false);
    expect(isLoungeSeatPosition({ x: 5.85, z: 4.58 })).toBe(false);
    expect(isLoungeSeatPosition({ x: 9.05, z: 4.58 })).toBe(false);
  });

  it('selects Sitting_Relaxed_Loop on lounge seats for idle/listening/solo-downgraded poses while keeping workstation Sitting_Idle_Loop untouched', () => {
    for (const gender of ['female', 'male'] as const) {
      // Lounge seated idle, listening, sip_coffee, and solo-downgraded talk use Sitting_Relaxed_Loop
      expect(selectOfficeAnimClip('idle', gender, 0, true, false, true)).toBe(
        'Sitting_Relaxed_Loop',
      );
      expect(selectOfficeAnimClip('chat_listen', gender, 0, true, true, true)).toBe(
        'Sitting_Relaxed_Loop',
      );
      expect(selectOfficeAnimClip('sip_coffee', gender, 0, true, false, true)).toBe(
        'Sitting_Relaxed_Loop',
      );
      expect(selectOfficeAnimClip('chat_talk', gender, 0, true, false, true)).toBe(
        'Sitting_Relaxed_Loop',
      );
      // Lounge seated active chat_talk WITH a partner still uses Sitting_Talking_Loop
      expect(selectOfficeAnimClip('chat_talk', gender, 0, true, true, true)).toBe(
        'Sitting_Talking_Loop',
      );

      // Workstation seated idle/sit_type remains untouched (Sitting_Idle_Loop)
      expect(selectOfficeAnimClip('sit_type', gender, 0, true, false, false)).toBe(
        'Sitting_Idle_Loop',
      );
      expect(selectOfficeAnimClip('idle', gender, 0, true, false, false)).toBe(
        'Sitting_Idle_Loop',
      );
    }
  });

  it('ensures all 11 flagship GLB rigs play Sitting_Relaxed_Loop when seated idle/listening on lounge seats', () => {
    const allRoles = Object.keys(FLAGSHIP_CHARACTER_CONFIGS) as HumanRoleKey[];
    expect(allRoles).toHaveLength(11);

    for (const role of allRoles) {
      const cfg = FLAGSHIP_CHARACTER_CONFIGS[role]!;
      const { scene, clips } = createMinimalRigSceneForSoloTest();
      const adapter = new GlbSkinnedRigAdapter(
        `lounge-${role}`,
        'permanent',
        cfg,
        scene,
        { scene: new THREE.Group(), clips: Array.from(clips.values()) },
      );

      adapter.updatePose('chat_listen', 0, 1.0, 0.033, false, false, {
        isSeated: true,
        hasConversationPartner: true,
        isLoungeSeat: true,
      });
      expect(adapter.getActiveClipName()).toBe('Sitting_Relaxed_Loop');

      adapter.updatePose('idle', 0, 1.5, 0.033, false, false, {
        isSeated: true,
        hasConversationPartner: false,
        isLoungeSeat: true,
      });
      expect(adapter.getActiveClipName()).toBe('Sitting_Relaxed_Loop');

      // Workstation seated idle remains Sitting_Idle_Loop
      adapter.updatePose('sit_type', 0, 2.0, 0.033, false, false, {
        isSeated: true,
        hasConversationPartner: false,
        isLoungeSeat: false,
      });
      expect(adapter.getActiveClipName()).toBe('Sitting_Idle_Loop');

      adapter.dispose();
    }
  });
});

describe('Batch 4 — Solo-Gesturing Hardening, Wall-Aware Line of Sight & 11-GLB Seated Hand Calibration', () => {
  it('never maps standing stretch to Interact and guards standing celebrate when solo', () => {
    for (const gender of ['female', 'male'] as const) {
      // Standing stretch must never resolve to Interact (waving/presenting gesture)
      expect(selectOfficeAnimClip('stretch', gender, 0, false, false)).toBe('Idle_Loop');
      expect(selectOfficeAnimClip('stretch', gender, 0, false, true)).toBe('Idle_Loop');
      expect(selectOfficeAnimClip('stretch', gender, 0, false, false)).not.toBe('Interact');
      expect(selectOfficeAnimClip('stretch', gender, 0, false, true)).not.toBe('Interact');
      // Seated stretch remains Sitting_Stretch_Loop
      expect(selectOfficeAnimClip('stretch', gender, 0, true, false)).toBe('Sitting_Stretch_Loop');

      // Standing celebrate must downgrade to Idle_Loop when solo, and allow Dance_Loop with a partner
      expect(selectOfficeAnimClip('celebrate', gender, 0, false, false)).toBe('Idle_Loop');
      expect(selectOfficeAnimClip('celebrate', gender, 0, false, true)).toBe('Dance_Loop');
    }

    expect(resolveNonSoloPose('celebrate', false)).toBe('idle');
    expect(resolveNonSoloPose('celebrate', true)).toBe('celebrate');
  });

  it('blocks wall-separated characters across glass partitions & perf-wall while preserving same-room clusters', () => {
    // 1. Inside vs outside glass meeting room (across meeting-wall-left at x ∈ [-1.65, -1.45], z ∈ [-5.8, -0.6])
    const acrossLeftGlass: ConversationPartnerSnapshot[] = [
      { id: 'inside-mtg', x: -0.9, z: -2.6, currentSpeed: 0, pose: 'chat_talk' },
      { id: 'outside-west', x: -2.2, z: -2.6, currentSpeed: 0, pose: 'idle' },
    ];
    expect(hasNearbyConversationPartner(acrossLeftGlass, 0)).toBe(false);
    expect(hasNearbyConversationPartner(acrossLeftGlass, 1)).toBe(false);

    // 2. Inside vs outside glass meeting room (across meeting-wall-front-right at x ∈ [0.2, 4.25], z ∈ [-0.7, -0.5])
    const acrossFrontGlass: ConversationPartnerSnapshot[] = [
      { id: 'inside-mtg', x: 1.8, z: -1.4, currentSpeed: 0, pose: 'chat_talk' },
      { id: 'outside-south', x: 1.8, z: 0.35, currentSpeed: 0, pose: 'idle' },
    ];
    expect(hasNearbyConversationPartner(acrossFrontGlass, 0)).toBe(false);
    expect(hasNearbyConversationPartner(acrossFrontGlass, 1)).toBe(false);

    // 3. Inside vs outside glass meeting room (across meeting-wall-right at x ∈ [4.25, 4.45], z ∈ [-5.8, -0.6])
    const acrossRightGlass: ConversationPartnerSnapshot[] = [
      { id: 'inside-mtg', x: 3.4, z: -2.6, currentSpeed: 0, pose: 'present_discuss' },
      { id: 'outside-east', x: 5.1, z: -2.6, currentSpeed: 0, pose: 'idle' },
    ];
    expect(hasNearbyConversationPartner(acrossRightGlass, 0)).toBe(false);

    // 4. Across perf-wall (x ∈ [4.9, 7.3], z ∈ [-2.15, -1.75])
    const acrossPerfWall: ConversationPartnerSnapshot[] = [
      { id: 'north-of-perf', x: 6.1, z: -2.7, currentSpeed: 0, pose: 'chat_talk' },
      { id: 'south-of-perf', x: 6.1, z: -0.6, currentSpeed: 0, pose: 'idle' },
    ];
    expect(hasNearbyConversationPartner(acrossPerfWall, 0)).toBe(false);

    // 5. Same-room clusters still return true:
    // Lounge sofa-to-chair
    const loungeSameRoom: ConversationPartnerSnapshot[] = [
      { id: 'sofa', x: -9.58, z: 0.36, currentSpeed: 0, pose: 'chat_talk' },
      { id: 'chair', x: -6.75, z: 1.0, currentSpeed: 0, pose: 'chat_listen' },
    ];
    expect(hasNearbyConversationPartner(loungeSameRoom, 0)).toBe(true);

    // Inside meeting room pair
    const insideMeetingPair: ConversationPartnerSnapshot[] = [
      { id: 'mtg-a', x: 0.7, z: -4.05, currentSpeed: 0, pose: 'chat_talk' },
      { id: 'mtg-b', x: 2.3, z: -1.95, currentSpeed: 0, pose: 'chat_listen' },
    ];
    expect(hasNearbyConversationPartner(insideMeetingPair, 0)).toBe(true);

    // Whiteboard & pantry clusters
    const whiteboardPair: ConversationPartnerSnapshot[] = [
      { id: 'wb-a', x: -7.1, z: -3.6, currentSpeed: 0, pose: 'present_discuss' },
      { id: 'wb-b', x: -5.6, z: -3.4, currentSpeed: 0, pose: 'chat_listen' },
    ];
    expect(hasNearbyConversationPartner(whiteboardPair, 0)).toBe(true);

    const pantryPair: ConversationPartnerSnapshot[] = [
      { id: 'pantry-a', x: 9.4, z: -0.6, currentSpeed: 0, pose: 'chat_talk' },
      { id: 'pantry-b', x: 8.1, z: -0.4, currentSpeed: 0, pose: 'chat_listen' },
    ];
    expect(hasNearbyConversationPartner(pantryPair, 0)).toBe(true);
  });

  it('blocks PasserbyReactivityTracker waves through glass walls, behind a character back, and clears promptly when leaving range or crossing a wall', () => {
    const scratch = createMicroHabitScratch();

    // 1. Glass wall separates stationary character inside meeting room from walker outside
    const wallTracker = new PasserbyReactivityTracker();
    const acrossGlassAgents: PasserbyAgentSnapshot[] = [
      { id: 'inside', x: 1.5, z: -1.1, facingY: 0, currentSpeed: 0, isSeated: false },
      { id: 'outside', x: 1.5, z: -0.1, facingY: Math.PI, currentSpeed: 1.1, isSeated: false },
    ];
    wallTracker.step(acrossGlassAgents, 1.0, 0.016, false, true);
    wallTracker.step(acrossGlassAgents, 1.4, 0.1, false, true);
    scratch.waveWeight = 0;
    expect(wallTracker.readReactionInto('inside', scratch)).toBe(false);
    expect(scratch.waveWeight).toBe(0);

    // 2. Passerby walking behind stationary character's back (facing +Z, passerby at -Z)
    const fovTracker = new PasserbyReactivityTracker();
    const behindBackAgents: PasserbyAgentSnapshot[] = [
      { id: 'stationary', x: 1.0, z: 2.0, facingY: 0, currentSpeed: 0, isSeated: false },
      { id: 'behind-walker', x: 1.0, z: 0.9, facingY: Math.PI, currentSpeed: 1.1, isSeated: false },
    ];
    fovTracker.step(behindBackAgents, 2.0, 0.016, false, true);
    fovTracker.step(behindBackAgents, 2.4, 0.1, false, true);
    scratch.waveWeight = 0;
    expect(fovTracker.readReactionInto('stationary', scratch)).toBe(false);
    expect(scratch.waveWeight).toBe(0);

    // 3. Valid face-to-face passby triggers wave, then immediately clears once passerby goes behind glass wall
    const decayTracker = new PasserbyReactivityTracker();
    const openCorridorPair: PasserbyAgentSnapshot[] = [
      { id: 'a', x: 1.5, z: 0.3, facingY: Math.PI, currentSpeed: 0, isSeated: false },
      { id: 'b', x: 1.5, z: -0.35, facingY: 0, currentSpeed: 1.1, isSeated: false },
    ];
    decayTracker.step(openCorridorPair, 3.0, 0.016, false, true);
    for (let k = 1; k <= 5; k++) {
      decayTracker.step(openCorridorPair, 3.0 + k * 0.1, 0.1, false, true);
    }
    scratch.waveWeight = 0;
    expect(decayTracker.readReactionInto('a', scratch)).toBe(true);
    expect(scratch.waveWeight).toBeGreaterThan(0.3);

    // Move B behind meeting-wall-front-right (z = -1.1) -> reaction clears promptly
    const behindWallPair: PasserbyAgentSnapshot[] = [
      { id: 'a', x: 1.5, z: 0.3, facingY: Math.PI, currentSpeed: 0, isSeated: false },
      { id: 'b', x: 1.5, z: -1.1, facingY: 0, currentSpeed: 1.1, isSeated: false },
    ];
    decayTracker.step(behindWallPair, 3.55, 0.05, false, true);
    scratch.waveWeight = 0;
    expect(decayTracker.readReactionInto('a', scratch)).toBe(false);
    expect(scratch.waveWeight).toBe(0);

    // 4. Valid passby that leaves range (> 1.44 * proxSq) clears waveWeight promptly
    const rangeTracker = new PasserbyReactivityTracker();
    const closePair: PasserbyAgentSnapshot[] = [
      { id: 'a2', x: 0.0, z: 2.0, facingY: Math.PI / 2, currentSpeed: 0, isSeated: false },
      { id: 'b2', x: 1.0, z: 2.0, facingY: -Math.PI / 2, currentSpeed: 1.1, isSeated: false },
    ];
    rangeTracker.step(closePair, 5.0, 0.016, false, true);
    for (let k = 1; k <= 5; k++) {
      rangeTracker.step(closePair, 5.0 + k * 0.1, 0.1, false, true);
    }
    scratch.waveWeight = 0;
    expect(rangeTracker.readReactionInto('a2', scratch)).toBe(true);
    expect(scratch.waveWeight).toBeGreaterThan(0.3);

    const farPair: PasserbyAgentSnapshot[] = [
      { id: 'a2', x: 0.0, z: 2.0, facingY: Math.PI / 2, currentSpeed: 0, isSeated: false },
      { id: 'b2', x: 3.0, z: 2.0, facingY: -Math.PI / 2, currentSpeed: 1.1, isSeated: false },
    ];
    rangeTracker.step(farPair, 5.55, 0.05, false, true);
    scratch.waveWeight = 0;
    expect(rangeTracker.readReactionInto('a2', scratch)).toBe(false);
    expect(scratch.waveWeight).toBe(0);
  });

  it('suppresses solo conversation speaking bubbles when talking poses downgrade to idle while preserving genuine non-conversation solo bubbles', () => {
    // Solo downgraded chat_talk & present_discuss suppress conversation speaking + bubble
    expect(resolveEffectiveSpeakingOverlay('chat_talk', false, true, true)).toEqual({
      isSpeaking: false,
      showBubble: false,
      suppressedSoloConversation: true,
    });
    expect(resolveEffectiveSpeakingOverlay('present_discuss', false, true, true)).toEqual({
      isSpeaking: false,
      showBubble: false,
      suppressedSoloConversation: true,
    });

    // With a real partner, conversation speaking + bubble remain active
    expect(resolveEffectiveSpeakingOverlay('chat_talk', true, true, true)).toEqual({
      isSpeaking: true,
      showBubble: true,
      suppressedSoloConversation: false,
    });

    // Genuine non-conversation solo status/thought bubbles (idle, sit_type, sip_coffee) are preserved
    expect(resolveEffectiveSpeakingOverlay('idle', false, true, true)).toEqual({
      isSpeaking: true,
      showBubble: true,
      suppressedSoloConversation: false,
    });
    expect(resolveEffectiveSpeakingOverlay('sit_type', false, false, true)).toEqual({
      isSpeaking: false,
      showBubble: true,
      suppressedSoloConversation: false,
    });

    // Verify dirty-checked DOM synchronization hides suppressed bubble & removes .is-speaking class
    const btn = document.createElement('button');
    btn.className = 'office-3d-tag is-speaking';
    const bubble = document.createElement('span');
    bubble.className = 'office-3d-bubble';
    bubble.textContent = 'Solo chat line';
    btn.appendChild(bubble);

    const cache: TagDomStyleCache = {
      x: 0,
      y: 0,
      initialized: true,
      lastTransform: '',
      lastVisible: true,
      lastEl: btn,
    };

    syncOverlaySpeakingDom(btn, cache, false, false);
    expect(btn.classList.contains('is-speaking')).toBe(false);
    expect(bubble.style.display).toBe('none');

    // Restoring when partner arrives re-enables class and bubble cleanly
    syncOverlaySpeakingDom(btn, cache, true, true);
    expect(btn.classList.contains('is-speaking')).toBe(true);
    expect(bubble.style.display).toBe('');
  });

  it('calibrates Sitting_Relaxed_Loop world-space hand-to-thigh proximity across all 11 real Mixamo GLB rigs (no floating, no clipping)', async () => {
    interface MinimalFs {
      readFileSync(p: string): Uint8Array;
    }
    interface MinimalPath {
      resolve(...paths: string[]): string;
    }
    const fsSpecifier = 'node:fs';
    const pathSpecifier = 'node:path';
    const [fs, path] = (await Promise.all([
      import(/* @vite-ignore */ fsSpecifier),
      import(/* @vite-ignore */ pathSpecifier),
    ])) as [MinimalFs, MinimalPath];
    const cwd = (globalThis as { process?: { cwd?: () => string } }).process?.cwd?.() ?? '.';

    interface GltfNodeJson {
      name?: string;
      children?: number[];
      translation?: [number, number, number];
      rotation?: [number, number, number, number];
      scale?: [number, number, number];
    }
    interface GltfJson {
      scene?: number;
      scenes?: Array<{ nodes?: number[] }>;
      nodes?: GltfNodeJson[];
    }

    const loadRealGlbRig = (fileName: string): THREE.Group => {
      const raw = fs.readFileSync(path.resolve(cwd, 'public/models/characters', fileName));
      const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
      const jsonLen = view.getUint32(12, true);
      const gltf = JSON.parse(
        new TextDecoder('utf-8').decode(raw.subarray(20, 20 + jsonLen)),
      ) as GltfJson;
      const nodes = (gltf.nodes ?? []).map((n, idx) => {
        const obj = new THREE.Bone();
        obj.name = n.name ?? `node_${idx}`;
        if (n.translation) obj.position.fromArray(n.translation);
        if (n.rotation) obj.quaternion.fromArray(n.rotation);
        if (n.scale) obj.scale.fromArray(n.scale);
        return obj;
      });
      (gltf.nodes ?? []).forEach((n, idx) => {
        if (n.children) {
          for (const childIdx of n.children) {
            nodes[idx].add(nodes[childIdx]);
          }
        }
      });
      const root = new THREE.Group();
      const rootIndices = gltf.scenes?.[gltf.scene ?? 0]?.nodes ?? [];
      for (const r of rootIndices) root.add(nodes[r]);
      root.updateMatrixWorld(true);
      return root;
    };

    const closestOnSegment = (p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) => {
      const ab = b.clone().sub(a);
      const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / Math.max(1e-6, ab.lengthSq())));
      return { pt: a.clone().addScaledVector(ab, t), t };
    };

    const suites = [
      { role: 'clara', file: 'clara.glb', build: (r: THREE.Object3D) => buildRoleCustomClips('clara', r) },
      { role: 'dev-lead', file: 'dev-lead.glb', build: (r: THREE.Object3D) => buildRoleCustomClips('dev-lead', r) },
      { role: 'dev-eng', file: 'dev-eng.glb', build: (r: THREE.Object3D) => buildRoleCustomClips('dev-eng', r) },
      { role: 'pm', file: 'pm.glb', build: (r: THREE.Object3D) => buildRoleCustomClips('pm', r) },
      { role: 'qa-lead', file: 'qa-lead.glb', build: (r: THREE.Object3D) => buildRoleCustomClips('qa-lead', r) },
      { role: 'qa-eng', file: 'qa-eng.glb', build: (r: THREE.Object3D) => buildRoleCustomClips('qa-eng', r) },
      { role: 'ops', file: 'ops.glb', build: (r: THREE.Object3D) => buildRoleCustomClips('ops', r) },
      { role: 'a11y', file: 'a11y.glb', build: (r: THREE.Object3D) => buildRoleCustomClips('a11y', r) },
      { role: 'artist', file: 'artist.glb', build: (r: THREE.Object3D) => buildRoleCustomClips('artist', r) },
      { role: 'perf', file: 'perf.glb', build: (r: THREE.Object3D) => buildRoleCustomClips('perf', r) },
      { role: 'sec', file: 'receptionist.glb', build: (r: THREE.Object3D) => buildRoleCustomClips('sec', r) },
    ] as const;

    expect(suites).toHaveLength(11);

    for (const { role, file, build } of suites) {
      const root = loadRealGlbRig(file);
      const clips = build(root);
      const relaxedClip = clips.get('Sitting_Relaxed_Loop')!;
      const talkingClip = clips.get('Sitting_Talking_Loop')!;
      const stretchClip = clips.get('Sitting_Stretch_Loop')!;
      expect(relaxedClip, `${role} missing Sitting_Relaxed_Loop`).toBeDefined();
      expect(talkingClip, `${role} missing Sitting_Talking_Loop`).toBeDefined();
      expect(stretchClip, `${role} missing Sitting_Stretch_Loop`).toBeDefined();

      const mixer = new THREE.AnimationMixer(root);
      const lookup = buildBoneLookup(root);

      const readArmThighMetrics = () => {
        const lHip = lookup.get('mixamorigLeftUpLeg')!.getWorldPosition(new THREE.Vector3());
        const lKnee = lookup.get('mixamorigLeftLeg')!.getWorldPosition(new THREE.Vector3());
        const rHip = lookup.get('mixamorigRightUpLeg')!.getWorldPosition(new THREE.Vector3());
        const rKnee = lookup.get('mixamorigRightLeg')!.getWorldPosition(new THREE.Vector3());
        const lElbow = lookup.get('mixamorigLeftForeArm')!.getWorldPosition(new THREE.Vector3());
        const rElbow = lookup.get('mixamorigRightForeArm')!.getWorldPosition(new THREE.Vector3());
        const lHand = lookup.get('mixamorigLeftHand')!.getWorldPosition(new THREE.Vector3());
        const rHand = lookup.get('mixamorigRightHand')!.getWorldPosition(new THREE.Vector3());
        const lMid = lElbow.clone().lerp(lHand, 0.55);
        const rMid = rElbow.clone().lerp(rHand, 0.55);
        const lTipNode =
          lookup.get('mixamorigLeftHandMiddle3') ??
          lookup.get('mixamorigLeftHandMiddle2') ??
          lookup.get('mixamorigLeftHandMiddle1');
        const rTipNode =
          lookup.get('mixamorigRightHandMiddle3') ??
          lookup.get('mixamorigRightHandMiddle2') ??
          lookup.get('mixamorigRightHandMiddle1');
        const lTip = lTipNode ? lTipNode.getWorldPosition(new THREE.Vector3()) : lHand.clone();
        const rTip = rTipNode ? rTipNode.getWorldPosition(new THREE.Vector3()) : rHand.clone();

        const lHandC = closestOnSegment(lHand, lHip, lKnee);
        const rHandC = closestOnSegment(rHand, rHip, rKnee);
        const lMidC = closestOnSegment(lMid, lHip, lKnee);
        const rMidC = closestOnSegment(rMid, rHip, rKnee);
        const lTipC = closestOnSegment(lTip, lHip, lKnee);
        const rTipC = closestOnSegment(rTip, rHip, rKnee);

        return {
          lHand,
          rHand,
          lHandC,
          rHandC,
          lHandDist: lHand.distanceTo(lHandC.pt),
          rHandDist: rHand.distanceTo(rHandC.pt),
          lHandDy: lHand.y - lHandC.pt.y,
          rHandDy: rHand.y - rHandC.pt.y,
          lMidDy: lMid.y - lMidC.pt.y,
          rMidDy: rMid.y - rMidC.pt.y,
          lTipDy: lTip.y - lTipC.pt.y,
          rTipDy: rTip.y - rTipC.pt.y,
          lTipDist: lTip.distanceTo(lTipC.pt),
          rTipDist: rTip.distanceTo(rTipC.pt),
        };
      };

      // 1. Sitting_Relaxed_Loop: hands, forearms, and fingertips rest cleanly on top of thighs
      // (clearing ~87-101 mm thigh/skirt mesh radius + palm thickness without floating)
      const relaxedAction = mixer.clipAction(relaxedClip);
      relaxedAction.play();
      for (const frac of [0, 0.25, 0.5, 0.75]) {
        const sampleTime = relaxedClip.duration * frac;
        mixer.setTime(sampleTime);
        root.updateMatrixWorld(true);
        const m = readArmThighMetrics();

        expect(m.lHandDist, `${role} relaxed t=${sampleTime} L hand-to-thigh dist`).toBeLessThanOrEqual(0.23);
        expect(m.rHandDist, `${role} relaxed t=${sampleTime} R hand-to-thigh dist`).toBeLessThanOrEqual(0.23);
        expect(m.lHandDy, `${role} relaxed t=${sampleTime} L hand above thigh`).toBeGreaterThanOrEqual(0.115);
        expect(m.lHandDy, `${role} relaxed t=${sampleTime} L hand above thigh`).toBeLessThanOrEqual(0.215);
        expect(m.rHandDy, `${role} relaxed t=${sampleTime} R hand above thigh`).toBeGreaterThanOrEqual(0.115);
        expect(m.rHandDy, `${role} relaxed t=${sampleTime} R hand above thigh`).toBeLessThanOrEqual(0.215);
        // Forearm mid-point & fingertips stay cleanly above the thigh mesh surface (zero downward stabbing)
        expect(m.lMidDy, `${role} relaxed t=${sampleTime} L mid-forearm above thigh`).toBeGreaterThanOrEqual(0.125);
        expect(m.rMidDy, `${role} relaxed t=${sampleTime} R mid-forearm above thigh`).toBeGreaterThanOrEqual(0.125);
        expect(m.lTipDy, `${role} relaxed t=${sampleTime} L fingertip above thigh`).toBeGreaterThanOrEqual(0.095);
        expect(m.rTipDy, `${role} relaxed t=${sampleTime} R fingertip above thigh`).toBeGreaterThanOrEqual(0.095);
        // Hands stay laterally separated from centerline (no left/right hand overlap) and aligned over thighs
        expect(m.lHand.x, `${role} relaxed t=${sampleTime} L hand X`).toBeGreaterThanOrEqual(0.045);
        expect(m.rHand.x, `${role} relaxed t=${sampleTime} R hand X`).toBeLessThanOrEqual(-0.045);
        expect(Math.abs(m.lHand.x - m.lHandC.pt.x), `${role} L hand lateral offset`).toBeLessThanOrEqual(0.11);
        expect(Math.abs(m.rHand.x - m.rHandC.pt.x), `${role} R hand lateral offset`).toBeLessThanOrEqual(0.11);
        // Hands sit along the thigh in front of the torso
        expect(m.lHandC.t, `${role} L hand thigh progression`).toBeGreaterThanOrEqual(0.1);
        expect(m.lHandC.t, `${role} L hand thigh progression`).toBeLessThanOrEqual(0.85);
        expect(m.rHandC.t, `${role} R hand thigh progression`).toBeGreaterThanOrEqual(0.1);
        expect(m.rHandC.t, `${role} R hand thigh progression`).toBeLessThanOrEqual(0.85);
      }
      mixer.stopAllAction();

      // 2. Sitting_Talking_Loop: resting & gesturing hands/forearms/fingertips clear thighs across all phases
      const talkingAction = mixer.clipAction(talkingClip);
      talkingAction.play();
      for (const frac of [0, 0.25, 0.5, 0.75]) {
        const sampleTime = talkingClip.duration * frac;
        mixer.setTime(sampleTime);
        root.updateMatrixWorld(true);
        const m = readArmThighMetrics();

        expect(m.lHandDy, `${role} talking t=${sampleTime} L hand above thigh`).toBeGreaterThanOrEqual(0.11);
        expect(m.rHandDy, `${role} talking t=${sampleTime} R hand above thigh`).toBeGreaterThanOrEqual(0.11);
        expect(m.lMidDy, `${role} talking t=${sampleTime} L mid-forearm above thigh`).toBeGreaterThanOrEqual(0.12);
        expect(m.rMidDy, `${role} talking t=${sampleTime} R mid-forearm above thigh`).toBeGreaterThanOrEqual(0.12);
        expect(m.lTipDy, `${role} talking t=${sampleTime} L fingertip above thigh`).toBeGreaterThanOrEqual(0.095);
        expect(m.rTipDy, `${role} talking t=${sampleTime} R fingertip above thigh`).toBeGreaterThanOrEqual(0.095);
      }
      mixer.stopAllAction();

      // 3. Sitting_Stretch_Loop: arms sweep cleanly clear of thighs across the entire stretch cycle
      const stretchAction = mixer.clipAction(stretchClip);
      stretchAction.play();
      for (const frac of [0, 0.25, 0.5, 0.75]) {
        const sampleTime = stretchClip.duration * frac;
        mixer.setTime(sampleTime);
        root.updateMatrixWorld(true);
        const m = readArmThighMetrics();

        expect(m.lHandDist, `${role} stretch t=${sampleTime} L hand-to-thigh dist`).toBeGreaterThanOrEqual(0.14);
        expect(m.rHandDist, `${role} stretch t=${sampleTime} R hand-to-thigh dist`).toBeGreaterThanOrEqual(0.14);
        expect(m.lTipDist, `${role} stretch t=${sampleTime} L fingertip-to-thigh dist`).toBeGreaterThanOrEqual(0.14);
        expect(m.rTipDist, `${role} stretch t=${sampleTime} R fingertip-to-thigh dist`).toBeGreaterThanOrEqual(0.14);
      }
      mixer.stopAllAction();
    }
  });

  it('prevents character-to-furniture clipping for all 11 real GLB rigs seated on glam-velvet-sofa.glb and sheen-chair.glb', async () => {
    const { NodeIO } = await import('@gltf-transform/core');
    const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
    const { MeshoptDecoder } = await import('meshoptimizer');
    const dracoSpecifier = 'draco3dgltf';
    const pathSpecifier = 'node:path';
    const [draco3d, pathMod] = (await Promise.all([
      import(/* @vite-ignore */ dracoSpecifier),
      import(/* @vite-ignore */ pathSpecifier),
    ])) as [
      { createDecoderModule(): Promise<unknown> },
      { resolve(...paths: string[]): string },
    ];
    await MeshoptDecoder.ready;

    const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({
        'draco3d.decoder': await draco3d.createDecoderModule(),
        'meshopt.decoder': MeshoptDecoder,
      });
    const cwd = (globalThis as { process?: { cwd?: () => string } }).process?.cwd?.() ?? '.';

    type GltfNode = ReturnType<ReturnType<Awaited<ReturnType<typeof io.read>>['getRoot']>['listNodes']>[number];

    const loadRealGlbWithBounds = async (relPath: string): Promise<{ scene: THREE.Group; rawBox: THREE.Box3 }> => {
      const doc = await io.read(pathMod.resolve(cwd, relPath));
      const root = doc.getRoot();
      const nodeMap = new Map<GltfNode, THREE.Object3D>();
      const boneNodes = new Set<GltfNode>();
      for (const skin of root.listSkins()) {
        for (const j of skin.listJoints()) boneNodes.add(j);
      }

      const makeNode = (node: GltfNode): THREE.Object3D => {
        const existing = nodeMap.get(node);
        if (existing) return existing;
        const obj = boneNodes.has(node) ? new THREE.Bone() : new THREE.Group();
        obj.name = node.getName();
        const t = node.getTranslation();
        const r = node.getRotation();
        const s = node.getScale();
        obj.position.set(t[0], t[1], t[2]);
        obj.quaternion.set(r[0], r[1], r[2], r[3]);
        obj.scale.set(s[0], s[1], s[2]);
        nodeMap.set(node, obj);
        for (const child of node.listChildren()) obj.add(makeNode(child));
        return obj;
      };

      const scene = new THREE.Group();
      for (const s of root.listScenes()) {
        for (const n of s.listChildren()) scene.add(makeNode(n));
      }
      scene.updateMatrixWorld(true);

      const rawBox = new THREE.Box3();
      const v = new THREE.Vector3();
      for (const node of root.listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        const parentObj = nodeMap.get(node);
        if (!parentObj) continue;
        for (const prim of mesh.listPrimitives()) {
          const posAcc = prim.getAttribute('POSITION');
          if (!posAcc) continue;
          const arr = posAcc.getArray() as Float32Array;
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
          const idx = prim.getIndices();
          if (idx) {
            geo.setIndex(new THREE.BufferAttribute(new Uint32Array(idx.getArray()), 1));
          }
          parentObj.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial()));
          for (let i = 0; i < arr.length; i += 3) {
            v.set(arr[i], arr[i + 1], arr[i + 2]).applyMatrix4(parentObj.matrixWorld);
            rawBox.expandByPoint(v);
          }
        }
      }
      scene.updateMatrixWorld(true);
      return { scene, rawBox };
    };

    // Place actual glam-velvet-sofa.glb and lounge sheen-chair.glb identically to furnitureUpgrades.ts
    const sofaLoaded = await loadRealGlbWithBounds('public/models/furniture/glam-velvet-sofa.glb');
    const sofaAABB = FURNITURE_AABBS.find((b) => b.id === 'lounge-sofa')!;
    const sofaPlacement = computeAnalyticGlbPlacement(sofaLoaded.rawBox, sofaAABB, {
      groundY: 0,
      rotationY: Math.PI / 2,
      maxHeight: 0.86,
      padding: 0.04,
    });
    const sofaWorld = new THREE.Group();
    sofaWorld.applyMatrix4(sofaPlacement.matrix);
    sofaWorld.add(sofaLoaded.scene);
    sofaWorld.updateMatrixWorld(true);

    const chairLoaded = await loadRealGlbWithBounds('public/models/furniture/sheen-chair.glb');
    const chairPlacement = computeAnalyticGlbPlacement(
      chairLoaded.rawBox,
      { minX: -6.75 - 0.36, maxX: -6.75 + 0.36, minZ: 1.0 - 0.36, maxZ: 1.0 + 0.36 },
      { groundY: 0, rotationY: -Math.PI / 2, maxHeight: 0.92, targetHeight: 0.86, padding: 0.01 },
    );
    const chairWorld = new THREE.Group();
    chairWorld.applyMatrix4(chairPlacement.matrix);
    chairWorld.add(chairLoaded.scene);
    chairWorld.updateMatrixWorld(true);

    const rc = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const raycastTopY = (obj: THREE.Object3D, x: number, z: number): number | null => {
      rc.set(new THREE.Vector3(x, 2.0, z), down);
      const hits = rc.intersectObject(obj, true);
      return hits.length > 0 ? hits[0].point.y : null;
    };

    const loungeZone = SOCIAL_BREAK_ZONES.find((z) => z.id === 'lounge_coffee')!;
    const focal = loungeZone.focalCenter!;
    const roles: Array<keyof typeof FLAGSHIP_CHARACTER_CONFIGS> = [
      'pm',
      'clara',
      'dev-lead',
      'dev-eng',
      'qa-lead',
      'qa-eng',
      'ops',
      'a11y',
      'artist',
      'perf',
      'sec',
    ];
    expect(roles).toHaveLength(11);

    const clipsToCheck: OfficeAnimClipName[] = [
      'Sitting_Relaxed_Loop',
      'Sitting_Talking_Loop',
      'Sitting_Stretch_Loop',
    ];

    for (const role of roles) {
      const cfg = FLAGSHIP_CHARACTER_CONFIGS[role]!;
      const { scene: model, rawBox } = await loadRealGlbWithBounds(`public/${cfg.modelPath}`);
      const heightScale = cfg.targetHeightM / (rawBox.max.y - rawBox.min.y);
      const baseModelY = -rawBox.min.y * heightScale;
      model.scale.setScalar(heightScale);
      model.position.y = baseModelY;
      model.updateMatrixWorld(true);

      const lookup = buildBoneLookup(model);
      const standFootY = lookup.get('mixamorigLeftFoot')!.getWorldPosition(new THREE.Vector3()).y;
      const clips = buildRoleCustomClips(role, model);
      const mixer = new THREE.AnimationMixer(model);

      const root = new THREE.Group();
      root.add(model);

      for (let slotIdx = 0; slotIdx < loungeZone.slots.length; slotIdx += 1) {
        const slot = loungeZone.slots[slotIdx];
        const facingY = computeFacingAngle(slot, focal);
        const seatY = resolveSeatSurfaceY(slot, true);
        const seatDeltaY = Math.max(-0.08, Math.min(0.06, seatY - OFFICE_CHAIR_SEAT_Y));
        const furnObj = slotIdx === 2 ? chairWorld : sofaWorld;
        const backDir = new THREE.Vector3(-Math.sin(facingY), 0, -Math.cos(facingY));

        root.position.set(slot.x, 0, slot.z);
        root.rotation.y = facingY;
        model.position.y = baseModelY + seatDeltaY;

        for (const clipName of clipsToCheck) {
          const clip = clips.get(clipName)!;
          mixer.stopAllAction();
          mixer.clipAction(clip).play();
          for (const frac of [0, 0.5]) {
            mixer.setTime(clip.duration * frac);
            root.updateMatrixWorld(true);

            const gp = (name: string) => lookup.get(name)!.getWorldPosition(new THREE.Vector3());
            const hips = gp('mixamorigHips');
            const lUp = gp('mixamorigLeftUpLeg');
            const rUp = gp('mixamorigRightUpLeg');
            const lKn = gp('mixamorigLeftLeg');
            const rKn = gp('mixamorigRightLeg');
            const lFt = gp('mixamorigLeftFoot');
            const rFt = gp('mixamorigRightFoot');
            const lCalf = lKn.clone().lerp(lFt, 0.5);
            const rCalf = rKn.clone().lerp(rFt, 0.5);
            const sp1Back = gp('mixamorigSpine1').addScaledVector(backDir, 0.1);
            const sp2Back = gp('mixamorigSpine2').addScaledVector(backDir, 0.1);
            const lEl = gp('mixamorigLeftForeArm');
            const rEl = gp('mixamorigRightForeArm');

            const label = `${role} slot=${slotIdx} ${clipName} frac=${frac}`;

            // 1. Hips & upper-leg hip joints sit cleanly on top of the cushion (zero sinking, zero floating)
            const hipsTopY = raycastTopY(furnObj, hips.x, hips.z);
            expect(hipsTopY, `${label} hips should be over furniture cushion`).not.toBeNull();
            expect(hips.y - hipsTopY!, `${label} hips clearance above cushion`).toBeGreaterThanOrEqual(0.055);
            expect(hips.y - hipsTopY!, `${label} hips not floating above cushion`).toBeLessThanOrEqual(0.12);

            const lUpTopY = raycastTopY(furnObj, lUp.x, lUp.z);
            const rUpTopY = raycastTopY(furnObj, rUp.x, rUp.z);
            if (lUpTopY !== null) {
              expect(lUp.y - lUpTopY, `${label} L thigh joint above cushion`).toBeGreaterThanOrEqual(0.004);
            }
            if (rUpTopY !== null) {
              expect(rUp.y - rUpTopY, `${label} R thigh joint above cushion`).toBeGreaterThanOrEqual(0.004);
            }

            // 2. Calves & feet must completely clear the sofa/chaise/chair mesh (zero shin/foot penetration)
            expect(raycastTopY(furnObj, lCalf.x, lCalf.z), `${label} L calf must clear furniture`).toBeNull();
            expect(raycastTopY(furnObj, rCalf.x, rCalf.z), `${label} R calf must clear furniture`).toBeNull();
            expect(raycastTopY(furnObj, lFt.x, lFt.z), `${label} L foot must clear furniture`).toBeNull();
            expect(raycastTopY(furnObj, rFt.x, rFt.z), `${label} R foot must clear furniture`).toBeNull();

            // 3. Seated soles stay grounded near floor level (no deep floor clipping or high floating)
            const approxSoleY = Math.min(lFt.y, rFt.y) - standFootY;
            expect(approxSoleY, `${label} seated sole not sunk in floor`).toBeGreaterThanOrEqual(-0.045);
            expect(approxSoleY, `${label} seated sole not floating high`).toBeLessThanOrEqual(0.055);

            // 4. Back torso & elbows clear backrest and armrests
            for (const [partName, pt] of [
              ['spine1Back', sp1Back],
              ['spine2Back', sp2Back],
              ['lElbow', lEl],
              ['rElbow', rEl],
            ] as const) {
              const furnY = raycastTopY(furnObj, pt.x, pt.z);
              if (furnY !== null) {
                expect(pt.y - furnY, `${label} ${partName} clears backrest/armrest`).toBeGreaterThanOrEqual(0.05);
              }
            }
          }
        }
      }
      mixer.stopAllAction();
    }
  }, 30_000);
});

describe('Female Seated Privacy Protection — Options 2 & 4 (Modesty Shorts, Double-Sided Skirts, Knees-Together & Crossed-Legs)', () => {
  it('verifies all 4 skirted female GLBs have opaque doubleSided skirts + skinned dark modesty shorts strictly inset inside the skirt, while male GLBs stay single-sided', async () => {
    const { NodeIO } = await import('@gltf-transform/core');
    const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
    const dracoSpecifier = 'draco3dgltf';
    const pathSpecifier = 'node:path';
    const [draco3d, pathMod] = (await Promise.all([
      import(/* @vite-ignore */ dracoSpecifier),
      import(/* @vite-ignore */ pathSpecifier),
    ])) as [
      { createDecoderModule(): Promise<unknown> },
      { resolve(...paths: string[]): string },
    ];
    const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({
        'draco3d.decoder': await draco3d.createDecoderModule(),
      });
    const cwd = (globalThis as { process?: { cwd?: () => string } }).process?.cwd?.() ?? '.';

    const skirtedFemales = ['clara.glb', 'artist.glb', 'receptionist.glb', 'perf.glb'] as const;
    const allowedJointNames = new Set([
      'mixamorigHips',
      'mixamorigLeftUpLeg',
      'mixamorigRightUpLeg',
    ]);

    for (const file of skirtedFemales) {
      const doc = await io.read(pathMod.resolve(cwd, 'public/models/characters', file));
      const root = doc.getRoot();
      const materials = root.listMaterials();
      expect(materials.length, `${file} should have main + modesty shorts materials`).toBeGreaterThanOrEqual(2);

      // Every material on skirted female GLBs must be opaque & double-sided
      for (const mat of materials) {
        expect(mat.getDoubleSided(), `${file} ${mat.getName()} must be doubleSided`).toBe(true);
        expect(mat.getAlphaMode(), `${file} ${mat.getName()} must be OPAQUE`).toBe('OPAQUE');
      }

      const shortsMat = materials.find((m) => m.getName() === 'modesty_shorts_pbr');
      expect(shortsMat, `${file} missing modesty_shorts_pbr material`).toBeDefined();
      const [r, g, b, a] = shortsMat!.getBaseColorFactor();
      expect(Math.max(r, g, b), `${file} modesty shorts must be dark`).toBeLessThanOrEqual(0.15);
      expect(a).toBe(1);

      const meshNode = root.listNodes().find((n) => n.getMesh())!;
      const prims = meshNode.getMesh()!.listPrimitives();
      const shortsPrim = prims.find((p) => p.getMaterial()?.getName() === 'modesty_shorts_pbr');
      expect(shortsPrim, `${file} missing modesty_shorts_pbr primitive`).toBeDefined();

      // Verify clean skinning exclusively to Hips / LeftUpLeg / RightUpLeg
      const jointsList = meshNode.getSkin()!.listJoints();
      const jArr = shortsPrim!.getAttribute('JOINTS_0')!.getArray()!;
      const wArr = shortsPrim!.getAttribute('WEIGHTS_0')!.getArray()!;
      const vCount = shortsPrim!.getAttribute('POSITION')!.getCount();
      expect(vCount).toBeGreaterThan(100);
      for (let i = 0; i < vCount; i++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          const w = wArr[i * 4 + k];
          sum += w;
          if (w > 1e-4) {
            const jName = jointsList[jArr[i * 4 + k]].getName().replace(/:/g, '');
            expect(
              allowedJointNames.has(jName),
              `${file} modesty shorts vertex ${i} bound to unexpected joint ${jName}`,
            ).toBe(true);
          }
        }
        expect(sum).toBeCloseTo(1, 2);
      }
    }

    // Male trousered GLBs remain strictly single-sided
    for (const file of ['dev-lead.glb', 'dev-eng.glb', 'pm.glb', 'qa-lead.glb', 'qa-eng.glb', 'ops.glb', 'a11y.glb']) {
      const doc = await io.read(pathMod.resolve(cwd, 'public/models/characters', file));
      for (const mat of doc.getRoot().listMaterials()) {
        expect(mat.getDoubleSided(), `${file} should remain doubleSided=false`).toBe(false);
      }
    }
  }, 20_000);

  it('routes female lounge seating to Sitting_Crossed_Loop when preferCrossedLegs=true with smooth crossfade while excluding males and workstation chairs', () => {
    expect(selectOfficeAnimClip('idle', 'female', 0, true, false, true, true)).toBe(
      'Sitting_Crossed_Loop',
    );
    expect(selectOfficeAnimClip('chat_listen', 'female', 0, true, true, true, true)).toBe(
      'Sitting_Crossed_Loop',
    );
    expect(selectOfficeAnimClip('chat_talk', 'female', 0, true, false, true, true)).toBe(
      'Sitting_Crossed_Loop',
    );
    // Active conversation partner talking still uses Sitting_Talking_Loop
    expect(selectOfficeAnimClip('chat_talk', 'female', 0, true, true, true, true)).toBe(
      'Sitting_Talking_Loop',
    );
    // Workstation chair never crosses legs
    expect(selectOfficeAnimClip('sit_type', 'female', 0, true, false, false, true)).toBe(
      'Sitting_Idle_Loop',
    );
    // Male lounge seating stays Sitting_Relaxed_Loop even if preferCrossedLegs=true
    expect(selectOfficeAnimClip('idle', 'male', 0, true, false, true, true)).toBe(
      'Sitting_Relaxed_Loop',
    );
    // Smooth crossfade between Sitting_Relaxed_Loop and Sitting_Crossed_Loop
    expect(computeClipCrossfadeSec('Sitting_Relaxed_Loop', 'Sitting_Crossed_Loop')).toBe(
      SEATED_POSTURE_CROSSFADE_SEC,
    );
    expect(computeClipCrossfadeSec('Sitting_Crossed_Loop', 'Sitting_Relaxed_Loop')).toBe(
      SEATED_POSTURE_CROSSFADE_SEC,
    );
    // Deterministic periodic selector returns both true and false over time
    let sawTrue = false;
    let sawFalse = false;
    for (let t = 0; t < 400; t += 22) {
      if (shouldPreferCrossedLegs('nOMWV1Hacco', t)) sawTrue = true;
      else sawFalse = true;
    }
    expect(sawTrue).toBe(true);
    expect(sawFalse).toBe(true);
  });

  it('verifies all 4 female GLBs keep knees neatly pressed together in standard seated poses and clear thigh/shin/hand/furniture bounds in Sitting_Crossed_Loop', async () => {
    const { NodeIO } = await import('@gltf-transform/core');
    const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
    const { MeshoptDecoder } = await import('meshoptimizer');
    const dracoSpecifier = 'draco3dgltf';
    const pathSpecifier = 'node:path';
    const [draco3d, pathMod] = (await Promise.all([
      import(/* @vite-ignore */ dracoSpecifier),
      import(/* @vite-ignore */ pathSpecifier),
    ])) as [
      { createDecoderModule(): Promise<unknown> },
      { resolve(...paths: string[]): string },
    ];
    await MeshoptDecoder.ready;
    const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({
        'draco3d.decoder': await draco3d.createDecoderModule(),
        'meshopt.decoder': MeshoptDecoder,
      });
    const cwd = (globalThis as { process?: { cwd?: () => string } }).process?.cwd?.() ?? '.';

    type GltfNode = ReturnType<ReturnType<Awaited<ReturnType<typeof io.read>>['getRoot']>['listNodes']>[number];
    const loadGlb = async (relPath: string): Promise<{ scene: THREE.Group; rawBox: THREE.Box3 }> => {
      const doc = await io.read(pathMod.resolve(cwd, relPath));
      const root = doc.getRoot();
      const nodeMap = new Map<GltfNode, THREE.Object3D>();
      const boneNodes = new Set<GltfNode>();
      for (const skin of root.listSkins()) {
        for (const j of skin.listJoints()) boneNodes.add(j);
      }
      const makeNode = (node: GltfNode): THREE.Object3D => {
        const existing = nodeMap.get(node);
        if (existing) return existing;
        const obj = boneNodes.has(node) ? new THREE.Bone() : new THREE.Group();
        obj.name = node.getName();
        obj.position.fromArray(node.getTranslation());
        obj.quaternion.fromArray(node.getRotation());
        obj.scale.fromArray(node.getScale());
        nodeMap.set(node, obj);
        for (const child of node.listChildren()) obj.add(makeNode(child));
        return obj;
      };
      const scene = new THREE.Group();
      for (const s of root.listScenes()) {
        for (const n of s.listChildren()) scene.add(makeNode(n));
      }
      scene.updateMatrixWorld(true);
      const rawBox = new THREE.Box3();
      const v = new THREE.Vector3();
      for (const node of root.listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        const parentObj = nodeMap.get(node);
        if (!parentObj) continue;
        for (const prim of mesh.listPrimitives()) {
          const posAcc = prim.getAttribute('POSITION');
          if (!posAcc) continue;
          const arr = posAcc.getArray() as Float32Array;
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
          const idx = prim.getIndices();
          if (idx) geo.setIndex(new THREE.BufferAttribute(new Uint32Array(idx.getArray()), 1));
          parentObj.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial()));
          for (let i = 0; i < arr.length; i += 3) {
            v.set(arr[i], arr[i + 1], arr[i + 2]).applyMatrix4(parentObj.matrixWorld);
            rawBox.expandByPoint(v);
          }
        }
      }
      scene.updateMatrixWorld(true);
      return { scene, rawBox };
    };

    const segDist = (a0: THREE.Vector3, a1: THREE.Vector3, b0: THREE.Vector3, b1: THREE.Vector3) => {
      let minD = Infinity;
      for (let i = 0; i <= 10; i++) {
        const p = a0.clone().lerp(a1, i / 10);
        for (let j = 0; j <= 10; j++) {
          const q = b0.clone().lerp(b1, j / 10);
          const d = p.distanceTo(q);
          if (d < minD) minD = d;
        }
      }
      return minD;
    };

    const sofaLoaded = await loadGlb('public/models/furniture/glam-velvet-sofa.glb');
    const sofaAABB = FURNITURE_AABBS.find((b) => b.id === 'lounge-sofa')!;
    const sofaPlacement = computeAnalyticGlbPlacement(sofaLoaded.rawBox, sofaAABB, {
      groundY: 0,
      rotationY: Math.PI / 2,
      maxHeight: 0.86,
      padding: 0.04,
    });
    const sofaWorld = new THREE.Group();
    sofaWorld.applyMatrix4(sofaPlacement.matrix);
    sofaWorld.add(sofaLoaded.scene);
    sofaWorld.updateMatrixWorld(true);

    const chairLoaded = await loadGlb('public/models/furniture/sheen-chair.glb');
    const chairPlacement = computeAnalyticGlbPlacement(
      chairLoaded.rawBox,
      { minX: -6.75 - 0.36, maxX: -6.75 + 0.36, minZ: 1.0 - 0.36, maxZ: 1.0 + 0.36 },
      { groundY: 0, rotationY: -Math.PI / 2, maxHeight: 0.92, targetHeight: 0.86, padding: 0.01 },
    );
    const chairWorld = new THREE.Group();
    chairWorld.applyMatrix4(chairPlacement.matrix);
    chairWorld.add(chairLoaded.scene);
    chairWorld.updateMatrixWorld(true);

    const rc = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const raycastTopY = (obj: THREE.Object3D, x: number, z: number): number | null => {
      rc.set(new THREE.Vector3(x, 2.0, z), down);
      const hits = rc.intersectObject(obj, true);
      return hits.length > 0 ? hits[0].point.y : null;
    };

    const loungeZone = SOCIAL_BREAK_ZONES.find((z) => z.id === 'lounge_coffee')!;
    const focal = loungeZone.focalCenter!;

    for (const role of ['clara', 'artist', 'perf', 'sec'] as const) {
      const cfg = FLAGSHIP_CHARACTER_CONFIGS[role]!;
      const { scene: model, rawBox } = await loadGlb(`public/${cfg.modelPath}`);
      const heightScale = cfg.targetHeightM / (rawBox.max.y - rawBox.min.y);
      const baseModelY = -rawBox.min.y * heightScale;
      model.scale.setScalar(heightScale);
      model.position.y = baseModelY;
      model.updateMatrixWorld(true);

      const lookup = buildBoneLookup(model);
      const clips = buildRoleCustomClips(role, model);
      const mixer = new THREE.AnimationMixer(model);
      const gp = (name: string) => lookup.get(name)!.getWorldPosition(new THREE.Vector3());

      // 1. Knees-together check in Sitting_Idle_Loop & Sitting_Relaxed_Loop
      for (const clipName of ['Sitting_Idle_Loop', 'Sitting_Relaxed_Loop'] as const) {
        mixer.stopAllAction();
        mixer.clipAction(clips.get(clipName)!).play();
        mixer.setTime(0);
        model.updateMatrixWorld(true);
        const lKnee = gp('mixamorigLeftLeg');
        const rKnee = gp('mixamorigRightLeg');
        const lFoot = gp('mixamorigLeftFoot');
        const rFoot = gp('mixamorigRightFoot');
        const kneeDx = lKnee.x - rKnee.x;
        const footDx = lFoot.x - rFoot.x;
        expect(kneeDx, `${role} ${clipName} knees neatly together`).toBeGreaterThanOrEqual(0.092);
        expect(kneeDx, `${role} ${clipName} knees not splayed apart`).toBeLessThanOrEqual(0.112);
        expect(footDx, `${role} ${clipName} feet clear of self-clipping`).toBeGreaterThanOrEqual(0.07);
      }

      // 2. Sitting_Crossed_Loop crossed-ankle kinematics & lounge furniture clearance
      const crossedClip = clips.get('Sitting_Crossed_Loop')!;
      expect(crossedClip, `${role} missing Sitting_Crossed_Loop`).toBeDefined();
      mixer.stopAllAction();
      mixer.clipAction(crossedClip).play();
      mixer.setTime(0);
      model.updateMatrixWorld(true);
      const lHip = gp('mixamorigLeftUpLeg');
      const rHip = gp('mixamorigRightUpLeg');
      const lKnee = gp('mixamorigLeftLeg');
      const rKnee = gp('mixamorigRightLeg');
      const lFoot = gp('mixamorigLeftFoot');
      const rFoot = gp('mixamorigRightFoot');
      const crossedKneeDx = lKnee.x - rKnee.x;
      expect(Math.abs(lKnee.y - rKnee.y), `${role} crossed-ankle thighs stay parallel & level`).toBeLessThanOrEqual(0.03);
      expect(crossedKneeDx, `${role} crossed-ankle knees neatly together`).toBeGreaterThanOrEqual(0.092);
      expect(crossedKneeDx, `${role} crossed-ankle knees not splayed apart`).toBeLessThanOrEqual(0.115);
      expect(lFoot.x, `${role} crossed-ankle L foot crosses cleanly over R foot X`).toBeLessThan(rFoot.x);
      expect(lFoot.z - rFoot.z, `${role} crossed-ankle L foot cleanly forward of R foot Z`).toBeGreaterThanOrEqual(0.09);
      expect(segDist(lHip, lKnee, rHip, rKnee), `${role} crossed-ankle thigh separation`).toBeGreaterThanOrEqual(0.085);
      expect(segDist(lKnee, lFoot, rKnee, rFoot), `${role} crossed-ankle shin separation`).toBeGreaterThanOrEqual(0.05);

      // Verify Sitting_Crossed_Loop clears sofa & accent chair on all 3 lounge slots
      const root = new THREE.Group();
      root.add(model);
      for (let slotIdx = 0; slotIdx < loungeZone.slots.length; slotIdx += 1) {
        const slot = loungeZone.slots[slotIdx];
        const facingY = computeFacingAngle(slot, focal);
        const seatY = resolveSeatSurfaceY(slot, true);
        const seatDeltaY = Math.max(-0.08, Math.min(0.06, seatY - OFFICE_CHAIR_SEAT_Y));
        const furnObj = slotIdx === 2 ? chairWorld : sofaWorld;
        root.position.set(slot.x, 0, slot.z);
        root.rotation.y = facingY;
        model.position.y = baseModelY + seatDeltaY;
        mixer.setTime(0);
        root.updateMatrixWorld(true);

        const hips = gp('mixamorigHips');
        const lCalf = gp('mixamorigLeftLeg').lerp(gp('mixamorigLeftFoot'), 0.5);
        const rCalf = gp('mixamorigRightLeg').lerp(gp('mixamorigRightFoot'), 0.5);
        const lFt = gp('mixamorigLeftFoot');
        const rFt = gp('mixamorigRightFoot');
        const hipsTopY = raycastTopY(furnObj, hips.x, hips.z);
        expect(hipsTopY, `${role} crossed slot=${slotIdx} hips over cushion`).not.toBeNull();
        expect(hips.y - hipsTopY!, `${role} crossed slot=${slotIdx} hips above cushion`).toBeGreaterThanOrEqual(0.055);
        expect(raycastTopY(furnObj, lCalf.x, lCalf.z), `${role} crossed slot=${slotIdx} L calf clear`).toBeNull();
        expect(raycastTopY(furnObj, rCalf.x, rCalf.z), `${role} crossed slot=${slotIdx} R calf clear`).toBeNull();
        expect(raycastTopY(furnObj, lFt.x, lFt.z), `${role} crossed slot=${slotIdx} L foot clear`).toBeNull();
        expect(raycastTopY(furnObj, rFt.x, rFt.z), `${role} crossed slot=${slotIdx} R foot clear`).toBeNull();
      }
      mixer.stopAllAction();
    }
  }, 30_000);
});

describe('Calm Resting/Idle Leg Micro-Motions & All-11-Character Anti-Distortion Audit', () => {
  it('enforces unhurried lounge posture switching cadence and conversation-turn hysteresis', () => {
    expect(CROSSED_LEGS_WINDOW_SEC).toBeGreaterThanOrEqual(45);
    expect(SEATED_POSTURE_CROSSFADE_SEC).toBeGreaterThanOrEqual(0.8);
    expect(CROSSED_LEGS_TALK_COOLDOWN_SEC).toBeGreaterThanOrEqual(15);

    // Verify conversation-turn hysteresis in GlbSkinnedRigAdapter:
    // While actively conversing on a lounge seat (chat_talk -> chat_listen within cooldown),
    // a female character stays in Sitting_Relaxed_Loop instead of crossing/uncrossing every turn.
    const { scene, clips } = createMinimalRigSceneForSoloTest();
    const cfg = FLAGSHIP_CHARACTER_CONFIGS.clara!;
    const adapter = new GlbSkinnedRigAdapter(
      'hysteresis-clara',
      'permanent',
      cfg,
      scene,
      { scene: new THREE.Group(), clips: Array.from(clips.values()) },
    );

    // 1. Actively talking on lounge seat -> Sitting_Talking_Loop
    adapter.updatePose('chat_talk', 0, 10.0, 0.033, false, false, {
      isSeated: true,
      hasConversationPartner: true,
      isLoungeSeat: true,
      preferCrossedLegs: true,
    });
    expect(adapter.getActiveClipName()).toBe('Sitting_Talking_Loop');

    // 2. Partner's turn 8s later (within cooldown) -> stays Sitting_Relaxed_Loop (no restless leg crossing)
    adapter.updatePose('chat_listen', 0, 18.0, 0.033, false, false, {
      isSeated: true,
      hasConversationPartner: true,
      isLoungeSeat: true,
      preferCrossedLegs: true,
    });
    expect(adapter.getActiveClipName()).toBe('Sitting_Relaxed_Loop');

    // 3. Quietly settled beyond cooldown (> 20s after talking) -> allowed to cross ankles gently
    adapter.updatePose('chat_listen', 0, 32.0, 0.033, false, false, {
      isSeated: true,
      hasConversationPartner: true,
      isLoungeSeat: true,
      preferCrossedLegs: true,
    });
    expect(adapter.getActiveClipName()).toBe('Sitting_Crossed_Loop');

    adapter.dispose();
  });

  it('verifies calm leg rotation/translation bounds and anatomical anti-distortion limits across all 11 real GLB characters', async () => {
    const { NodeIO } = await import('@gltf-transform/core');
    const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
    const { MeshoptDecoder } = await import('meshoptimizer');
    const dracoSpecifier = 'draco3dgltf';
    const pathSpecifier = 'node:path';
    const [draco3d, pathMod] = (await Promise.all([
      import(/* @vite-ignore */ dracoSpecifier),
      import(/* @vite-ignore */ pathSpecifier),
    ])) as [
      { createDecoderModule(): Promise<unknown> },
      { resolve(...paths: string[]): string },
    ];
    await MeshoptDecoder.ready;
    const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({
        'draco3d.decoder': await draco3d.createDecoderModule(),
        'meshopt.decoder': MeshoptDecoder,
      });
    const cwd = (globalThis as { process?: { cwd?: () => string } }).process?.cwd?.() ?? '.';
    const RAD2DEG = 180 / Math.PI;

    const swingTwistAngles = (q: THREE.Quaternion, axis: THREE.Vector3) => {
      const nq = q.clone().normalize();
      if (nq.w < 0) nq.set(-nq.x, -nq.y, -nq.z, -nq.w);
      const proj = nq.x * axis.x + nq.y * axis.y + nq.z * axis.z;
      const twist = new THREE.Quaternion(axis.x * proj, axis.y * proj, axis.z * proj, nq.w);
      if (twist.length() < 1e-6) {
        return { twistDeg: 0, swingDeg: 2 * Math.acos(Math.min(1, Math.abs(nq.w))) * RAD2DEG };
      }
      twist.normalize();
      const swing = nq.clone().multiply(twist.clone().invert());
      return {
        twistDeg: 2 * Math.atan2(proj, nq.w) * RAD2DEG,
        swingDeg: 2 * Math.acos(Math.min(1, Math.abs(swing.w))) * RAD2DEG,
      };
    };

    const legBoneSet = new Set([
      'mixamorigHips',
      'mixamorigLeftUpLeg',
      'mixamorigLeftLeg',
      'mixamorigLeftFoot',
      'mixamorigLeftToeBase',
      'mixamorigRightUpLeg',
      'mixamorigRightLeg',
      'mixamorigRightFoot',
      'mixamorigRightToeBase',
    ]);
    const staticKneeFootSet = new Set([
      'mixamorigLeftLeg',
      'mixamorigLeftFoot',
      'mixamorigLeftToeBase',
      'mixamorigRightLeg',
      'mixamorigRightFoot',
      'mixamorigRightToeBase',
    ]);
    const jointLimits = [
      { bone: 'mixamorigSpine', child: 'mixamorigSpine1', maxTwist: 25, maxSwing: 30 },
      { bone: 'mixamorigSpine1', child: 'mixamorigSpine2', maxTwist: 25, maxSwing: 30 },
      { bone: 'mixamorigSpine2', child: 'mixamorigNeck', maxTwist: 25, maxSwing: 30 },
      { bone: 'mixamorigNeck', child: 'mixamorigHead', maxTwist: 35, maxSwing: 35 },
      { bone: 'mixamorigLeftArm', child: 'mixamorigLeftForeArm', maxTwist: 65, maxSwing: 115 },
      { bone: 'mixamorigRightArm', child: 'mixamorigRightForeArm', maxTwist: 65, maxSwing: 115 },
      { bone: 'mixamorigLeftForeArm', child: 'mixamorigLeftHand', maxTwist: 112, maxSwing: 120 },
      { bone: 'mixamorigRightForeArm', child: 'mixamorigRightHand', maxTwist: 112, maxSwing: 120 },
      { bone: 'mixamorigLeftUpLeg', child: 'mixamorigLeftLeg', maxTwist: 25, maxSwing: 105 },
      { bone: 'mixamorigRightUpLeg', child: 'mixamorigRightLeg', maxTwist: 25, maxSwing: 105 },
      { bone: 'mixamorigLeftLeg', child: 'mixamorigLeftFoot', maxTwist: 15, maxSwing: 120 },
      { bone: 'mixamorigRightLeg', child: 'mixamorigRightFoot', maxTwist: 15, maxSwing: 120 },
      { bone: 'mixamorigLeftFoot', child: 'mixamorigLeftToeBase', maxTwist: 25, maxSwing: 55 },
      { bone: 'mixamorigRightFoot', child: 'mixamorigRightToeBase', maxTwist: 25, maxSwing: 55 },
    ] as const;

    const roles = Object.keys(FLAGSHIP_CHARACTER_CONFIGS) as Array<
      keyof typeof FLAGSHIP_CHARACTER_CONFIGS
    >;
    expect(roles).toHaveLength(11);

    type GltfNode = ReturnType<
      ReturnType<Awaited<ReturnType<typeof io.read>>['getRoot']>['listNodes']
    >[number];

    for (const role of roles) {
      const cfg = FLAGSHIP_CHARACTER_CONFIGS[role]!;
      const doc = await io.read(pathMod.resolve(cwd, 'public', cfg.modelPath));
      const rootDoc = doc.getRoot();
      const nodeMap = new Map<GltfNode, THREE.Object3D>();
      const boneNodes = new Set<GltfNode>();
      for (const skin of rootDoc.listSkins()) {
        for (const j of skin.listJoints()) boneNodes.add(j);
      }
      const makeNode = (node: GltfNode): THREE.Object3D => {
        const existing = nodeMap.get(node);
        if (existing) return existing;
        const obj = boneNodes.has(node) ? new THREE.Bone() : new THREE.Group();
        obj.name = node.getName();
        obj.position.fromArray(node.getTranslation());
        obj.quaternion.fromArray(node.getRotation());
        obj.scale.fromArray(node.getScale());
        nodeMap.set(node, obj);
        for (const child of node.listChildren()) obj.add(makeNode(child));
        return obj;
      };
      const model = new THREE.Group();
      for (const s of rootDoc.listScenes()) {
        for (const n of s.listChildren()) model.add(makeNode(n));
      }
      model.updateMatrixWorld(true);

      const rawBox = new THREE.Box3();
      const v = new THREE.Vector3();
      for (const node of rootDoc.listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        const parentObj = nodeMap.get(node);
        if (!parentObj) continue;
        for (const prim of mesh.listPrimitives()) {
          const posAcc = prim.getAttribute('POSITION');
          if (!posAcc) continue;
          const arr = posAcc.getArray() as Float32Array;
          for (let i = 0; i < arr.length; i += 3) {
            v.set(arr[i], arr[i + 1], arr[i + 2]).applyMatrix4(parentObj.matrixWorld);
            rawBox.expandByPoint(v);
          }
        }
      }
      const heightScale = cfg.targetHeightM / (rawBox.max.y - rawBox.min.y);
      model.scale.setScalar(heightScale);
      model.position.y = -rawBox.min.y * heightScale;
      model.updateMatrixWorld(true);

      const lookup = buildBoneLookup(model);
      const restLocalQuat = new Map<string, THREE.Quaternion>();
      const restLocalAxis = new Map<string, THREE.Vector3>();
      for (const { bone, child } of jointLimits) {
        const bNode = lookup.get(bone);
        const cNode = lookup.get(child);
        if (!bNode || !cNode) continue;
        restLocalQuat.set(bone, bNode.quaternion.clone().normalize());
        const worldDir = cNode
          .getWorldPosition(new THREE.Vector3())
          .sub(bNode.getWorldPosition(new THREE.Vector3()))
          .normalize();
        const invWorldQ = bNode.getWorldQuaternion(new THREE.Quaternion()).invert();
        restLocalAxis.set(bone, worldDir.applyQuaternion(invWorldQ).normalize());
      }

      const clips = buildRoleCustomClips(role, model);

      // 1. Calm leg bounds in seated rest loops (0.0° leg rotation, 0.0mm hip translation)
      const seatedRestClips: OfficeAnimClipName[] = [
        'Sitting_Idle_Loop',
        'Sitting_Relaxed_Loop',
        'Sitting_Talking_Loop',
        'Sitting_Stretch_Loop',
        ...(cfg.gender === 'female' ? (['Sitting_Crossed_Loop'] as OfficeAnimClipName[]) : []),
      ];
      const qi = new THREE.Quaternion();
      const qj = new THREE.Quaternion();
      for (const cname of seatedRestClips) {
        const clip = clips.get(cname)!;
        for (const track of clip.tracks) {
          const dotIdx = track.name.lastIndexOf('.');
          const bName = track.name.slice(0, dotIdx).replace(/:/g, '');
          const prop = track.name.slice(dotIdx + 1);
          if (!legBoneSet.has(bName)) continue;
          if (prop === 'quaternion') {
            qi.set(track.values[0], track.values[1], track.values[2], track.values[3]);
            for (let i = 4; i < track.values.length; i += 4) {
              qj.set(track.values[i], track.values[i + 1], track.values[i + 2], track.values[i + 3]);
              expect(
                qi.angleTo(qj) * RAD2DEG,
                `${role} ${cname} ${bName} must stay calm & still`,
              ).toBeLessThanOrEqual(0.05);
            }
          } else if (prop === 'position' && bName === 'mixamorigHips') {
            const p0 = new THREE.Vector3(track.values[0], track.values[1], track.values[2]);
            const pi = new THREE.Vector3();
            for (let i = 3; i < track.values.length; i += 3) {
              pi.set(track.values[i], track.values[i + 1], track.values[i + 2]);
              expect(
                p0.distanceTo(pi),
                `${role} ${cname} hips must not bob while seated`,
              ).toBeLessThanOrEqual(1e-4);
            }
          }
        }
      }

      // 2. Calm standing leg bounds in Idle_Loop & Idle_Talking_Loop
      for (const cname of ['Idle_Loop', 'Idle_Talking_Loop'] as const) {
        const clip = clips.get(cname)!;
        for (const track of clip.tracks) {
          const dotIdx = track.name.lastIndexOf('.');
          const bName = track.name.slice(0, dotIdx).replace(/:/g, '');
          const prop = track.name.slice(dotIdx + 1);
          if (!legBoneSet.has(bName) || prop !== 'quaternion') continue;
          let maxPairDeg = 0;
          for (let i = 0; i < track.values.length; i += 4) {
            qi.set(track.values[i], track.values[i + 1], track.values[i + 2], track.values[i + 3]);
            for (let j = i + 4; j < track.values.length; j += 4) {
              qj.set(track.values[j], track.values[j + 1], track.values[j + 2], track.values[j + 3]);
              const ang = qi.angleTo(qj) * RAD2DEG;
              if (ang > maxPairDeg) maxPairDeg = ang;
            }
          }
          if (staticKneeFootSet.has(bName)) {
            expect(maxPairDeg, `${role} ${cname} ${bName} knees/feet stay steady`).toBeLessThanOrEqual(0.05);
          } else {
            expect(maxPairDeg, `${role} ${cname} ${bName} calm hip/thigh sway`).toBeLessThanOrEqual(1.2);
          }
        }
      }

      // 3. Anatomical swing-twist, zero knee hyperextension & standing foot separation across all clips
      const mixer = new THREE.AnimationMixer(model);
      const gp = (n: string) => lookup.get(n)!.getWorldPosition(new THREE.Vector3());
      const auditClips: OfficeAnimClipName[] = [
        'Idle_Loop',
        'Idle_Talking_Loop',
        cfg.gender === 'female' ? 'Walk_Formal_Loop' : 'Walk_Loop',
        ...seatedRestClips,
      ];
      for (const cname of auditClips) {
        const clip = clips.get(cname)!;
        mixer.stopAllAction();
        mixer.clipAction(clip).play();
        for (const frac of [0, 0.25, 0.5, 0.75]) {
          mixer.setTime(clip.duration * frac);
          model.updateMatrixWorld(true);

          for (const { bone, maxTwist, maxSwing } of jointLimits) {
            const bNode = lookup.get(bone);
            const qRest = restLocalQuat.get(bone);
            const axis = restLocalAxis.get(bone);
            if (!bNode || !qRest || !axis) continue;
            const qDelta = qRest.clone().invert().multiply(bNode.quaternion);
            const { twistDeg, swingDeg } = swingTwistAngles(qDelta, axis);
            expect(Math.abs(twistDeg), `${role} ${cname}@${frac} ${bone} twist`).toBeLessThanOrEqual(maxTwist);
            expect(swingDeg, `${role} ${cname}@${frac} ${bone} swing`).toBeLessThanOrEqual(maxSwing);
          }

          for (const side of ['Left', 'Right'] as const) {
            const thigh = gp(`mixamorig${side}Leg`).sub(gp(`mixamorig${side}UpLeg`)).normalize();
            const shin = gp(`mixamorig${side}Foot`).sub(gp(`mixamorig${side}Leg`)).normalize();
            const kneeBend = Math.acos(Math.max(-1, Math.min(1, thigh.dot(shin)))) * RAD2DEG;
            const crossX = thigh.clone().cross(shin).x;
            if (kneeBend > 4) {
              expect(crossX, `${role} ${cname}@${frac} ${side} knee no hyperextension`).toBeGreaterThanOrEqual(-0.05);
            }
          }

          if (cname !== 'Sitting_Crossed_Loop') {
            expect(
              gp('mixamorigLeftFoot').distanceTo(gp('mixamorigRightFoot')),
              `${role} ${cname}@${frac} feet clear of self-clipping`,
            ).toBeGreaterThanOrEqual(0.065);
          }
        }
      }
      mixer.stopAllAction();
    }
  }, 30_000);

  it('guarantees real-GLB skinned-mesh foot-to-floor clearance across all 11 characters in workstation, lounge sofa, lounge accent chair, crossed-ankle, standing, and walking poses', async () => {
    // 1. Unit-verify pure lower-seat knee-lift helper
    expect(computeLowerSeatKneeLiftRad(0, 1, 0.42)).toBe(0);
    expect(computeLowerSeatKneeLiftRad(0.02, 1, 0.42)).toBe(0);
    expect(computeLowerSeatKneeLiftRad(-0.03, 0, 0.42)).toBe(0);
    expect(computeLowerSeatKneeLiftRad(-0.03, 1, 0.42)).toBeCloseTo(Math.asin(0.03 / 0.42), 5);

    const { NodeIO } = await import('@gltf-transform/core');
    const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
    const { MeshoptDecoder } = await import('meshoptimizer');
    const dracoSpecifier = 'draco3dgltf';
    const pathSpecifier = 'node:path';
    const [draco3d, pathMod] = (await Promise.all([
      import(/* @vite-ignore */ dracoSpecifier),
      import(/* @vite-ignore */ pathSpecifier),
    ])) as [
      { createDecoderModule(): Promise<unknown> },
      { resolve(...paths: string[]): string },
    ];
    await MeshoptDecoder.ready;
    const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({
        'draco3d.decoder': await draco3d.createDecoderModule(),
        'meshopt.decoder': MeshoptDecoder,
      });
    const cwd = (globalThis as { process?: { cwd?: () => string } }).process?.cwd?.() ?? '.';

    type GltfNode = ReturnType<
      ReturnType<Awaited<ReturnType<typeof io.read>>['getRoot']>['listNodes']
    >[number];

    interface SkinnedPrim {
      posArr: Float32Array;
      jointsArr: Uint16Array | Uint8Array | Float32Array;
      weightsArr: Float32Array;
      jointObjs: THREE.Object3D[];
      invBindMats: THREE.Matrix4[];
      jointNames: string[];
    }

    const loadSkinnedGlb = async (relPath: string) => {
      const doc = await io.read(pathMod.resolve(cwd, relPath));
      const rootDoc = doc.getRoot();
      const nodeMap = new Map<GltfNode, THREE.Object3D>();
      const boneNodes = new Set<GltfNode>();
      for (const skin of rootDoc.listSkins()) {
        for (const j of skin.listJoints()) boneNodes.add(j);
      }
      const makeNode = (node: GltfNode): THREE.Object3D => {
        const existing = nodeMap.get(node);
        if (existing) return existing;
        const obj = boneNodes.has(node) ? new THREE.Bone() : new THREE.Group();
        obj.name = node.getName();
        obj.position.fromArray(node.getTranslation());
        obj.quaternion.fromArray(node.getRotation());
        obj.scale.fromArray(node.getScale());
        nodeMap.set(node, obj);
        for (const child of node.listChildren()) obj.add(makeNode(child));
        return obj;
      };
      const model = new THREE.Group();
      for (const s of rootDoc.listScenes()) {
        for (const n of s.listChildren()) model.add(makeNode(n));
      }
      model.updateMatrixWorld(true);

      const skinnedPrims: SkinnedPrim[] = [];
      const rawBox = new THREE.Box3();
      const v = new THREE.Vector3();
      for (const node of rootDoc.listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        const parentObj = nodeMap.get(node)!;
        const skin = node.getSkin();
        const jointObjs: THREE.Object3D[] = [];
        const invBindMats: THREE.Matrix4[] = [];
        const jointNames: string[] = [];
        if (skin) {
          const joints = skin.listJoints();
          const ibmAcc = skin.getInverseBindMatrices();
          const ibmArr = ibmAcc ? (ibmAcc.getArray() as Float32Array) : null;
          for (let j = 0; j < joints.length; j++) {
            jointObjs.push(nodeMap.get(joints[j])!);
            jointNames.push(joints[j].getName().replace(/:/g, ''));
            const m = new THREE.Matrix4();
            if (ibmArr) m.fromArray(ibmArr, j * 16);
            invBindMats.push(m);
          }
        }
        for (const prim of mesh.listPrimitives()) {
          const posAcc = prim.getAttribute('POSITION');
          if (!posAcc) continue;
          const posArr = new Float32Array(posAcc.getArray() as Float32Array);
          for (let i = 0; i < posArr.length; i += 3) {
            v.set(posArr[i], posArr[i + 1], posArr[i + 2]).applyMatrix4(parentObj.matrixWorld);
            rawBox.expandByPoint(v);
          }
          const jAcc = prim.getAttribute('JOINTS_0');
          const wAcc = prim.getAttribute('WEIGHTS_0');
          if (skin && jAcc && wAcc) {
            skinnedPrims.push({
              posArr,
              jointsArr: jAcc.getArray() as Uint16Array,
              weightsArr: new Float32Array(wAcc.getArray() as Float32Array),
              jointObjs,
              invBindMats,
              jointNames,
            });
          }
        }
      }

      // Attach an invisible bounding box mesh matching rawBox so GlbSkinnedRigAdapter computes identical heightScale & baseModelY
      const boundsMesh = new THREE.Mesh(
        new THREE.BoxGeometry(
          rawBox.max.x - rawBox.min.x,
          rawBox.max.y - rawBox.min.y,
          rawBox.max.z - rawBox.min.z,
        ),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      rawBox.getCenter(boundsMesh.position);
      model.add(boundsMesh);

      const computeSkinnedMinY = () => {
        let minY = Infinity;
        let minLeftFootY = Infinity;
        let minRightFootY = Infinity;
        const p = new THREE.Vector3();
        const skinned = new THREE.Vector3();
        const tmp = new THREE.Vector3();
        for (const sp of skinnedPrims) {
          const mats = sp.jointObjs.map((obj, j) =>
            new THREE.Matrix4().multiplyMatrices(obj.matrixWorld, sp.invBindMats[j]),
          );
          const vCount = sp.posArr.length / 3;
          for (let i = 0; i < vCount; i++) {
            p.set(sp.posArr[i * 3], sp.posArr[i * 3 + 1], sp.posArr[i * 3 + 2]);
            skinned.set(0, 0, 0);
            let maxW = -1;
            let domJ = 0;
            for (let k = 0; k < 4; k++) {
              const w = sp.weightsArr[i * 4 + k];
              if (w <= 0) continue;
              const jIdx = sp.jointsArr[i * 4 + k];
              if (w > maxW) {
                maxW = w;
                domJ = jIdx;
              }
              tmp.copy(p).applyMatrix4(mats[jIdx]);
              skinned.addScaledVector(tmp, w);
            }
            if (skinned.y < minY) minY = skinned.y;
            const jName = sp.jointNames[domJ] ?? '';
            if (jName.includes('LeftFoot') || jName.includes('LeftToe')) {
              if (skinned.y < minLeftFootY) minLeftFootY = skinned.y;
            }
            if (jName.includes('RightFoot') || jName.includes('RightToe')) {
              if (skinned.y < minRightFootY) minRightFootY = skinned.y;
            }
          }
        }
        return { minY, minLeftFootY, minRightFootY };
      };

      return { model, computeSkinnedMinY };
    };

    const roles = Object.keys(FLAGSHIP_CHARACTER_CONFIGS) as Array<
      keyof typeof FLAGSHIP_CHARACTER_CONFIGS
    >;
    expect(roles).toHaveLength(11);

    for (const role of roles) {
      const cfg = FLAGSHIP_CHARACTER_CONFIGS[role]!;
      const { model, computeSkinnedMinY } = await loadSkinnedGlb(`public/${cfg.modelPath}`);
      const adapter = new GlbSkinnedRigAdapter(`foot-ground-${role}`, 'permanent', cfg, model);

      // A. Seated workstation (0.48 m) & lounge sofa (0.48 m) & lounge accent chair (0.45 m)
      const seatedCases: Array<{
        label: string;
        pose: 'sit_type' | 'chat_listen' | 'chat_talk' | 'stretch';
        isLoungeSeat: boolean;
        seatSurfaceY: number;
        preferCrossedLegs?: boolean;
      }> = [
        { label: 'workstation(0.48)', pose: 'sit_type', isLoungeSeat: false, seatSurfaceY: OFFICE_CHAIR_SEAT_Y },
        { label: 'loungeSofaRelaxed(0.48)', pose: 'chat_listen', isLoungeSeat: true, seatSurfaceY: OFFICE_CHAIR_SEAT_Y },
        { label: 'loungeSofaTalking(0.48)', pose: 'chat_talk', isLoungeSeat: true, seatSurfaceY: OFFICE_CHAIR_SEAT_Y },
        { label: 'loungeSofaStretch(0.48)', pose: 'stretch', isLoungeSeat: true, seatSurfaceY: OFFICE_CHAIR_SEAT_Y },
        { label: 'loungeChairRelaxed(0.45)', pose: 'chat_listen', isLoungeSeat: true, seatSurfaceY: LOUNGE_ACCENT_CHAIR_SEAT_Y },
        { label: 'loungeChairTalking(0.45)', pose: 'chat_talk', isLoungeSeat: true, seatSurfaceY: LOUNGE_ACCENT_CHAIR_SEAT_Y },
        { label: 'loungeChairStretch(0.45)', pose: 'stretch', isLoungeSeat: true, seatSurfaceY: LOUNGE_ACCENT_CHAIR_SEAT_Y },
        ...(cfg.gender === 'female'
          ? [
              {
                label: 'loungeSofaCrossed(0.48)',
                pose: 'chat_listen' as const,
                isLoungeSeat: true,
                seatSurfaceY: OFFICE_CHAIR_SEAT_Y,
                preferCrossedLegs: true,
              },
              {
                label: 'loungeChairCrossed(0.45)',
                pose: 'chat_listen' as const,
                isLoungeSeat: true,
                seatSurfaceY: LOUNGE_ACCENT_CHAIR_SEAT_Y,
                preferCrossedLegs: true,
              },
            ]
          : []),
      ];

      for (const sc of seatedCases) {
        adapter.updatePose(sc.pose, 0, 1.0, 0.016, false, false, {
          isSeated: true,
          isLoungeSeat: sc.isLoungeSeat,
          hasConversationPartner: true,
          seatSurfaceY: sc.seatSurfaceY,
          preferCrossedLegs: sc.preferCrossedLegs,
          reducedMotion: true,
        });
        adapter.root.updateMatrixWorld(true);
        const { minY, minLeftFootY, minRightFootY } = computeSkinnedMinY();
        expect(minY, `${role} ${sc.label} footMinY >= -0.005 m`).toBeGreaterThanOrEqual(-0.005);
        expect(minY, `${role} ${sc.label} planted foot <= 0.025 m`).toBeLessThanOrEqual(0.025);
        if (sc.preferCrossedLegs) {
          // Both planted right foot and suspended crossed left foot must clear y = 0
          expect(minLeftFootY, `${role} ${sc.label} crossed L foot >= 0`).toBeGreaterThanOrEqual(0);
          expect(minRightFootY, `${role} ${sc.label} planted R foot >= 0`).toBeGreaterThanOrEqual(0);
        }
      }

      // B. Standing idle & walking regression checks
      adapter.updatePose('idle', 0, 1.0, 0.016, false, false, {
        isSeated: false,
        reducedMotion: true,
      });
      adapter.root.updateMatrixWorld(true);
      const idleRes = computeSkinnedMinY();
      expect(idleRes.minY, `${role} standing Idle_Loop footMinY >= -0.005 m`).toBeGreaterThanOrEqual(-0.005);
      expect(idleRes.minY, `${role} standing Idle_Loop footMinY <= 0.020 m`).toBeLessThanOrEqual(0.02);

      // Walk cycle samples
      adapter.updatePose('walk', 1.0, 0, 0.016, false, false, { isSeated: false });
      for (let step = 0; step < 16; step++) {
        adapter.updatePose('walk', 1.0, step * 0.08, 0.08, false, false, { isSeated: false });
        adapter.root.updateMatrixWorld(true);
        const walkRes = computeSkinnedMinY();
        expect(walkRes.minY, `${role} Walk step=${step} footMinY >= -0.005 m`).toBeGreaterThanOrEqual(-0.005);
      }

      adapter.dispose();
    }
  }, 45_000);
});
