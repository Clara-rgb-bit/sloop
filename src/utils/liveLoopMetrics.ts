import { SHOW_GITHUB_UI } from '../config/features';
import { LOOP_ID_TO_ROLE_ID, isRoleStateFresh } from '../services/workflowState';
import type {
  GitHubDataSource,
  GitHubPullRequest,
  GitHubWorkflowRun,
} from '../types/github';
import type { KanbanTask, LoopAgent, LoopMetric } from '../types/stitch';
import type {
  GatewayCheckStatus,
  ResolvedWorkflowState,
  WorkflowGatewayTelemetry,
} from '../types/workflow';
import { getHealthMeta } from './metrics';

export interface DerivedLoopTelemetry {
  healthScore: number | null;
  healthLabel: string;
  healthTone: 'excellent' | 'healthy' | 'neutral' | 'warning' | 'critical';
  metrics: LoopMetric[];
  isLiveTelemetry: boolean;
}

export interface DeriveLiveLoopTelemetryInput {
  loop: LoopAgent;
  githubSource: GitHubDataSource;
  pulls: GitHubPullRequest[];
  workflowRuns: GitHubWorkflowRun[];
  tasks: KanbanTask[];
  workflow?: ResolvedWorkflowState | null;
}

function gatewayStatusLabel(status?: GatewayCheckStatus): string {
  switch (status) {
    case 'pass':
      return '通过';
    case 'warn':
      return '告警';
    case 'fail':
      return '阻断';
    default:
      return '待同步';
  }
}

function gatewayStatusToHealthScore(
  status?: GatewayCheckStatus,
): number | null {
  switch (status) {
    case 'pass':
      return 3;
    case 'warn':
      return 0;
    case 'fail':
      return -2;
    default:
      return null;
  }
}

function computeCiPassRate(runs: GitHubWorkflowRun[]): {
  rate: number | null;
  passing: number;
  total: number;
  hasFailure: boolean;
} {
  const concluded = runs.filter(
    (r) =>
      r.conclusion === 'success' ||
      r.conclusion === 'failure' ||
      r.conclusion === 'cancelled',
  );
  const passing = runs.filter((r) => r.conclusion === 'success').length;
  const total = concluded.length;
  const hasFailure = runs.some((r) => r.conclusion === 'failure');
  if (total === 0) {
    return { rate: null, passing: 0, total: 0, hasFailure };
  }
  return {
    rate: Math.round((passing / total) * 100),
    passing,
    total,
    hasFailure,
  };
}

function healthScoreFromCi(
  rate: number | null,
  hasFailure: boolean,
): number | null {
  if (rate === null) return null;
  if (rate >= 95 && !hasFailure) return 3;
  if (rate >= 80) return 2;
  if (rate >= 60) return 1;
  if (rate >= 40) return 0;
  return -2;
}

/**
 * Derives per-Loop health and metrics.
 * - In offline demo mode (`githubSource !== 'live'`), preserves `SEED_LOOPS` values.
 * - In live mode (`githubSource === 'live'`), derives metrics strictly from live GitHub PRs,
 *   Actions runs, live tasks, and `/api/workflow` role/gateway telemetry, falling back to
 *   `"待同步"` whenever telemetry is absent (zero hardcoded SEED_LOOPS numbers).
 */
