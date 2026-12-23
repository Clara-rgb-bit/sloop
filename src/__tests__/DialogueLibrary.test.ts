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
  BREAK_ARTIST_CHILL_BUBBLES,
  BREAK_DESK_CHILL_BUBBLES,
  BREAK_STROLL_BUBBLES,
  computeBreakCharacterState,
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

  it('cycles through cluster conversations and solo pools with full coverage and zero back-to-back repeats', () => {
    // 1. Cluster members: verify consecutive speaking bubbles never repeat back-to-back
    for (const cluster of SOCIAL_BREAK_CLUSTERS) {
      for (const member of cluster.members) {
        const spoken: string[] = [];
        for (let tick = 0; tick < 90; tick++) {
          const st = computeBreakCharacterState(member.id, tick)!;
          if (st.isSpeaking && st.bubble) {
            spoken.push(st.bubble);
          }
        }
        expect(spoken.length).toBeGreaterThanOrEqual(20);
        for (let i = 1; i < spoken.length; i++) {
          expect(
            spoken[i],
            `Back-to-back repeat for ${member.id} at speak #${i}`,
          ).not.toBe(spoken[i - 1]);
        }
        // Visits every unique line in the member's pool
        expect(new Set(spoken).size).toBe(new Set(member.lines).size);
      }
    }

    // 2. Solo characters: verify 100% of their pool is spoken without back-to-back repeats
    const soloChecks: Array<[string, string[], number]> = [
      ['temp-test-engineer', BREAK_STROLL_BUBBLES, 80],
      ['Up1trh_F8Hw', BREAK_DESK_CHILL_BUBBLES, 100],
      ['5lVbOYZ1IK4', BREAK_ARTIST_CHILL_BUBBLES, 100],
    ];

    for (const [id, pool, maxTicks] of soloChecks) {
      const spoken: string[] = [];
      for (let tick = 0; tick < maxTicks; tick++) {
        const st = computeBreakCharacterState(id, tick)!;
        if (st.isSpeaking && st.bubble) {
          spoken.push(st.bubble);
        }
      }
      expect(spoken.length).toBeGreaterThanOrEqual(pool.length);
      for (let i = 1; i < spoken.length; i++) {
        expect(spoken[i], `Back-to-back solo repeat for ${id}`).not.toBe(
          spoken[i - 1],
        );
      }
      expect(new Set(spoken).size).toBe(new Set(pool).size);
    }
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
