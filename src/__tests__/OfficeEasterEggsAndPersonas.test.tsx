import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  CAUGHT_SLACKING_COOLDOWN_SEC,
  CAUGHT_SLACKING_HOVER_THRESHOLD_SEC,
  CAUGHT_SLACKING_SERIOUS_LINES,
  CAUGHT_SLACKING_ZOOM_DIST_M,
  CaughtSlackingTracker,
  CLICKABLE_OFFICE_PROP_IDS,
  getCaughtSlackingBubble,
  getOfficePropMemo,
  isNightChatterHour,
  NIGHT_MODE_CONVERSATIONS,
  NIGHT_MODE_SOLO_QUIPS,
  OFFICE_PROP_REGISTRY,
  resolveCaughtSlackingPose,
} from '../three/officeEasterEggs';
import {
  ALL_BREAK_CHARACTER_IDS,
  CHARACTER_PERSONA_SOLO_POOLS,
  computeBreakCharacterState,
  E_TYPE_CHARACTER_IDS,
  I_TYPE_CHARACTER_IDS,
  resolveBreakFormation,
  SOCIAL_BREAK_ZONES,
  SOCIAL_PERSONALITY_PREFERENCES,
} from '../three/socialBreakMode';
import {
  buildRandomOfficeEvent,
  evaluateRandomOfficeEventBeat,
  RANDOM_OFFICE_EVENT_IDS,
} from '../three/randomOfficeEvents';
import {
  getReleaseCelebrationBubble,
  RELEASE_CELEBRATION_POOLS,
} from '../three/lifecycleChoreography';
import { STAGE_HANDOFF_SCRIPT_POOLS } from '../three/handoffDialogue';
import { buildOfficeScene } from '../three/officeSceneBuilder';
import { createOfficeScreenTextures } from '../three/screenTextures';
import { selectOfficeAnimClip } from '../three/rigAdapter';
import { buildCharacters3D } from '../components/virtualOffice/officeStageHelpers';
import { SEED_LOOPS } from '../data/seedData';
import type { ResolvedWorkflowState } from '../types/workflow';

import * as webglSupport from '../three/webglSupport';
import * as StageLoader from '../components/VirtualOfficeStageLoader';
import { VirtualOfficeStage } from '../components/VirtualOfficeStage';

