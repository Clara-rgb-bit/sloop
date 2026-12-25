import { pickFromShuffleBag } from './dialogueSelector';
import {
  A11Y_LOOP_ID,
  ALL_BREAK_CHARACTER_IDS,
  computeFacingAngle,
  PERF_LOOP_ID,
  SOCIAL_BREAK_ZONES,
} from './socialBreakMode';
import type { CharacterPoseType, CharacterStation3D } from './officeLayout';
import type { ResolvedWorkflowState } from '../types/workflow';

export type RandomOfficeEventId =
  | 'boba_delivery'
  | 'flash_brainstorm'
  | 'coffee_snack_rush'
  | 'llm_hot_topic'
  | 'wellness_stretch'
  | 'secret_pantry_note'
  | 'newyear_candy_share'
  | 'pantry_last_snack';

export const RANDOM_OFFICE_EVENT_IDS: readonly RandomOfficeEventId[] = [
  'boba_delivery',
  'flash_brainstorm',
  'coffee_snack_rush',
  'llm_hot_topic',
  'wellness_stretch',
  'secret_pantry_note',
  'newyear_candy_share',
  'pantry_last_snack',
] as const;

export const RECEPTIONIST_LOOP_ID = 'Z5RnqIOqgY4';

/** Cooldown range between random office events (45s–80s jittered) for calm, unhurried pacing. */
export const EVENT_COOLDOWN_MIN_MS = 45_000;
export const EVENT_COOLDOWN_MAX_MS = 80_000;

/** Active duration range of a random office event (12s–18s). */
export const EVENT_DURATION_MIN_MS = 12_000;
export const EVENT_DURATION_MAX_MS = 18_000;

/** Strict upper bound for concise overhead bubbles during random events. */
export const RANDOM_EVENT_MAX_BUBBLE_CHARS = 22;

export interface RandomEventEligibilityInput {
  isBreakMode: boolean;
  isReplaying: boolean;
  isIssueAlert: boolean;
  workflowMode: ResolvedWorkflowState['mode'];
  isMotionPaused?: boolean;
  prefersReducedMotion?: boolean;
}

/**
 * Strict precedence gate: Random Office Events ONLY run during idle / social break mode
 * when no real GitHub/MCP workflow stage, replay, task-driven dispatch, or CI alert is active.
 */
export function canTriggerRandomOfficeEvent(
  input: RandomEventEligibilityInput,
): boolean {
  return (
    input.isBreakMode &&
    !input.isReplaying &&
    !input.isIssueAlert &&
    input.workflowMode !== 'task_driven' &&
    !input.isMotionPaused &&
    !input.prefersReducedMotion
  );
}

/**
 * Returns a jittered cooldown interval in `[45_000, 80_000]` ms between random events.
 */
export function getNextRandomEventCooldownMs(
  rng: () => number = Math.random,
): number {
  const t = Math.max(0, Math.min(1, rng()));
  return Math.round(
    EVENT_COOLDOWN_MIN_MS + t * (EVENT_COOLDOWN_MAX_MS - EVENT_COOLDOWN_MIN_MS),
  );
}

/**
 * Returns an active event duration in `[12_000, 18_000]` ms.
 */
export function getRandomEventDurationMs(
  rng: () => number = Math.random,
): number {
  const t = Math.max(0, Math.min(1, rng()));
  return Math.round(
    EVENT_DURATION_MIN_MS + t * (EVENT_DURATION_MAX_MS - EVENT_DURATION_MIN_MS),
  );
}

export interface RandomEventBeatLine {
  /** Index into the event's `participantIds` array */
  participantIndex: number;
  text: string;
  pose?: CharacterPoseType;
}

export interface RandomEventParticipantOverride {
  characterId: string;
  /** Optional collision-free station override; omitted for in-place events (llm_hot_topic, wellness_stretch) */
  station?: CharacterStation3D;
  /** Optional pose override applied while preserving existing seating when `station` is omitted */
  pose?: CharacterPoseType;
  bubble?: string;
  isSpeaking: boolean;
  hasCoffeeCup?: boolean;
}

