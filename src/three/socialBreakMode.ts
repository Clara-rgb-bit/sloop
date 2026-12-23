import type { CharacterPoseType, CharacterStation3D, Vec2XZ } from './officeLayout';
import type { ResolvedWorkflowState, WorkflowStageId } from '../types/workflow';

export type OfficeActivityMode = 'work' | 'break';
export type OfficeModeOverride = 'auto' | OfficeActivityMode;

export interface SocialClusterMember {
  /** Normalized character id (loopId or collaborator id without 'ambient-' prefix) */
  id: string;
  x: number;
  z: number;
  hasCoffeeCup: boolean;
  lines: string[];
}

export interface SocialBreakCluster {
  id: 'lounge_coffee' | 'whiteboard_pair' | 'meeting_room_discussion' | 'pantry_corridor';
  label: string;
  center: Vec2XZ;
  members: SocialClusterMember[];
}

/**
 * Computes facingY (radians around +Y where 0 = +Z, PI/2 = +X) so a character at `from`
 * naturally turns to face `target`.
 */
export function computeFacingAngle(from: Vec2XZ, target: Vec2XZ): number {
  return Math.atan2(target.x - from.x, target.z - from.z);
}

/**
 * Autonomous post-work social clusters ("三三两两聊天摸鱼") placed strictly in open,
 * collision-free lounge, whiteboard, meeting room, and pantry/corridor zones with >= 1.35m spacing.
 */
export const SOCIAL_BREAK_CLUSTERS: SocialBreakCluster[] = [
  {
    id: 'lounge_coffee',
    label: '左侧沙发咖啡区',
    center: { x: -7.95, z: 0.95 },
    members: [
      {
        id: 'nOMWV1Hacco', // Clara
        x: -7.8,
        z: -0.45,
        hasCoffeeCup: true,
        lines: [
          '「这波 PR 合得太丝滑了」',
          '「下班去吃火锅吗」',
          '「大家辛苦啦，先喘口气」',
          '「下午茶拼单奶茶有人上车吗？」',
          '「零食架新补了海苔和冻干草莓～」',
        ],
      },
      {
        id: 'temp-dev-engineer', // Dev Engineer
        x: -8.15,
        z: 2.35,
        hasCoffeeCup: false,
        lines: [
          '「总算把那个样式调顺了」',
          '「60fps 丝滑得像抹了油」',
          '「算我一个，微辣锅底！」',
          '「刚换的新静音轴敲起来好舒服」',
          '「饮水机接杯温水顺便溜达下」',
        ],
      },
    ],
  },
  {
    id: 'whiteboard_pair',
    label: '白板与数据墙前',
    center: { x: -6.42, z: -2.5 },
    members: [
      {
        id: 'yEfP99g5IZw', // Product Manager
        x: -7.2,
        z: -2.65,
        hasCoffeeCup: true,
        lines: [
          '「下个迭代咱先把体验做透」',
          '「白板草图明天再补，先歇会」',
          '「这版 3D 办公室终于有活人感了」',
          '「快捷键 1-9 切视角太顺手了」',
          '「零食架的曲奇味道居然很顶」',
        ],
      },
      {
        id: '6q03Q_Kh-H4', // Performance
        x: -5.65,
        z: -2.35,
        hasCoffeeCup: true,
        lines: [
          '「LCP 0.8s，帧率稳得一批」',
          '「三块大屏按需重绘，零帧率损耗」',
          '「首屏 JS 稳稳压在预算内」',
          '「渲染和 React 解耦太舒服了」',
          '「切后台自动暂停 RAF，省电！」',
        ],
      },
    ],
  },
  {
    id: 'meeting_room_discussion',
    label: '玻璃会议室看板交流',
    center: { x: 1.0, z: -3.6 },
    members: [
      {
        id: 'bJ12_be9kYk', // Dev Lead
        x: 1.5,
        z: -1.35,
        hasCoffeeCup: true,
        lines: [
          '「顺便看一眼会议室电视上的 8-Loop 实时看板」',
          '「喝杯美式续命，今晚不用盯 CI 了」',
          '「走起！火锅我来订位」',
          '「零冲突 Squash Merge 真解压」',
          '「下个版本架构我们明早在会议室碰一下」',
        ],
      },
      {
        id: 'KLtMgzvhtP8', // Test Lead
        x: -0.55,
        z: -3.75,
        hasCoffeeCup: true,
        lines: [
          '「电视看板全绿，今晚安心睡大觉」',
          '「零穿模用例全部一把过」',
          '「喝杯美式续命，明天继续」',
          '「无头浏览器实测 0 报错！」',
          '「这波回归测试比预期快一半」',
        ],
      },
    ],
  },
  {
    id: 'pantry_corridor',
    label: '茶水间与东侧走廊',
    center: { x: 6.58, z: 1.7 },
    members: [
      {
        id: 'temp-ops-engineer', // Ops Engineer
        x: 6.95,
        z: 0.95,
        hasCoffeeCup: true,
        lines: [
          '「Pages 部署秒绿，收工！」',
          '「今晚终于不用盯 CI 了」',
          '「机房温度正常，摸会鱼」',
          '「CSP 安全响应头也全配齐了」',
          '「饮水机就在旁边，接水超方便」',
        ],
      },
      {
        id: 'Z5RnqIOqgY4', // Female Receptionist / Security
        x: 6.2,
        z: 2.45,
        hasCoffeeCup: false,
        lines: [
          '「前台门禁零告警，提前打卡下班」',
          '「入口访客与安全策略一切正常～」',
          '「下班去吃火锅吗」',
          '「邮箱 PII 已经全部白名单脱敏」',
          '「Auto-Merge 同仓校验也加固啦」',
        ],
      },
    ],
  },
];