describe('Part A.1 — Caught Slacking -> Pretend to Work Seriously', () => {
  it('triggers after >2s hover/selection in break mode, snaps posture upright, and recovers smoothly', () => {
    const tracker = new CaughtSlackingTracker();
    const agents = [
      { id: 'bJ12_be9kYk', x: -2.7, z: 4.38, currentSpeed: 0, isSelected: false },
      { id: 'nOMWV1Hacco', x: 1.85, z: 1.18, currentSpeed: 0, isSelected: false },
    ];

    // Under 2s hover -> not triggered yet
    for (let i = 0; i < 18; i++) {
      expect(
        tracker.step({
          agents,
          hoveredCharId: 'bJ12_be9kYk',
          cameraX: 0,
          cameraY: 14,
          cameraZ: 18,
          dt: 0.1,
          isBreakMode: true,
        }),
      ).toBeNull();
    }
    expect(tracker.isCaught('bJ12_be9kYk')).toBe(false);

    // Crosses 2.0s threshold -> caught slacking!
    let caughtId: string | null = null;
    for (let i = 0; i < 4; i++) {
      caughtId = tracker.step({
        agents,
        hoveredCharId: 'bJ12_be9kYk',
        cameraX: 0,
        cameraY: 14,
        cameraZ: 18,
        dt: 0.1,
        isBreakMode: true,
      });
    }
    expect(caughtId).toBe('bJ12_be9kYk');
    expect(tracker.isCaught('bJ12_be9kYk')).toBe(true);
    expect(tracker.getStartleImpulse('bJ12_be9kYk')).toBeGreaterThan(0);

    // Serious bubble is <= 22 chars
    const seriousBubble = getCaughtSlackingBubble('bJ12_be9kYk', 0);
    expect(seriousBubble.length).toBeGreaterThan(0);
    expect(seriousBubble.length).toBeLessThanOrEqual(22);

    // Move away -> stays briefly during grace cooldown, then returns cleanly
    const duringCooldown = tracker.step({
      agents,
      hoveredCharId: null,
      cameraX: 0,
      cameraY: 14,
      cameraZ: 18,
      dt: 0.1,
      isBreakMode: true,
    });
    expect(duringCooldown).toBe('bJ12_be9kYk');

    const stepsToClear = Math.ceil((CAUGHT_SLACKING_COOLDOWN_SEC + 0.3) / 0.1);
    let afterCooldown: string | null = 'bJ12_be9kYk';
    for (let i = 0; i < stepsToClear; i++) {
      afterCooldown = tracker.step({
        agents,
        hoveredCharId: null,
        cameraX: 0,
        cameraY: 14,
        cameraZ: 18,
        dt: 0.1,
        isBreakMode: true,
      });
    }
    expect(afterCooldown).toBeNull();
    expect(tracker.isCaught('bJ12_be9kYk')).toBe(false);
  });

  it('triggers on close camera zoom, resets immediately on real workflow (work mode), and respects solo-no-talking / no lounge air-typing', () => {
    const tracker = new CaughtSlackingTracker();
    const agents = [
      { id: 'temp-dev-engineer', x: 0, z: 0, currentSpeed: 0, isSelected: false },
    ];

    // Camera zoomed within threshold -> caught immediately
    const caught = tracker.step({
      agents,
      hoveredCharId: null,
      cameraX: 0,
      cameraY: 2.0,
      cameraZ: CAUGHT_SLACKING_ZOOM_DIST_M - 1.5,
      dt: 0.05,
      isBreakMode: true,
    });
    expect(caught).toBe('temp-dev-engineer');

    // Real workflow arrives -> immediately yields & clears
    const cleared = tracker.step({
      agents,
      hoveredCharId: 'temp-dev-engineer',
      cameraX: 0,
      cameraY: 2.0,
      cameraZ: 2.5,
      dt: 0.05,
      isBreakMode: false,
    });
    expect(cleared).toBeNull();
    expect(tracker.isCaught('temp-dev-engineer')).toBe(false);

    // Posture rules: workstation seated -> sit_type; lounge seat or standing -> idle (no air-typing, no talking gestures)
    expect(resolveCaughtSlackingPose(true, false)).toBe('sit_type');
    expect(resolveCaughtSlackingPose(true, true)).toBe('idle');
    expect(resolveCaughtSlackingPose(false, false)).toBe('idle');
    expect(selectOfficeAnimClip('idle', 'male', 0, false, false)).toBe('Idle_Loop');
    expect(selectOfficeAnimClip('idle', 'female', 0, true, false, true)).toBe(
      'Sitting_Relaxed_Loop',
    );
    expect(CAUGHT_SLACKING_HOVER_THRESHOLD_SEC).toBe(2.0);

    // Every character's serious lines are <= 22 chars
    for (const id of ALL_BREAK_CHARACTER_IDS) {
      const pool = CAUGHT_SLACKING_SERIOUS_LINES[id];
      expect(pool?.length, `Missing caught-slacking lines for ${id}`).toBeGreaterThanOrEqual(3);
      for (const line of pool) {
        expect(line.length).toBeGreaterThan(0);
        expect(line.length).toBeLessThanOrEqual(22);
      }
    }
  });
});

