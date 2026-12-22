import {
  Activity,
  Bot,
  GitPullRequest,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import type { OverviewMetricsData } from '../utils/metrics';

interface OverviewMetricsProps {
  metrics: OverviewMetricsData;
}

export function OverviewMetrics({ metrics }: OverviewMetricsProps) {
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
      color: '#059669',
    },
    {
      key: 'CREATE_ASSETS' as const,
      label: '草稿产出',
      count: autonomyDistribution.CREATE_ASSETS,
      color: '#4338ca',
    },
    {
      key: 'CREATE_SUGGESTIONS' as const,
      label: '建议生成',
      count: autonomyDistribution.CREATE_SUGGESTIONS,
      color: '#d97706',
    },
  ];

  return (
    <section aria-labelledby="overview-heading">
      <div className="section-header">
        <div className="section-title-group">
          <h2 id="overview-heading" className="section-title">
            全局研发概览
          </h2>
          <p className="section-desc">
            实时聚合 10 个 Stitch Loop 的运行健康度、交付吞吐与自主权限分布
          </p>
        </div>
      </div>

      <div className="kpi-grid">
        <article className="kpi-card">
          <div className="kpi-top">
            <span className="kpi-label">活跃 Loop 数</span>
            <span className="kpi-icon" aria-hidden="true">
              <Bot size={16} />
            </span>
          </div>
          <div className="kpi-value-row">
            <span className="kpi-value" data-testid="kpi-active-loops">
              {activeLoops}
            </span>
            <span className="kpi-sub">/ {totalLoops} 已配置</span>
          </div>
          <span className="kpi-sub">覆盖统筹、管理、执行与 3 个专项</span>
        </article>

        <article className="kpi-card">
          <div className="kpi-top">
            <span className="kpi-label">进行中任务数</span>
            <span className="kpi-icon" aria-hidden="true">
              <Layers size={16} />
            </span>
          </div>
          <div className="kpi-value-row">
            <span className="kpi-value" data-testid="kpi-in-progress">
              {inProgressTasks}
            </span>
            <span className="kpi-sub">/ {totalTasks} 总任务</span>
          </div>
          <span className="kpi-sub">已完成闭环 {doneTasks} 项</span>
        </article>

        <article className="kpi-card">
          <div className="kpi-top">
            <span className="kpi-label">编码任务与 PR</span>
            <span className="kpi-icon" aria-hidden="true">
              <GitPullRequest size={16} />
            </span>
          </div>
          <div className="kpi-value-row">
            <span className="kpi-value" data-testid="kpi-coding-tasks">
              {codingTasksCount}
            </span>
            <span className="badge badge-open">{openPrCount} 进行中 PR</span>
          </div>
          <span className="kpi-sub">
            已合入 {mergedPrCount} 个 · CI 全绿 {passingCiCount}/{totalCiPipelines}
          </span>
        </article>

        <article className="kpi-card">
          <div className="kpi-top">
            <span className="kpi-label">团队整体健康度</span>
            <span className="kpi-icon" aria-hidden="true">
              <Activity size={16} />
            </span>
          </div>
          <div className="kpi-value-row">
            <span className="kpi-value" data-testid="kpi-avg-health">
              {formattedScore}
            </span>
            <span className={`badge badge-${healthTone}`}>
              {healthStatusLabel}
            </span>
          </div>
          <span className="kpi-sub">评分范围 -3 至 +3（跨 10 个 Loop 均值）</span>
        </article>

        <article className="kpi-card">
          <div className="kpi-top">
            <span className="kpi-label">自主级别分布</span>
            <span className="kpi-icon" aria-hidden="true">
              <ShieldCheck size={16} />
            </span>
          </div>
          <div className="autonomy-bars">
            {autonomyItems.map((item) => {
              const pct =
                totalLoops > 0 ? Math.round((item.count / totalLoops) * 100) : 0;
              return (
                <div className="autonomy-row" key={item.key}>
                  <span>{item.label}</span>
                  <div className="autonomy-track" aria-hidden="true">
                    <div
                      className="autonomy-fill"
                      style={{ width: `${pct}%`, backgroundColor: item.color }}
                    />
                  </div>
                  <strong>{item.count}</strong>
                </div>
              );
            })}
          </div>
        </article>
      </div>
    </section>
  );
}
