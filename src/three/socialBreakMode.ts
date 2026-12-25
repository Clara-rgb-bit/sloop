import {
  pickFromShuffleBag,
  type DialogueTopic,
} from './dialogueSelector';
import {
  NIGHT_MODE_CONVERSATIONS,
  NIGHT_MODE_SOLO_QUIPS,
} from './officeEasterEggs';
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

export const PERF_LOOP_ID = '6q03Q_Kh-H4';
export const A11Y_LOOP_ID = 'Up1trh_F8Hw';
export const OPS_CHAR_ID = 'temp-ops-engineer';
export const SEC_LOOP_ID = 'Z5RnqIOqgY4';
export const ROMANCE_CP_IDS = [PERF_LOOP_ID, A11Y_LOOP_ID] as const;
export const CRUSH_PAIR_IDS = [OPS_CHAR_ID, SEC_LOOP_ID] as const;

/**
 * Dedicated secret-romance banter for `perf` (index 0) × `a11y` (index 1)
 * when alone together in a 2-person idle/break cluster (zero handheld props, <= 22 chars).
 */
export const CP_SECRET_ROMANCE_CONVERSATIONS: SocialConversation[] = [
  { topic: 'life', initiatorIndex: 0, lines: ['「刚才评审吵太凶，没生气吧？」', '「才没有，焦点环你其实暗留了」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「茶水间给你留了份低糖小甜点」', '「嘘，手写便利贴我悄悄收好啦」'] },
  { topic: 'life', initiatorIndex: 1, lines: ['「今晚七点老地方，别再抠帧率」', '「遵命，顺路去逛你爱的书店～」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「跨年那天…老地方看烟花？」', '「暗号收到，别被大家发现啦～」'] },
  { topic: 'life', initiatorIndex: 1, lines: ['「你工位那颗橘子糖挺甜的呀」', '「就知道你喜欢，留了一小把」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「新年糖盒我挑了你爱的口味」', '「谢谢，一会儿悄悄塞我抽屉」'] },
  { topic: 'gossip', initiatorIndex: 1, lines: ['「有人往茶水间看，快切频道！」', '「淡定，装作聊 Draw Call 预算」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「周末音乐会门票我已经订好啦」', '「太棒了，记得保密别说漏嘴！」'] },
];

/**
 * Instant deadpan cover-up banter when `perf` × `a11y` are in a 3-person cluster
 * with another colleague nearby — immediately pivoting to performance vs a11y specs.
 */
export const CP_COVERUP_CONVERSATIONS: SocialConversation[] = [
  { topic: 'work', initiatorIndex: 0, lines: ['「Draw Call 必须压进 80！」', '「行，但焦点环和 ARIA 绝不能砍」'] },
  { topic: 'work', initiatorIndex: 1, lines: ['「WCAG 对比度 AA 级寸步不让」', '「帧预算 16ms 内我一定给你保底」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「首屏 JS 体积再砍 5KB 试试？」', '「键盘导航和读屏标签得全保留」'] },
  { topic: 'work', initiatorIndex: 1, lines: ['「aria-live 播报节奏必须对齐！」', '「纯技术争论，零堆分配没问题」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「60fps 稳帧比啥都重要，懂？」', '「懂，但无障碍焦点陷阱也得修」'] },
  { topic: 'work', initiatorIndex: 1, lines: ['「动效减弱模式必须零闪烁过检」', '「收到，渲染管线马上同步规范！」'] },
];

/**
 * Subtle one-sided crush conversations for `ops` (index 0) → `sec` (index 1)
 * when co-located in the same break cluster: polite/awkward tech excuses from `ops`,
 * warm & completely oblivious replies from `sec` (all <= 22 chars).
 */
export const OPS_SEC_CRUSH_CONVERSATIONS: SocialConversation[] = [
  { topic: 'work', initiatorIndex: 0, lines: ['「前台门禁刷卡今天还顺手吗？」', '「超顺手呀，运维同事真靠谱！」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「我顺路测下门口 Wi-Fi 信号…」', '「难怪网速这么稳，辛苦你啦～」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「前台路由器灯闪，我帮你看眼」', '「谢谢！顺手拿颗橘子糖吃呀」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「刚查完入口网关日志，零异常」', '「太棒啦，有你在前台超安心」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「你工位网线松没？我带了备件」', '「好贴心！暂时都很稳呢～」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「嗯…路过茶水间顺便巡检下」', '「哈哈你今天巡检好勤快呀！」'] },
];

/**
 * Calm internal-thought solo quips for `ops` during break strolls:
 * combines chill, low-key ops persona (quiet nights & green dashboards) with subtle crush cues.
 * Strictly paired with calm standing/idle poses (never talking hand gestures).
 */
export const OPS_CRUSH_SOLO_THOUGHTS: string[] = [
  '（监控一片绿，今晚可以安心睡了）',
  '（日志风平浪静，顺便接杯温水…）',
  '（顺路巡检下前台门禁日志…）',
  '（门口 Wi-Fi 信号再测一遍，纯运维）',
  '（她刚才对我笑了？稳住别慌！）',
  '（自然点，就说路过接杯温水…）',
  '（前台路由器温度正常，嗯，很好）',
  '（刚才她说谢谢了…假装很淡定）',
  '（顺便看眼入口网关延迟，不突兀）',
  '（别老往前台瞟，正常走路！）',
  '（集群零告警，摸会鱼真踏实）',
];

const LOUNGE_COFFEE_CONVERSATIONS: SocialConversation[] = [
  { topic: 'gossip', initiatorIndex: 0, lines: ['「下午茶拼单奶茶，有人上车吗？」', '「来杯少冰三分糖，续命！」'] },
  { topic: 'gossip', initiatorIndex: 0, lines: ['「零食架冻干草莓怎么秒没了？」', '「别看我，刚见测试路过～」'] },
  { topic: 'gossip', initiatorIndex: 1, lines: ['「git blame 一下明天揭晓」', '「昨晚三点谁还在偷偷 commit？」'] },
  { topic: 'gossip', initiatorIndex: 0, lines: ['「他俩评审吵帧预算和焦点环」', '「茶水间倒老凑一桌偷偷笑呀」'] },
  { topic: 'gossip', initiatorIndex: 0, lines: ['「周五下午感觉全员心已飞走」', '「摸鱼倒计时，千万别发版」'] },
  { topic: 'ai', initiatorIndex: 1, lines: ['「Tab 键是不是又按冒烟了」', '「AI 写代码两分钟我改半小时」'] },
  { topic: 'ai', initiatorIndex: 0, lines: ['「新大模型又屠榜，你试了吗？」', '「跑分第一，写 CSS 照样翻车」'] },
  { topic: 'ai', initiatorIndex: 1, lines: ['「看一眼账单心跳都快了」', '「今天 Token 烧得比电费还快」'] },
  { topic: 'ai', initiatorIndex: 1, lines: ['「重构的时候可别哭着找我」', '「Vibe Coding 一时爽啊」'] },
  { topic: 'ai', initiatorIndex: 0, lines: ['「大模型刚一本正经编了个 API」', '「经典幻觉，装得跟真的一样」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「新年 Flag 立好了吗今年？」', '「先实现零线上故障再暴富！」'] },
  { topic: 'life', initiatorIndex: 1, lines: ['「桌上这盆小金桔好喜庆呀」', '「讨个大吉大利，顺手沾喜气」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「跨年打算去哪玩还是躺平？」', '「先等年终奖到账再定机票！」'] },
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
  { topic: 'gossip', initiatorIndex: 0, lines: ['「性能官和无障碍官又在茶水间辩」', '「表面吵指标，其实悄悄留甜点」'] },
  { topic: 'gossip', initiatorIndex: 0, lines: ['「运维怎么一天巡检八次前台网」', '「嘘，前台信号全楼最稳不是巧合」'] },
  { topic: 'gossip', initiatorIndex: 1, lines: ['「研发那排人均三把机械键盘」', '「今天快递架又被键帽占满了」'] },
  { topic: 'gossip', initiatorIndex: 0, lines: ['「前台那盒新年糖果超好吃！」', '「快去抓两颗，橘子味最抢手」'] },
  { topic: 'ai', initiatorIndex: 1, lines: ['「网关规则我刚顺手加固了」', '「最近 Prompt 注入套路真多」'] },
  { topic: 'ai', initiatorIndex: 0, lines: ['「机房要是能塞满 GPU 就爽了」', '「先算算电费和散热预算吧」'] },
  { topic: 'ai', initiatorIndex: 1, lines: ['「能提速，但高危还得人复核」', '「大模型能帮忙审安全日志吗」'] },
  { topic: 'ai', initiatorIndex: 0, lines: ['「AI 自动写部署脚本还挺顺」', '「上线前权限最小化别忘查」'] },
  { topic: 'life', initiatorIndex: 1, lines: ['「小孩子才做选择，先去火锅」', '「跨年聚餐吃火锅还是烧烤呀」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「挂上小红灯笼瞬间有年味了」', '「配咱黑金风还挺高级的嘛！」'] },
  { topic: 'life', initiatorIndex: 1, lines: ['「听说今年年终奖提前发呢」', '「真的吗？先许愿新年全绿！」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「昨晚十二点前睡，太难得了」', '「今天气色看着确实精神！」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「Pages 部署秒绿，收工！」', '「前台门禁零告警，提前打卡」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「CSP 响应头已经全配齐啦」', '「邮箱 PII 也全部脱敏了」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「机房温度正常，摸会鱼」', '「访客和安全策略一切正常～」'] },
  { topic: 'work', initiatorIndex: 0, lines: ['「饮水机就在旁边，接水方便」', '「多喝热水，顺便活动下肩颈」'] },
  { topic: 'life', initiatorIndex: 0, lines: ['「就剩最后一块小蛋糕，你吃吧」', '「不行你刚加班完，一人一半！」'] },
  { topic: 'gossip', initiatorIndex: 1, lines: ['「冷柜最后一杯冰美式谁先抢到」', '「别抢啦，猜拳赢的请客加冰！」'] },
];