describe('Part A.2 — Pantry "Last Snack / Iced Americano" Mini-Skit', () => {
  it('registers pantry_last_snack event with zero mugs and <= 22 char lines, plus pantry cluster conversations', () => {
    expect(RANDOM_OFFICE_EVENT_IDS).toContain('pantry_last_snack');

    const ev = buildRandomOfficeEvent('pantry_last_snack', 0, 12, 14_000);
    expect(ev.participantIds).toHaveLength(3);
    for (const hasCup of Object.values(ev.coffeeCupByParticipant)) {
      expect(hasCup).toBe(false);
    }

    for (const beat of [0, 1, 2] as const) {
      const frame = evaluateRandomOfficeEventBeat(ev, beat);
      const overrides = Object.values(frame.overridesByCharId);
      expect(overrides.some((o) => o.isSpeaking && o.bubble)).toBe(true);
      for (const o of overrides) {
        expect(Boolean(o.hasCoffeeCup)).toBe(false);
        if (o.bubble) {
          expect(o.bubble.length).toBeGreaterThan(0);
          expect(o.bubble.length).toBeLessThanOrEqual(22);
        }
      }
    }

    const pantryZone = SOCIAL_BREAK_ZONES.find((z) => z.id === 'pantry_corridor')!;
    const pantryLines = pantryZone.conversations.flatMap((c) => c.lines);
    expect(pantryLines.some((l) => l.includes('最后一块小蛋糕'))).toBe(true);
    expect(pantryLines.some((l) => l.includes('最后一杯冰美式'))).toBe(true);
  });
});

describe('Part A.3 — Night Mode "Who\'s Still Grinding" Chatter', () => {
  it('activates night chatter during late hours (22:00–05:00 / Night mood) and unlocks night banter in break mode', () => {
    for (const nightHour of [21, 22, 23, 0, 1, 3, 5]) {
      expect(isNightChatterHour(nightHour)).toBe(true);
    }
    for (const dayHour of [7, 10, 14, 17, 19]) {
      expect(isNightChatterHour(dayHour)).toBe(false);
    }

    const nightLineSet = new Set([
      ...NIGHT_MODE_CONVERSATIONS.flatMap((c) => c.lines),
      ...NIGHT_MODE_SOLO_QUIPS,
    ]);
    for (const line of nightLineSet) {
      expect(line.length).toBeGreaterThan(0);
      expect(line.length).toBeLessThanOrEqual(22);
    }

    let sawNightClusterOrSolo = false;
    for (let tick = 0; tick < 60 && !sawNightClusterOrSolo; tick++) {
      for (const id of ALL_BREAK_CHARACTER_IDS) {
        const state = computeBreakCharacterState(id, tick, 99, { isNightMode: true });
        if (state?.bubble && nightLineSet.has(state.bubble)) {
          sawNightClusterOrSolo = true;
          break;
        }
      }
    }
    expect(sawNightClusterOrSolo).toBe(true);

    // Daytime (isNightMode: false) never emits night-only lines
    for (let tick = 0; tick < 20; tick++) {
      for (const id of ALL_BREAK_CHARACTER_IDS) {
        const state = computeBreakCharacterState(id, tick, 99, { isNightMode: false });
        if (state?.bubble) {
          expect(nightLineSet.has(state.bubble)).toBe(false);
        }
      }
    }
  });
});

