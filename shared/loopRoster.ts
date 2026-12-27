/**
 * Zero-DOM canonical 8-Loop roster & role routing registry shared between
 * the Vite React frontend (`src/`) and Cloudflare Pages Functions (`functions/`).
 *
 * IMPORTANT: Keep this module free of DOM, React, Three.js, and Node-only imports
 * so both browser bundles and Cloudflare Workers compile cleanly.
 */

export type PermanentLoopRoleId =
  | 'clara'
  | 'pm'
  | 'dev-lead'
  | 'qa-lead'
  | 'artist'
  | 'a11y'
  | 'perf'
  | 'security';

export type TempCollaboratorRoleId = 'dev-eng' | 'qa-eng' | 'ops';

export type CanonicalRoleId = PermanentLoopRoleId | TempCollaboratorRoleId;

export type LoopRoleGroup = 'coordinator' | 'management' | 'specialized';

export type LoopAutonomyLevel =
  | 'CREATE_SUGGESTIONS'
  | 'CREATE_ASSETS'
  | 'SUBMIT_ASSETS';

export type LoopHealthScore = -3 | -2 | -1 | 0 | 1 | 2 | 3;

export type LoopAccentColor = 'cyan' | 'violet' | 'emerald' | 'amber';

export interface RosterLoopMetric {
  label: string;
  value: string;
  trend?: 'up' | 'down' | 'neutral';
}

export interface PermanentLoopRosterEntry {
  loopId: string;
  roleId: PermanentLoopRoleId;
  employeeCode: string;
  name: string;
  shortName: string;
  roleGroup: LoopRoleGroup;
  department: string;
  roleTitle: string;
  responsibility: string;
  autonomyLevel: LoopAutonomyLevel;
  healthScore: LoopHealthScore;
  active: boolean;
  accentColor: LoopAccentColor;
  metrics: RosterLoopMetric[];
  /** Additional lowercase aliases accepted by role normalizers */
  aliases: string[];
}

export interface TempCollaboratorRosterEntry {
  id: string;
  roleId: TempCollaboratorRoleId;
  employeeCode: string;
  name: string;
  aliases: string[];
}

export interface RosterWorkflowOwner {
  loopId: string;
  name: string;
  department: string;
  roleTitle: string;
}

