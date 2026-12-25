import {
  getRoleDisplayName,
  ROLE_ID_TO_LOOP_ID,
} from '../services/workflowState';
import { createRecentHistoryPicker } from './dialogueSelector';
import type {
  CanonicalRoleId,
  WorkflowHandoffEvent,
  WorkflowStageId,
} from '../types/workflow';

export type SpeechBeatRole = 'sender' | 'receiver';

export interface HandoffDialogueExchange {
  /** Unique key identifying this exchange instance (used to retrigger on stage/summon changes) */
  key: string;
  senderId: string;
  receiverId: string;
  senderLine: string;
  receiverLine: string;
}

export interface ActiveSpeechBubble {
  characterId: string;
  text: string;
  role: SpeechBeatRole;
}

export interface EvaluatedHandoffBeats {
  /** Map of characterId -> active speech bubble for the current elapsed time */
  activeBubbles: Record<string, ActiveSpeechBubble>;
  /** True once both Beat 1 (sender) and Beat 2 (receiver) have auto-dismissed */
  isComplete: boolean;
}

export interface DialogueScriptVariant {
  senderLine: string;
  receiverLine: string;
}

export interface StageHandoffPool {
  senderId: string;
  receiverId: string;
  variants: DialogueScriptVariant[];
}

/**
 * Crisp sequential two-beat Q&A timing (milliseconds):
 * - Beat 1 (Sender):   [0ms, 2200ms)
 * - Beat 2 (Receiver): [1500ms, 3700ms) — short natural reaction beat after sender speaks
 * - Auto-dismiss:      >= 3700ms — zero lingering or permanently stuck bubbles
 */
export const SENDER_BUBBLE_DURATION_MS = 2200;
export const RECEIVER_BEAT_DELAY_MS = 1500;
export const RECEIVER_BUBBLE_DURATION_MS = 2200;
export const EXCHANGE_TOTAL_DURATION_MS =
  RECEIVER_BEAT_DELAY_MS + RECEIVER_BUBBLE_DURATION_MS;

const CLARA_ID = 'nOMWV1Hacco';