describe('Part A.4 — Clickable Office Props (Zero Extra Draw Calls + Accessible Popover)', () => {
  it('tags existing whiteboard, pantry cooler, and snack shelf meshes with zero new meshes and supports raycasting', () => {
    const textures = createOfficeScreenTextures();
    const built = buildOfficeScene(textures);
    built.root.updateMatrixWorld(true);

    expect(built.interactivePropMeshes.length).toBeGreaterThanOrEqual(4);
    const taggedPropIds = new Set(
      built.interactivePropMeshes.map((m) => m.userData?.officePropId),
    );
    for (const propId of CLICKABLE_OFFICE_PROP_IDS) {
      expect(taggedPropIds.has(propId)).toBe(true);
    }

    // Raycast directly at the existing left-wall whiteboard face (-10.795, 1.85, 0.7)
    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(-8.0, 1.85, 0.7),
      new THREE.Vector3(-1, 0, 0),
    );
    const hits = raycaster.intersectObjects(
      built.interactivePropMeshes as THREE.Object3D[],
      false,
    );
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0].object.userData.officePropId).toBe('whiteboard');

    // Fortune/memo registry rotates without back-to-back repeats
    for (const propId of CLICKABLE_OFFICE_PROP_IDS) {
      expect(OFFICE_PROP_REGISTRY[propId].memos.length).toBeGreaterThanOrEqual(5);
      const m0 = getOfficePropMemo(propId, 0);
      const m1 = getOfficePropMemo(propId, 1);
      expect(m0.message).not.toBe(m1.message);
    }

    built.dispose();
    textures.dispose();
  });

  it('opens accessible memo/fortune popover on prop click, supports reroll, Escape, close button, and click-away dismissal', async () => {
    const webglSpy = vi.spyOn(webglSupport, 'isWebGLAvailable').mockReturnValue(true);
    const loaderSpy = vi.spyOn(StageLoader, 'loadOffice3DCanvas').mockResolvedValue({
      Office3DCanvas: ({
        onSelectOfficeProp,
      }: {
        onSelectOfficeProp?: (propId: 'whiteboard' | 'pantry_cooler' | 'snack_shelf') => void;
      }) => (
        <div data-testid="mock-office-3d-canvas">
          <button
            type="button"
            data-testid="trigger-whiteboard-prop"
            onClick={() => onSelectOfficeProp?.('whiteboard')}
          >
            Whiteboard
          </button>
          <button
            type="button"
            data-testid="trigger-cooler-prop"
            onClick={() => onSelectOfficeProp?.('pantry_cooler')}
          >
            Cooler
          </button>
        </div>
      ),
    } as unknown as typeof import('../components/Office3DCanvas'));
    try {
      const nowIso = new Date().toISOString();
      const workflow: ResolvedWorkflowState = {
        mode: 'live_github',
        source: 'live_github',
        stage: 'deploy_release',
        stageIndex: 6,
        stageLabel: '上线交付',
        lifecyclePhase: 'idle',
        activeRoles: [],
        activeDepartment: '统筹部',
        activeOwners: [],
        activeTaskSummary: 'All green',
        roles: {},
        requirementId: 'SLOOP-1',
        requirementTitle: 'Easter Eggs',
        broadcast: 'All green',
        ciStatus: 'passing',
        updatedAt: nowIso,
        lastSyncedAt: nowIso,
        prNumber: null,
        runId: null,
        lastHandoff: null,
      };

      render(
        <VirtualOfficeStage
          loops={SEED_LOOPS}
          selectedLoopId="ALL"
          selectedCollaboratorId={null}
          workflow={workflow}
          isReplaying={false}
          hasManualOverride={false}
          taskCountByLoop={new Map()}
          activePrNumber={null}
          activePrCiLabel="PASS"
          activePrCiTone="emerald"
          githubActionsSummary="All green"
          onToggleReplay={vi.fn()}
          onSelectStage={vi.fn()}
          onClearStageOverride={vi.fn()}
          onSelectLoop={vi.fn()}
          onSelectCollaborator={vi.fn()}
        />,
      );

      const wbBtn = await screen.findByTestId('trigger-whiteboard-prop');
      fireEvent.click(wbBtn);

      const popover = screen.getByTestId('office-prop-memo-popover');
      expect(popover).toHaveAttribute('role', 'dialog');
      expect(popover).toHaveAttribute('aria-modal', 'false');
      expect(popover).toHaveAttribute('data-prop-id', 'whiteboard');
      const firstMsg = popover.querySelector('#office-prop-memo-body')?.textContent;
      expect(firstMsg).toBeTruthy();

      // Reroll shows a different memo
      fireEvent.click(screen.getByTestId('office-prop-memo-reroll'));
      const secondMsg = screen
        .getByTestId('office-prop-memo-popover')
        .querySelector('#office-prop-memo-body')?.textContent;
      expect(secondMsg).not.toBe(firstMsg);

      // Escape dismisses cleanly
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByTestId('office-prop-memo-popover')).toBeNull();

      // Reopen via pantry cooler & dismiss via close button
      fireEvent.click(screen.getByTestId('trigger-cooler-prop'));
      expect(screen.getByTestId('office-prop-memo-popover')).toHaveAttribute(
        'data-prop-id',
        'pantry_cooler',
      );
      fireEvent.click(screen.getByTestId('office-prop-memo-close'));
      expect(screen.queryByTestId('office-prop-memo-popover')).toBeNull();

      // Reopen & dismiss via click-away
      fireEvent.click(wbBtn);
      expect(screen.getByTestId('office-prop-memo-popover')).toBeInTheDocument();
      fireEvent.pointerDown(document.body);
      expect(screen.queryByTestId('office-prop-memo-popover')).toBeNull();
    } finally {
      webglSpy.mockRestore();
      loaderSpy.mockRestore();
    }
  });
});

