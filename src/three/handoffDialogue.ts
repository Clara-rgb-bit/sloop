import {
  getRoleDisplayName,
  ROLE_ID_TO_LOOP_ID,
} from '../services/workflowState';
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

const STAGE_HANDOFF_SCRIPTS: Record<
  WorkflowStageId,
  Omit<HandoffDialogueExchange, 'key'>
> = {
  intake_translate: {
    senderId: CLARA_ID,
    receiverId: 'yEfP99g5IZw',
    senderLine: '新需求已转译，交给你拆解',
    receiverLine: '收到，马上评估',
  },
  pm_analysis: {
    senderId: 'yEfP99g5IZw',
    receiverId: 'bJ12_be9kYk',
    senderLine: '规格已拆完，请安排研发',
    receiverLine: '收到，立刻派发',
  },
  dev_dispatch: {
    senderId: 'bJ12_be9kYk',
    receiverId: 'temp-dev-engineer',
    senderLine: '子任务已分配，开始协同开发',
    receiverLine: '收到，马上开干',
  },
  pr_review: {
    senderId: 'bJ12_be9kYk',
    receiverId: 'KLtMgzvhtP8',
    senderLine: 'PR 已提交，麻烦跟进验收',
    receiverLine: '收到，马上看',
  },
  qa_ci: {
    senderId: 'temp-test-engineer',
    receiverId: 'KLtMgzvhtP8',
    senderLine: 'CI 与回归用例已跑完',
    receiverLine: '收到，开始核验',
  },
  gate_audit: {
    senderId: CLARA_ID,
    receiverId: '6q03Q_Kh-H4',
    senderLine: '同步三门禁巡检放行状态',
    receiverLine: '收到，指标全绿',
  },
  deploy_release: {
    senderId: 'temp-ops-engineer',
    receiverId: CLARA_ID,
    senderLine: 'Pages 构建部署已完成',
    receiverLine: '收到，全员同步上线 ✓',
  },
};

const DEPARTMENT_SUMMON_SCRIPTS: Record<
  string,
  { senderLine: string; receiverLine: string }
> = {
  yEfP99g5IZw: {
    senderLine: '同步下当前需求优先级进展？',
    receiverLine: '收到，马上对齐',
  },
  bJ12_be9kYk: {
    senderLine: '了解下研发与 PR 推进情况',
    receiverLine: '收到，同步进度',
  },
  KLtMgzvhtP8: {
    senderLine: '测试与 CI 这边有阻塞吗？',
    receiverLine: '收到，马上核对',
  },
  '5lVbOYZ1IK4': {
    senderLine: '看下这版 3D 造型和配色精修进度？',
    receiverLine: '收到，刚在数位板上调好光影 ✨',
  },
  Up1trh_F8Hw: {
    senderLine: '核验下无障碍门禁 WCAG 状态',
    receiverLine: '收到，全部达标',
  },
  '6q03Q_Kh-H4': {
    senderLine: '看下性能指标与帧率表现',
    receiverLine: '收到，LCP 稳在 0.8s',
  },
  Z5RnqIOqgY4: {
    senderLine: '确认下安全门禁与巡检结果',
    receiverLine: '收到，零告警放行',
  },
};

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
    const script = DEPARTMENT_SUMMON_SCRIPTS[input.summonedDepartmentId];
    if (script) {
      return {
        key: `summon:${input.summonedDepartmentId}`,
        senderId: CLARA_ID,
        receiverId: input.summonedDepartmentId,
        senderLine: script.senderLine,
        receiverLine: script.receiverLine,
      };
    }
  }

  if (input.isIssueAlert) {
    return {
      key: `alert:${input.stage}`,
      senderId: 'KLtMgzvhtP8',
      receiverId: CLARA_ID,
      senderLine: 'CI 出现异常告警，请协助协调',
      receiverLine: '收到，马上跟进',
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
      return {
        key: `handoff:${input.lastHandoff.from}->${input.lastHandoff.to}:${input.lastHandoff.updatedAt}`,
        senderId,
        receiverId,
        senderLine,
        receiverLine: '收到，马上接手推进',
      };
    }
  }

  const stageScript = STAGE_HANDOFF_SCRIPTS[input.stage];
  if (!stageScript) {
    return null;
  }

  return {
    key: `stage:${input.stage}`,
    ...stageScript,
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