export interface SocialZoneSlot {
  x: number;
  z: number;
  hasCoffeeCup: boolean;
  /** True when this slot seats the character on a sofa or lounge chair */
  isSeated?: boolean;
}

export interface SocialBreakZone {
  id: SocialBreakCluster['id'];
  label: string;
  /** Optional fixed social focal point (e.g. lounge coffee table center) so seated characters face naturally forward */
  focalCenter?: Vec2XZ;
  /** Up to 3 collision-free standing or seated chat slots (>= 1.25m pairwise clearance) */
  slots: [SocialZoneSlot, SocialZoneSlot, SocialZoneSlot];
  conversations: SocialConversation[];
}

export const ALL_BREAK_CHARACTER_IDS = [
  'nOMWV1Hacco', // Clara
  'yEfP99g5IZw', // Product Manager
  'bJ12_be9kYk', // Dev Lead
  'KLtMgzvhtP8', // Test Lead
  '5lVbOYZ1IK4', // Artist (美工妹子)
  'Up1trh_F8Hw', // Web Accessibility
  '6q03Q_Kh-H4', // Performance
  'Z5RnqIOqgY4', // Receptionist / Security
  'temp-dev-engineer',
  'temp-test-engineer',
  'temp-ops-engineer',
] as const;

export type SocialEnergyType = 'E' | 'I' | 'A';

export interface SocialPersonalityPreference {
  type: SocialEnergyType;
  /** Relative weight for joining/initiating active social clusters */
  clusterWeight: number;
  /** Relative weight for enjoying solo quiet strolls / desk chill */
  soloWeight: number;
  /** Preferred break zones when joining a social cluster */
  preferredZones: readonly SocialBreakCluster['id'][];
}

/**
 * E-type / I-type social clustering weights across all 11 office characters:
 * - E-types (`pm`, `sec`, `artist`, `qa-eng`): higher weight for `lounge_coffee` / `pantry_corridor` / `whiteboard_pair` clusters.
 * - I-types (`ops`, `dev-eng`, `perf`, `dev-lead`): higher weight for quiet solo strolls / desk chill, joining clusters selectively.
 * - Ambiverts (`clara`, `qa-lead`, `a11y`): balanced across social clusters and solo strolls.
 */
export const SOCIAL_PERSONALITY_PREFERENCES: Record<string, SocialPersonalityPreference> = {
  // E-types (extroverted socializers)
  yEfP99g5IZw: {
    type: 'E',
    clusterWeight: 1.55,
    soloWeight: 0.45,
    preferredZones: ['whiteboard_pair', 'lounge_coffee', 'pantry_corridor'],
  },
  Z5RnqIOqgY4: {
    type: 'E',
    clusterWeight: 1.55,
    soloWeight: 0.45,
    preferredZones: ['pantry_corridor', 'lounge_coffee', 'whiteboard_pair'],
  },
  '5lVbOYZ1IK4': {
    type: 'E',
    clusterWeight: 1.5,
    soloWeight: 0.5,
    preferredZones: ['lounge_coffee', 'pantry_corridor', 'whiteboard_pair'],
  },
  'temp-test-engineer': {
    type: 'E',
    clusterWeight: 1.5,
    soloWeight: 0.5,
    preferredZones: ['pantry_corridor', 'lounge_coffee', 'whiteboard_pair'],
  },
  // I-types (introverted solo chillers)
  'temp-ops-engineer': {
    type: 'I',
    clusterWeight: 0.65,
    soloWeight: 1.75,
    preferredZones: ['pantry_corridor', 'meeting_room_discussion'],
  },
  'temp-dev-engineer': {
    type: 'I',
    clusterWeight: 0.65,
    soloWeight: 1.75,
    preferredZones: ['meeting_room_discussion', 'whiteboard_pair'],
  },
  '6q03Q_Kh-H4': {
    type: 'I',
    clusterWeight: 0.7,
    soloWeight: 1.65,
    preferredZones: ['pantry_corridor', 'meeting_room_discussion'],
  },
  bJ12_be9kYk: {
    type: 'I',
    clusterWeight: 0.7,
    soloWeight: 1.65,
    preferredZones: ['meeting_room_discussion', 'whiteboard_pair'],
  },
  // Balanced / Ambiverts
  nOMWV1Hacco: {
    type: 'A',
    clusterWeight: 1.0,
    soloWeight: 1.0,
    preferredZones: ['lounge_coffee', 'pantry_corridor', 'meeting_room_discussion'],
  },
  KLtMgzvhtP8: {
    type: 'A',
    clusterWeight: 1.0,
    soloWeight: 1.0,
    preferredZones: ['meeting_room_discussion', 'whiteboard_pair'],
  },
  Up1trh_F8Hw: {
    type: 'A',
    clusterWeight: 1.0,
    soloWeight: 1.0,
    preferredZones: ['lounge_coffee', 'pantry_corridor'],
  },
};

export const E_TYPE_CHARACTER_IDS = [
  'yEfP99g5IZw', // pm
  'Z5RnqIOqgY4', // sec
  '5lVbOYZ1IK4', // artist
  'temp-test-engineer', // qa-eng
] as const;

export const I_TYPE_CHARACTER_IDS = [
  'temp-ops-engineer', // ops
  'temp-dev-engineer', // dev-eng
  '6q03Q_Kh-H4', // perf
  'bJ12_be9kYk', // dev-lead
] as const;