export const PERMANENT_LOOP_ROSTER: readonly PermanentLoopRosterEntry[] = [
  {
    loopId: 'nOMWV1Hacco',
    roleId: 'clara',
    employeeCode: '001',
    name: 'Clara',
    shortName: 'Clara',
    roleGroup: 'coordinator',
    department: '总控统筹中枢',
    roleTitle: '个人秘书 · 巡检同步',
    responsibility:
      '个人秘书与全局统筹中枢：不仅负责阶段 1 需求接单与转译，还主动轮询巡检各工位（PR、CI、专项门禁、部署）进度，同步 GitHub 与工作流实时状态、驱动阶段与动画切换，并承接跨工位杂活统筹与阻塞跟进。',
    autonomyLevel: 'SUBMIT_ASSETS',
    healthScore: 3,
    active: true,
    accentColor: 'cyan',
    metrics: [
      { label: '跨 Loop 闭环率', value: '99.6%', trend: 'up' },
      { label: '工位巡检同步', value: '实时', trend: 'up' },
      { label: '阻塞平均消解', value: '1.2h', trend: 'down' },
    ],
    aliases: ['clara', 'nomwv1hacco'],
  },
  {
    loopId: 'yEfP99g5IZw',
    roleId: 'pm',
    employeeCode: '002',
    name: '产品经理',
    shortName: '产品经理',
    roleGroup: 'management',
    department: '产品规划部',
    roleTitle: '需求规划与优先级',
    responsibility:
      '负责需求梳理、功能规划、用户故事拆解、原型协同与优先级排序。',
    autonomyLevel: 'CREATE_SUGGESTIONS',
    healthScore: 2,
    active: true,
    accentColor: 'violet',
    metrics: [
      { label: '需求采纳率', value: '89%', trend: 'up' },
      { label: '洞察转化周期', value: '1.1d', trend: 'down' },
    ],
    aliases: ['pm', 'yefp99g5izw', '产品经理'],
  },
  {
    loopId: 'bJ12_be9kYk',
    roleId: 'dev-lead',
    employeeCode: '003',
    name: '研发主管',
    shortName: '研发主管',
    roleGroup: 'management',
    department: '研发工程部',
    roleTitle: '研发架构与交付',
    responsibility:
      '已合并研发与运维职责，负责技术架构设计、功能开发与接口实现、Bug 修复、PR 评审及 CI/CD 部署运维。',
    autonomyLevel: 'SUBMIT_ASSETS',
    healthScore: 3,
    active: true,
    accentColor: 'cyan',
    metrics: [
      { label: '周均合入 PR', value: '18', trend: 'up' },
      { label: 'CI 一次通过率', value: '96.4%', trend: 'up' },
    ],
    aliases: ['dev-lead', 'dev_lead', 'dev', 'bj12_be9kyk', '研发主管'],
  },
  {
    loopId: 'KLtMgzvhtP8',
    roleId: 'qa-lead',
    employeeCode: '004',
    name: '测试主管',
    shortName: '测试主管',
    roleGroup: 'management',
    department: '质量保障部',
    roleTitle: '质量门禁与自动化测试',
    responsibility:
      '已合并测试执行职责，负责测试策略与质量门禁、单元/功能/回归/自动化测试用例编写与执行、缺陷闭环及发布验收。',
    autonomyLevel: 'CREATE_ASSETS',
    healthScore: 2,
    active: true,
    accentColor: 'emerald',
    metrics: [
      { label: '核心测试覆盖率', value: '92.4%', trend: 'up' },
      { label: '逃逸缺陷率', value: '0.2%', trend: 'down' },
    ],
    aliases: [
      'qa-lead',
      'qa_lead',
      'test_lead',
      'test-lead',
      'qa',
      'kltmgzvhtp8',
      '测试主管',
    ],
  },
  {
    loopId: '5lVbOYZ1IK4',
    roleId: 'artist',
    employeeCode: '005',
    name: '美工',
    shortName: '美工',
    roleGroup: 'specialized',
    department: '视觉与 3D 美术部',
    roleTitle: '3D 建模 · 视觉与 UI 精修',
    responsibility:
      '负责 3D 角色与办公空间建模、PBR 材质光影、视觉风格统一、图标贴图与前端 UI 精致度打磨。',
    autonomyLevel: 'CREATE_ASSETS',
    healthScore: 3,
    active: true,
    accentColor: 'violet',
    metrics: [
      { label: '视觉一致性', value: '99.1%', trend: 'up' },
      { label: '3D 资产达标', value: '100%', trend: 'up' },
    ],
    aliases: ['artist', '5lvboyz1ik4', 'art', 'designer', '美工', '美术设计'],
  },
  {
    loopId: 'Up1trh_F8Hw',
    roleId: 'a11y',
    employeeCode: '006',
    name: '无障碍体验官',
    shortName: '无障碍体验官',
    roleGroup: 'specialized',
    department: '无障碍专项门禁',
    roleTitle: 'WCAG AA 门禁',
    responsibility:
      '持续巡检 WCAG 2.1/2.2 AA 合规性、键盘导航、焦点管理与语义化 ARIA 标签。',
    autonomyLevel: 'CREATE_ASSETS',
    healthScore: 2,
    active: true,
    accentColor: 'violet',
    metrics: [
      { label: 'WCAG AA 达标', value: '98.5%', trend: 'up' },
      { label: '键盘阻断项', value: '0', trend: 'neutral' },
    ],
    aliases: [
      'a11y',
      'accessibility',
      'up1trh_f8hw',
      'ensure web accessibility',
      'web accessibility',
      '无障碍体验官',
    ],
  },
  {
    loopId: '6q03Q_Kh-H4',
    roleId: 'perf',
    employeeCode: '007',
    name: '疯狂性能专家',
    shortName: '疯狂性能专家',
    roleGroup: 'specialized',
    department: '性能专项门禁',
    roleTitle: 'LCP 性能门禁',
    responsibility:
      '监控 LCP/INP、并发调度延迟与前端包体体积，自动定位并修复性能瓶颈。',
    autonomyLevel: 'CREATE_ASSETS',
    healthScore: 1,
    active: true,
    accentColor: 'cyan',
    metrics: [
      { label: '调度 P95 延迟', value: '14.2ms', trend: 'down' },
      { label: '首屏 JS 体积', value: '118KB', trend: 'down' },
    ],
    aliases: [
      'perf',
      'performance',
      '6q03q_kh-h4',
      'optimize system performance',
      '疯狂性能专家',
    ],
  },
  {
    loopId: 'Z5RnqIOqgY4',
    roleId: 'security',
    employeeCode: '008',
    name: '前台',
    shortName: '前台',
    roleGroup: 'specialized',
    department: '安全专项门禁',
    roleTitle: '前台接待 · 安全门禁',
    responsibility:
      '担任入口接待前台与安全门禁守护，扫描依赖漏洞、权限边界、CSP 策略与输入校验，保障零高危漏洞与零阻断告警。',
    autonomyLevel: 'CREATE_SUGGESTIONS',
    healthScore: 2,
    active: true,
    accentColor: 'amber',
    metrics: [
      { label: '高危 CVE 数', value: '0', trend: 'neutral' },
      { label: '安全门禁通过', value: '100%', trend: 'up' },
    ],
    aliases: [
      'security',
      'sec',
      'z5rnqioqgy4',
      'harden application security',
      '前台',
      '保安',
    ],
  },
] as const;