describe('Part A.5 — PR Merge / Release Celebration Quips', () => {
  it('includes celebratory quips (e.g. 感谢测试没拦我, 今晚加鸡腿) for deploy_release across all 11 characters', () => {
    const allReleaseLines = [
      ...Object.values(RELEASE_CELEBRATION_POOLS).flat(),
      ...STAGE_HANDOFF_SCRIPT_POOLS.deploy_release.variants.flatMap((v) => [
        v.senderLine,
        v.receiverLine,
      ]),
    ];

    expect(allReleaseLines.some((l) => l.includes('感谢测试没拦我'))).toBe(true);
    expect(allReleaseLines.some((l) => l.includes('今晚') && l.includes('加鸡腿'))).toBe(true);

    for (const id of ALL_BREAK_CHARACTER_IDS) {
      const bubble = getReleaseCelebrationBubble(id, 1);
      expect(bubble).toBeTruthy();
      expect(bubble!.length).toBeLessThanOrEqual(22);
    }

    const loopById = new Map(SEED_LOOPS.map((l) => [l.id, l]));
    const releaseChars = buildCharacters3D({
      loopById,
      stage: 'deploy_release',
      roles: {},
      activeTempIds: [],
      claraMotion: { targetLoopId: null, bubble: 'ok' },
      summonedDepartmentId: null,
      isIssueAlert: false,
      isAmbientIdlePatrol: false,
      isBreakMode: false,
      isReleaseBeat: true,
      breakTick: 1,
      breakSessionSeed: 1,
      activeBeatBubbles: {},
      strollTick: 0,
      selectedLoopId: 'ALL',
      claraSyncPulse: false,
      taskCountByLoop: new Map(),
      selectedCollaboratorId: null,
      officeModeOverride: 'auto',
      isActiveHandoff: false,
    });
    expect(releaseChars).toHaveLength(11);
    for (const c of releaseChars) {
      expect(c.station.pose).toBe('celebrate');
      expect(c.bubble).toBeTruthy();
      expect(c.bubble!.length).toBeLessThanOrEqual(22);
    }
  });
});