export const STAGE_HANDOFF_SCRIPT_POOLS: Record<WorkflowStageId, StageHandoffPool> = {
  intake_translate: {
    senderId: CLARA_ID,
    receiverId: 'yEfP99g5IZw',
    variants: [
      { senderLine: '新需求已转译，交给你拆解', receiverLine: '收到，马上评估' },
      { senderLine: '刚接了个热乎需求，先对齐下', receiverLine: '收到，白板已就位' },
      { senderLine: '需求上下文整理好了，请查收', receiverLine: '收到，立刻排优先级' },
      { senderLine: '这波需求不加戏，咱们速战速决', receiverLine: '收到，拒绝画大饼' },
      { senderLine: '老板新单已转译，没写黑话哦', receiverLine: '收到，清爽好拆解' },
    ],
  },
  pm_analysis: {
    senderId: 'yEfP99g5IZw',
    receiverId: 'bJ12_be9kYk',
    variants: [
      { senderLine: '规格已拆完，请安排研发', receiverLine: '收到，立刻派发' },
      { senderLine: '需求边界画清楚了，交给你', receiverLine: '收到，架构这就开拆' },
      { senderLine: '这回真就改一小点，不骗你', receiverLine: '收到，我姑且信一次' },
      { senderLine: '验收标准已写进规格书啦', receiverLine: '收到，按标准稳推进' },
      { senderLine: '产品稿定版，准备发车研发', receiverLine: '收到，全员切分支' },
    ],
  },
  dev_dispatch: {
    senderId: 'bJ12_be9kYk',
    receiverId: 'temp-dev-engineer',
    variants: [
      { senderLine: '子任务已分配，开始协同开发', receiverLine: '收到，马上开干' },
      { senderLine: '工单派好了，静音轴可以敲起来', receiverLine: '收到，键盘已热身' },
      { senderLine: '记得写单测，别纯 Vibe Coding', receiverLine: '收到，质量稳稳拿捏' },
      { senderLine: '模块接口定义好了，直接开撸', receiverLine: '收到，咖啡到位开写' },
      { senderLine: 'AI 补全记得复核，别埋幻觉坑', receiverLine: '收到，逐行把关提交' },
    ],
  },
  pr_review: {
    senderId: 'bJ12_be9kYk',
    receiverId: 'KLtMgzvhtP8',
    variants: [
      { senderLine: 'PR 已提交，麻烦跟进验收', receiverLine: '收到，马上看' },
      { senderLine: '代码推上去了，欢迎挑刺～', receiverLine: '收到，放大镜已就位' },
      { senderLine: '这版零冲突，请测试把把关', receiverLine: '收到，立刻跑回归' },
      { senderLine: 'PR 变更很干净，请查收', receiverLine: '收到，边界用例走起' },
      { senderLine: '绝非凌晨三点赶的 PR，放心看', receiverLine: '收到，这就逐项核验' },
    ],
  },
  qa_ci: {
    senderId: 'temp-test-engineer',
    receiverId: 'KLtMgzvhtP8',
    variants: [
      { senderLine: 'CI 与回归用例已跑完', receiverLine: '收到，开始核验' },
      { senderLine: '自动化套件全绿，零偶现失败', receiverLine: '收到，准备签字放行' },
      { senderLine: '边界 case 全测了一遍，稳的', receiverLine: '收到，复核测试报告' },
      { senderLine: '无头浏览器实测 0 报错！', receiverLine: '收到，质量达标 ✓' },
      { senderLine: '连 AI 易漏的空值也覆盖啦', receiverLine: '收到，干得漂亮！' },
    ],
  },
  gate_audit: {
    senderId: CLARA_ID,
    receiverId: '6q03Q_Kh-H4',
    variants: [
      { senderLine: '同步三门禁巡检放行状态', receiverLine: '收到，指标全绿' },
      { senderLine: '性能包体和帧率还稳在预算内？', receiverLine: '收到，稳稳压在红线内' },
      { senderLine: '麻烦复核这波首屏 JS 体积', receiverLine: '收到，轻量丝滑 60fps' },
      { senderLine: '三门禁最后核验，准备上线啦', receiverLine: '收到，性能绿灯放行' },
      { senderLine: '这波加了新台词，体积没超吧？', receiverLine: '收到，预算还宽裕得很' },
    ],
  },
  deploy_release: {
    senderId: 'temp-ops-engineer',
    receiverId: CLARA_ID,
    variants: [
      { senderLine: 'Pages 构建部署已完成', receiverLine: '收到，全员同步上线 ✓' },
      { senderLine: '流水线秒绿，感谢测试没拦我！', receiverLine: '收到，今晚全员加鸡腿～' },
      { senderLine: '线上健康检查全绿，稳稳的', receiverLine: '收到，广播交付成功 ✓' },
      { senderLine: '不是周五踩坑发版，丝滑上线！', receiverLine: '收到，今晚安心吃火锅' },
      { senderLine: '静态资源与 CDN 均已刷新', receiverLine: '收到，全员收工喝茶～' },
    ],
  },
};

export const DEPARTMENT_SUMMON_SCRIPT_POOLS: Record<
  string,
  DialogueScriptVariant[]
