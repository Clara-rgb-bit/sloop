import {
  Activity,
  Bot,
  ChevronDown,
  ChevronUp,
  GitPullRequest,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import type { OverviewMetricsData } from '../utils/metrics';
import { handleSpotlightMouseMove } from '../utils/spotlight';

interface OverviewMetricsProps {
  metrics: OverviewMetricsData;
  isExpanded: boolean;
  onToggleExpand: () => void;
}

export function OverviewMetrics({
  metrics,
  isExpanded,
  onToggleExpand,
}: OverviewMetricsProps) {
  const {
    activeLoops,
    totalLoops,
    inProgressTasks,
    totalTasks,
    doneTasks,
    codingTasksCount,
    openPrCount,
    mergedPrCount,
    passingCiCount,
    totalCiPipelines,
    avgHealthScore,
    healthStatusLabel,
    healthTone,
    autonomyDistribution,
  } = metrics;

  const formattedScore =
    avgHealthScore > 0 ? `+${avgHealthScore}` : `${avgHealthScore}`;

  const autonomyItems = [
    {
      key: 'SUBMIT_ASSETS' as const,
      label: '自动提交',
      count: autonomyDistribution.SUBMIT_ASSETS,
      color: '#10B981',
    },
    {
      key: 'CREATE_ASSETS' as const,
      label: '草稿产出',
      count: autonomyDistribution.CREATE_ASSETS,
      color: '#06B6D4',
    },
    {
      key: 'CREATE_SUGGESTIONS' as const,
      label: '建议生成',
      count: autonomyDistribution.CREATE_SUGGESTIONS,
      color: '#F59E0B',
    },
  ];

  return (
    <section
      className="hero-overview-section"
      aria-labelledby="overview-heading"
    >
      <div className="section-header">
        <div className="section-title-group">
          <h2 id="overview-heading" className="section-title">
            全局研发概览
          </h2>
          <p className="section-desc">
            实时聚合 <span className="tabular-nums">{totalLoops}</span> 个
            Stitch Loop 的运行健康度、交付吞吐与自主权限分布
          </p>
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-sm"
          aria-expanded={isExpanded}
          aria-controls="overview-kpi-region"
          onClick={onToggleExpand}
        >
          {isExpanded ? (
            <>
              <ChevronUp size={14} aria-hidden="true" />
              收起概览带
            </>
          ) : (
            <>
              <ChevronDown size={14} aria-hidden="true" />
              展开概览带
            </>
          )}
        </button>
      </div>

      {isExpanded ? (
        <div id="overview-kpi-region" className="kpi-grid">
          <article
            className="kpi-card spotlight-card"
            onMouseMove={handleSpotlightMouseMove}
          >
            <div className="kpi-top">
              <span className="kpi-label">活跃 Loop 数</span>
              <span className="kpi-icon kpi-icon-cyan" aria-hidden="true">
                <Bot size={15} />
              </span>
            </div>
            <div className="kpi-value-row">
              <span
                className="kpi-value tabular-nums"
                data-testid="kpi-active-loops"
              >
                {activeLoops}/{totalLoops}
              </span>
              <span className="badge badge-passed">在线就绪</span>
            </div>
            <span className="kpi-sub">覆盖统筹、管理与统筹层及 3 个专项</span>
          </article>

          <article
            className="kpi-card spotlight-card"
            onMouseMove={handleSpotlightMouseMove}
          >
            <div className="kpi-top">
              <span className="kpi-label">进行中任务数</span>
              <span className="kpi-icon kpi-icon-cyan" aria-hidden="true">
                <Layers size={15} />
              </span>
            </div>
            <div className="kpi-value-row">
              <span
                className="kpi-value tabular-nums"
                data-testid="kpi-in-progress"
              >
                {inProgressTasks}
              </span>
              <span className="kpi-sub tabular-nums">/ {totalTasks} 总任务</span>
            </div>
            <span className="kpi-sub">
              已完成闭环 <strong className="tabular-nums">{doneTasks}</strong> 项
            </span>
          </article>

          <article
            className="kpi-card spotlight-card"
            onMouseMove={handleSpotlightMouseMove}
          >
            <div className="kpi-top">
              <span className="kpi-label">编码任务与 PR</span>
              <span className="kpi-icon kpi-icon-cyan" aria-hidden="true">
                <GitPullRequest size={15} />
              </span>
            </div>
            <div className="kpi-value-row">
              <span
                className="kpi-value tabular-nums"
                data-testid="kpi-coding-tasks"
              >
                {codingTasksCount}
              </span>
              <span className="badge badge-open">
                <span className="ci-pulse-dot" aria-hidden="true" />
                <span className="tabular-nums">{openPrCount}</span> 进行中 PR
              </span>
            </div>
            <span className="kpi-sub tabular-nums">
              已合入 {mergedPrCount} 个 · CI 全绿 {passingCiCount}/
              {totalCiPipelines}
            </span>
          </article>

          <article
            className="kpi-card spotlight-card"
            onMouseMove={handleSpotlightMouseMove}
          >
            <div className="kpi-top">
              <span className="kpi-label">团队整体健康度</span>
              <span className="kpi-icon kpi-icon-emerald" aria-hidden="true">
                <Activity size={15} />
              </span>
            </div>
            <div className="kpi-value-row">
              <span
                className="kpi-value tabular-nums"
                data-testid="kpi-avg-health"
              >
                {formattedScore}
              </span>
              <span className={`badge badge-${healthTone}`}>
                {healthStatusLabel}
              </span>
            </div>
            <span className="kpi-sub">
              评分范围 -3 至 +3（跨{' '}
              <span className="tabular-nums">{totalLoops}</span> 个 Loop 均值）
            </span>
          </article>

          <article
            className="kpi-card spotlight-card"
            onMouseMove={handleSpotlightMouseMove}
          >
            <div className="kpi-top">
              <span className="kpi-label">自主级别分布</span>
              <span className="kpi-icon kpi-icon-amber" aria-hidden="true">
                <ShieldCheck size={15} />
              </span>
            </div>
            <div className="autonomy-bars">
              {autonomyItems.map((item) => {
                const pct =
                  totalLoops > 0
                    ? Math.round((item.count / totalLoops) * 100)
                    : 0;
                return (
                  <div className="autonomy-row" key={item.key}>
                    <span>{item.label}</span>
                    <div className="autonomy-track" aria-hidden="true">
                      <div
                        className="autonomy-fill"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: item.color,
                        }}
                      />
                    </div>
                    <strong className="tabular-nums">{item.count}</strong>
                  </div>
                );
              })}
            </div>
          </article>
        </div>
      ) : (
        <div
          id="overview-kpi-region"
          className="overview-compact-bar"
          data-testid="overview-compact-bar"
        >
          <span className="compact-metric">
            <span className="compact-label">活跃 Loop</span>
            <strong className="tabular-nums" data-testid="kpi-active-loops">
              {activeLoops}/{totalLoops}
            </strong>
          </span>
          <span className="compact-divider" aria-hidden="true" />
          <span className="compact-metric">
            <span className="compact-label">进行中</span>
            <strong className="tabular-nums" data-testid="kpi-in-progress">
              {inProgressTasks}
            </strong>
            <span className="compact-sub tabular-nums">
              /{totalTasks}（已完成 {doneTasks}）
            </span>
          </span>
          <span className="compact-divider" aria-hidden="true" />
          <span className="compact-metric">
            <span className="ci-pulse-dot" aria-hidden="true" />
            <span className="compact-label">PR / CI</span>
            <strong className="tabular-nums">
              {openPrCount} Open · {passingCiCount}/{totalCiPipelines} 全绿
            </strong>
          </span>
          <span className="compact-divider" aria-hidden="true" />
          <span className="compact-metric">
            <span className="compact-label">健康度</span>
            <strong className="tabular-nums" data-testid="kpi-avg-health">
              {formattedScore}
            </strong>
            <span className={`badge badge-${healthTone}`}>
              {healthStatusLabel}
            </span>
          </span>
        </div>
      )}
    </section>
  );
}