/**
 * Leisurely corridor strolling & stretching waypoints for Test Engineer during break mode.
 */
export const BREAK_STROLL_WAYPOINTS: CharacterStation3D[] = [
  { x: -0.65, z: 0.55, facingY: 0.4, pose: 'stretch' },
  { x: 1.15, z: 0.35, facingY: -0.6, pose: 'idle' },
  { x: -0.65, z: 2.65, facingY: 0.8, pose: 'stretch' },
];

export const BREAK_STROLL_BUBBLES: string[] = [
  '「伸个懒腰，腰终于活过来了」',
  '「走廊溜达两步活动活动」',
  '「CI 全绿，摸鱼真香」',
  '「去零食架顺一包坚果回来」',
  '「新添的绿植看着眼睛好舒服」',
];

/**
 * Casual desk wrap-up / slacking off station for Web Accessibility during break mode.
 */
export const BREAK_DESK_CHILL_STATION: CharacterStation3D = {
  x: 1.95,
  z: 4.58,
  facingY: Math.PI,
  pose: 'sip_coffee',
};

export const BREAK_DESK_CHILL_BUBBLES: string[] = [
  '「无障碍全绿，喝口茶摸会鱼」',
  '「总算把那个样式调顺了」',
  '「收尾完毕，准备下班～」',
  '「键盘焦点环和对比度全达 AA ✓」',
  '「按 M 还能开关轻柔提示音哦」',
];

/**
 * Casual creative desk coffee break station for Artist (美工妹子) during break mode.
 */
export const BREAK_ARTIST_CHILL_STATION: CharacterStation3D = {
  x: 4.65,
  z: 3.85,
  facingY: -0.45,
  pose: 'sip_coffee',
};

export const BREAK_ARTIST_CHILL_BUBBLES: string[] = [
  '「新配色板定了，喝口拿铁休息下～」',
  '「数位板手感真丝滑，下班去吃甜品！」',
  '「今天的光影层次很满意 ✨」',
  '「8 人小队全员上线，超有氛围～」',
];

export interface BreakModeResolutionInput {
  override: OfficeModeOverride;
  stage: WorkflowStageId;
  workflowMode: ResolvedWorkflowState['mode'];
  isReplaying: boolean;
  isIssueAlert: boolean;
  /**
   * When false during deploy_release, keeps characters in 'work' (Release celebration beat)
   * until the short wrap-up timer completes, then smoothly transitions into 'break' (Idle).
   * Defaults to true for backwards compatibility.
   */
  releaseWrapupComplete?: boolean;
}

/**
 * Resolves whether the virtual office should currently run in 'work' or 'break' mode.
 * - Manual override ('work' | 'break') takes immediate effect.
 * - In 'auto' mode, enters Break/Social Mode once workflow reaches completed state
 *   ('deploy_release') AND the release wrap-up celebration beat finishes (including after
 *   task-driven runs complete), with no active alert or mid-stage replay.
 */
export function resolveOfficeBreakMode(
  input: BreakModeResolutionInput,
): OfficeActivityMode {
  if (input.override === 'work' || input.override === 'break') {
    return input.override;
  }
  const wrapupDone = input.releaseWrapupComplete ?? true;
  if (
    input.stage === 'deploy_release' &&
    wrapupDone &&
    !input.isReplaying &&
    !input.isIssueAlert
  ) {
    return 'break';
  }
  return 'work';
}

export interface BreakCharacterAssignment {
  station: CharacterStation3D;
  bubble?: string;
  isSpeaking: boolean;
  hasCoffeeCup: boolean;
  clusterId?: SocialBreakCluster['id'];
}

