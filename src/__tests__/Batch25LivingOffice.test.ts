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
  ARTIST_LOOP_ID,
  BREAK_STROLL_BUBBLES,
  computeBreakCharacterState,
  CP_COVERUP_CONVERSATIONS,
  CP_SECRET_ROMANCE_CONVERSATIONS,
  DEV_LEAD_LOOP_ID,
  resolveBreakFormation,
  ROMANCE_CP_IDS,
  SOCIAL_BREAK_ZONES,
} from '../three/socialBreakMode';
import {
  computeIndividualMicroHabitInto,
  CP_PASSERBY_PROXIMITY_M,
  createMicroHabitScratch,
  hasNearbyConversationPartner,
  PasserbyReactivityTracker,
  type ConversationPartnerSnapshot,
  type PasserbyAgentSnapshot,
} from '../three/socialMicroHabits';
import {
  FLAGSHIP_CHARACTER_CONFIGS,
  GlbSkinnedRigAdapter,
  resolveNonSoloPose,
  selectOfficeAnimClip,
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
  PERMANENT_STATIONS_3D,
  resolveSeatSurfaceY,
} from '../three/officeLayout';
import { CLARA_LOOP_ID, PERMANENT_OFFICE_CHARACTERS } from '../data/officeCharacters';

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

describe('Batch 2.5 — Underground Office Romance Easter Egg (dev-lead × artist)', () => {
  it('increases dev-lead × artist co-location in pantry/lounge during break mode while keeping calm formation diversity', () => {
    expect(ROMANCE_CP_IDS).toEqual([DEV_LEAD_LOOP_ID, ARTIST_LOOP_ID]);

    let sameClusterCount = 0;
    const totalSamples = 60;
    for (let i = 0; i < totalSamples; i++) {
      const f = resolveBreakFormation(i * 12, 100 + i * 7);
      const devCluster = f.clusters.find((c) => c.members.some((m) => m.id === DEV_LEAD_LOOP_ID));
      const artistCluster = f.clusters.find((c) => c.members.some((m) => m.id === ARTIST_LOOP_ID));
      if (devCluster && artistCluster && devCluster === artistCluster) {
        sameClusterCount += 1;
      }
    }
    // Elevated co-location vs uniform random (~10%), yet still varied (< 95%)
    expect(sameClusterCount).toBeGreaterThanOrEqual(15);
    expect(sameClusterCount).toBeLessThan(totalSamples);
  });

  it('routes dev-lead × artist clusters to secret-romance (2-person) or cover-up (3-person) lines, all <= 22 chars', () => {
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
          c.members.some((m) => m.id === DEV_LEAD_LOOP_ID) &&
          c.members.some((m) => m.id === ARTIST_LOOP_ID),
      );
      if (!cpCluster) continue;
      for (let tick = 0; tick < 6; tick++) {
        const devState = computeBreakCharacterState(DEV_LEAD_LOOP_ID, tick, seed);
        const artState = computeBreakCharacterState(ARTIST_LOOP_ID, tick, seed);
        for (const b of [devState?.bubble, artState?.bubble]) {
          if (!b) continue;
          if (cpCluster.members.length === 2 && secretSet.has(b)) sawSecret = true;
          if (cpCluster.members.length >= 3 && coverupSet.has(b)) sawCoverup = true;
        }
      }
    }
    expect(sawSecret).toBe(true);
    expect(sawCoverup).toBe(true);
  });

  it('triggers subtle CP passerby eye-contact/light-wave in break mode (even when one is seated) and disables it in work mode', () => {
    const makeActors = (): PasserbyAgentSnapshot[] => [
      {
        id: DEV_LEAD_LOOP_ID,
        x: 0,
        z: 0,
        facingY: 0,
        currentSpeed: 0,
        isSeated: true,
      },
      {
        id: ARTIST_LOOP_ID,
        x: CP_PASSERBY_PROXIMITY_M - 0.3,
        z: 0,
        facingY: Math.PI,
        currentSpeed: 0.9,
        isSeated: false,
      },
    ];

    const breakTracker = new PasserbyReactivityTracker();
    breakTracker.step(makeActors(), 10, 0.016, false, true);
    const scratchDev = createMicroHabitScratch();
    const scratchArt = createMicroHabitScratch();
    expect(breakTracker.readReactionInto(DEV_LEAD_LOOP_ID, scratchDev)).toBe(true);
    expect(breakTracker.readReactionInto(ARTIST_LOOP_ID, scratchArt)).toBe(true);

    // Work mode: instant override — CP passerby reactivity is strictly disabled
    const workTracker = new PasserbyReactivityTracker();
    workTracker.step(makeActors(), 10, 0.016, false, false);
    expect(workTracker.readReactionInto(DEV_LEAD_LOOP_ID, createMicroHabitScratch())).toBe(false);
    expect(workTracker.readReactionInto(ARTIST_LOOP_ID, createMicroHabitScratch())).toBe(false);
  });

  it('includes secret_pantry_note and newyear_candy_share random office events with zero handheld mugs and <= 22 char bubbles', () => {
    expect(RANDOM_OFFICE_EVENT_IDS).toContain('secret_pantry_note');
    expect(RANDOM_OFFICE_EVENT_IDS).toContain('newyear_candy_share');

    for (const eventId of ['secret_pantry_note', 'newyear_candy_share'] as const) {
      const ev = buildRandomOfficeEvent(eventId, 1, 42, 15_000);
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