export interface ActiveRandomOfficeEvent {
  id: RandomOfficeEventId;
  label: string;
  step: number;
  sessionSeed: number;
  durationMs: number;
  participantIds: string[];
  /** Per-participant fixed station overrides (null/undefined means keep current break-mode position) */
  stationByParticipant: Record<string, CharacterStation3D | undefined>;
  /** Per-participant default pose when not actively speaking */
  basePoseByParticipant: Record<string, CharacterPoseType>;
  /** Per-participant optional coffee cup prop flag */
  coffeeCupByParticipant: Record<string, boolean>;
  /** 3 synchronized narrative beats (each beat can have 1–2 speaking lines) */
  beats: [RandomEventBeatLine[], RandomEventBeatLine[], RandomEventBeatLine[]];
  /** Optional per-participant beat index at which they begin their action (used for staggered wellness_stretch) */
  staggerStartBeat?: Record<string, 0 | 1 | 2>;
}

export interface RandomOfficeEventFrame {
  eventId: RandomOfficeEventId;
  label: string;
  beatIndex: 0 | 1 | 2;
  overridesByCharId: Record<string, RandomEventParticipantOverride>;
}

interface RandomEventScript {
  beats: [RandomEventBeatLine[], RandomEventBeatLine[], RandomEventBeatLine[]];
}

// Reception corridor slots (all verified corridor nodes >= 1.55m pairwise clearance, zero furniture overlap)
const BOBA_RECEPTION_HOST_STATION: CharacterStation3D = {
  x: 9.05,
  z: 4.58,
  facingY: Math.PI,
  pose: 'chat_talk',
  isSeated: true,
};

const BOBA_VISITOR_SLOTS: readonly CharacterStation3D[] = [
  {
    x: 7.75,
    z: 2.35,
    facingY: computeFacingAngle({ x: 7.75, z: 2.35 }, { x: 9.05, z: 3.85 }),
    pose: 'chat_listen',
  },
  {
    x: 9.4,
    z: 2.35,
    facingY: computeFacingAngle({ x: 9.4, z: 2.35 }, { x: 9.05, z: 3.85 }),
    pose: 'chat_listen',
  },
  {
    x: 8.55,
    z: 0.9,
    facingY: computeFacingAngle({ x: 8.55, z: 0.9 }, { x: 9.05, z: 3.85 }),
    pose: 'chat_listen',
  },
];

const WHITEBOARD_ZONE = SOCIAL_BREAK_ZONES.find((z) => z.id === 'whiteboard_pair')!;
const PANTRY_ZONE = SOCIAL_BREAK_ZONES.find((z) => z.id === 'pantry_corridor')!;

const WHITEBOARD_FOCAL = { x: -6.4, z: -3.0 };
const PANTRY_FOCAL = { x: 7.2, z: 1.75 };

const BOBA_SCRIPTS: readonly RandomEventScript[] = [
  {
    beats: [
      [{ participantIndex: 0, text: '下午茶奶茶到了！快来拿～', pose: 'celebrate' }],
      [
        { participantIndex: 1, text: '耶！我的少冰三分糖来啦！', pose: 'celebrate' },
        { participantIndex: 2, text: '太及时了，刚好续命～', pose: 'chat_talk' },
      ],
      [
        { participantIndex: 3, text: '吸管和纸巾都在前台边哦', pose: 'chat_talk' },
        { participantIndex: 0, text: '大家慢用，冰块还挺足！', pose: 'chat_talk' },
      ],
    ],
  },
  {
    beats: [
      [{ participantIndex: 0, text: '下午茶奶茶到了！快来拿～', pose: 'celebrate' }],
      [
        { participantIndex: 1, text: '生椰拿铁归我，先冲啦！', pose: 'celebrate' },
        { participantIndex: 2, text: '帮我留杯杨枝甘露谢谢！', pose: 'chat_talk' },
      ],
      [{ participantIndex: 3, text: '今天全员甜度超标满血！', pose: 'celebrate' }],
    ],
  },
];

const BRAINSTORM_SCRIPTS: readonly RandomEventScript[] = [
  {
    beats: [
      [{ participantIndex: 0, text: '突然想到个绝妙交互点子！', pose: 'present_discuss' }],
      [{ participantIndex: 1, text: '快画白板上，动画能零分配', pose: 'chat_talk' }],
      [{ participantIndex: 2, text: '算我一个，这波体验拉满！', pose: 'celebrate' }],
    ],
  },
  {
    beats: [
      [{ participantIndex: 0, text: '两分钟快闪脑暴，来碰撞下', pose: 'present_discuss' }],
      [{ participantIndex: 1, text: '加个环境粒子光影绝了！', pose: 'chat_talk' }],
      [{ participantIndex: 2, text: '我来保底 60fps 零卡顿', pose: 'chat_talk' }],
    ],
  },
];