export const SOCIAL_BREAK_ZONES: SocialBreakZone[] = [
  {
    id: 'lounge_coffee',
    label: '左侧沙发咖啡区',
    focalCenter: { x: -7.85, z: 1.0 },
    conversations: LOUNGE_COFFEE_CONVERSATIONS,
    slots: [
      // North & south velvet sofa seats (1.28m spacing, seated squarely on the sofa cushion facing coffee table)
      { x: -9.58, z: 0.36, hasCoffeeCup: false, isSeated: true },
      { x: -9.58, z: 1.64, hasCoffeeCup: false, isSeated: true },
      // East lounge accent chair facing -X across the coffee table toward the sofa
      { x: -6.75, z: 1.0, hasCoffeeCup: false, isSeated: true },
    ],
  },
  {
    id: 'whiteboard_pair',
    label: '白板与数据墙前',
    conversations: WHITEBOARD_PAIR_CONVERSATIONS,
    slots: [
      { x: -7.2, z: -2.65, hasCoffeeCup: false },
      { x: -5.65, z: -2.35, hasCoffeeCup: false },
      { x: -6.35, z: -3.95, hasCoffeeCup: false },
    ],
  },
  {
    id: 'meeting_room_discussion',
    label: '玻璃会议室看板交流',
    conversations: MEETING_ROOM_CONVERSATIONS,
    slots: [
      { x: 1.5, z: -1.35, hasCoffeeCup: false },
      { x: -0.55, z: -3.75, hasCoffeeCup: false },
      { x: -0.55, z: -1.85, hasCoffeeCup: false },
    ],
  },
  {
    id: 'pantry_corridor',
    label: '茶水间与东侧走廊',
    conversations: PANTRY_CORRIDOR_CONVERSATIONS,
    slots: [
      { x: 6.95, z: 0.95, hasCoffeeCup: false },
      { x: 6.2, z: 2.45, hasCoffeeCup: false },
      { x: 8.25, z: 1.85, hasCoffeeCup: false },
    ],
  },
];

/**
 * Autonomous post-work social clusters ("三三两两聊天摸鱼") placed strictly in open,
 * collision-free lounge, whiteboard, meeting room, and pantry/corridor zones with >= 1.35m spacing.
 * Kept exported as canonical zone metadata & default baseline while live formations randomize dynamically.
 */
