import {
  Activity,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  formatRelativeTime,
  selectFeaturedWorkflowRuns,
} from '../services/github';
import type {
  GitHubDataSource,
  GitHubRunConclusion,
  GitHubWorkflowRun,
} from '../types/github';
import type { LoopAgent } from '../types/stitch';
import { isSafeHttpUrl } from '../utils/storage';
import { BentoCard } from './BentoCard';

interface SecurityGatewayCardProps {
  specializedLoops: LoopAgent[];
  selectedLoopId: string | 'ALL';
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

export function SecurityGatewayCard({
  specializedLoops,
  selectedLoopId,
  workflowRuns = [],
  githubSource = 'demo',
  githubLoading = false,
  highlighted = false,
  onSelectLoop,
}: SecurityGatewayCardProps) {
  const featuredRuns = selectFeaturedWorkflowRuns(workflowRuns);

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
            安全与无障碍门禁 · 0 阻断告警
          </h2>
        </div>
      </div>

      <div className="gateway-checks-stack">
        <div className="gateway-check-row">
          <span className="gateway-check-label">
            <CheckCircle2 size={14} className="text-emerald" aria-hidden="true" />
            WCAG 2.1 AA 合规率
          </span>
          <span className="gateway-status-tag emerald mono-value">
            98.5% · 通过
          </span>
        </div>

        <div className="gateway-check-row">
          <span className="gateway-check-label">
            <CheckCircle2 size={14} className="text-cyan" aria-hidden="true" />
            零高危漏洞扫描
          </span>
          <span className="gateway-status-tag cyan mono-value">
            0 阻断告警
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
            <span>GitHub Actions 遥测</span>
          </span>
          <span className="gateway-source-tag mono-value">
            {githubLoading
              ? '同步中'
              : githubSource === 'live'
                ? 'LIVE'
                : 'DEMO'}
          </span>
        </div>

        <div className="gateway-ci-list" role="list" aria-label="GitHub Actions 运行记录">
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
                  {safeRunUrl && (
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
        <div className="gateway-loops-heading">专项巡检 Loop 状态</div>
        <div className="gateway-loops-pills">
          {specializedLoops.map((loop) => {
            const isSelected = selectedLoopId === loop.id;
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
                <span className="gateway-loop-val mono-value">
                  {loop.metrics[0]?.value ?? '正常'}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </BentoCard>
  );
}
