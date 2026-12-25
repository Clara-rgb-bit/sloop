import { pickFromShuffleBag } from './dialogueSelector';
import type { SocialConversation } from './socialBreakMode';
import type { CharacterPoseType } from './officeLayout';

/**
 * Zero-overhead interactive office easter eggs module:
 * 1. Caught Slacking -> Pretend to Work Seriously (`CaughtSlackingTracker`)
 * 2. Night Mode "Who's Still Grinding" Chatter (`NIGHT_MODE_CONVERSATIONS`, `NIGHT_MODE_SOLO_QUIPS`)
 * 3. Clickable Office Props -> Anonymous Memo / Daily Dev Fortune (`OFFICE_PROP_REGISTRY`)
 */

// ============================================================================
// 1. Caught Slacking -> Pretend to Work Seriously (Zero-Allocation Tracker)
// ============================================================================

export const CAUGHT_SLACKING_HOVER_THRESHOLD_SEC = 2.0;
export const CAUGHT_SLACKING_ZOOM_DIST_M = 5.4;
export const CAUGHT_SLACKING_RELEASE_HYSTERESIS_M = 6.0;
export const CAUGHT_SLACKING_COOLDOWN_SEC = 1.2;
export const CAUGHT_SLACKING_STARTLE_DURATION_SEC = 0.45;
const CAUGHT_SLACKING_MAX_WALK_SPEED = 0.15;
const MAX_CAUGHT_TRACKED_AGENTS = 16;

export interface CaughtSlackingAgentSnapshot {
  id: string;
  x: number;
  z: number;
  currentSpeed: number;
  isSelected: boolean;
}

export interface CaughtSlackingStepInput {
  agents: readonly CaughtSlackingAgentSnapshot[];
  hoveredCharId: string | null;
  cameraX: number;
  cameraY: number;
  cameraZ: number;
  dt: number;
  isBreakMode: boolean;
  reducedMotion?: boolean;
}

/**
 * Per-character serious-work lines shown when a slacking colleague is caught
 * by hovering/selecting (>2s) or zooming the camera close in break mode.
 * Strictly <= 22 characters each.
 */
export const CAUGHT_SLACKING_SERIOUS_LINES: Record<string, readonly string[]> = {
  nOMWV1Hacco: [
    '「正在复盘排期与跨组依赖…」',
    '「嗯，这条进度风险我刚记好」',
    '「在核对全员冲刺里程碑呢！」',
  ],
  yEfP99g5IZw: [
    '「正在深度推演核心用户价值…」',
    '「我在排下季度需求优先级！」',
    '「咳，刚在脑内对齐产品方案」',
  ],
  bJ12_be9kYk: [
    '「正在深度思考架构方案…」',
    '「在评估下周技术债重构方案」',
    '「嗯，这版状态机边界挺清晰」',
  ],
  KLtMgzvhtP8: [
    '「在推演极端边界回归用例…」',
    '「正在复核并发竞态测试矩阵」',
    '「咳，我在检查断言覆盖率呢」',
  ],
  '5lVbOYZ1IK4': [
    '「在细调 PBR 粗糙度与光影…」',
    '「正在比对暗黑主题色阶层级」',
    '「嗯，这个视角构图还能再精修」',
  ],
  Up1trh_F8Hw: [
    '「在核验 WCAG 对比度与焦点…」',
    '「正在走查键盘 Tab 导航链路」',
    '「咳，刚在测读屏实时播报节奏」',
  ],
  '6q03Q_Kh-H4': [
    '「在排查 60fps 帧预算波动…」',
    '「正在盯紧 Draw Call 与包体积」',
    '「嗯，零堆分配路径已确认安全」',
  ],
  Z5RnqIOqgY4: [
    '「在复核入口安全策略与日志…」',
    '「正在巡检 CSP 与权限边界呢」',
    '「咳，访客登记与门禁全绿中！」',
  ],
  'temp-dev-engineer': [
    '「正在深度思考架构方案…」',
    '「刚理顺这个 PR 的核心逻辑！」',
    '「在手写边界单测，稳得很～」',
  ],
  'temp-test-engineer': [
    '「正在复现一个隐蔽边界 Bug…」',
    '「在跑自动化回归校验呢！」',
    '「咳，刚在核对 WebGL 冒烟日志」',
  ],
  'temp-ops-engineer': [
    '「在盯生产监控与延迟曲线…」',
    '「正在核对 CDN 边缘缓存命中」',
    '「嗯，仪表盘全绿，一切正常」',
  ],
};

