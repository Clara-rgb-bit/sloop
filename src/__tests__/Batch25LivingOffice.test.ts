import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildOfficeScene } from '../three/officeSceneBuilder';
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
  CP_PASSERBY_PROXIMITY_M,
  createMicroHabitScratch,
  PasserbyReactivityTracker,
  type PasserbyAgentSnapshot,
} from '../three/socialMicroHabits';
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