> = {
  yEfP99g5IZw: [
    { senderLine: '同步下当前需求优先级进展？', receiverLine: '收到，马上对齐' },
    { senderLine: '下个迭代的体验重点定了吗？', receiverLine: '收到，白板已列好清单' },
    { senderLine: '产品规格这边需要我拉会吗？', receiverLine: '收到，异步对齐就够了' },
    { senderLine: '刚才新想法要先放进需求池吗', receiverLine: '收到，先记卡片不插队' },
    { senderLine: '用户反馈的台词丰富度排上了？', receiverLine: '收到，这波直接拉满！' },
  ],
  bJ12_be9kYk: [
    { senderLine: '了解下研发与 PR 推进情况', receiverLine: '收到，同步进度' },
    { senderLine: '这波合并有代码冲突风险吗？', receiverLine: '收到，分支干净零冲突' },
    { senderLine: '大模型辅助重构进展怎么样？', receiverLine: '收到，已人工复核完毕' },
    { senderLine: '研发工位这边需要补咖啡不？', receiverLine: '收到，冰美式管够就行' },
    { senderLine: '看下当前子任务拆分粒度', receiverLine: '收到，三路并行推进中' },
  ],
  KLtMgzvhtP8: [
    { senderLine: '测试与 CI 这边有阻塞吗？', receiverLine: '收到，马上核对' },
    { senderLine: '回归用例覆盖率够稳了吗？', receiverLine: '收到，核心路径全覆盖' },
    { senderLine: 'WebGL 烟雾测试跑顺了没？', receiverLine: '收到，0 报错稳稳通过' },
    { senderLine: '有没有抓到藏得深的边界 Bug', receiverLine: '收到，刚拦下一个小坑' },
    { senderLine: '测完这轮咱早点收工歇会儿', receiverLine: '收到，最后一批跑完就撤' },
  ],
  '5lVbOYZ1IK4': [
    { senderLine: '看下 3D 造型和配色精修进度？', receiverLine: '收到，刚调好光影 ✨' },
    { senderLine: '这次角色材质饱和度怎么样？', receiverLine: '收到，数位板细修完啦' },
    { senderLine: '不用 AI 生图，全靠你手工精修', receiverLine: '收到，绝对没有六根手指' },
    { senderLine: '气泡视觉和整体色调搭不搭？', receiverLine: '收到，简洁通透不挡画面' },
    { senderLine: '画完这版一起拼单下午茶呀', receiverLine: '收到，提前预定抹茶拿铁' },
  ],
  Up1trh_F8Hw: [
    { senderLine: '核验下无障碍门禁 WCAG 状态', receiverLine: '收到，全部达标' },
    { senderLine: '键盘 Tab 焦点和对比度稳吗？', receiverLine: '收到，AA 级全绿通过' },
    { senderLine: '气泡文字长短会影响读屏吗？', receiverLine: '收到，简洁清晰很友好' },
    { senderLine: '减少动态效果偏好兼容好了？', receiverLine: '收到，已做平滑降级处理' },
    { senderLine: '无障碍审计这边有啥要提醒的', receiverLine: '收到，零阻断放心发版' },
  ],
  '6q03Q_Kh-H4': [
    { senderLine: '看下性能指标与帧率表现', receiverLine: '收到，LCP 稳在 0.8s' },
    { senderLine: '首屏 JS gzip 预算还充裕吗？', receiverLine: '收到，远低于 200 KiB' },
    { senderLine: '3D 场景动画 60fps 稳得住吗？', receiverLine: '收到，丝滑零掉帧 ✓' },
    { senderLine: '后台切标签页省电策略生效没', receiverLine: '收到，已自动暂停 RAF' },
    { senderLine: '这波新对话库没拖慢渲染吧？', receiverLine: '收到，纯轻量零性能损耗' },
  ],
  Z5RnqIOqgY4: [
    { senderLine: '确认下安全门禁与巡检结果', receiverLine: '收到，零告警放行' },
    { senderLine: 'CSP 响应头和脱敏规则稳吗？', receiverLine: '收到，白名单全部生效' },
    { senderLine: '前台外卖和访客都没异常吧？', receiverLine: '收到，安全顺便代收奶茶' },
    { senderLine: '接口边界和 Prompt 注入防住了？', receiverLine: '收到，策略已双层加固' },
    { senderLine: '合并前安全门禁可以签字了？', receiverLine: '收到，零高危绿灯放行' },
  ],
};

export const ISSUE_ALERT_SCRIPT_POOLS: DialogueScriptVariant[] = [
  { senderLine: 'CI 出现异常告警，请协助协调', receiverLine: '收到，马上跟进' },
  { senderLine: '发现回归用例红灯，先拦一下', receiverLine: '收到，立刻拉人排查' },
  { senderLine: '有构建报错，别急着点合并！', receiverLine: '收到，马上定位日志' },
  { senderLine: '抓到个边界异常，请求支援', receiverLine: '收到，我来统筹修复' },
  { senderLine: '门禁告警亮了，先暂停放行', receiverLine: '收到，优先清理阻塞' },
];

export const DYNAMIC_HANDOFF_RECEIVER_LINES: string[] = [
  '收到，马上接手推进',
  '收到，立刻安排跟进',
  '收到，上下文已对齐',
  '收到，稳稳接棒干活',
  '收到，喝口美式就开干',
  '收到，这就同步推进',
];

const handoffPicker = createRecentHistoryPicker(3);

/** Resets internal anti-repetition history (primarily for deterministic unit tests). */
export function resetHandoffDialogueHistory(): void {
  handoffPicker.reset();
}

const TEMP_ROLE_TO_CHARACTER_ID: Partial<Record<CanonicalRoleId, string>> = {
  'dev-eng': 'temp-dev-engineer',
  'qa-eng': 'temp-test-engineer',
  ops: 'temp-ops-engineer',
};

function mapCanonicalRoleToCharacterId(roleId: CanonicalRoleId): string | null {
  return ROLE_ID_TO_LOOP_ID[roleId] ?? TEMP_ROLE_TO_CHARACTER_ID[roleId] ?? null;
}

export interface HandoffResolutionInput {
  stage: WorkflowStageId;
  isBreakMode: boolean;
  summonedDepartmentId: string | null;
  isIssueAlert: boolean;
  lastHandoff?: WorkflowHandoffEvent | null;
  /** Optional explicit step for deterministic variant selection */
  variantSeed?: number;
}