const COFFEE_SNACK_SCRIPTS: readonly RandomEventScript[] = [
  {
    beats: [
      [{ participantIndex: 0, text: '茶水间刚补了现磨豆和曲奇！', pose: 'chat_talk' }],
      [{ participantIndex: 1, text: '手慢无！帮我留杯冰美式～', pose: 'chat_talk' }],
      [{ participantIndex: 2, text: '冻干草莓今天居然还有剩！', pose: 'celebrate' }],
    ],
  },
  {
    beats: [
      [{ participantIndex: 0, text: '咖啡机补货完毕，香气绝了', pose: 'chat_talk' }],
      [{ participantIndex: 1, text: '顺手拿两包海苔回工位～', pose: 'chat_talk' }],
      [{ participantIndex: 2, text: '下午茶能量条瞬间拉满！', pose: 'celebrate' }],
    ],
  },
];

const LLM_HOT_TOPIC_SCRIPTS: readonly RandomEventScript[] = [
  {
    beats: [
      [{ participantIndex: 0, text: '新模型又屠榜，Token 告警啦！', pose: 'chat_talk' }],
      [{ participantIndex: 1, text: '别慌，刚把 Context 压了一半', pose: 'chat_talk' }],
      [{ participantIndex: 2, text: '能跑 60fps 就先算它过关哈哈', pose: 'chat_talk' }],
    ],
  },
  {
    beats: [
      [{ participantIndex: 0, text: '热搜：新开源模型能写 Shader', pose: 'chat_talk' }],
      [{ participantIndex: 1, text: '跑分第一，调 CSS 照样翻车', pose: 'chat_talk' }],
      [{ participantIndex: 2, text: '多 Agent 别自己聊爆配额就行', pose: 'chat_talk' }],
    ],
  },
];

const WELLNESS_STRETCH_SCRIPTS: readonly RandomEventScript[] = [
  {
    beats: [
      [
        { participantIndex: 0, text: '护眼提醒：远眺 20 秒伸懒腰！', pose: 'stretch' },
        { participantIndex: 1, text: '肩颈嘎嘣响，舒服多了～', pose: 'stretch' },
      ],
      [
        { participantIndex: 2, text: '活动下肩膀，灵感更顺！', pose: 'stretch' },
        { participantIndex: 3, text: '喝口温水，眼睛瞬间回血', pose: 'stretch' },
      ],
      [{ participantIndex: 4, text: '活力满格，随时待命开干！', pose: 'stretch' }],
    ],
  },
  {
    beats: [
      [
        { participantIndex: 0, text: '久坐提醒！一起舒展下肩颈', pose: 'stretch' },
        { participantIndex: 1, text: '深呼吸一口，状态拉满～', pose: 'stretch' },
      ],
      [
        { participantIndex: 2, text: '望望远处绿植超护眼！', pose: 'stretch' },
        { participantIndex: 3, text: '腰背终于活过来了哈哈', pose: 'stretch' },
      ],
      [{ participantIndex: 4, text: '微休完毕，满电继续冲！', pose: 'stretch' }],
    ],
  },
];

const SECRET_PANTRY_NOTE_SCRIPTS: readonly RandomEventScript[] = [
  {
    beats: [
      [
        { participantIndex: 0, text: '茶水间这份低糖甜点留给你的', pose: 'chat_talk' },
        { participantIndex: 1, text: '嘘，手写便利贴我收好啦～', pose: 'chat_talk' },
      ],
      [{ participantIndex: 2, text: '咦，你们俩又在茶水间辩论？', pose: 'chat_talk' }],
      [
        { participantIndex: 0, text: '嗯！Draw Call 必须压进预算！', pose: 'present_discuss' },
        { participantIndex: 1, text: '对对，焦点环和 ARIA 寸步不让', pose: 'chat_talk' },
      ],
    ],
  },
  {
    beats: [
      [
        { participantIndex: 1, text: '刚散会，今晚去逛书店吗？', pose: 'chat_talk' },
        { participantIndex: 0, text: '好，七点老地方，别说漏嘴', pose: 'chat_talk' },
      ],
      [{ participantIndex: 2, text: '前台说刚到两份神秘甜点哦', pose: 'chat_talk' }],
      [
        { participantIndex: 0, text: '咳，帧率预算表我马上发你', pose: 'present_discuss' },
        { participantIndex: 1, text: '收到，对比度 AA 规范已同步！', pose: 'chat_talk' },
      ],
    ],
  },
];