export const CAUGHT_SLACKING_FALLBACK_LINES: readonly string[] = [
  '「正在深度思考架构方案…」',
  '「咳，我在梳理核心代码逻辑！」',
  '「嗯，这个方案可行性很高」',
];

export function getCaughtSlackingBubble(charId: string, roll = 0): string {
  const pool = CAUGHT_SLACKING_SERIOUS_LINES[charId] ?? CAUGHT_SLACKING_FALLBACK_LINES;
  return pickFromShuffleBag(pool, roll, `caught-slacking:${charId}`);
}

/**
 * Resolves the focused upright posture when a character is caught slacking:
 * - Workstation seated -> `sit_type` (snaps straight to keyboard)
 * - Standing or lounge sofa/chair -> `idle` (upright attentive posture; never air-types on lounge or talks to air)
 */
export function resolveCaughtSlackingPose(
  isSeated: boolean,
  isLoungeSeat: boolean,
): CharacterPoseType {
  if (isSeated && !isLoungeSeat) {
    return 'sit_type';
  }
  return 'idle';
}

/**
 * Zero-allocation 60fps tracker for the "Caught Slacking -> Pretend to Work" easter egg.
 * Uses flat preallocated Float32Arrays indexed by stable character slot IDs.
 */
export class CaughtSlackingTracker {
  private readonly idToSlot = new Map<string, number>();
  private readonly slotToId: string[] = [];
  private nextSlot = 0;

  /** Continuous hover/selection dwell time per slot (seconds) */
  private readonly dwellSec = new Float32Array(MAX_CAUGHT_TRACKED_AGENTS);
  /** Remaining recovery grace timer once user stops hovering/zooming (seconds) */
  private readonly releaseGraceSec = new Float32Array(MAX_CAUGHT_TRACKED_AGENTS);
  /** Elapsed time since caught-slacking triggered (used for brief startle snap) */
  private readonly caughtElapsedSec = new Float32Array(MAX_CAUGHT_TRACKED_AGENTS);
  /** 1 if currently pretending to work seriously, 0 otherwise */
  private readonly isCaughtFlag = new Uint8Array(MAX_CAUGHT_TRACKED_AGENTS);

  private activeCaughtId: string | null = null;
  private triggerCount = 0;

  private getOrAssignSlot(id: string): number {
    const existing = this.idToSlot.get(id);
    if (existing !== undefined) return existing;
    if (this.nextSlot >= MAX_CAUGHT_TRACKED_AGENTS) return -1;
    const slot = this.nextSlot++;
    this.idToSlot.set(id, slot);
    this.slotToId[slot] = id;
    return slot;
  }

  /**
   * Steps dwell/zoom detection with ZERO heap allocations.
   * Returns the currently caught character ID (or null) so React state updates ONLY on transition.
   */
  step(input: CaughtSlackingStepInput): string | null {
    if (!input.isBreakMode) {
      if (this.activeCaughtId !== null || this.nextSlot > 0) {
        this.reset();
      }
      return null;
    }

    const dt = input.dt > 0 ? (input.dt < 0.1 ? input.dt : 0.1) : 0;
    const zoomDistSq = CAUGHT_SLACKING_ZOOM_DIST_M * CAUGHT_SLACKING_ZOOM_DIST_M;
    const releaseDistSq =
      CAUGHT_SLACKING_RELEASE_HYSTERESIS_M * CAUGHT_SLACKING_RELEASE_HYSTERESIS_M;

    let bestSlot = -1;
    let bestScore = -1;

    for (let i = 0; i < input.agents.length; i++) {
      const a = input.agents[i];
      const slot = this.getOrAssignSlot(a.id);
      if (slot < 0) continue;

      // Walking characters are not daydreaming at a spot; decay their dwell cleanly
      if (a.currentSpeed > CAUGHT_SLACKING_MAX_WALK_SPEED) {
        this.dwellSec[slot] = 0;
        this.releaseGraceSec[slot] = 0;
        this.isCaughtFlag[slot] = 0;
        this.caughtElapsedSec[slot] = 0;
        continue;
      }

      const isWatched = a.isSelected || input.hoveredCharId === a.id;
      const dx = input.cameraX - a.x;
      const dy = input.cameraY - 1.1;
      const dz = input.cameraZ - a.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      const isZoomedClose = distSq <= zoomDistSq;
      const isWithinHysteresis = distSq <= releaseDistSq;

      if (isWatched) {
        this.dwellSec[slot] += dt;
      } else {
        this.dwellSec[slot] = Math.max(0, this.dwellSec[slot] - dt * 2.5);
      }

      const shouldTrigger =
        this.dwellSec[slot] >= CAUGHT_SLACKING_HOVER_THRESHOLD_SEC || isZoomedClose;

      if (shouldTrigger) {
        if (this.isCaughtFlag[slot] === 0) {
          this.isCaughtFlag[slot] = 1;
          this.caughtElapsedSec[slot] = 0;
          this.triggerCount += 1;
        } else {
          this.caughtElapsedSec[slot] += dt;
        }
        this.releaseGraceSec[slot] = CAUGHT_SLACKING_COOLDOWN_SEC;
      } else if (this.isCaughtFlag[slot] === 1) {
        this.caughtElapsedSec[slot] += dt;
        if (isWatched || isWithinHysteresis) {
          this.releaseGraceSec[slot] = CAUGHT_SLACKING_COOLDOWN_SEC;
        } else {
          const rem = this.releaseGraceSec[slot] - dt;
          if (rem > 0) {
            this.releaseGraceSec[slot] = rem;
          } else {
            this.releaseGraceSec[slot] = 0;
            this.isCaughtFlag[slot] = 0;
            this.caughtElapsedSec[slot] = 0;
          }
        }
      }

      if (this.isCaughtFlag[slot] === 1) {
        // Prioritize hovered/selected character, then closest zoomed character
        const score = (isWatched ? 1000 : 0) + (100 - Math.min(100, distSq));
        if (score > bestScore) {
          bestScore = score;
          bestSlot = slot;
        }
      }
    }

    this.activeCaughtId = bestSlot >= 0 ? this.slotToId[bestSlot] : null;
    return this.activeCaughtId;
  }