/**
 * Resolves the active two-beat sender -> receiver Q&A exchange for the current office state.
 * Returns null in break mode so casual social chat bubbles remain undisturbed.
 */
export function resolveHandoffDialogueExchange(
  input: HandoffResolutionInput,
): HandoffDialogueExchange | null {
  if (input.isBreakMode) {
    return null;
  }

  if (input.summonedDepartmentId) {
    const variants = DEPARTMENT_SUMMON_SCRIPT_POOLS[input.summonedDepartmentId];
    if (variants && variants.length > 0) {
      const picked = handoffPicker.pick(
        `summon:${input.summonedDepartmentId}`,
        variants,
        input.variantSeed,
      );
      return {
        key: `summon:${input.summonedDepartmentId}`,
        senderId: CLARA_ID,
        receiverId: input.summonedDepartmentId,
        senderLine: picked.senderLine,
        receiverLine: picked.receiverLine,
      };
    }
  }

  if (input.isIssueAlert) {
    const picked = handoffPicker.pick(
      `alert:${input.stage}`,
      ISSUE_ALERT_SCRIPT_POOLS,
      input.variantSeed,
    );
    return {
      key: `alert:${input.stage}`,
      senderId: 'KLtMgzvhtP8',
      receiverId: CLARA_ID,
      senderLine: picked.senderLine,
      receiverLine: picked.receiverLine,
    };
  }

  if (input.lastHandoff) {
    const senderId = mapCanonicalRoleToCharacterId(input.lastHandoff.from);
    const receiverId = mapCanonicalRoleToCharacterId(input.lastHandoff.to);
    if (senderId && receiverId && senderId !== receiverId) {
      const receiverName = getRoleDisplayName(input.lastHandoff.to);
      const rawNote = input.lastHandoff.statusText?.trim();
      const senderLine = rawNote
        ? rawNote.slice(0, 28)
        : input.lastHandoff.taskTitle
          ? `已交接：${input.lastHandoff.taskTitle.slice(0, 14)}`
          : `任务已交接给${receiverName}`;
      const receiverLine = handoffPicker.pick(
        `handoff-reply:${receiverId}`,
        DYNAMIC_HANDOFF_RECEIVER_LINES,
        input.variantSeed,
      );
      return {
        key: `handoff:${input.lastHandoff.from}->${input.lastHandoff.to}:${input.lastHandoff.updatedAt}`,
        senderId,
        receiverId,
        senderLine,
        receiverLine,
      };
    }
  }

  const stagePool = STAGE_HANDOFF_SCRIPT_POOLS[input.stage];
  if (!stagePool || stagePool.variants.length === 0) {
    return null;
  }

  const picked = handoffPicker.pick(
    `stage:${input.stage}`,
    stagePool.variants,
    input.variantSeed,
  );

  return {
    key: `stage:${input.stage}`,
    senderId: stagePool.senderId,
    receiverId: stagePool.receiverId,
    senderLine: picked.senderLine,
    receiverLine: picked.receiverLine,
  };
}

/**
 * Pure deterministic evaluator for sequential two-beat speech bubbles at `elapsedMs`.
 * Guarantees:
 * - Beat 1 (Sender) displays in [0, SENDER_BUBBLE_DURATION_MS)
 * - Beat 2 (Receiver) displays in [RECEIVER_BEAT_DELAY_MS, EXCHANGE_TOTAL_DURATION_MS)
 * - Both bubbles auto-dismiss cleanly once elapsedMs >= EXCHANGE_TOTAL_DURATION_MS
 */
export function evaluateHandoffExchange(
  exchange: HandoffDialogueExchange | null,
  elapsedMs: number,
): EvaluatedHandoffBeats {
  if (!exchange || elapsedMs < 0) {
    return { activeBubbles: {}, isComplete: true };
  }

  const activeBubbles: Record<string, ActiveSpeechBubble> = {};

  if (elapsedMs < SENDER_BUBBLE_DURATION_MS) {
    activeBubbles[exchange.senderId] = {
      characterId: exchange.senderId,
      text: exchange.senderLine,
      role: 'sender',
    };
  }

  if (
    elapsedMs >= RECEIVER_BEAT_DELAY_MS &&
    elapsedMs < EXCHANGE_TOTAL_DURATION_MS
  ) {
    activeBubbles[exchange.receiverId] = {
      characterId: exchange.receiverId,
      text: exchange.receiverLine,
      role: 'receiver',
    };
  }

  const isComplete = elapsedMs >= EXCHANGE_TOTAL_DURATION_MS;
  return { activeBubbles, isComplete };
}