export const SOCIAL_BREAK_CLUSTERS: SocialBreakCluster[] = [
  {
    id: 'lounge_coffee',
    label: '左侧沙发咖啡区',
    center: { x: -7.85, z: 1.0 },
    conversations: LOUNGE_COFFEE_CONVERSATIONS,
    members: [
      {
        id: 'nOMWV1Hacco', // Clara
        x: -9.58,
        z: 0.36,
        hasCoffeeCup: false,
        lines: LOUNGE_COFFEE_CONVERSATIONS.map((c) => c.lines[0]),
      },
      {
        id: 'temp-dev-engineer', // Dev Engineer
        x: -9.58,
        z: 1.64,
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
        hasCoffeeCup: false,
        lines: WHITEBOARD_PAIR_CONVERSATIONS.map((c) => c.lines[0]),
      },
      {
        id: '6q03Q_Kh-H4', // Performance
        x: -5.65,
        z: -2.35,
        hasCoffeeCup: false,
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
        hasCoffeeCup: false,
        lines: MEETING_ROOM_CONVERSATIONS.map((c) => c.lines[0]),
      },
      {
        id: 'KLtMgzvhtP8', // Test Lead
        x: -0.55,
        z: -3.75,
        hasCoffeeCup: false,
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
        hasCoffeeCup: false,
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
 * Primary leisurely corridor strolling & stretching waypoints during break mode.
 */
export const BREAK_STROLL_WAYPOINTS: CharacterStation3D[] = [
  { x: -0.65, z: 0.55, facingY: 0.4, pose: 'stretch' },
  { x: 1.15, z: 0.35, facingY: -0.6, pose: 'idle' },
  { x: -0.65, z: 2.65, facingY: 0.8, pose: 'stretch' },
];

/**
 * Secondary open strolling loop strictly disjoint (>= 1.7m clearance) from all cluster slots
 * and primary stroll waypoints, used when a randomized formation has 2 solo strollers.
 */
export const BREAK_SECONDARY_STROLL_WAYPOINTS: CharacterStation3D[] = [
  { x: -3.6, z: 0.35, facingY: 0.5, pose: 'stretch' },
  { x: 4.15, z: 0.55, facingY: -0.9, pose: 'idle' },
  { x: 4.65, z: 3.85, facingY: -0.45, pose: 'sip_coffee' },
];

export const BREAK_STROLL_BUBBLES: string[] = [
  '「伸个懒腰，腰终于活过来了」',
  '「走廊溜达两步活动活动」',
  '「CI 全绿，摸鱼真香」',
  '「去零食架顺一颗新年橘子糖」',
  '「走廊小红灯笼挂得真有年味」',
  '「刚抓到个偶现 Bug，深藏功与名」',
  '「冻干草莓真不是我吃光的！」',
  '「AI 写的测试居然漏了空值」',
  '「新模型跑分再高也得过回归」',
  '「今天步数全靠茶水间来回刷」',
  '「新年 Flag：早睡早起零告警」',
  '「听说茶水间有人悄悄留甜点」',
  '「运维今天又去巡检前台 Wi-Fi 啦」',
  '「周五下午千万别手滑合大改」',
  '「跨年倒计时，期待年终奖！」',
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
  isSeated: true,
};

export const BREAK_DESK_CHILL_BUBBLES: string[] = [
  '「Tab 顺序顺滑得像丝绸」',
  '「对比度达标，眼睛舒服多了」',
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
  '「这束暖光的衰减刚刚好」',
  '「微调 2° 构图顺眼多了」',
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

/**
 * Distinct per-character persona solo thoughts & idle catchphrases for all 11 office characters.
 * Every line is strictly <= 22 chars and paired with calm non-talking solo poses.
 */
export const CHARACTER_PERSONA_SOLO_POOLS: Record<string, string[]> = {
  // Clara: composed, efficient, gentle wit
  nOMWV1Hacco: [
    '「日程排得明明白白，顺便喝口温水」',
    '「各部门今天都很乖，先记一笔」',
    '「排期零延期，奖励自己歇两分钟」',
    '「巡检一圈回来，全员节奏都很稳」',
    '「待办清单划完最后一条，真解压」',
    '「茶水间温度刚好，大家别忘补水」',
    '「统筹顺滑的一天，深藏功与名～」',
    '「今天零加急单，心情像晴空一样」',
  ],
  // 产品经理 (pm): enthusiastic, user value / priority / alignment
  yEfP99g5IZw: [
    '「用户价值拉满，这波体感绝了！」',
    '「优先级排得清清楚楚，绝不插队」',
    '「刚才灵感不错，会后再对齐一下」',
    '「少加一个多余按钮，体验好十倍」',
    '「用户反馈太暖心，白板先记一笔」',
    '「这个交互闭环顺滑得让人想鼓掌」',
    '「下个迭代咱先聚焦最高价值场景」',
    '「不讲黑话的一天，沟通效率翻倍」',
  ],
  // 研发主管 (dev-lead): dry deadpan humor, architecture & tech-debt minded
  bJ12_be9kYk: [
    '「能跑的代码先别动，重构排下周」',
    '「这层抽象挺干净，技术债少了一半」',
    '「零冲突合并，比喝冰美式还提神」',
    '「架构边界守住了，心情波澜不惊」',
    '「别在周五下午重构核心状态机…」',
    '「少写两百行样板代码，真省心」',
    '「这版依赖图清爽得像刚整理过」',
    '「先溜达两步，思路自己会冒出来」',
  ],
  // 测试主管 (qa-lead): sharp, skeptical edge-case hunter
  KLtMgzvhtP8: [
    '「先别急着合并，边界条件我再测一轮」',
    '「越说没改几行，我越想测空值分支」',
    '「全绿过检挺好，但偶现坑我盯着呢」',
    '「刚把一个隐藏竞态拦在门外 ✓」',
    '「回归套件跑得飞快，挑不出毛病」',
    '「弱网和快速连点都稳住了，不错」',
    '「0 报错放行，今晚终于不用加班」',
    '「放大镜先收起来，喝口茶歇会儿」',
  ],
  // 美工 (artist): aesthetic perfectionist
  '5lVbOYZ1IK4': BREAK_ARTIST_CHILL_BUBBLES,
  // 无障碍体验官 (a11y): warm, detail-oriented
  Up1trh_F8Hw: BREAK_DESK_CHILL_BUBBLES,
  // 疯狂性能专家 (perf): frame-rate & bundle-budget perfectionist
  '6q03Q_Kh-H4': [
    '「Draw Call 又压下来了，真解压」',
    '「谁多分配了一个临时对象？」',
    '「首屏 JS 体积稳稳压在预算内！」',
    '「60fps 帧时间平滑得像条直线」',
    '「切后台自动停 RAF，省电又环保」',
    '「热路径零 GC 抖动，强迫症狂喜」',
    '「LCP 0.8s 稳如老狗，喝口水歇下」',
    '「合批静态网格省下的每一帧都香」',
  ],
  // 前台 (sec): warm, observant, deliveries & office gossip
  Z5RnqIOqgY4: [
    '「刚才外卖到了，谁点的少冰乌龙？」',
    '「前台新年糖盒橘子味又快见底啦」',
    '「今天快递架一半都是机械键帽呢」',
    '「门禁安全全绿，顺便帮大家看奶茶」',
    '「感觉茶水间今天人气特别旺呀～」',
    '「有访客提前预约啦，日程已同步」',
    '「大家记得来前台领拼单下午茶哦」',
    '「今天全员精气神满满，超有活力」',
  ],
  // 研发工程师 (dev-eng): practical coder, coffee/keyboard/PR life
  'temp-dev-engineer': [
    '「静音轴配冰美式，PR 写得飞起」',
    '「单测一遍全绿，今天手感绝了！」',
    '「类型报错全清零，喝口水溜达下」',
    '「这把客制化键帽敲着真上头～」',
    '「CI 跑完就去接杯水活动下肩颈」',
    '「代码审查一次通过，快乐就是这么简单」',
    '「喝完这杯美式，下午继续丝滑提交」',
    '「把最后一条 TODO 清掉真爽啊」',
  ],
  // 测试工程师 (qa-eng): playful bug-catcher
  'temp-test-engineer': [
    '「刚把回归 Bug 拦在上线前，耶！」',
    '「偶现问题复现成功，成就感拉满」',
    '「自动化用例全绿，去零食架逛逛」',
    '「又抓到一个隐藏边界，深藏功与名」',
    '「冒烟测试 0 报错，伸个大懒腰～」',
    '「谁写的代码这么稳，差点没抓到坑」',
    '「今日份 Bug 猎手任务圆满完成！」',
    '「去走廊刷两百步，回来继续巡检」',
  ],
  // 运维工程师 (ops): chill, low-key, quiet nights & green dashboards (+ subtle crush cues)
  'temp-ops-engineer': OPS_CRUSH_SOLO_THOUGHTS,
};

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

export interface ActiveBreakClusterMember {
  id: string;
  x: number;
  z: number;
  hasCoffeeCup: boolean;
  isSeated?: boolean;
}

export interface ActiveBreakCluster {
  id: SocialBreakCluster['id'];
  label: string;
  center: Vec2XZ;
  members: ActiveBreakClusterMember[];
  conversations: SocialConversation[];
}

export interface ActiveBreakStroller {
  id: string;
  loopIndex: 0 | 1;
  waypointOffset: number;
}

export interface BreakFormation {
  epochIndex: number;
  epochDuration: number;
  clusters: ActiveBreakCluster[];
  strollers: ActiveBreakStroller[];
}

export function normalizeBreakCharacterId(id: string): string {
  return id.startsWith('ambient-') ? id.slice('ambient-'.length) : id;
}

/**
 * Generates a fresh random 31-bit session seed so each Break Mode session starts
 * with genuinely randomized groupings and zone assignments.
 */
export function createRandomBreakSeed(rng: () => number = Math.random): number {
  return Math.max(1, Math.floor(rng() * 0x7fffffff));
}

/** Calm human-paced randomized interval (7.0s–11.0s) between break ticks. */
export const BREAK_TICK_MIN_MS = 7_000;
export const BREAK_TICK_MAX_MS = 11_000;

/** Calm formation epoch duration range (10–14 ticks ≈ 70–154s) so characters stay settled longer. */
export const FORMATION_EPOCH_MIN_TICKS = 10;
export const FORMATION_EPOCH_MAX_TICKS = 14;

/**
 * Returns a calm, human-paced randomized interval (7.0s–11.0s) between break ticks so
 * dialogue cadence and cluster regrouping feel relaxed and unhurried.
 */
export function getNextBreakTickDelayMs(rng: () => number = Math.random): number {
  const clamped = Math.max(0, Math.min(1, rng()));
  return Math.round(
    BREAK_TICK_MIN_MS + clamped * (BREAK_TICK_MAX_MS - BREAK_TICK_MIN_MS),
  );
}

function hashSeed(a: number, b: number, c = 0): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b >>> 0), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (c >>> 0), 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function createSeededRng(seed: number): () => number {
  let state = (seed >>> 0) || 0x6d2b79f5;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/**
 * Returns the varied duration (10–14 ticks) for a given formation epoch so characters
 * stay calmly settled for ~1.5–2.5 minutes before a small subset organically regroups.
 */
export function getFormationDurationTicks(
  epochIndex: number,
  sessionSeed = 0,
): number {
  const safeEpoch = Math.max(0, Math.floor(epochIndex));
  const h = hashSeed(sessionSeed, safeEpoch, 0x517cc1b7);
  const span = FORMATION_EPOCH_MAX_TICKS - FORMATION_EPOCH_MIN_TICKS + 1;
  return FORMATION_EPOCH_MIN_TICKS + (h % span);
}

/**
 * Maps a `breakTick` + `sessionSeed` to its formation `epochIndex`, offset `tickInEpoch`,
 * and that epoch's duration in ticks.
 */
export function resolveFormationEpoch(
  breakTick: number,
  sessionSeed = 0,
): { epochIndex: number; tickInEpoch: number; epochDuration: number } {
  const safeTick = Math.max(0, Math.floor(breakTick));
  let cursor = 0;
  let epochIndex = 0;
  while (true) {
    const duration = getFormationDurationTicks(epochIndex, sessionSeed);
    if (safeTick < cursor + duration) {
      return {
        epochIndex,
        tickInEpoch: safeTick - cursor,
        epochDuration: duration,
      };
    }
    cursor += duration;
    epochIndex++;
  }
}

function clusterMemberSignature(members: readonly ActiveBreakClusterMember[]): string {
  return members
    .map((m) => m.id)
    .sort()
    .join('+');
}

function hasBackToBackFormationOverlap(
  prev: BreakFormation,
  next: BreakFormation,
): boolean {
  const prevClusterSigs = new Set(
    prev.clusters.map((c) => clusterMemberSignature(c.members)),
  );
  for (const cluster of next.clusters) {
    if (prevClusterSigs.has(clusterMemberSignature(cluster.members))) {
      return true;
    }
  }
  const prevStrollers = new Set(prev.strollers.map((s) => s.id));
  for (const stroller of next.strollers) {
    if (prevStrollers.has(stroller.id)) {
      return true;
    }
  }
  return false;
}

function buildCandidateFormation(
  epochIndex: number,
  epochDuration: number,
  sessionSeed: number,
  attempt: number,
): BreakFormation {
  const rng = createSeededRng(
    hashSeed(sessionSeed + 17, epochIndex * 31 + attempt * 97, 0x27d4eb2d),
  );

  const shuffledChars = shuffleWithRng(ALL_BREAK_CHARACTER_IDS, rng);
  const shuffledZones = shuffleWithRng(SOCIAL_BREAK_ZONES, rng);

  // Bias toward cozy settled clusters: [3, 3, 2, 2] + 1 stroller (~70%) or [3, 2, 2, 2] + 2 strollers (~30%)
  const baseSizes: number[] = rng() < 0.7 ? [3, 3, 2, 2] : [3, 2, 2, 2];
  const clusterSizes = shuffleWithRng(baseSizes, rng);
  const totalClusterSlots = clusterSizes.reduce((sum, n) => sum + n, 0);

  // E/I social preference weighting (dedicated eiRng so base rng stays 100% untouched):
  // Runs before PR #144 CP/crush nudges so hidden pairs can still co-locate cleanly and are never disrupted.
  const eiRng = createSeededRng(
    hashSeed(sessionSeed + 151, epochIndex * 73 + attempt * 163, 0x85ebca6b),
  );
  for (let sPos = totalClusterSlots; sPos < shuffledChars.length; sPos++) {
    const strollerId = shuffledChars[sPos];
    const strollerPref = SOCIAL_PERSONALITY_PREFERENCES[strollerId];
    if (strollerPref?.type === 'E' && eiRng() < 0.72) {
      const iCandidates: number[] = [];
      for (let cPos = 0; cPos < totalClusterSlots; cPos++) {
        const cid = shuffledChars[cPos];
        if (SOCIAL_PERSONALITY_PREFERENCES[cid]?.type === 'I') {
          iCandidates.push(cPos);
        }
      }
      if (iCandidates.length > 0) {
        const swapPos = iCandidates[Math.floor(eiRng() * iCandidates.length)];
        const tmp = shuffledChars[sPos];
        shuffledChars[sPos] = shuffledChars[swapPos];
        shuffledChars[swapPos] = tmp;
      }
    }
  }

  // Subtle secret-romance CP co-location bias (~48% of initial/fallback formations):
  // gently pair `perf` × `a11y` at `pantry_corridor` or `lounge_coffee` without disturbing balance.
  const cpRng = createSeededRng(
    hashSeed(sessionSeed + 71, epochIndex * 53 + attempt * 131, 0x517cc1b7),
  );
  if (cpRng() < 0.52) {
    const preferredZoneId: SocialBreakCluster['id'] =
      cpRng() < 0.55 ? 'pantry_corridor' : 'lounge_coffee';
    const targetZoneIdx = shuffledZones.findIndex((z) => z.id === preferredZoneId);
    if (targetZoneIdx !== -1 && clusterSizes[targetZoneIdx] >= 2) {
      let startOffset = 0;
      for (let i = 0; i < targetZoneIdx; i++) startOffset += clusterSizes[i];
      const perfIdx = shuffledChars.indexOf(PERF_LOOP_ID);
      if (perfIdx !== -1 && perfIdx !== startOffset) {
        const tmp = shuffledChars[startOffset];
        shuffledChars[startOffset] = shuffledChars[perfIdx];
        shuffledChars[perfIdx] = tmp;
      }
      const a11yIdx = shuffledChars.indexOf(A11Y_LOOP_ID);
      if (a11yIdx !== -1 && a11yIdx !== startOffset + 1) {
        const tmp = shuffledChars[startOffset + 1];
        shuffledChars[startOffset + 1] = shuffledChars[a11yIdx];
        shuffledChars[a11yIdx] = tmp;
      }
    }
  }

  // Subtle one-sided crush bias (`ops` → `sec`): never moves `sec` or displaces `perf` × `a11y`.
  // Gently nudges `ops` into `sec`'s cluster or reception-adjacent `pantry_corridor` (~55%).
  const crushRng = createSeededRng(
    hashSeed(sessionSeed + 109, epochIndex * 67 + attempt * 149, 0x9e3779b1),
  );
  if (crushRng() < 0.55) {
    const isProtected = (id: string) =>
      id === PERF_LOOP_ID || id === A11Y_LOOP_ID || id === SEC_LOOP_ID;
    const opsIdx = shuffledChars.indexOf(OPS_CHAR_ID);
    const secIdx = shuffledChars.indexOf(SEC_LOOP_ID);
    let desiredZoneIdx = -1;

    // Prefer joining `sec`'s current cluster if `sec` is in a cluster
    let cursor = 0;
    for (let z = 0; z < clusterSizes.length; z++) {
      const end = cursor + clusterSizes[z];
      if (secIdx >= cursor && secIdx < end) {
        desiredZoneIdx = z;
        break;
      }
      cursor = end;
    }
    // Fallback to reception-adjacent `pantry_corridor` if `sec` is strolling
    if (desiredZoneIdx === -1) {
      desiredZoneIdx = shuffledZones.findIndex((z) => z.id === 'pantry_corridor');
    }

    if (desiredZoneIdx !== -1 && opsIdx !== -1) {
      let zoneStart = 0;
      for (let i = 0; i < desiredZoneIdx; i++) zoneStart += clusterSizes[i];
      const zoneEnd = zoneStart + clusterSizes[desiredZoneIdx];
      const opsAlreadyInZone = opsIdx >= zoneStart && opsIdx < zoneEnd;
      if (!opsAlreadyInZone) {
        for (let slotPos = zoneStart; slotPos < zoneEnd; slotPos++) {
          if (!isProtected(shuffledChars[slotPos])) {
            const tmp = shuffledChars[slotPos];
            shuffledChars[slotPos] = shuffledChars[opsIdx];
            shuffledChars[opsIdx] = tmp;
            break;
          }
        }
      }
    }
  }

  const clusters: ActiveBreakCluster[] = [];
  let charCursor = 0;

  for (let zIdx = 0; zIdx < shuffledZones.length; zIdx++) {
    const zone = shuffledZones[zIdx];
    const size = clusterSizes[zIdx];
    const pickedSlots = shuffleWithRng(zone.slots, rng).slice(0, size);
    const members: ActiveBreakClusterMember[] = [];
    let sumX = 0;
    let sumZ = 0;

    for (let mIdx = 0; mIdx < size; mIdx++) {
      const charId = shuffledChars[charCursor++];
      const slot = pickedSlots[mIdx];
      members.push({
        id: charId,
        x: slot.x,
        z: slot.z,
        hasCoffeeCup: slot.hasCoffeeCup,
        ...(slot.isSeated ? { isSeated: true } : {}),
      });
      sumX += slot.x;
      sumZ += slot.z;
    }

    clusters.push({
      id: zone.id,
      label: zone.label,
      center: zone.focalCenter ?? {
        x: sumX / members.length,
        z: sumZ / members.length,
      },
      members,
      conversations: zone.conversations,
    });
  }

  // Keep canonical zone order for stable bubble staggering across zones
  const zoneOrder = new Map(SOCIAL_BREAK_ZONES.map((z, idx) => [z.id, idx]));
  clusters.sort(
    (a, b) => (zoneOrder.get(a.id) ?? 0) - (zoneOrder.get(b.id) ?? 0),
  );

  const strollers: ActiveBreakStroller[] = [];
  let loopIdx = 0;
  while (charCursor < shuffledChars.length) {
    strollers.push({
      id: shuffledChars[charCursor++],
      loopIndex: (loopIdx % 2) as 0 | 1,
      waypointOffset: Math.floor(rng() * 3),
    });
    loopIdx++;
  }

  return {
    epochIndex,
    epochDuration,
    clusters,
    strollers,
  };
}

/**
 * Builds a calm incremental transition from `prev` where the majority of characters (~5–6)
 * remain comfortably settled in their current cluster & seat while only 1 member per cluster
 * plus the previous stroller(s) (~5–6 total) casually rotate to a fresh cluster or stroll.
 */
function buildCalmNextFormation(
  prev: BreakFormation,
  epochIndex: number,
  epochDuration: number,
  sessionSeed: number,
  attempt: number,
): BreakFormation {
  const rng = createSeededRng(
    hashSeed(sessionSeed + 37, epochIndex * 43 + attempt * 101, 0x165667b1),
  );

  const zoneById = new Map(SOCIAL_BREAK_ZONES.map((z) => [z.id, z]));
  const prevStrollerIds = new Set(prev.strollers.map((s) => s.id));
  // Gentle fairness hint: ensure every character gets an occasional stroll across epochs
  const fairStrollerHintId =
    ALL_BREAK_CHARACTER_IDS[
      (Math.abs(sessionSeed) + epochIndex) % ALL_BREAK_CHARACTER_IDS.length
    ];
  const leavers: Array<{ id: string; fromClusterId: SocialBreakCluster['id'] }> = [];
  const settledByCluster = new Map<SocialBreakCluster['id'], ActiveBreakClusterMember[]>();

  // Keep all members except 1 leaver per cluster calmly settled in place
  for (const cluster of prev.clusters) {
    const hintIdx =
      !prevStrollerIds.has(fairStrollerHintId)
        ? cluster.members.findIndex((m) => m.id === fairStrollerHintId)
        : -1;
    let leaveIdx = hintIdx !== -1 ? hintIdx : Math.floor(rng() * cluster.members.length);
    if (hintIdx === -1 && cluster.members.length === 3) {
      const hasCp =
        cluster.members.some((m) => m.id === PERF_LOOP_ID) &&
        cluster.members.some((m) => m.id === A11Y_LOOP_ID);
      if (
        hasCp &&
        hashSeed(sessionSeed + 193, epochIndex * 29 + attempt * 71, 0x27d4eb2d) % 100 < 75
      ) {
        const thirdIdx = cluster.members.findIndex(
          (m) => m.id !== PERF_LOOP_ID && m.id !== A11Y_LOOP_ID,
        );
        if (thirdIdx !== -1) leaveIdx = thirdIdx;
      }
    }
    const settled: ActiveBreakClusterMember[] = [];
    cluster.members.forEach((m, idx) => {
      if (idx === leaveIdx) {
        leavers.push({ id: m.id, fromClusterId: cluster.id });
      } else {
        settled.push({ ...m });
      }
    });
    settledByCluster.set(cluster.id, settled);
  }

  // Pick 1 or 2 new strollers strictly from cluster leavers so no stroller repeats back-to-back.
  // Apply E/I soloWeight preference (I-types enjoy quiet strolls more often; E-types prefer social clusters)
  // while preserving fairness hint and hidden romance/crush partner co-location.
  const targetStrollerCount = rng() < 0.7 ? 1 : 2;
  const shuffledLeavers = shuffleWithRng(leavers, rng);
  // Sort non-hinted leavers using a dedicated eiRng (keeping base rng untouched) so I-types
  // bubble gently toward stroller slots while preserving fairness hint and hidden crush/CP pairs.
  const calmEiRng = createSeededRng(
    hashSeed(sessionSeed + 173, epochIndex * 79 + attempt * 181, 0xc2b2ae35),
  );
  const weightedLeavers = shuffledLeavers.map((entry) => {
    const baseSoloWeight = SOCIAL_PERSONALITY_PREFERENCES[entry.id]?.soloWeight ?? 1.0;
    // Do not push ops into extra solo strolls when ops is actively orbiting sec/pantry
    const soloWeight = entry.id === OPS_CHAR_ID ? 1.0 : baseSoloWeight;
    return {
      entry,
      score: Math.pow(Math.max(0.001, calmEiRng()), 1 / soloWeight),
    };
  });
  weightedLeavers.sort((a, b) => b.score - a.score);
  for (let i = 0; i < weightedLeavers.length; i++) {
    shuffledLeavers[i] = weightedLeavers[i].entry;
  }
  // Put the fairness-hinted leaver first when present so everyone strolls periodically
  const hintedPos = shuffledLeavers.findIndex((l) => l.id === fairStrollerHintId);
  if (hintedPos > 0) {
    const [hinted] = shuffledLeavers.splice(hintedPos, 1);
    shuffledLeavers.unshift(hinted);
  }
  // If a non-hinted leaver has their hidden romance/crush partner settled in another cluster,
  // gently move them behind other leavers so they tend to join that cluster instead of strolling solo.
  const hasSettledPartner = (leaverId: string, fromClusterId: SocialBreakCluster['id']): boolean => {
    const partnerId =
      leaverId === PERF_LOOP_ID
        ? A11Y_LOOP_ID
        : leaverId === A11Y_LOOP_ID
          ? PERF_LOOP_ID
          : leaverId === OPS_CHAR_ID
            ? SEC_LOOP_ID
            : null;
    if (!partnerId) return false;
    for (const [cid, members] of settledByCluster.entries()) {
      if (cid !== fromClusterId && members.some((m) => m.id === partnerId)) {
        return true;
      }
    }
    return false;
  };
  for (let i = 0; i < targetStrollerCount && i < shuffledLeavers.length; i++) {
    const candidate = shuffledLeavers[i];
    if (
      candidate.id !== fairStrollerHintId &&
      hasSettledPartner(candidate.id, candidate.fromClusterId)
    ) {
      const swapIdx = shuffledLeavers.findIndex(
        (l, idx) =>
          idx >= targetStrollerCount &&
          !hasSettledPartner(l.id, l.fromClusterId),
      );
      if (swapIdx !== -1) {
        const tmp = shuffledLeavers[i];
        shuffledLeavers[i] = shuffledLeavers[swapIdx];
        shuffledLeavers[swapIdx] = tmp;
      }
    }
  }
  const newStrollerEntries = shuffledLeavers.slice(0, targetStrollerCount);
  const remainingLeavers = shuffledLeavers.slice(targetStrollerCount);

  const strollers: ActiveBreakStroller[] = newStrollerEntries.map((entry, idx) => ({
    id: entry.id,
    loopIndex: (idx % 2) as 0 | 1,
    waypointOffset: Math.floor(rng() * 3),
  }));

  // Pool of incoming characters to join clusters: old strollers + non-strolling leavers
  const incoming: Array<{ id: string; avoidClusterId?: SocialBreakCluster['id'] }> = [
    ...prev.strollers.map((s) => ({ id: s.id })),
    ...remainingLeavers.map((l) => ({ id: l.id, avoidClusterId: l.fromClusterId })),
  ];
  const shuffledIncoming = shuffleWithRng(incoming, rng);

  // Target cluster sizes: ensure every cluster has >= 2 and <= 3 members
  const clusterOrder = shuffleWithRng(prev.clusters, rng);
  const targetSizeByCluster = new Map<SocialBreakCluster['id'], number>();
  let totalTargetClusterMembers = 0;
  for (const cluster of clusterOrder) {
    const settledCount = settledByCluster.get(cluster.id)?.length ?? 0;
    const minSize = Math.max(2, settledCount);
    targetSizeByCluster.set(cluster.id, minSize);
    totalTargetClusterMembers += minSize;
  }

  const desiredTotalInClusters = ALL_BREAK_CHARACTER_IDS.length - targetStrollerCount;
  // Distribute remaining slots up to 3 per cluster
  for (const cluster of clusterOrder) {
    if (totalTargetClusterMembers >= desiredTotalInClusters) break;
    const cur = targetSizeByCluster.get(cluster.id) ?? 2;
    if (cur < 3) {
      targetSizeByCluster.set(cluster.id, cur + 1);
      totalTargetClusterMembers += 1;
    }
  }

  // Build slot needs list (each entry is a cluster needing one more member)
  const openClusterIds: SocialBreakCluster['id'][] = [];
  for (const cluster of clusterOrder) {
    const settledCount = settledByCluster.get(cluster.id)?.length ?? 0;
    const need = (targetSizeByCluster.get(cluster.id) ?? 2) - settledCount;
    for (let i = 0; i < need; i++) {
      openClusterIds.push(cluster.id);
    }
  }

  // Assign each incoming character to an open cluster slot, preferring a different zone than they just left.
  // Subtle secret-romance bias: when one half of `perf` × `a11y` is settled in pantry or lounge
  // and the other is incoming, gently prefer joining that same zone (~65% chance).
  // One-sided crush bias: when `ops` is incoming, gently prefer `sec`'s cluster (~55%) or
  // reception-adjacent `pantry_corridor` (~40%); `sec` has zero reverse bias.
  const assignedToCluster = new Map<SocialBreakCluster['id'], string[]>();
  const availableSlots = [...openClusterIds];
  const cpRomanticZones: ReadonlyArray<SocialBreakCluster['id']> = [
    'pantry_corridor',
    'lounge_coffee',
  ];
  const cpZonePriority: ReadonlyArray<SocialBreakCluster['id']> = [
    'pantry_corridor',
    'lounge_coffee',
    'whiteboard_pair',
    'meeting_room_discussion',
  ];
  for (const person of shuffledIncoming) {
    let pickIdx = -1;
    if (
      (person.id === PERF_LOOP_ID || person.id === A11Y_LOOP_ID) &&
      hashSeed(sessionSeed + 211, epochIndex * 41 + attempt * 79, 0x517cc1b7) % 100 < 85
    ) {
      const partnerId =
        person.id === PERF_LOOP_ID ? A11Y_LOOP_ID : PERF_LOOP_ID;
      for (const rz of cpZonePriority) {
        if (rz === person.avoidClusterId) continue;
        const partnerSettledHere =
          (settledByCluster.get(rz)?.some((m) => m.id === partnerId) ?? false) ||
          (assignedToCluster.get(rz)?.includes(partnerId) ?? false);
        if (partnerSettledHere) {
          const matchIdx = availableSlots.indexOf(rz);
          if (matchIdx !== -1) {
            pickIdx = matchIdx;
            break;
          }
        }
      }
      if (
        pickIdx === -1 &&
        hashSeed(sessionSeed + 223, epochIndex * 43 + attempt * 83, 0x517cc1b7) % 100 < 55
      ) {
        for (const rz of cpRomanticZones) {
          if (rz === person.avoidClusterId) continue;
          const matchIdx = availableSlots.indexOf(rz);
          if (matchIdx !== -1) {
            pickIdx = matchIdx;
            break;
          }
        }
      }
    } else if (person.id === OPS_CHAR_ID) {
      if (hashSeed(sessionSeed + 241, epochIndex * 37 + attempt * 89, 0x9e3779b1) % 100 < 80) {
        for (const zone of SOCIAL_BREAK_ZONES) {
          if (zone.id === person.avoidClusterId) continue;
          const secHere =
            (settledByCluster.get(zone.id)?.some((m) => m.id === SEC_LOOP_ID) ?? false) ||
            (assignedToCluster.get(zone.id)?.includes(SEC_LOOP_ID) ?? false);
          if (secHere) {
            const matchIdx = availableSlots.indexOf(zone.id);
            if (matchIdx !== -1) {
              pickIdx = matchIdx;
              break;
            }
          }
        }
      }
      if (
        pickIdx === -1 &&
        person.avoidClusterId !== 'pantry_corridor' &&
        hashSeed(sessionSeed + 257, epochIndex * 47 + attempt * 97, 0x9e3779b1) % 100 < 55
      ) {
        const pantryIdx = availableSlots.indexOf('pantry_corridor');
        if (pantryIdx !== -1) {
          pickIdx = pantryIdx;
        }
      }
    }
    if (pickIdx === -1) {
      // E-types prefer high-energy social zones (`lounge_coffee` / `pantry_corridor` / `whiteboard_pair`)
      const pref = SOCIAL_PERSONALITY_PREFERENCES[person.id];
      if (pref && pref.type === 'E' && calmEiRng() < 0.55) {
        for (const preferredZone of pref.preferredZones) {
          if (preferredZone === person.avoidClusterId) continue;
          const matchIdx = availableSlots.indexOf(preferredZone);
          if (matchIdx !== -1) {
            pickIdx = matchIdx;
            break;
          }
        }
      }
    }
    if (pickIdx === -1) {
      pickIdx = availableSlots.findIndex((cid) => cid !== person.avoidClusterId);
    }
    if (pickIdx === -1) pickIdx = 0;
    const chosenClusterId = availableSlots.splice(pickIdx, 1)[0];
    if (!chosenClusterId) continue;
    const list = assignedToCluster.get(chosenClusterId) ?? [];
    list.push(person.id);
    assignedToCluster.set(chosenClusterId, list);
  }

  const clusters: ActiveBreakCluster[] = SOCIAL_BREAK_ZONES.map((zone) => {
    const settled = settledByCluster.get(zone.id) ?? [];
    const newcomers = assignedToCluster.get(zone.id) ?? [];
    // Find zone slots not currently occupied by settled members
    const occupiedKeys = new Set(settled.map((m) => `${m.x.toFixed(2)},${m.z.toFixed(2)}`));
    const freeSlots = shuffleWithRng(
      zone.slots.filter((s) => !occupiedKeys.has(`${s.x.toFixed(2)},${s.z.toFixed(2)}`)),
      rng,
    );

    const members: ActiveBreakClusterMember[] = [...settled];
    newcomers.forEach((charId, idx) => {
      const slot = freeSlots[idx] ?? zone.slots[members.length % zone.slots.length];
      members.push({
        id: charId,
        x: slot.x,
        z: slot.z,
        hasCoffeeCup: slot.hasCoffeeCup,
        ...(slot.isSeated ? { isSeated: true } : {}),
      });
    });

    let sumX = 0;
    let sumZ = 0;
    for (const m of members) {
      sumX += m.x;
      sumZ += m.z;
    }

    const canonicalZone = zoneById.get(zone.id) ?? zone;
    return {
      id: canonicalZone.id,
      label: canonicalZone.label,
      center: canonicalZone.focalCenter ?? {
        x: sumX / Math.max(1, members.length),
        z: sumZ / Math.max(1, members.length),
      },
      members,
      conversations: canonicalZone.conversations,
    };
  });

  return {
    epochIndex,
    epochDuration,
    clusters,
    strollers,
  };
}

const FORMATION_CACHE = new Map<string, BreakFormation>();
const MAX_FORMATION_CACHE_SIZE = 160;

function getOrBuildFormationEpoch(
  epochIndex: number,
  sessionSeed: number,
): BreakFormation {
  const key = `${sessionSeed}:${epochIndex}`;
  const cached = FORMATION_CACHE.get(key);
  if (cached) return cached;

  const prev =
    epochIndex > 0
      ? getOrBuildFormationEpoch(epochIndex - 1, sessionSeed)
      : null;
  const epochDuration = getFormationDurationTicks(epochIndex, sessionSeed);

  let chosen = prev
    ? buildCalmNextFormation(prev, epochIndex, epochDuration, sessionSeed, 0)
    : buildCandidateFormation(epochIndex, epochDuration, sessionSeed, 0);
  if (prev) {
    for (let attempt = 1; attempt <= 12; attempt++) {
      if (!hasBackToBackFormationOverlap(prev, chosen)) {
        break;
      }
      chosen = buildCalmNextFormation(prev, epochIndex, epochDuration, sessionSeed, attempt);
    }
    if (hasBackToBackFormationOverlap(prev, chosen)) {
      for (let attempt = 1; attempt <= 12; attempt++) {
        if (!hasBackToBackFormationOverlap(prev, chosen)) {
          break;
        }
        chosen = buildCandidateFormation(epochIndex, epochDuration, sessionSeed, attempt);
      }
    }
  }

  if (FORMATION_CACHE.size >= MAX_FORMATION_CACHE_SIZE) {
    FORMATION_CACHE.clear();
  }
  FORMATION_CACHE.set(key, chosen);
  return chosen;
}

/**
 * Resolves the active randomized 2–3 person social cluster formation for a given
 * `(breakTick, sessionSeed)`. Pure and deterministic for identical inputs while
 * varying groupings, zones, cluster sizes, and rotation intervals across epochs/sessions.
 */
export function resolveBreakFormation(
  breakTick: number,
  sessionSeed = 0,
): BreakFormation {
  const { epochIndex } = resolveFormationEpoch(breakTick, sessionSeed);
  return getOrBuildFormationEpoch(epochIndex, sessionSeed);
}

function getSoloBubblePoolForCharacter(charId: string): string[] {
  return CHARACTER_PERSONA_SOLO_POOLS[charId] ?? BREAK_STROLL_BUBBLES;
}

export interface BreakCharacterStateOptions {
  /** When true (Night mood / 21:00–05:59), unlocks late-night "who's still grinding" banter. */
  isNightMode?: boolean;
}

/**
 * Computes a character's break-mode station, facing angle (toward active cluster center),
 * alternating speaker/listener pose, coffee mug prop state, and anti-repeating Chinese chat bubble.
 * All 11 characters (including `artist` / `5lVbOYZ1IK4`) actively participate in randomized
 * 2–3 person social clusters and occasional corridor strolls.
 */
export function computeBreakCharacterState(
  rawCharId: string,
  breakTick: number,
  sessionSeed = 0,
  options?: BreakCharacterStateOptions,
): BreakCharacterAssignment | null {
  const charId = normalizeBreakCharacterId(rawCharId);
  const isNightMode = Boolean(options?.isNightMode);
  const safeTick = Math.max(0, Math.floor(breakTick));
  const { epochIndex, tickInEpoch } = resolveFormationEpoch(safeTick, sessionSeed);
  const formation = getOrBuildFormationEpoch(epochIndex, sessionSeed);

  // 1. Check active randomized 2-3 person social clusters with synchronized Q&A conversations
  for (let cIdx = 0; cIdx < formation.clusters.length; cIdx++) {
    const cluster = formation.clusters[cIdx];
    const memberIdx = cluster.members.findIndex((m) => m.id === charId);
    if (memberIdx !== -1) {
      const member = cluster.members[memberIdx];
      // Calm 4-tick cadence per cluster: beat 0 (opener) -> beat 1 (reply) -> beats 2-3 (calm breathing room)
      // Keeps speech bubbles unhurried and avoids rapid back-to-back chatter.
      const cyclePos = (safeTick + cIdx) % 4;
      const clusterShowsBubble = cyclePos === 0 || cyclePos === 1;
      const roundIdx = Math.floor((safeTick + cIdx) / 4);

      // For 3-person clusters, rotate the active speaking pair each round so all 3 talk
      const memberCount = cluster.members.length;
      const slotA = memberCount === 3 ? roundIdx % 3 : 0;
      const slotB = memberCount === 3 ? (roundIdx + 1) % 3 : 1;

      // Secret-romance CP easter egg (`perf` × `a11y`) & one-sided crush (`ops` → `sec`) in idle/break mode:
      // - `perf` × `a11y` alone (2-person cluster): restrained secret romance banter
      // - `perf` × `a11y` with a 3rd colleague (3-person cluster): instant deadpan perf-vs-a11y cover-up
      // - `ops` × `sec` paired speaking turn: awkward tech-excuse small talk & oblivious warm reply
      const idA = cluster.members[slotA]?.id;
      const idB = cluster.members[slotB]?.id;
      const isCpPairSpeaking =
        (idA === PERF_LOOP_ID && idB === A11Y_LOOP_ID) ||
        (idA === A11Y_LOOP_ID && idB === PERF_LOOP_ID);
      const isCrushPairSpeaking =
        !isCpPairSpeaking &&
        ((idA === OPS_CHAR_ID && idB === SEC_LOOP_ID) ||
          (idA === SEC_LOOP_ID && idB === OPS_CHAR_ID));

      let conv: SocialConversation;
      let openerIdx: number;
      let responderIdx: number;
      let bubble: string;

      if (isCpPairSpeaking) {
        const cpPool =
          memberCount === 2
            ? CP_SECRET_ROMANCE_CONVERSATIONS
            : CP_COVERUP_CONVERSATIONS;
        conv = pickFromShuffleBag(
          cpPool,
          roundIdx,
          `break-cp:${memberCount === 2 ? 'private' : 'coverup'}:${cluster.id}:${sessionSeed}`,
        );
        const perfSlot = idA === PERF_LOOP_ID ? slotA : slotB;
        const a11ySlot = idA === A11Y_LOOP_ID ? slotA : slotB;
        openerIdx = (conv.initiatorIndex ?? 0) === 0 ? perfSlot : a11ySlot;
        responderIdx = openerIdx === perfSlot ? a11ySlot : perfSlot;
        bubble =
          memberIdx === perfSlot
            ? conv.lines[0]
            : memberIdx === a11ySlot
              ? conv.lines[1]
              : conv.lines[1];
      } else if (isCrushPairSpeaking) {
        conv = pickFromShuffleBag(
          OPS_SEC_CRUSH_CONVERSATIONS,
          roundIdx,
          `break-crush:${cluster.id}:${sessionSeed}`,
        );
        const opsSlot = idA === OPS_CHAR_ID ? slotA : slotB;
        const secSlot = idA === SEC_LOOP_ID ? slotA : slotB;
        openerIdx = (conv.initiatorIndex ?? 0) === 0 ? opsSlot : secSlot;
        responderIdx = openerIdx === opsSlot ? secSlot : opsSlot;
        bubble =
          memberIdx === opsSlot
            ? conv.lines[0]
            : memberIdx === secSlot
              ? conv.lines[1]
              : conv.lines[1];
      } else {
        const useNightPool =
          isNightMode &&
          hashSeed(sessionSeed + 313, roundIdx * 17 + cIdx * 31, 0x9e3779b9) % 100 < 45;
        conv = pickFromShuffleBag(
          useNightPool ? NIGHT_MODE_CONVERSATIONS : cluster.conversations,
          roundIdx,
          useNightPool
            ? `break-night-cluster:${cluster.id}:${sessionSeed}`
            : `break-cluster:${cluster.id}:${sessionSeed}`,
        );
        openerIdx = (conv.initiatorIndex ?? 0) === 0 ? slotA : slotB;
        responderIdx = openerIdx === slotA ? slotB : slotA;
        bubble =
          memberIdx === openerIdx
            ? conv.lines[0]
            : memberIdx === responderIdx
              ? conv.lines[1]
              : conv.lines[1];
      }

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
          ...(member.isSeated ? { isSeated: true } : {}),
        },
        bubble,
        isSpeaking: isSpeaker && clusterShowsBubble,
        hasCoffeeCup: member.hasCoffeeCup,
        clusterId: cluster.id,
      };
    }
  }

  // 2. Active solo corridor stroller (lingers calmly 2 ticks per waypoint before strolling on)
  const stroller = formation.strollers.find((s) => s.id === charId);
  if (stroller) {
    const waypoints =
      stroller.loopIndex === 0
        ? BREAK_STROLL_WAYPOINTS
        : BREAK_SECONDARY_STROLL_WAYPOINTS;
    const wpIdx = (Math.floor(tickInEpoch / 2) + stroller.waypointOffset) % waypoints.length;
    const rawStation = waypoints[wpIdx];
    // Solo thoughts (especially `ops` internal crush quips) must strictly stay in calm idle/stretch poses,
    // never talking hand gestures or handheld props.
    const station: CharacterStation3D =
      charId === OPS_CHAR_ID && rawStation.pose !== 'idle' && rawStation.pose !== 'stretch'
        ? { ...rawStation, pose: 'idle' }
        : rawStation;
    const personaPool = getSoloBubblePoolForCharacter(charId);
    const speakTurn = Math.floor(safeTick / 4);
    const useNightSolo =
      isNightMode &&
      hashSeed(sessionSeed + 347, speakTurn * 23 + stroller.loopIndex * 13, 0x85ebca6b) % 100 < 45;

    return {
      station,
      bubble: pickFromShuffleBag(
        useNightSolo ? NIGHT_MODE_SOLO_QUIPS : personaPool,
        speakTurn,
        useNightSolo
          ? `break-night-solo:${charId}:${sessionSeed}`
          : `break-solo:${charId}:${sessionSeed}`,
      ),
      isSpeaking: (safeTick + stroller.loopIndex) % 4 === 2,
      hasCoffeeCup: false,
    };
  }

  return null;
}

/**
 * Returns every static/active break anchor for automated anti-clipping & spacing tests.
 */
export function getAllBreakModeAnchors(sessionSeed = 0): Array<{
  id: string;
  station: CharacterStation3D;
  clusterId?: string;
}> {
  const anchors: Array<{
    id: string;
    station: CharacterStation3D;
    clusterId?: string;
  }> = [];

  for (const id of ALL_BREAK_CHARACTER_IDS) {
    const state = computeBreakCharacterState(id, 0, sessionSeed);
    if (state) {
      anchors.push({
        id,
        station: state.station,
        clusterId: state.clusterId,
      });
    }
  }

  return anchors;
}

/**
 * Returns every candidate zone slot (all 12 cluster slots) and solo stroll waypoint (all 6)
 * for exhaustive obstacle-clearance and corridor-path verification tests.
 */
export function getAllBreakZoneSlots(): Array<{
  label: string;
  station: CharacterStation3D;
}> {
  const slots: Array<{ label: string; station: CharacterStation3D }> = [];

  for (const zone of SOCIAL_BREAK_ZONES) {
    const center = zone.focalCenter ?? {
      x: (zone.slots[0].x + zone.slots[1].x + zone.slots[2].x) / 3,
      z: (zone.slots[0].z + zone.slots[1].z + zone.slots[2].z) / 3,
    };
    zone.slots.forEach((slot, idx) => {
      slots.push({
        label: `${zone.id}:slot-${idx}`,
        station: {
          x: slot.x,
          z: slot.z,
          facingY: computeFacingAngle(slot, center),
          pose: 'chat_listen',
          ...(slot.isSeated ? { isSeated: true } : {}),
        },
      });
    });
  }

  BREAK_STROLL_WAYPOINTS.forEach((wp, idx) => {
    slots.push({ label: `stroll-primary:${idx}`, station: wp });
  });
  BREAK_SECONDARY_STROLL_WAYPOINTS.forEach((wp, idx) => {
    slots.push({ label: `stroll-secondary:${idx}`, station: wp });
  });

  return slots;
}