describe('Part B — 11-Character Distinct Personas & E/I Social Clustering Weights', () => {
  it('gives all 11 characters distinct persona solo pools (<= 22 chars each) with recognizable voices', () => {
    const poolSignatures = new Set<string>();
    for (const id of ALL_BREAK_CHARACTER_IDS) {
      const pool = CHARACTER_PERSONA_SOLO_POOLS[id];
      expect(pool, `Missing persona solo pool for ${id}`).toBeDefined();
      expect(pool.length).toBeGreaterThanOrEqual(8);
      for (const line of pool) {
        expect(line.length).toBeGreaterThan(0);
        expect(line.length).toBeLessThanOrEqual(22);
      }
      poolSignatures.add(pool[0]);
    }
    // All 11 characters have genuinely distinct persona voices
    expect(poolSignatures.size).toBe(11);

    // Spot-check signature voices
    expect(CHARACTER_PERSONA_SOLO_POOLS.nOMWV1Hacco.some((l) => l.includes('日程'))).toBe(true);
    expect(CHARACTER_PERSONA_SOLO_POOLS.yEfP99g5IZw.some((l) => l.includes('用户价值'))).toBe(true);
    expect(CHARACTER_PERSONA_SOLO_POOLS.bJ12_be9kYk.some((l) => l.includes('能跑的代码先别动'))).toBe(true);
    expect(CHARACTER_PERSONA_SOLO_POOLS.KLtMgzvhtP8.some((l) => l.includes('边界条件'))).toBe(true);
    expect(CHARACTER_PERSONA_SOLO_POOLS['5lVbOYZ1IK4'].some((l) => l.includes('暖光'))).toBe(true);
    expect(CHARACTER_PERSONA_SOLO_POOLS.Up1trh_F8Hw.some((l) => l.includes('Tab 顺序'))).toBe(true);
    expect(CHARACTER_PERSONA_SOLO_POOLS['6q03Q_Kh-H4'].some((l) => l.includes('Draw Call'))).toBe(true);
    expect(CHARACTER_PERSONA_SOLO_POOLS.Z5RnqIOqgY4.some((l) => l.includes('外卖到了'))).toBe(true);
    expect(CHARACTER_PERSONA_SOLO_POOLS['temp-ops-engineer'].some((l) => l.includes('监控一片绿'))).toBe(true);
  });

  it('weights I-types toward quiet solo strolls and E-types toward social clusters while keeping all 11 balanced', () => {
    for (const id of E_TYPE_CHARACTER_IDS) {
      expect(SOCIAL_PERSONALITY_PREFERENCES[id]?.type).toBe('E');
      expect(SOCIAL_PERSONALITY_PREFERENCES[id].clusterWeight).toBeGreaterThan(1.0);
      expect(SOCIAL_PERSONALITY_PREFERENCES[id].soloWeight).toBeLessThan(1.0);
    }
    for (const id of I_TYPE_CHARACTER_IDS) {
      expect(SOCIAL_PERSONALITY_PREFERENCES[id]?.type).toBe('I');
      expect(SOCIAL_PERSONALITY_PREFERENCES[id].soloWeight).toBeGreaterThan(1.0);
      expect(SOCIAL_PERSONALITY_PREFERENCES[id].clusterWeight).toBeLessThan(1.0);
    }

    const eSet = new Set<string>(E_TYPE_CHARACTER_IDS);
    const iSet = new Set<string>(I_TYPE_CHARACTER_IDS);
    let eSoloCount = 0;
    let iSoloCount = 0;
    let ePreferredClusterCount = 0;
    let eTotalClusterCount = 0;

    for (let seed = 1; seed <= 120; seed++) {
      const formation = resolveBreakFormation(0, seed);
      for (const s of formation.strollers) {
        if (eSet.has(s.id)) eSoloCount += 1;
        if (iSet.has(s.id)) iSoloCount += 1;
      }
      for (const c of formation.clusters) {
        for (const m of c.members) {
          if (eSet.has(m.id)) {
            eTotalClusterCount += 1;
            if (
              c.id === 'lounge_coffee' ||
              c.id === 'pantry_corridor' ||
              c.id === 'whiteboard_pair'
            ) {
              ePreferredClusterCount += 1;
            }
          }
        }
      }
    }

    // I-types stroll solo significantly more often than E-types
    expect(iSoloCount).toBeGreaterThan(eSoloCount * 1.4);
    // E-types spend the strong majority of cluster time in social zones
    expect(ePreferredClusterCount / Math.max(1, eTotalClusterCount)).toBeGreaterThan(0.65);
  });
});