export function deriveLiveLoopTelemetry({
  loop,
  githubSource,
  pulls,
  workflowRuns,
  tasks,
  workflow,
}: DeriveLiveLoopTelemetryInput): DerivedLoopTelemetry {
  if (githubSource !== 'live') {
    const meta = getHealthMeta(loop.healthScore);
    return {
      healthScore: loop.healthScore,
      healthLabel: meta.label,
      healthTone: meta.tone,
      metrics: loop.metrics,
      isLiveTelemetry: false,
    };
  }

  const canonicalRole = LOOP_ID_TO_ROLE_ID[loop.id];
  const roleState = canonicalRole ? workflow?.roles?.[canonicalRole] : undefined;
  const freshRole = roleState && isRoleStateFresh(roleState) ? roleState : undefined;
  const gateway = workflow?.gateway ?? null;

  // Only count live GitHub/workflow tasks (never local drafts) for live Loop telemetry
  const loopTasks = tasks.filter(
    (t) => t.loopId === loop.id && !t.isLocalDraft,
  );
  const loopOpenPrCount = loopTasks.filter(
    (t) =>
      t.pipeline?.prNumber &&
      (t.pipeline.prStatus === 'open' ||
        t.pipeline.prStatus === 'draft' ||
        t.pipeline.prStatus === 'changes_requested'),
  ).length;
  const loopMergedPrCount = loopTasks.filter(
    (t) => t.pipeline?.prNumber && t.pipeline.prStatus === 'merged',
  ).length;
  const totalOpenPrs = pulls.filter((p) => p.state === 'OPEN').length;
  const totalMergedPrs = pulls.filter((p) => p.state === 'MERGED').length;
  const ci = computeCiPassRate(workflowRuns);

  const roleStatusMetricValue = freshRole
    ? `${freshRole.stageLabel} · ${freshRole.progress}%`
    : '待同步';

  let healthScore: number | null = null;
  let metrics: LoopMetric[];

  switch (loop.id) {
    case 'Up1trh_F8Hw': {
      // Web Accessibility Loop
      const wcag = gateway?.wcag;
      const loopEntry = gateway?.loops?.a11y ?? gateway?.loops?.[loop.id];
      const wcagVal =
        loopEntry?.value ??
        (wcag && wcag.status !== 'pending'
          ? typeof wcag.complianceRate === 'number'
            ? `${wcag.complianceRate}%`
            : wcag.summary ?? gatewayStatusLabel(wcag.status)
          : '待同步');
      const gateStateVal = wcag ? gatewayStatusLabel(wcag.status) : '待同步';
      healthScore = gatewayStatusToHealthScore(
        loopEntry?.status ?? wcag?.status,
      );
      metrics = [
        { label: 'WCAG AA 合规', value: wcagVal },
        { label: '门禁状态', value: gateStateVal },
        { label: '实时角色进度', value: roleStatusMetricValue },
      ];
      break;
    }

    case '6q03Q_Kh-H4': {
      // Performance Loop
      const loopEntry = gateway?.loops?.perf ?? gateway?.loops?.[loop.id];
      const perfVal = loopEntry?.value ?? '待同步';
      const perfGateVal = loopEntry ? gatewayStatusLabel(loopEntry.status) : '待同步';
      healthScore =
        gatewayStatusToHealthScore(loopEntry?.status) ??
        healthScoreFromCi(ci.rate, ci.hasFailure);
      metrics = [
        { label: '性能门禁遥测', value: perfVal },
        { label: '门禁状态', value: perfGateVal },
        { label: '实时角色进度', value: roleStatusMetricValue },
      ];
      break;
    }

    case 'Z5RnqIOqgY4': {
      // Security Loop
      const sec = gateway?.security;
      const loopEntry = gateway?.loops?.security ?? gateway?.loops?.[loop.id];
      const secVal =
        loopEntry?.value ??
        (sec && sec.status !== 'pending'
          ? typeof sec.blockingAlerts === 'number'
            ? `${sec.blockingAlerts} 阻断告警`
            : sec.summary ?? gatewayStatusLabel(sec.status)
          : '待同步');
      const highVulnVal =
        sec && typeof sec.highVulnCount === 'number'
          ? `${sec.highVulnCount} 高危`
          : '待同步';
      healthScore = gatewayStatusToHealthScore(
        loopEntry?.status ?? sec?.status,
      );
      metrics = [
        { label: '安全门禁', value: secVal },
        { label: '高危漏洞', value: highVulnVal },
        { label: '实时角色进度', value: roleStatusMetricValue },
      ];
      break;
    }

    case 'nOMWV1Hacco': {
      // Clara Coordinator
      const activeRoleCount = Object.values(workflow?.roles ?? {}).filter(
        (r) => isRoleStateFresh(r) && r.stage !== 'idle',
      ).length;
      healthScore = healthScoreFromCi(ci.rate, ci.hasFailure);
      metrics = [
        {
          label: '仓库 PR 状态',
          value:
            pulls.length > 0
              ? `${totalOpenPrs} Open / ${totalMergedPrs} Merged`
              : '待同步',
        },
        {
          label: 'CI 通过率',
          value: ci.rate !== null ? `${ci.rate}% (${ci.passing}/${ci.total})` : '待同步',
        },
        {
          label: '活跃协同角色',
          value: activeRoleCount > 0 ? `${activeRoleCount} 角色同步中` : '待同步',
        },
      ];
      break;
    }

    case 'KLtMgzvhtP8': {
      // Test Lead
      healthScore = healthScoreFromCi(ci.rate, ci.hasFailure);
      metrics = [
        {
          label: SHOW_GITHUB_UI ? 'Actions 通过率' : '流水线通过率',
          value: ci.rate !== null ? `${ci.rate}% (${ci.passing}/${ci.total})` : '待同步',
        },
        {
          label: '关联 PR',
          value:
            loopOpenPrCount + loopMergedPrCount > 0
              ? `${loopOpenPrCount} Open / ${loopMergedPrCount} Merged`
              : '待同步',
        },
        { label: '实时角色进度', value: roleStatusMetricValue },
      ];
      break;
    }

    default: {
      // Dev Lead, PM, Artist, etc.
      healthScore =
        loopOpenPrCount + loopMergedPrCount > 0 || freshRole
          ? healthScoreFromCi(ci.rate, ci.hasFailure)
          : null;
      metrics = [
        {
          label: '关联实时 PR',
          value:
            loopOpenPrCount + loopMergedPrCount > 0
              ? `${loopOpenPrCount} Open / ${loopMergedPrCount} Merged`
              : '待同步',
        },
        {
          label: '实时任务数',
          value: loopTasks.length > 0 ? `${loopTasks.length} 项` : '待同步',
        },
        { label: '实时角色进度', value: roleStatusMetricValue },
      ];
      break;
    }
  }

  if (healthScore === null) {
    return {
      healthScore: null,
      healthLabel: '待同步',
      healthTone: 'neutral',
      metrics,
      isLiveTelemetry: true,
    };
  }

  const meta = getHealthMeta(healthScore);
  return {
    healthScore,
    healthLabel: meta.label,
    healthTone: meta.tone,
    metrics,
    isLiveTelemetry: true,
  };
}

