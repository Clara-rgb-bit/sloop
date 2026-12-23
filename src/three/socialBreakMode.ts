import {
  pickFromShuffleBag,
  type DialogueTopic,
} from './dialogueSelector';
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

export interface SocialConversation {
  topic: DialogueTopic;
  /** Paired lines indexed by member position within the cluster */
  lines: [string, string];
  /** Which member opens the exchange (0 or 1); the other replies on the next tick */
  initiatorIndex?: 0 | 1;
}

export interface SocialBreakCluster {
  id: 'lounge_coffee' | 'whiteboard_pair' | 'meeting_room_discussion' | 'pantry_corridor';
  label: string;
  center: Vec2XZ;
  members: SocialClusterMember[];
  conversations: SocialConversation[];
}

/**
 * Computes facingY (radians around +Y where 0 = +Z, PI/2 = +X) so a character at `from`
 * naturally turns to face `target`.
 */
export function computeFacingAngle(from: Vec2XZ, target: Vec2XZ): number {
  return Math.atan2(target.x - from.x, target.z - from.z);
}

const LOUNGE_COFFEE_CONVERSATIONS: SocialConversation[] = [
  { topic: 'gossip', initiatorIndex: 0, lines: ['「下午茶拼单奶茶，有人上车吗？」', '「来杯少冰三分糖，续命！」'] },
  { topic: 'gossip', initiatorIndex: 0, lines: ['「零食架冻干草莓怎么秒没了？」', '「别看我，刚见测试路过～」'] },
  { topic: 'gossip', initiatorIndex: 1, lines: ['「git blame 一下明天揭晓」', '「昨晚三点谁还在偷偷 commit？」'] },
  { topic: 'gossip', initiatorIndex: 0, lines: ['「空调 24 度是不是有点太冷了」', '「我工位都披上小毯子了」'] },
  { topic: 'gossip', initiatorIndex: 0, lines: ['「周五下午感觉全员心已飞走」', '「摸鱼倒计时，千万别发版」'] },
  { topic: 'ai', initiatorIndex: 1, lines: ['「Tab 键是不是又按冒烟了」', '「AI 写代码两分钟我改半小时」'] },
  { topic: 'ai', initiatorIndex: 0, lines: ['「新大模型又屠榜，你试了吗？」', '「跑分第一，写 CSS 照样翻车」'] },
  { topic: 'ai', initiatorIndex: 1, lines: ['「看一眼账单心跳都快了」', '「今天 Token 烧得比电费还快」'] },
  { topic: 'ai', initiatorIndex: 1, lines: ['「重构的时候可别哭着找我」', '「Vibe Coding 一时爽啊」'] },
  { topic: 'ai', initiatorIndex: 0, lines: ['「大模型刚一本正经编了个 API」', '「经典幻觉，装得跟真的一样」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「下班去吃火锅吗，我来订位」', '「算我一个，微辣牛油锅！」'] },
  { topic: 'life', initiatorIndex: 1, lines: ['「难怪今天靠双份美式续命」', '「昨晚又刷修狗视频到两点」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「周末打算躺平还是出去逛？」', '「先睡到自然醒再说吧」'] },
  { topic: 'life', initiatorIndex: 1, lines: ['「怪不得今天工位这么安静」', '「新换的静音轴敲着真解压」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「这波 PR 合得太丝滑啦」', '「60fps 丝滑得像抹了油」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「大家辛苦啦，先喘口气～」', '「饮水机接杯温水溜达下」'] },
];

const WHITEBOARD_PAIR_CONVERSATIONS: SocialConversation[] = [
  { topic: 'gossip', initiatorIndex: 0, lines: ['「咱们会后离线对齐下颗粒度？」', '「别讲黑话了，直接说需求」'] },
  { topic: 'gossip', initiatorIndex: 1, lines: ['「冤枉，这回真就改一小点」', '「刚听说又有人想加个小按钮」'] },
  { topic: 'gossip', initiatorIndex: 0, lines: ['「零食架的曲奇居然挺顶的」', '「我去晚了只剩空包装袋」'] },
  { topic: 'gossip', initiatorIndex: 1, lines: ['「肯定被会议室那边顺走了」', '「白板笔怎么又只剩没水的」'] },
  { topic: 'ai', initiatorIndex: 0, lines: ['「大模型上下文窗口又聊爆了」', '「前面需求刚说完它就忘了」'] },
  { topic: 'ai', initiatorIndex: 1, lines: ['「复杂推理还是得上云端旗舰」', '「本地 4-bit 量化小模型真快」'] },
  { topic: 'ai', initiatorIndex: 0, lines: ['「Prompt 加句深呼吸真管用？」', '「玄学调参，但实测确实稳」'] },
  { topic: 'ai', initiatorIndex: 1, lines: ['「配了你也是拿来跑基准测试」', '「什么时候工位能配张 4090」'] },
  { topic: 'ai', initiatorIndex: 0, lines: ['「Agent 自己循环聊起来了」', '「赶紧限流，别把 Token 烧光」'] },
  { topic: 'life', initiatorIndex: 1, lines: ['「吃饱了才有力气明天健身」', '「嘴上喊减脂，晚上吃拉面吗」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「外面出太阳了，想去晒晒」', '「午休去楼下走一圈回血」'] },
  { topic: 'life', initiatorIndex: 1, lines: ['「再配盆桌面多肉就完美了」', '「4K 高刷屏看着眼睛真舒服」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「好想请年假去海边发发呆」', '「记得别带笔记本电脑就行」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「这版 3D 办公室真有活人感」', '「LCP 0.8s，帧率稳得一批」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「快捷键 1-9 切视角超顺手」', '「渲染和 React 解耦太香了」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「下个迭代先把体验做透」', '「首屏 JS 稳稳压在预算内」'] },
];