export const TEMP_COLLABORATOR_ROSTER: readonly TempCollaboratorRosterEntry[] = [
  {
    id: 'temp-dev-engineer',
    roleId: 'dev-eng',
    employeeCode: '009',
    name: '研发工程师',
    aliases: ['dev-eng', 'temp-dev-engineer'],
  },
  {
    id: 'temp-test-engineer',
    roleId: 'qa-eng',
    employeeCode: '010',
    name: '测试工程师',
    aliases: ['qa-eng', 'temp-test-engineer'],
  },
  {
    id: 'temp-ops-engineer',
    roleId: 'ops',
    employeeCode: '011',
    name: '运维工程师',
    aliases: ['ops', 'temp-ops-engineer'],
  },
] as const;

export const PERMANENT_LOOP_IDS: readonly string[] = PERMANENT_LOOP_ROSTER.map(
  (entry) => entry.loopId,
);

export const ROSTER_ROLE_TO_LOOP_ID: Partial<Record<CanonicalRoleId, string>> =
  Object.fromEntries(
    PERMANENT_LOOP_ROSTER.map((entry) => [entry.roleId, entry.loopId]),
  ) as Partial<Record<CanonicalRoleId, string>>;

export const ROSTER_LOOP_ID_TO_ROLE_ID: Record<string, CanonicalRoleId> = {
  ...Object.fromEntries(
    PERMANENT_LOOP_ROSTER.map((entry) => [entry.loopId, entry.roleId]),
  ),
  ...Object.fromEntries(
    TEMP_COLLABORATOR_ROSTER.map((entry) => [entry.id, entry.roleId]),
  ),
} as Record<string, CanonicalRoleId>;

export const ROSTER_ROLE_ID_ALIASES: Record<string, CanonicalRoleId> = {
  ...Object.fromEntries(
    PERMANENT_LOOP_ROSTER.flatMap((entry) =>
      [
        entry.roleId.toLowerCase(),
        entry.loopId.toLowerCase(),
        ...entry.aliases.map((alias) => alias.toLowerCase()),
      ].map((key) => [key, entry.roleId] as const),
    ),
  ),
  ...Object.fromEntries(
    TEMP_COLLABORATOR_ROSTER.flatMap((entry) =>
      [
        entry.roleId.toLowerCase(),
        entry.id.toLowerCase(),
        ...entry.aliases.map((alias) => alias.toLowerCase()),
      ].map((key) => [key, entry.roleId] as const),
    ),
  ),
} as Record<string, CanonicalRoleId>;

export const ROSTER_ROLE_DISPLAY_NAMES: Record<CanonicalRoleId, string> = {
  ...Object.fromEntries(
    PERMANENT_LOOP_ROSTER.map((entry) => [entry.roleId, entry.name]),
  ),
  ...Object.fromEntries(
    TEMP_COLLABORATOR_ROSTER.map((entry) => [entry.roleId, entry.name]),
  ),
} as Record<CanonicalRoleId, string>;

export const ROSTER_EMPLOYEE_CODES: Record<string, string> = {
  ...Object.fromEntries(
    PERMANENT_LOOP_ROSTER.flatMap((entry) => [
      [entry.loopId, entry.employeeCode] as const,
      [entry.roleId, entry.employeeCode] as const,
    ]),
  ),
  ...Object.fromEntries(
    TEMP_COLLABORATOR_ROSTER.flatMap((entry) => [
      [entry.id, entry.employeeCode] as const,
      [entry.roleId, entry.employeeCode] as const,
    ]),
  ),
};

const ROSTER_EMPLOYEE_CODES_MAP = new Map<string, string>(
  Object.entries(ROSTER_EMPLOYEE_CODES),
);

export function getRoleEmployeeCode(idOrRoleId: string): string | undefined {
  return ROSTER_EMPLOYEE_CODES_MAP.get(idOrRoleId);
}

export const ROSTER_OWNER_LOOKUP: Record<string, RosterWorkflowOwner> =
  Object.fromEntries(
    PERMANENT_LOOP_ROSTER.map((entry) => [
      entry.loopId,
      {
        loopId: entry.loopId,
        name: entry.name,
        department: entry.department,
        roleTitle: entry.roleTitle,
      },
    ]),
  );

const FORBIDDEN_PROTOTYPE_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

export function isForbiddenPrototypeKey(key: string): boolean {
  return FORBIDDEN_PROTOTYPE_KEYS.has(key);
}

const ROSTER_LOOP_ID_TO_ROLE_ID_MAP = new Map<string, CanonicalRoleId>(
  Object.entries(ROSTER_LOOP_ID_TO_ROLE_ID),
);

const ROSTER_ROLE_ID_ALIASES_MAP = new Map<string, CanonicalRoleId>(
  Object.entries(ROSTER_ROLE_ID_ALIASES),
);

export function normalizeCanonicalRoleId(
  value: unknown,
): CanonicalRoleId | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const byLoopId = ROSTER_LOOP_ID_TO_ROLE_ID_MAP.get(trimmed);
  if (byLoopId !== undefined) {
    return byLoopId;
  }
  return ROSTER_ROLE_ID_ALIASES_MAP.get(trimmed.toLowerCase());
}
