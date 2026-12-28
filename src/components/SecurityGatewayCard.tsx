import { memo } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { SHOW_GITHUB_UI } from '../config/features';
import {
  formatRelativeTime,
  selectFeaturedWorkflowRuns,
} from '../services/github';
import { LOOP_ID_TO_ROLE_ID } from '../services/workflowState';
import type {
  GitHubDataSource,
  GitHubRunConclusion,
  GitHubWorkflowRun,
} from '../types/github';
import type { LoopAgent } from '../types/stitch';
import type {
  GatewayCheckStatus,
  WorkflowGatewayTelemetry,
} from '../types/workflow';
import { isSafeHttpUrl } from '../utils/storage';
import { BentoCard } from './BentoCard';

interface SecurityGatewayCardProps {
  specializedLoops: LoopAgent[];
  selectedLoopId: string | 'ALL';
  gateway?: WorkflowGatewayTelemetry | null;
  workflowRuns?: GitHubWorkflowRun[];
  githubSource?: GitHubDataSource;
  githubLoading?: boolean;
  highlighted?: boolean;
  onSelectLoop: (loopId: string) => void;
}

const CONCLUSION_META: Record<
  GitHubRunConclusion,
  { label: string; tone: 'emerald' | 'red' | 'cyan' | 'amber' }
> = {
  success: { label: '通过', tone: 'emerald' },
  failure: { label: '失败', tone: 'red' },
  in_progress: { label: '运行中', tone: 'cyan' },
  queued: { label: '排队中', tone: 'amber' },
  cancelled: { label: '已取消', tone: 'amber' },
  skipped: { label: '已跳过', tone: 'amber' },
  neutral: { label: '完成', tone: 'cyan' },
};

function RunConclusionIcon({ conclusion }: { conclusion: GitHubRunConclusion }) {
  switch (conclusion) {
    case 'success':
      return <CheckCircle2 size={13} className="text-emerald" aria-hidden="true" />;
    case 'failure':
      return <XCircle size={13} className="text-red" aria-hidden="true" />;
    case 'in_progress':
      return (
        <Loader2 size={13} className="text-cyan spin-icon" aria-hidden="true" />
      );
    default:
      return <Clock size={13} className="text-amber" aria-hidden="true" />;
  }
}

function GatewayStatusIcon({
  status,
  passTone,
}: {
  status: GatewayCheckStatus;
  passTone: 'emerald' | 'cyan';
}) {
  switch (status) {
    case 'pass':
      return (
        <CheckCircle2
          size={14}
          className={passTone === 'emerald' ? 'text-emerald' : 'text-cyan'}
          aria-hidden="true"
        />
      );
    case 'warn':
      return <AlertTriangle size={14} className="text-amber" aria-hidden="true" />;
    case 'fail':
      return <XCircle size={14} className="text-red" aria-hidden="true" />;
    default:
      return <Clock size={14} className="text-muted" aria-hidden="true" />;
  }
}

function getGatewayToneClass(
  status: GatewayCheckStatus,
  passTone: 'emerald' | 'cyan',
): string {
  switch (status) {
    case 'pass':
      return passTone;
    case 'warn':
      return 'amber';
    case 'fail':
      return 'red';
    default:
      return 'neutral';
  }
}