const MEETING_ROOM_CONVERSATIONS: SocialConversation[] = [
  { topic: 'gossip', initiatorIndex: 0, lines: ['「玻璃会议室又差点订不到」', '「半小时的会总能开一小时」'] },
  { topic: 'gossip', initiatorIndex: 1, lines: ['「勇士，祝他们周末平安」', '「听说隔壁组周五下午发版了」'] },
  { topic: 'gossip', initiatorIndex: 0, lines: ['「冰美式续命，你今天第几杯」', '「第二杯，再喝晚上睡不着」'] },
  { topic: 'gossip', initiatorIndex: 1, lines: ['「代码写热了，刚降了两度」', '「谁把会议室空调调成北极了」'] },
  { topic: 'ai', initiatorIndex: 1, lines: ['「所以我每行都得盯 Review」', '「AI 写的代码边界全是坑」'] },
  { topic: 'ai', initiatorIndex: 0, lines: ['「大模型能自动补单测真省事」', '「但断言得看清，别假通过」'] },
  { topic: 'ai', initiatorIndex: 0, lines: ['「多 Agent 协作像咱办公室」', '「只要别在会议室死循环就行」'] },
  { topic: 'ai', initiatorIndex: 1, lines: ['「实操上手才知道几斤几两」', '「刚看评测新模型代码分又涨」'] },
  { topic: 'ai', initiatorIndex: 0, lines: ['「本地跑开源模型显存又 OOM」', '「乖乖用量化版别硬刚啦」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「昨晚联机开黑打到几点？」', '「一点就撤了，保命要紧」'] },
  { topic: 'life', initiatorIndex: 1, lines: ['「别剧透！留着周末一口气看」', '「那部新番你追到最新一集没」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「走起，今晚火锅我来订位」', '「我要毛肚黄喉加双份肥牛」'] },
  { topic: 'life', initiatorIndex: 1, lines: ['「好嘞，卫衣已经翻出来了」', '「最近降温了，出门多穿点」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「零冲突 Squash Merge 真解压」', '「回归测试比预期快了一半」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「大屏 8-Loop 看板全绿啦」', '「无头浏览器实测 0 报错！」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「今晚终于不用盯 CI 了」', '「全绿放行，安心睡大觉」'] },
];

const PANTRY_CORRIDOR_CONVERSATIONS: SocialConversation[] = [
  { topic: 'gossip', initiatorIndex: 1, lines: ['「我去喊大家过来领快乐水」', '「前台刚堆了六杯拼单奶茶」'] },
  { topic: 'gossip', initiatorIndex: 0, lines: ['「茶水间最后一包海苔谁拿了」', '「监控可不能用来查零食哈」'] },
  { topic: 'gossip', initiatorIndex: 1, lines: ['「研发那排人均三把机械键盘」', '「今天快递架又被键帽占满了」'] },
  { topic: 'gossip', initiatorIndex: 0, lines: ['「角落那盆绿植最近长挺好」', '「我每天顺手浇水，护眼～」'] },
  { topic: 'ai', initiatorIndex: 1, lines: ['「网关规则我刚顺手加固了」', '「最近 Prompt 注入套路真多」'] },
  { topic: 'ai', initiatorIndex: 0, lines: ['「机房要是能塞满 GPU 就爽了」', '「先算算电费和散热预算吧」'] },
  { topic: 'ai', initiatorIndex: 1, lines: ['「能提速，但高危还得人复核」', '「大模型能帮忙审安全日志吗」'] },
  { topic: 'ai', initiatorIndex: 0, lines: ['「AI 自动写部署脚本还挺顺」', '「上线前权限最小化别忘查」'] },
  { topic: 'life', initiatorIndex: 1, lines: ['「小孩子才做选择，先去火锅」', '「下班去吃火锅还是烧烤呀」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「昨晚云吸布偶猫停不下来」', '「等下发我，我也想看猫片」'] },
  { topic: 'life', initiatorIndex: 1, lines: ['「记得查天气预报别淋雨啦」', '「周末想去郊外露营吹吹风」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「昨晚十二点前睡，太难得了」', '「今天气色看着确实精神！」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「Pages 部署秒绿，收工！」', '「前台门禁零告警，提前打卡」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「CSP 响应头已经全配齐啦」', '「邮箱 PII 也全部脱敏了」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「机房温度正常，摸会鱼」', '「访客和安全策略一切正常～」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「饮水机就在旁边，接水方便」', '「多喝热水，顺便活动下肩颈」'] },
];