const NEWYEAR_CANDY_SHARE_SCRIPTS: readonly RandomEventScript[] = [
  {
    beats: [
      [{ participantIndex: 0, text: '新年糖果和小金桔到啦～', pose: 'celebrate' }],
      [
        { participantIndex: 1, text: '这颗橘子糖给你悄悄留着啦', pose: 'chat_talk' },
        { participantIndex: 2, text: '谢啦，跨年暗号没忘吧？', pose: 'chat_talk' },
      ],
      [
        { participantIndex: 3, text: '前台这盒喜糖甜度超标呀！', pose: 'celebrate' },
        { participantIndex: 0, text: '祝大家新年全绿零故障！', pose: 'celebrate' },
      ],
    ],
  },
  {
    beats: [
      [{ participantIndex: 0, text: '来前台领新年红包糖沾喜气！', pose: 'celebrate' }],
      [
        { participantIndex: 1, text: '新年 Flag：60fps 零卡顿！', pose: 'celebrate' },
        { participantIndex: 2, text: '我的 Flag：全站无障碍 AA 绿！', pose: 'chat_talk' },
      ],
      [{ participantIndex: 3, text: '金桔大吉，今年年终奖稳了', pose: 'celebrate' }],
    ],
  },
];

const PANTRY_LAST_SNACK_SCRIPTS: readonly RandomEventScript[] = [
  {
    beats: [
      [{ participantIndex: 0, text: '茶水间就剩最后一块提拉米苏了', pose: 'chat_talk' }],
      [
        { participantIndex: 1, text: '你上午刚修完大坑，这块归你！', pose: 'chat_talk' },
        { participantIndex: 0, text: '别客气，一人一半才最公平～', pose: 'chat_talk' },
      ],
      [
        { participantIndex: 2, text: '我来当裁判，剪刀石头布吧！', pose: 'celebrate' },
        { participantIndex: 1, text: '哈哈成交，勺子我来拿！', pose: 'celebrate' },
      ],
    ],
  },
  {
    beats: [
      [{ participantIndex: 0, text: '冷柜就剩最后一杯冰美式了！', pose: 'chat_talk' }],
      [
        { participantIndex: 1, text: '我手速快半秒，不过让给你吧', pose: 'chat_talk' },
        { participantIndex: 0, text: '不不，你下午还有评审你先喝', pose: 'chat_talk' },
      ],
      [
        { participantIndex: 2, text: '别让啦，我刚又现磨了一整壶', pose: 'celebrate' },
        { participantIndex: 1, text: '太救命了，全员续命成功！', pose: 'celebrate' },
      ],
    ],
  },
];

const EVENT_LABELS: Record<RandomOfficeEventId, string> = {
  boba_delivery: '下午茶奶茶到了',
  flash_brainstorm: '2 分钟快闪头脑风暴',
  coffee_snack_rush: '咖啡机补货零食局',
  llm_hot_topic: '大模型热搜八卦',
  wellness_stretch: '护眼伸懒腰微休',
  secret_pantry_note: '茶水间神秘甜点便利贴',
  newyear_candy_share: '前台新年糖果与跨年彩蛋',
  pantry_last_snack: '茶水间最后一份零食争夺战',
};

/** Exports all scripted bubbles for automated length & quality verification. */
export function getAllRandomEventBubbles(): string[] {
  const allScripts = [
    ...BOBA_SCRIPTS,
    ...BRAINSTORM_SCRIPTS,
    ...COFFEE_SNACK_SCRIPTS,
    ...LLM_HOT_TOPIC_SCRIPTS,
    ...WELLNESS_STRETCH_SCRIPTS,
    ...SECRET_PANTRY_NOTE_SCRIPTS,
    ...NEWYEAR_CANDY_SHARE_SCRIPTS,
    ...PANTRY_LAST_SNACK_SCRIPTS,
  ];
  const bubbles: string[] = [];
  for (const script of allScripts) {
    for (const beat of script.beats) {
      for (const line of beat) {
        bubbles.push(line.text);
      }
    }
  }
  return bubbles;
}