function getGatewayStatusLabel(status: GatewayCheckStatus): string {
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

export const SecurityGatewayCard = memo(function SecurityGatewayCard({
  specializedLoops,
  selectedLoopId,
  gateway = null,
  workflowRuns = [],
  githubSource = 'demo',
  githubLoading = false,
  highlighted = false,
  onSelectLoop,
}: SecurityGatewayCardProps) {
  const featuredRuns = selectFeaturedWorkflowRuns(workflowRuns);

  const wcagStatus: GatewayCheckStatus = gateway?.wcag?.status ?? 'pending';
  const wcagDisplay =
    wcagStatus === 'pending'
      ? '待同步'
      : gateway?.wcag?.summary ??
        (typeof gateway?.wcag?.complianceRate === 'number'
          ? `${gateway.wcag.complianceRate}% · ${getGatewayStatusLabel(wcagStatus)}`
          : getGatewayStatusLabel(wcagStatus));

  const secStatus: GatewayCheckStatus = gateway?.security?.status ?? 'pending';
  const secDisplay =
    secStatus === 'pending'
      ? '待同步'
      : gateway?.security?.summary ??
        (typeof gateway?.security?.blockingAlerts === 'number'
          ? `${gateway.security.blockingAlerts} 阻断告警`
          : getGatewayStatusLabel(secStatus));

  const headingSuffix =
    secStatus !== 'pending' && typeof gateway?.security?.blockingAlerts === 'number'
      ? `${gateway.security.blockingAlerts} 阻断告警`
      : secStatus !== 'pending'
        ? getGatewayStatusLabel(secStatus)
        : '待同步';

  return (
    <BentoCard
      className="bento-cell-gateway"
      highlighted={highlighted}
      ariaLabelledBy="gateway-card-heading"
    >
      <div className="bento-header compact">
        <div>
          <div className="bento-eyebrow">
            <ShieldCheck size={13} className="text-emerald" aria-hidden="true" />
            <span className="text-emerald">GATEWAY &amp; CI TELEMETRY</span>
          </div>
          <h2 id="gateway-card-heading" className="bento-title-sm">
            安全与无障碍门禁 · {headingSuffix}
          </h2>
        </div>
      </div>

      <div className="gateway-checks-stack">
        <div className="gateway-check-row">
          <span className="gateway-check-label">
            <GatewayStatusIcon status={wcagStatus} passTone="emerald" />
            WCAG 2.1 AA 合规率
          </span>
          <span
            className={`gateway-status-tag ${getGatewayToneClass(wcagStatus, 'emerald')} mono-value`}
            data-testid="gateway-wcag-status"
          >
            {wcagDisplay}
          </span>
        </div>

        <div className="gateway-check-row">
          <span className="gateway-check-label">
            <GatewayStatusIcon status={secStatus} passTone="cyan" />
            零高危漏洞扫描
          </span>
          <span
            className={`gateway-status-tag ${getGatewayToneClass(secStatus, 'cyan')} mono-value`}
            data-testid="gateway-security-status"
          >
            {secDisplay}
          </span>
        </div>
      </div>

      {/* GitHub Actions CI Telemetry */}
      <div
        className="gateway-ci-section"
        data-testid="github-ci-telemetry"
      >
        <div className="gateway-ci-header">
          <span className="gateway-loops-heading">
            <Activity size={12} className="text-cyan" aria-hidden="true" />
            <span>
              {SHOW_GITHUB_UI ? 'GitHub Actions 遥测' : '自动流水线遥测'}
            </span>
          </span>
          <span className="gateway-source-tag mono-value">
            {githubLoading
              ? '同步中'
              : githubSource === 'live'
                ? 'LIVE'
                : 'DEMO'}
          </span>
        </div>

        <div
          className="gateway-ci-list"
          role="list"
          aria-label={
            SHOW_GITHUB_UI ? 'GitHub Actions 运行记录' : '自动流水线运行记录'
          }
        >
          {featuredRuns.map((run) => {
            const meta = CONCLUSION_META[run.conclusion];
            const safeRunUrl = isSafeHttpUrl(run.url);
            return (
              <div
                key={run.id}
                role="listitem"
                className="gateway-ci-row"
              >
                <div className="gateway-ci-main">
                  <RunConclusionIcon conclusion={run.conclusion} />
                  <span className="gateway-ci-name" title={run.name}>
                    {run.name}
                  </span>
                </div>
                <div className="gateway-ci-meta">
                  <span className="gateway-ci-time">
                    {formatRelativeTime(run.updatedAt)}
                  </span>
                  <span className={`ci-run-conclusion tone-${meta.tone} mono-value`}>
                    {meta.label}
                  </span>
                  {SHOW_GITHUB_UI && safeRunUrl && (
                    <a
                      href={run.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="gateway-ci-link"
                      aria-label={`在 GitHub Actions 查看 ${run.name} 运行日志`}
                      title="打开 GitHub Actions 运行记录"
                    >
                      <ExternalLink size={11} aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="gateway-loops-section">
        <div className="gateway-loops-heading">专项巡检岗位状态</div>
        <div className="gateway-loops-pills">
          {specializedLoops.map((loop) => {
            const isSelected = selectedLoopId === loop.id;
            const canonicalRole = LOOP_ID_TO_ROLE_ID[loop.id];
            const loopGatewayEntry =
              (canonicalRole ? gateway?.loops?.[canonicalRole] : undefined) ??
              gateway?.loops?.[loop.id];
            const pillValue =
              loopGatewayEntry?.value ??
              (canonicalRole === 'a11y' && wcagStatus !== 'pending'
                ? typeof gateway?.wcag?.complianceRate === 'number'
                  ? `${gateway.wcag.complianceRate}%`
                  : getGatewayStatusLabel(wcagStatus)
                : canonicalRole === 'security' && secStatus !== 'pending'
                  ? typeof gateway?.security?.blockingAlerts === 'number'
                    ? `${gateway.security.blockingAlerts} 告警`
                    : getGatewayStatusLabel(secStatus)
                  : '待同步');

            return (
              <button
                key={loop.id}
                type="button"
                className={`gateway-loop-btn${isSelected ? ' is-selected' : ''}`}
                aria-pressed={isSelected}
                onClick={() => onSelectLoop(loop.id)}
              >
                <span
                  className={`node-status-dot accent-${loop.accentColor}`}
                  aria-hidden="true"
                />
                <span className="gateway-loop-name">{loop.shortName}</span>
                <span
                  className="gateway-loop-val mono-value"
                  data-testid={`gateway-loop-val-${loop.id}`}
                >
                  {pillValue}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </BentoCard>
  );
});