/**
 * Autonomous post-work social clusters ("三三两两聊天摸鱼") placed strictly in open,
 * collision-free lounge, whiteboard, meeting room, and pantry/corridor zones with >= 1.35m spacing.
 */
export const SOCIAL_BREAK_CLUSTERS: SocialBreakCluster[] = [
  {
    id: 'lounge_coffee',
    label: '左侧沙发咖啡区',
    center: { x: -7.95, z: 0.95 },
    conversations: LOUNGE_COFFEE_CONVERSATIONS,
    members: [
      {
        id: 'nOMWV1Hacco', // Clara
        x: -7.8,
        z: -0.45,
        hasCoffeeCup: true,
        lines: LOUNGE_COFFEE_CONVERSATIONS.map((c) => c.lines[0]),
      },
      {
        id: 'temp-dev-engineer', // Dev Engineer
        x: -8.15,
        z: 2.35,
        hasCoffeeCup: false,
        lines: LOUNGE_COFFEE_CONVERSATIONS.map((c) => c.lines[1]),
      },
    ],
  },
  {
    id: 'whiteboard_pair',
    label: '白板与数据墙前',
    center: { x: -6.42, z: -2.5 },
    conversations: WHITEBOARD_PAIR_CONVERSATIONS,
    members: [
      {
        id: 'yEfP99g5IZw', // Product Manager
        x: -7.2,
        z: -2.65,
        hasCoffeeCup: true,
        lines: WHITEBOARD_PAIR_CONVERSATIONS.map((c) => c.lines[0]),
      },
      {
        id: '6q03Q_Kh-H4', // Performance
        x: -5.65,
        z: -2.35,
        hasCoffeeCup: true,
        lines: WHITEBOARD_PAIR_CONVERSATIONS.map((c) => c.lines[1]),
      },
    ],
  },
  {
    id: 'meeting_room_discussion',
    label: '玻璃会议室看板交流',
    center: { x: 1.0, z: -3.6 },
    conversations: MEETING_ROOM_CONVERSATIONS,
    members: [
      {
        id: 'bJ12_be9kYk', // Dev Lead
        x: 1.5,
        z: -1.35,
        hasCoffeeCup: true,
        lines: MEETING_ROOM_CONVERSATIONS.map((c) => c.lines[0]),
      },
      {
        id: 'KLtMgzvhtP8', // Test Lead
        x: -0.55,
        z: -3.75,
        hasCoffeeCup: true,
        lines: MEETING_ROOM_CONVERSATIONS.map((c) => c.lines[1]),
      },
    ],
  },
  {
    id: 'pantry_corridor',
    label: '茶水间与东侧走廊',
    center: { x: 6.58, z: 1.7 },
    conversations: PANTRY_CORRIDOR_CONVERSATIONS,
    members: [
      {
        id: 'temp-ops-engineer', // Ops Engineer
        x: 6.95,
        z: 0.95,
        hasCoffeeCup: true,
        lines: PANTRY_CORRIDOR_CONVERSATIONS.map((c) => c.lines[0]),
      },
      {
        id: 'Z5RnqIOqgY4', // Female Receptionist / Security
        x: 6.2,
        z: 2.45,
        hasCoffeeCup: false,
        lines: PANTRY_CORRIDOR_CONVERSATIONS.map((c) => c.lines[1]),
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
  '「刚抓到个偶现 Bug，深藏功与名」',
  '「冻干草莓真不是我吃光的！」',
  '「AI 写的测试居然漏了空值」',
  '「新模型跑分再高也得过回归」',
  '「今天步数全靠茶水间来回刷」',
  '「听说晚上有火锅局，冲！」',
  '「空调风口正对工位，出来缓下」',
  '「周五下午千万别手滑合大改」',
  '「今晚回家开黑上分去～」',
  '「云吸了十分钟小猫，电量满格」',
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
  '「键盘焦点环和对比度全达 AA」',
  '「按 M 还能开关轻柔提示音哦」',
  '「读屏测试一遍过，心情舒畅」',
  '「刚给桌角多肉浇了点水～」',
  '「AI 生成的按钮又忘写 aria 了」',
  '「模型再聪明也得照顾键盘党」',
  '「拼单奶茶记得帮我带杯热茶」',
  '「下午阳光照进来真舒服呀」',
  '「周末想去书店窝一下午」',
  '「换了护眼色温，眼睛轻松多了」',
  '「听说零食架补了低糖小饼干」',
  '「今晚早睡，绝不刷手机到两点」',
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
  '「新配色板定了，喝口拿铁歇下」',
  '「数位板手感真丝滑，去吃甜品」',
  '「今天的光影层次很满意 ✨」',
  '「8 人小队全员上线超有氛围」',
  '「AI 生图又画了六根手指哈哈」',
  '「光影和审美还得靠手工精修」',
  '「别再说五彩斑斓的黑了求求」',
  '「刚刷到绝美配色灵感，收藏！」',
  '「下午茶想点抹茶千层配生椰」',
  '「周末去美术馆看新展顺便拍照」',
  '「4K 广色域屏看贴图太享受了」',
  '「桌面小盆栽今天又冒新芽啦」',
  '「刚给角色调完材质，眼睛歇会」',
  '「好想去海边画一整天水彩～」',
  '「谁顺走了我桌上的樱花便利贴」',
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
 * alternating speaker/listener pose, coffee mug prop state, and anti-repeating Chinese chat bubble.
 */
export function computeBreakCharacterState(
  rawCharId: string,
  breakTick: number,
): BreakCharacterAssignment | null {
  const charId = normalizeBreakCharacterId(rawCharId);
  const safeTick = Math.max(0, Math.floor(breakTick));

  // 1. Check 2-3 person social clusters with synchronized Q&A conversations
  for (let cIdx = 0; cIdx < SOCIAL_BREAK_CLUSTERS.length; cIdx++) {
    const cluster = SOCIAL_BREAK_CLUSTERS[cIdx];
    const memberIdx = cluster.members.findIndex((m) => m.id === charId);
    if (memberIdx !== -1) {
      const member = cluster.members[memberIdx];
      // 3-tick cadence per cluster: beat 0 (opener) -> beat 1 (reply) -> beat 2 (pause)
      // Keeps at most 2-3 bubbles visible simultaneously while delivering complete paired banter.
      const cyclePos = (safeTick + cIdx) % 3;
      const clusterShowsBubble = cyclePos !== 2;
      const roundIdx = Math.floor((safeTick + cIdx) / 3);

      const conv = pickFromShuffleBag(
        cluster.conversations,
        roundIdx,
        `break-cluster:${cluster.id}`,
      );
      const openerIdx = conv.initiatorIndex ?? 0;
      const responderIdx = openerIdx === 0 ? 1 : 0;
      const activeSpeakerIdx = cyclePos === 0 ? openerIdx : responderIdx;
      const isSpeaker = memberIdx === activeSpeakerIdx;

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
        bubble: conv.lines[memberIdx] ?? member.lines[0],
        isSpeaking: isSpeaker && clusterShowsBubble,
        hasCoffeeCup: member.hasCoffeeCup,
        clusterId: cluster.id,
      };
    }
  }

  // 2. Leisurely corridor stroller / stretcher (Test Engineer)
  if (charId === 'temp-test-engineer') {
    const wpIdx = safeTick % BREAK_STROLL_WAYPOINTS.length;
    const speakTurn = Math.floor(safeTick / 3);
    return {
      station: BREAK_STROLL_WAYPOINTS[wpIdx],
      bubble: pickFromShuffleBag(
        BREAK_STROLL_BUBBLES,
        speakTurn,
        'break-solo:temp-test-engineer',
      ),
      isSpeaking: safeTick % 3 === 2,
      hasCoffeeCup: false,
    };
  }

  // 3. Casual desk wrap-up / slacking off (Web Accessibility)
  if (charId === 'Up1trh_F8Hw') {
    const speakTurn = Math.floor(safeTick / 4);
    return {
      station: BREAK_DESK_CHILL_STATION,
      bubble: pickFromShuffleBag(
        BREAK_DESK_CHILL_BUBBLES,
        speakTurn,
        'break-solo:Up1trh_F8Hw',
      ),
      isSpeaking: safeTick % 4 === 1,
      hasCoffeeCup: true,
    };
  }

  // 4. Casual creative studio coffee break (Artist)
  if (charId === '5lVbOYZ1IK4') {
    const speakTurn = Math.floor(safeTick / 4);
    return {
      station: BREAK_ARTIST_CHILL_STATION,
      bubble: pickFromShuffleBag(
        BREAK_ARTIST_CHILL_BUBBLES,
        speakTurn,
        'break-solo:5lVbOYZ1IK4',
      ),
      isSpeaking: safeTick % 4 === 3,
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