  getCaughtCharacterId(): string | null {
    return this.activeCaughtId;
  }

  isCaught(charId: string): boolean {
    const slot = this.idToSlot.get(charId);
    return slot !== undefined && this.isCaughtFlag[slot] === 1;
  }

  getTriggerCount(): number {
    return this.triggerCount;
  }

  /**
   * Returns a smooth [0, 1] startle impulse over the first 0.45s after being caught,
   * used to drive a brief upright head-snap micro-habit (zero allocations).
   */
  getStartleImpulse(charId: string): number {
    const slot = this.idToSlot.get(charId);
    if (slot === undefined || this.isCaughtFlag[slot] === 0) return 0;
    const elapsed = this.caughtElapsedSec[slot];
    if (elapsed < 0 || elapsed >= CAUGHT_SLACKING_STARTLE_DURATION_SEC) return 0;
    const u = elapsed / CAUGHT_SLACKING_STARTLE_DURATION_SEC;
    return Math.sin(u * Math.PI);
  }

  reset(): void {
    this.dwellSec.fill(0);
    this.releaseGraceSec.fill(0);
    this.caughtElapsedSec.fill(0);
    this.isCaughtFlag.fill(0);
    this.activeCaughtId = null;
  }
}

// ============================================================================
// 2. Night Mode "Who's Still Grinding" Chatter (21:00–06:59 / 22:00–05:00)
// ============================================================================

/**
 * Returns true when local time is in Night mood / late-night grinding hours
 * (covers both `officeMood` night window 21:00–06:59 and late-night 22:00–05:00).
 */
export function isNightChatterHour(hour: number): boolean {
  const normalized = ((Math.floor(hour) % 24) + 24) % 24;
  return normalized >= 21 || normalized < 6;
}

/** Late-night paired break conversations (strictly <= 22 chars per line). */
export const NIGHT_MODE_CONVERSATIONS: readonly SocialConversation[] = [
  {
    topic: 'gossip',
    initiatorIndex: 0,
    lines: ['「都这个点了怎么隔壁工位灯还亮着」', '「嘘，他说再改完这一行就下班」'],
  },
  {
    topic: 'life',
    initiatorIndex: 0,
    lines: ['「夜宵点烧烤还是轻食，快投票」', '「这个点必须烧烤，轻食留明天」'],
  },
  {
    topic: 'work',
    initiatorIndex: 1,
    lines: ['「别卷啦，明早精神好效率翻倍」', '「再改完这一行就下班，真最后一行」'],
  },
  {
    topic: 'life',
    initiatorIndex: 0,
    lines: ['「深夜办公室只剩键盘和咖啡香」', '「打车报销倒计时，走起回家！」'],
  },
  {
    topic: 'gossip',
    initiatorIndex: 1,
    lines: ['「刚看提交记录，全组居然都在」', '「哈哈说好不卷结果暗中发力」'],
  },
  {
    topic: 'life',
    initiatorIndex: 0,
    lines: ['「凌晨的冷萃喝完还能睡着吗？」', '「改喝温水吧，保命要紧呀！」'],
  },
];

