import { beforeEach, describe, expect, it } from 'vitest';
import {
  createRecentHistoryPicker,
  pickFromShuffleBag,
  pickShuffleBagIndex,
  type DialogueTopic,
} from '../three/dialogueSelector';
import {
  DEPARTMENT_SUMMON_SCRIPT_POOLS,
  DYNAMIC_HANDOFF_RECEIVER_LINES,
  ISSUE_ALERT_SCRIPT_POOLS,
  resetHandoffDialogueHistory,
  resolveHandoffDialogueExchange,
  STAGE_HANDOFF_SCRIPT_POOLS,
} from '../three/handoffDialogue';
import {
  getReleaseCelebrationBubble,
  RELEASE_CELEBRATION_BUBBLES,
  RELEASE_CELEBRATION_POOLS,
} from '../three/lifecycleChoreography';
import {
  ALL_BREAK_CHARACTER_IDS,
  BREAK_ARTIST_CHILL_BUBBLES,
  BREAK_DESK_CHILL_BUBBLES,
  BREAK_STROLL_BUBBLES,
  computeBreakCharacterState,
  createRandomBreakSeed,
  getFormationDurationTicks,
  getNextBreakTickDelayMs,
  resolveBreakFormation,
  SOCIAL_BREAK_CLUSTERS,
} from '../three/socialBreakMode';
import type { WorkflowStageId } from '../types/workflow';

const MAX_BUBBLE_LENGTH = 22;

const ALL_11_CHARACTER_IDS = [
  'nOMWV1Hacco', // Clara
  'yEfP99g5IZw', // PM
  'bJ12_be9kYk', // Dev Lead
  'KLtMgzvhtP8', // Test Lead
  '5lVbOYZ1IK4', // Artist
  'Up1trh_F8Hw', // A11y
  '6q03Q_Kh-H4', // Perf
  'Z5RnqIOqgY4', // Security / Receptionist
  'temp-dev-engineer',
  'temp-test-engineer',
  'temp-ops-engineer',
] as const;

const ALL_STAGES: WorkflowStageId[] = [
  'intake_translate',
  'pm_analysis',
  'dev_dispatch',
  'pr_review',
  'qa_ci',
  'gate_audit',
  'deploy_release',
];

const ALL_TOPICS: DialogueTopic[] = ['gossip', 'ai', 'life', 'work'];

function assertBubbleReadable(text: string, context: string): void {
  const trimmed = text.trim();
  expect(trimmed.length, `${context} should not be empty`).toBeGreaterThan(0);
  expect(text, `${context} should not contain newlines`).not.toMatch(/[\r\n]/);
  expect(
    trimmed.length,
    `${context} ("${trimmed}") exceeds ${MAX_BUBBLE_LENGTH} chars`,
  ).toBeLessThanOrEqual(MAX_BUBBLE_LENGTH);
}

describe('Anti-Repetition Dialogue Selector', () => {
  it('visits every item once per shuffle-bag cycle with zero back-to-back repeats across boundaries', () => {
    const poolSize = 7;
    const totalSteps = poolSize * 12;
    let prev = -1;

    for (let cycle = 0; cycle < 12; cycle++) {
      const seenInCycle = new Set<number>();
      for (let offset = 0; offset < poolSize; offset++) {
        const step = cycle * poolSize + offset;
        const idx = pickShuffleBagIndex(poolSize, step, 'test-bag');
        expect(idx).toBeGreaterThanOrEqual(0);
        expect(idx).toBeLessThan(poolSize);
        expect(idx, `Back-to-back repeat at step ${step}`).not.toBe(prev);
        seenInCycle.add(idx);
        prev = idx;
      }
      expect(seenInCycle.size).toBe(poolSize);
    }

    // Pure determinism for identical step + salt
    const items = ['a', 'b', 'c', 'd', 'e'];
    for (let step = 0; step < totalSteps; step++) {
      expect(pickFromShuffleBag(items, step, 'same-salt')).toBe(
        pickFromShuffleBag(items, step, 'same-salt'),
      );
    }
  });

  it('prevents recent-history repeats and supports deterministic reset', () => {
    const picker = createRecentHistoryPicker(3);
    const pool = ['line-0', 'line-1', 'line-2', 'line-3', 'line-4'];
    const picks: string[] = [];

    for (let i = 0; i < 25; i++) {
      picks.push(picker.pick('bucket-a', pool));
    }

    for (let i = 1; i < picks.length; i++) {
      expect(picks[i], `Repeat at draw ${i}`).not.toBe(picks[i - 1]);
    }
    expect(new Set(picks).size).toBe(pool.length);

    picker.reset();
    expect(picker.pick('bucket-a', pool)).toBe(picks[0]);
  });
});