function pickDistinctParticipants(
  pool: readonly string[],
  count: number,
  step: number,
  salt: string,
): string[] {
  const picked: string[] = [];
  const used = new Set<string>();
  const target = Math.min(count, pool.length);
  for (let i = 0; picked.length < target && i < pool.length * 2; i++) {
    const candidate = pickFromShuffleBag(pool, step * 3 + i, salt);
    if (!used.has(candidate)) {
      used.add(candidate);
      picked.push(candidate);
    }
  }
  return picked;
}

/**
 * Selects the next non-repeating random office event using `pickFromShuffleBag`
 * so back-to-back repeats never occur, even across shuffle-bag cycle boundaries.
 */
export function selectNextRandomOfficeEventId(
  step: number,
  sessionSeed = 0,
): RandomOfficeEventId {
  return pickFromShuffleBag(
    RANDOM_OFFICE_EVENT_IDS,
    step,
    `random-office-event:${sessionSeed}`,
  );
}

/**
 * Builds a complete `ActiveRandomOfficeEvent` instance for a given `(eventId, step, sessionSeed, durationMs)`.
 */
export function buildRandomOfficeEvent(
  eventId: RandomOfficeEventId,
  step: number,
  sessionSeed = 0,
  durationMs = 12_000,
): ActiveRandomOfficeEvent {
  const nonReceptionistPool = ALL_BREAK_CHARACTER_IDS.filter(
    (id) => id !== RECEPTIONIST_LOOP_ID,
  );
  const stationByParticipant: Record<string, CharacterStation3D | undefined> = {};
  const basePoseByParticipant: Record<string, CharacterPoseType> = {};
  const coffeeCupByParticipant: Record<string, boolean> = {};

  if (eventId === 'boba_delivery') {
    const visitors = pickDistinctParticipants(
      nonReceptionistPool,
      3,
      step,
      `boba-visitors:${sessionSeed}`,
    );
    const participantIds = [RECEPTIONIST_LOOP_ID, ...visitors];
    stationByParticipant[RECEPTIONIST_LOOP_ID] = BOBA_RECEPTION_HOST_STATION;
    basePoseByParticipant[RECEPTIONIST_LOOP_ID] = 'chat_talk';
    coffeeCupByParticipant[RECEPTIONIST_LOOP_ID] = false;

    visitors.forEach((id, idx) => {
      stationByParticipant[id] = BOBA_VISITOR_SLOTS[idx];
      basePoseByParticipant[id] = 'chat_listen';
      coffeeCupByParticipant[id] = false;
    });

    const script = pickFromShuffleBag(
      BOBA_SCRIPTS,
      step,
      `boba-script:${sessionSeed}`,
    );

    return {
      id: eventId,
      label: EVENT_LABELS[eventId],
      step,
      sessionSeed,
      durationMs,
      participantIds,
      stationByParticipant,
      basePoseByParticipant,
      coffeeCupByParticipant,
      beats: script.beats,
    };
  }

  if (eventId === 'flash_brainstorm') {
    const participantIds = pickDistinctParticipants(
      ALL_BREAK_CHARACTER_IDS,
      3,
      step,
      `brainstorm-cast:${sessionSeed}`,
    );
    participantIds.forEach((id, idx) => {
      const slot = WHITEBOARD_ZONE.slots[idx];
      stationByParticipant[id] = {
        x: slot.x,
        z: slot.z,
        facingY: computeFacingAngle({ x: slot.x, z: slot.z }, WHITEBOARD_FOCAL),
        pose: idx === 0 ? 'present_discuss' : 'chat_listen',
      };
      basePoseByParticipant[id] = idx === 0 ? 'present_discuss' : 'chat_listen';
      coffeeCupByParticipant[id] = Boolean(slot.hasCoffeeCup);
    });

    const script = pickFromShuffleBag(
      BRAINSTORM_SCRIPTS,
      step,
      `brainstorm-script:${sessionSeed}`,
    );

    return {
      id: eventId,
      label: EVENT_LABELS[eventId],
      step,
      sessionSeed,
      durationMs,
      participantIds,
      stationByParticipant,
      basePoseByParticipant,
      coffeeCupByParticipant,
      beats: script.beats,
    };
  }

  if (eventId === 'coffee_snack_rush') {
    const participantIds = pickDistinctParticipants(
      ALL_BREAK_CHARACTER_IDS,
      3,
      step,
      `coffee-rush-cast:${sessionSeed}`,
    );
    participantIds.forEach((id, idx) => {
      const slot = PANTRY_ZONE.slots[idx];
      stationByParticipant[id] = {
        x: slot.x,
        z: slot.z,
        facingY: computeFacingAngle({ x: slot.x, z: slot.z }, PANTRY_FOCAL),
        pose: 'chat_listen',
      };
      basePoseByParticipant[id] = 'chat_listen';
      coffeeCupByParticipant[id] = false;
    });

    const script = pickFromShuffleBag(
      COFFEE_SNACK_SCRIPTS,
      step,
      `coffee-rush-script:${sessionSeed}`,
    );

    return {
      id: eventId,
      label: EVENT_LABELS[eventId],
      step,
      sessionSeed,
      durationMs,
      participantIds,
      stationByParticipant,
      basePoseByParticipant,
      coffeeCupByParticipant,
      beats: script.beats,
    };
  }

  if (eventId === 'llm_hot_topic') {
    // In-place banter skit without disrupting seated/standing layout
    const participantIds = pickDistinctParticipants(
      ALL_BREAK_CHARACTER_IDS,
      3,
      step,
      `llm-topic-cast:${sessionSeed}`,
    );
    participantIds.forEach((id) => {
      stationByParticipant[id] = undefined;
      basePoseByParticipant[id] = 'chat_listen';
    });

    const script = pickFromShuffleBag(
      LLM_HOT_TOPIC_SCRIPTS,
      step,
      `llm-topic-script:${sessionSeed}`,
    );

    return {
      id: eventId,
      label: EVENT_LABELS[eventId],
      step,
      sessionSeed,
      durationMs,
      participantIds,
      stationByParticipant,
      basePoseByParticipant,
      coffeeCupByParticipant,
      beats: script.beats,
    };
  }

  if (eventId === 'secret_pantry_note') {
    // Main CP (`perf` × `a11y`) quietly exchanging a snack/sticky note at pantry,
    // interrupted by a colleague (`qa-lead` or `sec`/前台) triggering an instant perf-vs-a11y cover-up.
    const observerPool = ['KLtMgzvhtP8', RECEPTIONIST_LOOP_ID] as const;
    const observerId = pickFromShuffleBag(
      observerPool,
      step,
      `secret-pantry-observer:${sessionSeed}`,
    );
    const participantIds = [PERF_LOOP_ID, A11Y_LOOP_ID, observerId];
    // Place the secret couple deeper in the pantry (slots 0 & 2) and the interrupting colleague at the corridor entrance (slot 1)
    const pantrySlotOrder = [1, 0, 2] as const;
    participantIds.forEach((id, idx) => {
      const slot = PANTRY_ZONE.slots[pantrySlotOrder[idx]];
      stationByParticipant[id] = {
        x: slot.x,
        z: slot.z,
        facingY: computeFacingAngle({ x: slot.x, z: slot.z }, PANTRY_FOCAL),
        pose: 'chat_listen',
      };
      basePoseByParticipant[id] = 'chat_listen';
      coffeeCupByParticipant[id] = false;
    });

    const script = pickFromShuffleBag(
      SECRET_PANTRY_NOTE_SCRIPTS,
      step,
      `secret-pantry-script:${sessionSeed}`,
    );

    return {
      id: eventId,
      label: EVENT_LABELS[eventId],
      step,
      sessionSeed,
      durationMs,
      participantIds,
      stationByParticipant,
      basePoseByParticipant,
      coffeeCupByParticipant,
      beats: script.beats,
    };
  }

  if (eventId === 'newyear_candy_share') {
    // Receptionist (`前台`) hosts New Year candy & kumquat sharing with `perf` × `a11y` crossover + 1 colleague.
    const extraPool = ALL_BREAK_CHARACTER_IDS.filter(
      (id) =>
        id !== RECEPTIONIST_LOOP_ID &&
        id !== PERF_LOOP_ID &&
        id !== A11Y_LOOP_ID,
    );
    const extraGuest = pickDistinctParticipants(
      extraPool,
      1,
      step,
      `newyear-candy-guest:${sessionSeed}`,
    )[0];
    const participantIds = [
      RECEPTIONIST_LOOP_ID,
      PERF_LOOP_ID,
      A11Y_LOOP_ID,
      extraGuest,
    ];
    stationByParticipant[RECEPTIONIST_LOOP_ID] = BOBA_RECEPTION_HOST_STATION;
    basePoseByParticipant[RECEPTIONIST_LOOP_ID] = 'chat_talk';
    coffeeCupByParticipant[RECEPTIONIST_LOOP_ID] = false;

    [PERF_LOOP_ID, A11Y_LOOP_ID, extraGuest].forEach((id, idx) => {
      stationByParticipant[id] = BOBA_VISITOR_SLOTS[idx];
      basePoseByParticipant[id] = 'chat_listen';
      coffeeCupByParticipant[id] = false;
    });

    const script = pickFromShuffleBag(
      NEWYEAR_CANDY_SHARE_SCRIPTS,
      step,
      `newyear-candy-script:${sessionSeed}`,
    );

    return {
      id: eventId,
      label: EVENT_LABELS[eventId],
      step,
      sessionSeed,
      durationMs,
      participantIds,
      stationByParticipant,
      basePoseByParticipant,
      coffeeCupByParticipant,
      beats: script.beats,
    };
  }

  if (eventId === 'pantry_last_snack') {
    const participantIds = pickDistinctParticipants(
      ALL_BREAK_CHARACTER_IDS,
      3,
      step,
      `pantry-last-snack-cast:${sessionSeed}`,
    );
    participantIds.forEach((id, idx) => {
      const slot = PANTRY_ZONE.slots[idx];
      stationByParticipant[id] = {
        x: slot.x,
        z: slot.z,
        facingY: computeFacingAngle({ x: slot.x, z: slot.z }, PANTRY_FOCAL),
        pose: 'chat_listen',
      };
      basePoseByParticipant[id] = 'chat_listen';
      coffeeCupByParticipant[id] = false;
    });

    const script = pickFromShuffleBag(
      PANTRY_LAST_SNACK_SCRIPTS,
      step,
      `pantry-last-snack-script:${sessionSeed}`,
    );

    return {
      id: eventId,
      label: EVENT_LABELS[eventId],
      step,
      sessionSeed,
      durationMs,
      participantIds,
      stationByParticipant,
      basePoseByParticipant,
      coffeeCupByParticipant,
      beats: script.beats,
    };
  }

  // wellness_stretch: 5 participants staggered across beats 0, 1, 2 (never lockstep!)
  const participantIds = pickDistinctParticipants(
    ALL_BREAK_CHARACTER_IDS,
    5,
    step,
    `wellness-stretch-cast:${sessionSeed}`,
  );
  const staggerStartBeat: Record<string, 0 | 1 | 2> = {};
  participantIds.forEach((id, idx) => {
    stationByParticipant[id] = undefined;
    basePoseByParticipant[id] = 'stretch';
    staggerStartBeat[id] = idx < 2 ? 0 : idx < 4 ? 1 : 2;
  });

  const script = pickFromShuffleBag(
    WELLNESS_STRETCH_SCRIPTS,
    step,
    `wellness-stretch-script:${sessionSeed}`,
  );

  return {
    id: 'wellness_stretch',
    label: EVENT_LABELS.wellness_stretch,
    step,
    sessionSeed,
    durationMs,
    participantIds,
    stationByParticipant,
    basePoseByParticipant,
    coffeeCupByParticipant,
    beats: script.beats,
    staggerStartBeat,
  };
}

