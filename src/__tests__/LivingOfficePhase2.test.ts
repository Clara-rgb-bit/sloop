import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import { buildCharacters3D } from '../components/virtualOffice/officeStageHelpers';
import { SEED_LOOPS } from '../data/seedData';
import {
  buildRandomOfficeEvent,
  canTriggerRandomOfficeEvent,
  createRandomOfficeEventController,
  evaluateRandomOfficeEventBeat,
  EVENT_COOLDOWN_MAX_MS,
  EVENT_COOLDOWN_MIN_MS,
  EVENT_DURATION_MAX_MS,
  EVENT_DURATION_MIN_MS,
  getAllRandomEventBubbles,
  getNextRandomEventCooldownMs,
  getRandomEventDurationMs,
  RANDOM_EVENT_MAX_BUBBLE_CHARS,
  RANDOM_OFFICE_EVENT_IDS,
  RECEPTIONIST_LOOP_ID,
  selectNextRandomOfficeEventId,
} from '../three/randomOfficeEvents';
import {
  computeIndividualMicroHabitInto,
  createMicroHabitScratch,
  MAX_GLANCE_YAW_RAD,
  PASSERBY_PAIR_COOLDOWN_SEC,
  PasserbyReactivityTracker,
  type PasserbyAgentSnapshot,
} from '../three/socialMicroHabits';
import {
  COFFEE_STEAM_COUNT,
  computeClockHandAngles,
  createEnvironmentalLife,
  SUNLIT_DUST_COUNT,
} from '../three/environmentalLife';
import {
  CHAIR_AABB_IDS,
  isStationSeated,
  pointIntersectsFurniture,
} from '../three/officeLayout';
import {
  buildArticulatedHuman,
  JOINT_LIMITS,
  updateArticulatedHumanPose,
} from '../three/humanCharacterBuilder';
import {
  FLAGSHIP_CHARACTER_CONFIGS,
  GlbSkinnedRigAdapter,
  selectOfficeAnimClip,
} from '../three/rigAdapter';
import { buildOfficeScene } from '../three/officeSceneBuilder';
import { createOfficeScreenTextures } from '../three/screenTextures';