describe('Expanded Social Break Dialogue Library', () => {
  it('covers all 11 characters with rich, varied, readable lines across all 4 topics', () => {
    const clusterMemberIds = new Set<string>();

    for (const cluster of SOCIAL_BREAK_CLUSTERS) {
      expect(cluster.conversations.length).toBeGreaterThanOrEqual(12);
      const topicsCovered = new Set(cluster.conversations.map((c) => c.topic));
      for (const topic of ALL_TOPICS) {
        expect(
          topicsCovered.has(topic),
          `Cluster "${cluster.id}" missing topic "${topic}"`,
        ).toBe(true);
      }

      for (const conv of cluster.conversations) {
        assertBubbleReadable(conv.lines[0], `${cluster.id}:conv[0]`);
        assertBubbleReadable(conv.lines[1], `${cluster.id}:conv[1]`);
      }

      for (const member of cluster.members) {
        clusterMemberIds.add(member.id);
        expect(new Set(member.lines).size).toBeGreaterThanOrEqual(12);
        for (const line of member.lines) {
          assertBubbleReadable(line, `${cluster.id}:${member.id}`);
        }
      }
    }

    // Solo break pools
    const soloPools: Array<[string, string[]]> = [
      ['temp-test-engineer', BREAK_STROLL_BUBBLES],
      ['Up1trh_F8Hw', BREAK_DESK_CHILL_BUBBLES],
      ['5lVbOYZ1IK4', BREAK_ARTIST_CHILL_BUBBLES],
    ];
    for (const [id, pool] of soloPools) {
      expect(new Set(pool).size, `Solo pool for ${id}`).toBeGreaterThanOrEqual(12);
      for (const line of pool) {
        assertBubbleReadable(line, `solo:${id}`);
      }
    }

    // All 11 office characters are accounted for in break mode
    for (const id of ALL_11_CHARACTER_IDS) {
      const state = computeBreakCharacterState(id, 0);
      expect(state, `Missing break state for ${id}`).not.toBeNull();
      expect(state!.bubble).toBeTruthy();
      assertBubbleReadable(state!.bubble!, `break-state:${id}`);
    }
    expect(clusterMemberIds.size).toBe(8);
  });

  it('cycles through cluster conversations and solo pools with rich variety and zero back-to-back repeats for all 11 characters', () => {
    // Every one of the 11 characters speaks frequently across randomized clusters & strolls
    // with zero back-to-back repeats and rich variety across 120 ticks.
    for (const id of ALL_11_CHARACTER_IDS) {
      const spoken: string[] = [];
      for (let tick = 0; tick < 120; tick++) {
        const st = computeBreakCharacterState(id, tick, 42)!;
        if (st.isSpeaking && st.bubble) {
          spoken.push(st.bubble);
        }
      }
      expect(spoken.length, `Too few spoken turns for ${id}`).toBeGreaterThanOrEqual(20);
      for (let i = 1; i < spoken.length; i++) {
        expect(
          spoken[i],
          `Back-to-back repeat for ${id} at speak #${i}`,
        ).not.toBe(spoken[i - 1]);
      }
      expect(
        new Set(spoken).size,
        `Low dialogue variety for ${id}`,
      ).toBeGreaterThanOrEqual(14);
    }
  });
});