/** Late-night solo stroll / workstation quips (strictly <= 22 chars). */
export const NIGHT_MODE_SOLO_QUIPS: readonly string[] = [
  '「都这个点了怎么隔壁工位灯还亮着」',
  '「再改完这一行就下班」',
  '「夜宵点烧烤还是轻食」',
  '「深夜静悄悄，写代码居然挺丝滑」',
  '「打车券已生效，再收个尾就撤！」',
  '「窗外都黑透了，护眼模式拉满」',
  '「深夜机房风平浪静，真安心」',
  '「今晚绝不重构，改完直接睡觉」',
];

// ============================================================================
// 3. Clickable Office Props — Anonymous Memo / Daily Dev Fortune Registry
// ============================================================================

export type ClickableOfficePropId = 'whiteboard' | 'pantry_cooler' | 'snack_shelf';

export interface OfficePropConfig {
  id: ClickableOfficePropId;
  title: string;
  badge: string;
  subtitle: string;
  memos: readonly string[];
}

export interface OfficePropMemoPayload {
  propId: ClickableOfficePropId;
  title: string;
  badge: string;
  subtitle: string;
  message: string;
  rollIndex: number;
}

export const CLICKABLE_OFFICE_PROP_IDS: readonly ClickableOfficePropId[] = [
  'whiteboard',
  'pantry_cooler',
  'snack_shelf',
] as const;

export const OFFICE_PROP_REGISTRY: Record<ClickableOfficePropId, OfficePropConfig> = {
  whiteboard: {
    id: 'whiteboard',
    title: '协作白板 · 匿名便利贴',
    badge: '匿名便签',
    subtitle: '白板角落贴着一张没署名的便签',
    memos: [
      '今日宜：少改 CSS；忌：周五下午上线',
      '谁把白板笔帽弄丢了？快主动归案！',
      '匿名许愿：本迭代零需求变更、零合并冲突',
      '备忘：茶水间那两位的秘密我们假装不知道',
      '提醒：改完代码记得顺手跑一遍 typecheck',
      '神秘留言：其实 60fps 和 AA 无障碍可以兼得',
    ],
  },
  pantry_cooler: {
    id: 'pantry_cooler',
    title: '茶水间饮水角 · 每日研发运势',
    badge: '今日运势',
    subtitle: '饮水机旁贴着一张手写研发老黄历',
    memos: [
      '今日宜：少改 CSS；忌：周五下午上线',
      '上上签：今日 PR 一遍过 Review，CI 全绿无偶现',
      '中吉签：宜重构旧模块、喝温水；忌盲信 AI 幻觉',
      '大吉签：今日 Draw Call 稳稳压线，帧率如丝般顺滑',
      '小吉签：宜早睡早起；忌凌晨两点顺手改配置',
      '吉签：宜给测试同事带杯少冰乌龙，放行速度 +50%',
    ],
  },
  snack_shelf: {
    id: 'snack_shelf',
    title: '补给零食架 · 匿名吐槽签',
    badge: '零食情报',
    subtitle: '零食架隔板下压着一张折叠小纸条',
    memos: [
      '冻干草莓失踪案线索：最后目击者在茶水间附近',
      '今日补给情报：橘子味新年糖果最抢手，手慢无',
      '低糖小甜点已补货，请勿整盒端走留给夜班同事',
      '今日宜：伸懒腰喝口茶；忌：空腹硬刚线上告警',
      '匿名感谢：前台帮收的少冰三分糖救了我一命！',
      '神秘提示：有人偷偷在第二层藏了两包海苔',
    ],
  },
};

export function isClickableOfficePropId(value: unknown): value is ClickableOfficePropId {
  return (
    value === 'whiteboard' ||
    value === 'pantry_cooler' ||
    value === 'snack_shelf'
  );
}

export function getOfficePropMemo(
  propId: ClickableOfficePropId,
  rollIndex = 0,
): OfficePropMemoPayload {
  const cfg = OFFICE_PROP_REGISTRY[propId];
  const safeRoll = Math.max(0, Math.floor(rollIndex));
  const message = pickFromShuffleBag(cfg.memos, safeRoll, `office-prop-memo:${propId}`);
  return {
    propId,
    title: cfg.title,
    badge: cfg.badge,
    subtitle: cfg.subtitle,
    message,
    rollIndex: safeRoll,
  };
}