/**
 * Pure evaluator mapping an `ActiveRandomOfficeEvent` + `beatIndex` (`0 | 1 | 2`)
 * to per-character station/pose/bubble overrides for `buildCharacters3D`.
 */
export function evaluateRandomOfficeEventBeat(
  event: ActiveRandomOfficeEvent,
  beatIndex: 0 | 1 | 2,
): RandomOfficeEventFrame {
  const overridesByCharId: Record<string, RandomEventParticipantOverride> = {};
  const activeLines = event.beats[beatIndex] ?? [];
  const lineByCharId = new Map<string, RandomEventBeatLine>();

  for (const line of activeLines) {
    const charId = event.participantIds[line.participantIndex];
    if (charId) {
      lineByCharId.set(charId, line);
    }
  }

  for (const charId of event.participantIds) {
    const startBeat = event.staggerStartBeat?.[charId] ?? 0;
    const isActivated = beatIndex >= startBeat;
    const activeLine = lineByCharId.get(charId);
    const station = event.stationByParticipant[charId];
    const hasCoffeeCup = event.coffeeCupByParticipant[charId];

    if (!isActivated && !activeLine) {
      // Staggered participants wait calmly until their beat arrives (never lockstep)
      continue;
    }

    const pose = activeLine?.pose ?? event.basePoseByParticipant[charId];
    overridesByCharId[charId] = {
      characterId: charId,
      ...(station
        ? {
            station: {
              ...station,
              pose,
            },
          }
        : { pose }),
      ...(activeLine ? { bubble: activeLine.text } : {}),
      isSpeaking: Boolean(activeLine),
      ...(typeof hasCoffeeCup === 'boolean' ? { hasCoffeeCup } : {}),
    };
  }

  return {
    eventId: event.id,
    label: event.label,
    beatIndex,
    overridesByCharId,
  };
}