describe('Randomized Social Break Clustering & Artist Participation', () => {
  it('varies 2–3 person groupings, visited zones, and partners across epochs & sessions with zero back-to-back repeats', () => {
    const seeds = [101, 202, 303, 404];
    const initialSignatures = new Set<string>();

    for (const seed of seeds) {
      const f0 = resolveBreakFormation(0, seed);
      const sig = f0.clusters
        .map((c) => `${c.id}:${c.members.map((m) => m.id).sort().join('+')}`)
        .join('|');
      initialSignatures.add(sig);

      // Verify consecutive epochs never repeat identical cluster memberships or solo strollers
      let tickCursor = 0;
      let prevClusterSigs = new Set<string>();
      let prevStrollers = new Set<string>();
      const seenClusterSizes = new Set<number>();
      const seenDurations = new Set<number>();

      for (let epoch = 0; epoch < 10; epoch++) {
        const formation = resolveBreakFormation(tickCursor, seed);
        expect(formation.epochIndex).toBe(epoch);
        seenDurations.add(formation.epochDuration);
        expect(formation.epochDuration).toBeGreaterThanOrEqual(10);
        expect(formation.epochDuration).toBeLessThanOrEqual(14);

        // Every one of the 11 characters is accounted for exactly once
        const assignedIds = [
          ...formation.clusters.flatMap((c) => c.members.map((m) => m.id)),
          ...formation.strollers.map((s) => s.id),
        ];
        expect(assignedIds).toHaveLength(11);
        expect(new Set(assignedIds).size).toBe(11);

        const curClusterSigs = new Set<string>();
        for (const c of formation.clusters) {
          expect(c.members.length).toBeGreaterThanOrEqual(2);
          expect(c.members.length).toBeLessThanOrEqual(3);
          seenClusterSizes.add(c.members.length);
          const cSig = c.members.map((m) => m.id).sort().join('+');
          curClusterSigs.add(cSig);
          if (epoch > 0) {
            expect(
              prevClusterSigs.has(cSig),
              `Back-to-back identical cluster (${cSig}) at seed=${seed}, epoch=${epoch}`,
            ).toBe(false);
          }
        }

        const curStrollers = new Set(formation.strollers.map((s) => s.id));
        if (epoch > 0) {
          for (const sId of curStrollers) {
            expect(
              prevStrollers.has(sId),
              `Back-to-back solo stroller (${sId}) at seed=${seed}, epoch=${epoch}`,
            ).toBe(false);
          }
        }

        prevClusterSigs = curClusterSigs;
        prevStrollers = curStrollers;
        tickCursor += formation.epochDuration;
      }

      // Both 2-person and 3-person clusters occur, and epoch durations vary
      expect(seenClusterSizes.has(2)).toBe(true);
      expect(seenClusterSizes.has(3)).toBe(true);
      expect(seenDurations.size).toBeGreaterThanOrEqual(2);
    }

    // Distinct session seeds produce genuinely distinct initial formations
    expect(initialSignatures.size).toBe(seeds.length);

    // Rotation timing helpers stay within calm bounds (7–11s tick, 10–14 ticks/epoch) and vary cleanly
    expect(getNextBreakTickDelayMs(() => 0)).toBe(7000);
    expect(getNextBreakTickDelayMs(() => 1)).toBe(11000);
    expect(getNextBreakTickDelayMs(() => 0.5)).toBe(9000);
    expect(createRandomBreakSeed(() => 0.123)).not.toBe(createRandomBreakSeed(() => 0.789));
    expect(getFormationDurationTicks(0, 123)).toBeGreaterThanOrEqual(10);
    expect(getFormationDurationTicks(0, 123)).toBeLessThanOrEqual(14);

    // Calm partial-mover transitions: majority of characters remain settled in their current cluster across epochs
    const f0 = resolveBreakFormation(0, 42);
    const f1 = resolveBreakFormation(f0.epochDuration, 42);
    const zoneByChar0 = new Map<string, string>();
    for (const c of f0.clusters) {
      for (const m of c.members) zoneByChar0.set(m.id, c.id);
    }
    let stayedSettled = 0;
    for (const c of f1.clusters) {
      for (const m of c.members) {
        if (zoneByChar0.get(m.id) === c.id) stayedSettled++;
      }
    }
    expect(stayedSettled).toBeGreaterThanOrEqual(5);
  });

  it('keeps Artist (美工妹子 / 5lVbOYZ1IK4) actively moving, chatting, and joining randomized clusters across zones', () => {
    const visitedZones = new Set<string>();
    const visitedCoords = new Set<string>();
    const partners = new Set<string>();
    const poses = new Set<string>();
    let clusterTicks = 0;
    let strollTicks = 0;

    for (let tick = 0; tick < 240; tick++) {
      const state = computeBreakCharacterState('5lVbOYZ1IK4', tick, 77)!;
      expect(state).not.toBeNull();
      visitedCoords.add(`${state.station.x.toFixed(2)},${state.station.z.toFixed(2)}`);
      poses.add(state.station.pose);

      if (state.clusterId) {
        clusterTicks++;
        visitedZones.add(state.clusterId);
        const formation = resolveBreakFormation(tick, 77);
        const cluster = formation.clusters.find((c) => c.id === state.clusterId)!;
        for (const m of cluster.members) {
          if (m.id !== '5lVbOYZ1IK4') partners.add(m.id);
        }
      } else {
        strollTicks++;
      }
    }

    // Artist actively participates in randomized clusters across multiple zones & partners (never parked in one spot!)
    expect(clusterTicks).toBeGreaterThanOrEqual(140);
    expect(visitedZones.size).toBeGreaterThanOrEqual(3);
    expect(visitedCoords.size).toBeGreaterThanOrEqual(6);
    expect(partners.size).toBeGreaterThanOrEqual(6);
    expect(poses.has('chat_talk')).toBe(true);
    expect(poses.has('chat_listen')).toBe(true);
    expect(strollTicks).toBeGreaterThan(0);
    expect(ALL_BREAK_CHARACTER_IDS).toContain('5lVbOYZ1IK4');
  });
});