export interface GateTerminalPill {
  loopId: string;
  x: number;
  y: number;
  label: string;
  shortMetric: string;
  accent: 'emerald' | 'cyan' | 'violet';
}

const DEMO_GATE_TERMINALS: GateTerminalPill[] = [
  {
    loopId: 'Up1trh_F8Hw',
    x: 56,
    y: 93,
    label: 'Web Accessibility · WCAG AA ✓',
    shortMetric: 'WCAG AA',
    accent: 'emerald',
  },
  {
    loopId: '6q03Q_Kh-H4',
    x: 76,
    y: 84,
    label: 'Performance · LCP 0.8s',
    shortMetric: 'LCP 0.8s',
    accent: 'cyan',
  },
  {
    loopId: 'Z5RnqIOqgY4',
    x: 90,
    y: 93,
    label: 'Security · 0 告警',
    shortMetric: '0 告警',
    accent: 'violet',
  },
];

/**
 * Resolves the 3 quality gate terminal pills for the 2.5D fallback stage.
 * In live mode, always renders real `workflow.gateway` telemetry or `"待同步"`
 * instead of hardcoded `GATE_TERMINALS` strings.
 */
export function resolveGateTerminalPills(
  gateway: WorkflowGatewayTelemetry | null | undefined,
  githubSource: GitHubDataSource = 'demo',
): GateTerminalPill[] {
  if (githubSource !== 'live' && !gateway) {
    return DEMO_GATE_TERMINALS;
  }

  const wcag = gateway?.wcag;
  const a11yLoop = gateway?.loops?.a11y ?? gateway?.loops?.['Up1trh_F8Hw'];
  const a11yValue =
    a11yLoop?.value ??
    (wcag && wcag.status !== 'pending'
      ? wcag.summary ??
        (typeof wcag.complianceRate === 'number'
          ? `WCAG ${wcag.complianceRate}%`
          : gatewayStatusLabel(wcag.status))
      : '待同步');

  const perfLoop = gateway?.loops?.perf ?? gateway?.loops?.['6q03Q_Kh-H4'];
  const perfValue = perfLoop?.value ?? '待同步';

  const sec = gateway?.security;
  const secLoop = gateway?.loops?.security ?? gateway?.loops?.['Z5RnqIOqgY4'];
  const secValue =
    secLoop?.value ??
    (sec && sec.status !== 'pending'
      ? sec.summary ??
        (typeof sec.blockingAlerts === 'number'
          ? `${sec.blockingAlerts} 告警`
          : gatewayStatusLabel(sec.status))
      : '待同步');

  return [
    {
      loopId: 'Up1trh_F8Hw',
      x: 56,
      y: 93,
      label: `Web Accessibility · ${a11yValue}`,
      shortMetric: a11yValue,
      accent: 'emerald',
    },
    {
      loopId: '6q03Q_Kh-H4',
      x: 76,
      y: 84,
      label: `Performance · ${perfValue}`,
      shortMetric: perfValue,
      accent: 'cyan',
    },
    {
      loopId: 'Z5RnqIOqgY4',
      x: 90,
      y: 93,
      label: `Security · ${secValue}`,
      shortMetric: secValue,
      accent: 'violet',
    },
  ];
}