export interface RandomOfficeEventController {
  /** Advances the state machine by `nowMs` under current eligibility conditions. */
  tick(
    nowMs: number,
    eligibility: RandomEventEligibilityInput,
  ): RandomOfficeEventFrame | null;
  /** Immediately cancels any active event (e.g. when a real workflow stage arrives). */
  cancel(): void;
  /** Returns the currently active event (or null when cooling down / idle). */
  getActiveEvent(): ActiveRandomOfficeEvent | null;
  /** Returns the current beat index if active, or null. */
  getCurrentBeatIndex(): 0 | 1 | 2 | null;
  /** Returns the next scheduled trigger timestamp (ms) when cooling down. */
  getNextTriggerAtMs(): number | null;
}

/**
 * Deterministic stateful controller for the Random Office Events engine.
 * Enforces strict workflow precedence, jittered cooldowns (45–80s), active duration (12–18s),
 * and shuffle-bag anti-repetition.
 */
export function createRandomOfficeEventController(
  sessionSeed = 0,
  rng: () => number = Math.random,
): RandomOfficeEventController {
  let step = 0;
  let activeEvent: ActiveRandomOfficeEvent | null = null;
  let activeStartMs = 0;
  let nextTriggerAtMs: number | null = null;
  let currentBeat: 0 | 1 | 2 | null = null;

  const cancel = () => {
    activeEvent = null;
    currentBeat = null;
    nextTriggerAtMs = null;
  };

  return {
    tick(
      nowMs: number,
      eligibility: RandomEventEligibilityInput,
    ): RandomOfficeEventFrame | null {
      if (!canTriggerRandomOfficeEvent(eligibility)) {
        cancel();
        return null;
      }

      if (activeEvent) {
        const elapsed = nowMs - activeStartMs;
        if (elapsed >= activeEvent.durationMs) {
          activeEvent = null;
          currentBeat = null;
          nextTriggerAtMs = nowMs + getNextRandomEventCooldownMs(rng);
          return null;
        }
        const progress = Math.max(0, elapsed / activeEvent.durationMs);
        const beatIndex: 0 | 1 | 2 =
          progress < 1 / 3 ? 0 : progress < 2 / 3 ? 1 : 2;
        currentBeat = beatIndex;
        return evaluateRandomOfficeEventBeat(activeEvent, beatIndex);
      }

      if (nextTriggerAtMs === null) {
        nextTriggerAtMs = nowMs + getNextRandomEventCooldownMs(rng);
        return null;
      }

      if (nowMs >= nextTriggerAtMs) {
        const eventId = selectNextRandomOfficeEventId(step, sessionSeed);
        const durationMs = getRandomEventDurationMs(rng);
        activeEvent = buildRandomOfficeEvent(eventId, step, sessionSeed, durationMs);
        activeStartMs = nowMs;
        nextTriggerAtMs = null;
        step += 1;
        currentBeat = 0;
        return evaluateRandomOfficeEventBeat(activeEvent, 0);
      }

      return null;
    },

    cancel,
    getActiveEvent: () => activeEvent,
    getCurrentBeatIndex: () => currentBeat,
    getNextTriggerAtMs: () => nextTriggerAtMs,
  };
}