describe('Expanded Stage, Summon, Alert & Release Dialogue Libraries', () => {
  beforeEach(() => {
    resetHandoffDialogueHistory();
  });

  it('provides varied, concise Q&A exchanges for all 7 stages, 7 departments, alerts, and dynamic handoffs', () => {
    for (const stage of ALL_STAGES) {
      const pool = STAGE_HANDOFF_SCRIPT_POOLS[stage];
      expect(pool.variants.length).toBeGreaterThanOrEqual(5);
      for (const variant of pool.variants) {
        assertBubbleReadable(variant.senderLine, `stage:${stage}:sender`);
        assertBubbleReadable(variant.receiverLine, `stage:${stage}:receiver`);
        expect(variant.receiverLine).toContain('收到');
      }

      // Consecutive resolutions rotate cleanly without back-to-back repeats
      let prevSender = '';
      const seenSenders = new Set<string>();
      for (let i = 0; i < pool.variants.length * 2; i++) {
        const ex = resolveHandoffDialogueExchange({
          stage,
          isBreakMode: false,
          summonedDepartmentId: null,
          isIssueAlert: false,
        })!;
        expect(ex.senderLine).not.toBe(prevSender);
        expect(ex.receiverLine).toContain('收到');
        seenSenders.add(ex.senderLine);
        prevSender = ex.senderLine;
      }
      expect(seenSenders.size).toBe(pool.variants.length);
    }

    const departmentIds = Object.keys(DEPARTMENT_SUMMON_SCRIPT_POOLS);
    expect(departmentIds).toHaveLength(7);
    for (const deptId of departmentIds) {
      const variants = DEPARTMENT_SUMMON_SCRIPT_POOLS[deptId];
      expect(variants.length).toBeGreaterThanOrEqual(5);
      for (const variant of variants) {
        assertBubbleReadable(variant.senderLine, `summon:${deptId}:sender`);
        assertBubbleReadable(variant.receiverLine, `summon:${deptId}:receiver`);
        expect(variant.receiverLine).toContain('收到');
      }

      let prevSender = '';
      for (let i = 0; i < variants.length; i++) {
        const ex = resolveHandoffDialogueExchange({
          stage: 'pr_review',
          isBreakMode: false,
          summonedDepartmentId: deptId,
          isIssueAlert: false,
        })!;
        expect(ex.senderLine).not.toBe(prevSender);
        prevSender = ex.senderLine;
      }
    }

    expect(ISSUE_ALERT_SCRIPT_POOLS.length).toBeGreaterThanOrEqual(5);
    for (const variant of ISSUE_ALERT_SCRIPT_POOLS) {
      assertBubbleReadable(variant.senderLine, 'alert:sender');
      assertBubbleReadable(variant.receiverLine, 'alert:receiver');
      expect(variant.receiverLine).toContain('收到');
    }

    expect(DYNAMIC_HANDOFF_RECEIVER_LINES.length).toBeGreaterThanOrEqual(5);
    for (const line of DYNAMIC_HANDOFF_RECEIVER_LINES) {
      assertBubbleReadable(line, 'dynamic-handoff:receiver');
      expect(line).toContain('收到');
    }
  });

  it('provides varied, concise release celebration quips for all 11 characters', () => {
    for (const id of ALL_11_CHARACTER_IDS) {
      expect(RELEASE_CELEBRATION_BUBBLES[id]).toBeTruthy();
      const pool = RELEASE_CELEBRATION_POOLS[id];
      expect(pool.length).toBeGreaterThanOrEqual(4);
      for (const line of pool) {
        assertBubbleReadable(line, `release:${id}`);
      }

      let prev = '';
      const seen = new Set<string>();
      for (let step = 0; step < pool.length * 2; step++) {
        const picked = getReleaseCelebrationBubble(id, step)!;
        expect(picked).not.toBe(prev);
        seen.add(picked);
        prev = picked;
      }
      expect(seen.size).toBe(pool.length);
    }
  });
});