export function normalizeBreakCharacterId(id: string): string {
  return id.startsWith('ambient-') ? id.slice('ambient-'.length) : id;
}

/**
 * Computes a character's break-mode station, facing angle (toward cluster center/partner),
 * alternating speaker/listener pose, coffee mug prop state, and rotating Chinese chat bubble.
 */
export function computeBreakCharacterState(
  rawCharId: string,
  breakTick: number,
): BreakCharacterAssignment | null {
  const charId = normalizeBreakCharacterId(rawCharId);

  // 1. Check 2-3 person social clusters
  for (let cIdx = 0; cIdx < SOCIAL_BREAK_CLUSTERS.length; cIdx++) {
    const cluster = SOCIAL_BREAK_CLUSTERS[cIdx];
    const memberIdx = cluster.members.findIndex((m) => m.id === charId);
    if (memberIdx !== -1) {
      const member = cluster.members[memberIdx];
      const speakerIdx = (breakTick + cIdx) % cluster.members.length;
      const isSpeaker = memberIdx === speakerIdx;
      // Rotate which cluster shows a live bubble so at most 2 bubbles appear simultaneously (clean & non-overlapping)
      const clusterShowsBubble = (breakTick + cIdx) % 3 !== 2;
      const lineIdx = Math.floor((breakTick + cIdx) / cluster.members.length) % member.lines.length;

      const facingY = computeFacingAngle(
        { x: member.x, z: member.z },
        cluster.center,
      );
      const pose: CharacterPoseType = isSpeaker ? 'chat_talk' : 'chat_listen';

      return {
        station: {
          x: member.x,
          z: member.z,
          facingY,
          pose,
        },
        bubble: member.lines[lineIdx],
        isSpeaking: isSpeaker && clusterShowsBubble,
        hasCoffeeCup: member.hasCoffeeCup,
        clusterId: cluster.id,
      };
    }
  }

  // 2. Leisurely corridor stroller / stretcher (Test Engineer)
  if (charId === 'temp-test-engineer') {
    const wpIdx = breakTick % BREAK_STROLL_WAYPOINTS.length;
    const bubbleIdx = breakTick % BREAK_STROLL_BUBBLES.length;
    return {
      station: BREAK_STROLL_WAYPOINTS[wpIdx],
      bubble: BREAK_STROLL_BUBBLES[bubbleIdx],
      isSpeaking: breakTick % 3 === 2,
      hasCoffeeCup: false,
    };
  }

  // 3. Casual desk wrap-up / slacking off (Web Accessibility)
  if (charId === 'Up1trh_F8Hw') {
    const bubbleIdx = breakTick % BREAK_DESK_CHILL_BUBBLES.length;
    return {
      station: BREAK_DESK_CHILL_STATION,
      bubble: BREAK_DESK_CHILL_BUBBLES[bubbleIdx],
      isSpeaking: breakTick % 4 === 1,
      hasCoffeeCup: true,
    };
  }

  // 4. Casual creative studio coffee break (Artist)
  if (charId === '5lVbOYZ1IK4') {
    const bubbleIdx = breakTick % BREAK_ARTIST_CHILL_BUBBLES.length;
    return {
      station: BREAK_ARTIST_CHILL_STATION,
      bubble: BREAK_ARTIST_CHILL_BUBBLES[bubbleIdx],
      isSpeaking: breakTick % 4 === 3,
      hasCoffeeCup: true,
    };
  }

  return null;
}

/**
 * Returns every static/waypoint break anchor for automated anti-clipping & spacing tests.
 */
export function getAllBreakModeAnchors(): Array<{
  id: string;
  station: CharacterStation3D;
  clusterId?: string;
}> {
  const anchors: Array<{
    id: string;
    station: CharacterStation3D;
    clusterId?: string;
  }> = [];

  for (const cluster of SOCIAL_BREAK_CLUSTERS) {
    for (const member of cluster.members) {
      anchors.push({
        id: member.id,
        clusterId: cluster.id,
        station: {
          x: member.x,
          z: member.z,
          facingY: computeFacingAngle({ x: member.x, z: member.z }, cluster.center),
          pose: 'chat_listen',
        },
      });
    }
  }

  anchors.push({
    id: 'temp-test-engineer',
    station: BREAK_STROLL_WAYPOINTS[0],
  });
  anchors.push({
    id: 'Up1trh_F8Hw',
    station: BREAK_DESK_CHILL_STATION,
  });
  anchors.push({
    id: '5lVbOYZ1IK4',
    station: BREAK_ARTIST_CHILL_STATION,
  });

  return anchors;
}