describe('Phase 2: Living Human Office + Random Office Events + Environmental Life', () => {
  describe('1. Lightweight Random Office Events Engine', () => {
    it('enforces calm cooldown (45–80s) and duration (12–18s) bounds', () => {
      expect(getNextRandomEventCooldownMs(() => 0)).toBe(EVENT_COOLDOWN_MIN_MS);
      expect(getNextRandomEventCooldownMs(() => 1)).toBe(EVENT_COOLDOWN_MAX_MS);
      expect(getRandomEventDurationMs(() => 0)).toBe(EVENT_DURATION_MIN_MS);
      expect(getRandomEventDurationMs(() => 1)).toBe(EVENT_DURATION_MAX_MS);

      for (const t of [0.1, 0.35, 0.5, 0.82]) {
        const cd = getNextRandomEventCooldownMs(() => t);
        const dur = getRandomEventDurationMs(() => t);
        expect(cd).toBeGreaterThanOrEqual(45_000);
        expect(cd).toBeLessThanOrEqual(80_000);
        expect(dur).toBeGreaterThanOrEqual(12_000);
        expect(dur).toBeLessThanOrEqual(18_000);
      }
    });

    it('never repeats back-to-back across multiple shuffle-bag cycles', () => {
      const seen = new Set<string>();
      let prev: string | null = null;
      for (let step = 0; step < 30; step++) {
        const id = selectNextRandomOfficeEventId(step, 42);
        expect(id).not.toBe(prev);
        seen.add(id);
        prev = id;
      }
      expect(seen.size).toBe(RANDOM_OFFICE_EVENT_IDS.length);
    });

    it('keeps every scripted bubble strictly <= 22 characters across all 5 events', () => {
      const bubbles = getAllRandomEventBubbles();
      expect(bubbles.length).toBeGreaterThanOrEqual(25);
      for (const text of bubbles) {
        expect(
          text.length,
          `Bubble "${text}" exceeds ${RANDOM_EVENT_MAX_BUBBLE_CHARS} chars`,
        ).toBeLessThanOrEqual(RANDOM_EVENT_MAX_BUBBLE_CHARS);
        expect(text.trim().length).toBeGreaterThan(0);
      }
    });

    it('enforces strict workflow precedence and immediately yields active events on workflow signals', () => {
      const eligible = {
        isBreakMode: true,
        isReplaying: false,
        isIssueAlert: false,
        workflowMode: 'live_github' as const,
        isMotionPaused: false,
        prefersReducedMotion: false,
      };
      expect(canTriggerRandomOfficeEvent(eligible)).toBe(true);
      expect(canTriggerRandomOfficeEvent({ ...eligible, isBreakMode: false })).toBe(false);
      expect(canTriggerRandomOfficeEvent({ ...eligible, isReplaying: true })).toBe(false);
      expect(canTriggerRandomOfficeEvent({ ...eligible, isIssueAlert: true })).toBe(false);
      expect(
        canTriggerRandomOfficeEvent({ ...eligible, workflowMode: 'task_driven' }),
      ).toBe(false);
      expect(canTriggerRandomOfficeEvent({ ...eligible, isMotionPaused: true })).toBe(false);
      expect(
        canTriggerRandomOfficeEvent({ ...eligible, prefersReducedMotion: true }),
      ).toBe(false);

      const ctrl = createRandomOfficeEventController(101, () => 0.5);
      // t=0 schedules cooldown (62_500ms)
      expect(ctrl.tick(0, eligible)).toBeNull();
      expect(ctrl.getNextTriggerAtMs()).toBe(62_500);

      // Before cooldown expires -> still null
      expect(ctrl.tick(45_000, eligible)).toBeNull();

      // At cooldown expiration -> triggers beat 0
      const beat0 = ctrl.tick(62_500, eligible);
      expect(beat0).not.toBeNull();
      expect(beat0?.beatIndex).toBe(0);
      expect(ctrl.getActiveEvent()).not.toBeNull();

      // Mid-event advances to beat 1
      const beat1 = ctrl.tick(68_500, eligible);
      expect(beat1?.beatIndex).toBe(1);

      // Real workflow stage arrives -> IMMEDIATELY cancels cleanly
      expect(ctrl.tick(69_000, { ...eligible, isBreakMode: false })).toBeNull();
      expect(ctrl.getActiveEvent()).toBeNull();
      expect(ctrl.getCurrentBeatIndex()).toBeNull();
      expect(ctrl.getNextTriggerAtMs()).toBeNull();
    });

    it('validates all 5 events: receptionist boba announcement, collision-free stations, and staggered wellness stretch', () => {
      for (const eventId of RANDOM_OFFICE_EVENT_IDS) {
        const ev = buildRandomOfficeEvent(eventId, 0, 7, 12_000);
        expect(ev.participantIds.length).toBeGreaterThanOrEqual(3);

        // Verify unique participants
        expect(new Set(ev.participantIds).size).toBe(ev.participantIds.length);

        // Verify all explicit stations are collision-free & >= 1.25m apart
        const placed: Array<{ id: string; x: number; z: number }> = [];
        for (const id of ev.participantIds) {
          const st = ev.stationByParticipant[id];
          if (!st) continue;
          const ignore = isStationSeated(st) ? CHAIR_AABB_IDS : undefined;
          expect(
            pointIntersectsFurniture(st, 0.1, ignore),
            `Event ${eventId} participant ${id} station (${st.x}, ${st.z}) intersects furniture`,
          ).toBe(false);
          for (const other of placed) {
            const dist = Math.hypot(st.x - other.x, st.z - other.z);
            expect(
              dist,
              `Event ${eventId} spacing between ${id} and ${other.id} is ${dist.toFixed(2)}m`,
            ).toBeGreaterThanOrEqual(1.25);
          }
          placed.push({ id, x: st.x, z: st.z });
        }

        if (eventId === 'boba_delivery') {
          expect(ev.participantIds[0]).toBe(RECEPTIONIST_LOOP_ID);
          const f0 = evaluateRandomOfficeEventBeat(ev, 0);
          expect(f0.overridesByCharId[RECEPTIONIST_LOOP_ID]?.bubble).toBe(
            '下午茶奶茶到了！快来拿～',
          );
          expect(f0.overridesByCharId[RECEPTIONIST_LOOP_ID]?.isSpeaking).toBe(true);
        }

        if (eventId === 'llm_hot_topic') {
          // Must not disrupt seated/standing layout
          for (const id of ev.participantIds) {
            expect(ev.stationByParticipant[id]).toBeUndefined();
          }
        }

        if (eventId === 'wellness_stretch') {
          // Staggered activation across beats 0, 1, 2 (never lockstep!)
          const f0 = evaluateRandomOfficeEventBeat(ev, 0);
          const f1 = evaluateRandomOfficeEventBeat(ev, 1);
          const f2 = evaluateRandomOfficeEventBeat(ev, 2);
          const count0 = Object.keys(f0.overridesByCharId).length;
          const count1 = Object.keys(f1.overridesByCharId).length;
          const count2 = Object.keys(f2.overridesByCharId).length;
          expect(count0).toBeLessThan(count1);
          expect(count1).toBeLessThan(count2);
          expect(count2).toBe(ev.participantIds.length);
        }
      }
    });

    it('wires activeRandomEvent into buildCharacters3D strictly in break mode and ignores it in work mode', () => {
      const loopById = new Map(SEED_LOOPS.map((l) => [l.id, l]));
      const boba = buildRandomOfficeEvent('boba_delivery', 0, 1, 12_000);
      const frame0 = evaluateRandomOfficeEventBeat(boba, 0);

      const breakChars = buildCharacters3D({
        loopById,
        stage: 'deploy_release',
        roles: {},
        activeTempIds: [],
        claraMotion: { targetLoopId: null, bubble: 'ok' },
        summonedDepartmentId: null,
        isIssueAlert: false,
        isAmbientIdlePatrol: false,
        isBreakMode: true,
        isReleaseBeat: false,
        breakTick: 0,
        breakSessionSeed: 1,
        activeRandomEvent: frame0,
        activeBeatBubbles: {},
        strollTick: 0,
        selectedLoopId: 'ALL',
        claraSyncPulse: false,
        taskCountByLoop: new Map(),
        selectedCollaboratorId: null,
        officeModeOverride: 'auto',
        isActiveHandoff: false,
      });

      const receptionist = breakChars.find((c) => c.id === RECEPTIONIST_LOOP_ID);
      expect(receptionist?.bubble).toBe('下午茶奶茶到了！快来拿～');
      expect(receptionist?.isSpeaking).toBe(true);

      // In work mode, activeRandomEvent must be completely ignored
      const workChars = buildCharacters3D({
        loopById,
        stage: 'pr_review',
        roles: {},
        activeTempIds: [],
        claraMotion: { targetLoopId: null, bubble: 'ok' },
        summonedDepartmentId: null,
        isIssueAlert: false,
        isAmbientIdlePatrol: false,
        isBreakMode: false,
        isReleaseBeat: false,
        breakTick: 0,
        breakSessionSeed: 1,
        activeRandomEvent: frame0,
        activeBeatBubbles: {},
        strollTick: 0,
        selectedLoopId: 'ALL',
        claraSyncPulse: false,
        taskCountByLoop: new Map(),
        selectedCollaboratorId: null,
        officeModeOverride: 'auto',
        isActiveHandoff: false,
      });

      const workReceptionist = workChars.find((c) => c.id === RECEPTIONIST_LOOP_ID);
      expect(workReceptionist?.bubble).not.toBe('下午茶奶茶到了！快来拿～');
    });
  });

  describe('2. Zero-Alloc Social Reactivity & Human Micro-Habits', () => {
    it('triggers passerby glance/wave within 1.6m with per-pair cooldown and ignores seated/stationary pairs', () => {
      const tracker = new PasserbyReactivityTracker();
      const scratch = createMicroHabitScratch();

      const walkingPair: PasserbyAgentSnapshot[] = [
        { id: 'nOMWV1Hacco', x: 0, z: 0, facingY: 0, currentSpeed: 1.1, isSeated: false },
        { id: 'bJ12_be9kYk', x: 1.1, z: 0.4, facingY: Math.PI, currentSpeed: 0.9, isSeated: false },
      ];

      // Trigger encounter at t=1.0 and advance ~0.6s toward the bell-curve peak
      tracker.step(walkingPair, 1.0, 0.016, false);
      for (let k = 1; k <= 6; k++) {
        tracker.step(walkingPair, 1.0 + k * 0.1, 0.1, false);
      }

      scratch.glanceYawOffset = 0;
      scratch.nodPitchOffset = 0;
      scratch.waveWeight = 0;
      const activeA = tracker.readReactionInto('nOMWV1Hacco', scratch);
      expect(activeA).toBe(true);
      expect(Math.abs(scratch.glanceYawOffset)).toBeGreaterThan(0.15);
      expect(Math.abs(scratch.glanceYawOffset)).toBeLessThanOrEqual(MAX_GLANCE_YAW_RAD + 1e-6);
      expect(scratch.waveWeight).toBeGreaterThan(0.3);

      // Expire reaction past PASSERBY_REACTION_DURATION_SEC
      for (let k = 7; k <= 18; k++) {
        tracker.step(walkingPair, 1.0 + k * 0.1, 0.1, false);
      }
      scratch.glanceYawOffset = 0;
      scratch.waveWeight = 0;
      // Still within 12s pair cooldown -> must NOT re-trigger
      expect(tracker.readReactionInto('nOMWV1Hacco', scratch)).toBe(false);

      // Past pair cooldown -> can trigger again
      const afterCooldown = 1.0 + PASSERBY_PAIR_COOLDOWN_SEC + 0.5;
      tracker.step(walkingPair, afterCooldown, 0.016, false);
      for (let k = 1; k <= 5; k++) {
        tracker.step(walkingPair, afterCooldown + k * 0.1, 0.1, false);
      }
      expect(tracker.readReactionInto('nOMWV1Hacco', scratch)).toBe(true);

      // Seated pair must never trigger
      const seatedTracker = new PasserbyReactivityTracker();
      const seatedPair: PasserbyAgentSnapshot[] = [
        { id: 'a', x: 0, z: 0, facingY: 0, currentSpeed: 1.0, isSeated: true },
        { id: 'b', x: 0.8, z: 0, facingY: 0, currentSpeed: 1.0, isSeated: true },
      ];
      seatedTracker.step(seatedPair, 5.0, 0.016, false);
      seatedTracker.step(seatedPair, 5.4, 0.4, false);
      expect(seatedTracker.readReactionInto('a', scratch)).toBe(false);
    });

    it('produces desynchronized micro-habits across roles, supports speaker glance, and respects reducedMotion', () => {
      const roles: Array<{ id: string; role: HumanRoleKey }> = [
        { id: 'nOMWV1Hacco', role: 'clara' },
        { id: '5lVbOYZ1IK4', role: 'artist' },
        { id: 'bJ12_be9kYk', role: 'dev-lead' },
        { id: '6q03Q_Kh-H4', role: 'perf' },
        { id: 'Z5RnqIOqgY4', role: 'sec' },
      ];
      const scratch = createMicroHabitScratch();
      const signatures = new Set<string>();

      for (const r of roles) {
        const samples: number[] = [];
        for (let t = 0; t < 12; t += 0.5) {
          computeIndividualMicroHabitInto(
            r.id,
            r.role,
            t,
            'idle',
            false,
            0,
            false,
            scratch,
          );
          samples.push(
            Math.round((scratch.glanceYawOffset + scratch.nodPitchOffset + scratch.headRollOffset) * 1000),
          );
        }
        signatures.add(samples.join(','));
      }
      // Every character has a distinct desynchronized timeline (never lockstep)
      expect(signatures.size).toBe(roles.length);

      // Listener speaker glance biases head toward speaker
      computeIndividualMicroHabitInto(
        'nOMWV1Hacco',
        'clara',
        2.0,
        'chat_listen',
        false,
        0.4,
        false,
        scratch,
      );
      expect(scratch.glanceYawOffset).toBeGreaterThan(0.15);

      // reducedMotion zeroes all micro-habit outputs
      computeIndividualMicroHabitInto(
        'nOMWV1Hacco',
        'clara',
        2.0,
        'chat_listen',
        false,
        0.4,
        true,
        scratch,
      );
      expect(scratch.glanceYawOffset).toBe(0);
      expect(scratch.nodPitchOffset).toBe(0);
      expect(scratch.headRollOffset).toBe(0);
      expect(scratch.waveWeight).toBe(0);
      expect(scratch.stretchBoost).toBe(0);
    });

    it('applies micro-habits and seated stretch safely on both Procedural and GLB rigs', () => {
      const procRig = buildArticulatedHuman('test-seated-stretch', 'permanent', 'pm');
      for (let i = 0; i < 15; i++) {
        updateArticulatedHumanPose(procRig, 'stretch', 0, i * 0.1, 0.05, false, false, {
          isSeated: true,
          glanceYawOffset: 0.35,
          nodPitchOffset: 0.08,
          headRollOffset: 0.05,
          waveWeight: 0.4,
          stretchBoost: 0.2,
        });
      }
      expect(procRig.sitWeight).toBeGreaterThan(0.8);
      expect(procRig.leftKnee.rotation.x).toBeLessThanOrEqual(JOINT_LIMITS.kneePitchMax + 1e-6);
      procRig.dispose();

      // GLB rig seated stretch selects Sitting_Stretch_Loop and applies additive head micro-rotation
      expect(selectOfficeAnimClip('stretch', 'female', 0, true)).toBe('Sitting_Stretch_Loop');
      expect(selectOfficeAnimClip('stretch', 'female', 0, false)).toBe('Idle_Loop');

      const mockModel = new THREE.Group();
      const headBone = new THREE.Bone();
      headBone.name = 'mixamorigHead';
      mockModel.add(headBone);
      const glbRig = new GlbSkinnedRigAdapter(
        'clara-test',
        'permanent',
        FLAGSHIP_CHARACTER_CONFIGS.clara!,
        mockModel,
      );
      glbRig.updatePose('idle', 0, 1.0, 0.016, false, false, {
        glanceYawOffset: 0.25,
        nodPitchOffset: 0.05,
      });
      expect(Math.abs(headBone.quaternion.y)).toBeGreaterThan(0.05);
      glbRig.dispose();
    });
  });

  describe('3. Zero-Alloc Lightweight Environmental Life', () => {
    it('computes accurate local wall clock hand angles', () => {
      const noon = computeClockHandAngles(12, 0, 0);
      expect(noon.hourRad).toBeCloseTo(0, 5);
      expect(noon.minuteRad).toBeCloseTo(0, 5);

      const threeOClock = computeClockHandAngles(3, 0, 0);
      expect(threeOClock.hourRad).toBeCloseTo(Math.PI / 2, 5);
      expect(threeOClock.minuteRad).toBeCloseTo(0, 5);

      const sixThirty = computeClockHandAngles(18, 30, 0);
      expect(sixThirty.minuteRad).toBeCloseTo(Math.PI, 5);
      expect(sixThirty.hourRad).toBeCloseTo((6.5 / 12) * Math.PI * 2, 5);
    });

    it('builds instanced coffee steam, sunlit dust motes, and wall clock (+3 draw calls) with reducedMotion support and clean disposal', () => {
      const env = createEnvironmentalLife();
      expect(env.steamMesh).toBeInstanceOf(THREE.InstancedMesh);
      expect(env.steamMesh.count).toBe(COFFEE_STEAM_COUNT);
      expect(env.steamMesh.count).toBeGreaterThanOrEqual(10);
      expect(env.steamMesh.count).toBeLessThanOrEqual(14);

      expect(env.dustMesh).toBeInstanceOf(THREE.InstancedMesh);
      expect(env.dustMesh.count).toBe(SUNLIT_DUST_COUNT);
      expect(env.dustMesh.count).toBeGreaterThanOrEqual(18);
      expect(env.dustMesh.count).toBeLessThanOrEqual(24);

      expect(env.wallClockMesh).toBeInstanceOf(THREE.Mesh);

      // Verify animation updates instance matrices cleanly
      const mBefore = new THREE.Matrix4();
      const mAfter = new THREE.Matrix4();
      env.steamMesh.getMatrixAt(0, mBefore);
      env.update(2.4, false, new Date(2026, 5, 1, 14, 30, 0));
      env.steamMesh.getMatrixAt(0, mAfter);
      expect(mBefore.equals(mAfter)).toBe(false);

      // Verify reducedMotion freezes steam/dust updates cleanly
      env.update(10.0, true);
      env.steamMesh.getMatrixAt(0, mBefore);
      env.update(15.0, true);
      env.steamMesh.getMatrixAt(0, mAfter);
      expect(mBefore.equals(mAfter)).toBe(true);

      env.dispose();
    });

    it('integrates environmentalLife into buildOfficeScene and updateAmbient cleanly', () => {
      const textures = createOfficeScreenTextures();
      const built = buildOfficeScene(textures);
      expect(built.environmentalLife).toBeDefined();
      expect(built.root.getObjectByName('office-environmental-life')).toBeTruthy();
      expect(built.root.getObjectByName('coffee-steam-wisps')).toBeTruthy();
      expect(built.root.getObjectByName('sunlit-dust-motes')).toBeTruthy();
      expect(built.root.getObjectByName('office-wall-clock')).toBeTruthy();

      expect(() => built.updateAmbient(1.5, true, true, false)).not.toThrow();
      expect(() => built.updateAmbient(2.5, false, false, true)).not.toThrow();

      built.dispose();
      textures.dispose();
    });

    it('keeps all east pantry steam wisps strictly west of coolerRecess and coolerBase across animation timestamps and reducedMotion', () => {
      const env = createEnvironmentalLife();
      const m = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      // coolerRecess starts at X = 10.32, coolerBase starts at X = 10.34
      const COOLER_RECESS_MIN_X = 10.32;
      const COOLER_BASE_MIN_X = 10.34;

      const sampleTimestamps = [0, 0.35, 0.75, 1.25, 2.0, 3.1, 4.5, 6.2, 8.8, 12.4];
      for (const t of sampleTimestamps) {
        env.update(t, false);
        for (let i = 6; i < COFFEE_STEAM_COUNT; i++) {
          env.steamMesh.getMatrixAt(i, m);
          pos.setFromMatrixPosition(m);
          expect(
            pos.x,
            `East pantry steam wisp #${i} at t=${t}s (x=${pos.x.toFixed(4)}) intersects coolerRecess`,
          ).toBeLessThan(COOLER_RECESS_MIN_X);
          expect(pos.x).toBeLessThan(COOLER_BASE_MIN_X);
        }
      }

      // reducedMotion static pose (t = 0.35) must also stay strictly west of cooler
      env.update(5.0, true);
      for (let i = 6; i < COFFEE_STEAM_COUNT; i++) {
        env.steamMesh.getMatrixAt(i, m);
        pos.setFromMatrixPosition(m);
        expect(
          pos.x,
          `Reduced-motion east pantry steam wisp #${i} (x=${pos.x.toFixed(4)}) intersects coolerRecess`,
        ).toBeLessThan(COOLER_RECESS_MIN_X);
        expect(pos.x).toBeLessThan(COOLER_BASE_MIN_X);
      }

      env.dispose();
    });
  });
});
