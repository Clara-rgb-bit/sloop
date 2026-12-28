import { memo } from 'react';
import { Activity, TrendingUp } from 'lucide-react';
import { SHOW_GITHUB_UI } from '../config/features';
import type { OverviewMetricsData } from '../utils/metrics';
import { BentoCard } from './BentoCard';

interface PerformanceRadarCardProps {
  metrics: OverviewMetricsData;
  loopCount?: number;
  highlighted?: boolean;
}

function buildSparklineGeometry(points: number[]): {
  linePath: string;
  areaPath: string;
  lastX: number;
  lastY: number;
} {
  const safePoints = points.length >= 2 ? points : [50, points[0] ?? 50];
  const left = 4;
  const right = 216;
  const top = 12;
  const bottom = 72;
  const stepX = (right - left) / (safePoints.length - 1);

  const coords = safePoints.map((val, idx) => {
    const clamped = Math.min(100, Math.max(0, val));
    const x = Number((left + idx * stepX).toFixed(1));
    const y = Number((bottom - (clamped / 100) * (bottom - top)).toFixed(1));
    return { x, y };
  });

  const linePath = coords
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x},${pt.y}`)
    .join(' ');
  const last = coords[coords.length - 1] ?? { x: right, y: bottom };
  const areaPath = `${linePath} L${last.x},82 L${left},82 Z`;

  return { linePath, areaPath, lastX: last.x, lastY: last.y };
}

export const PerformanceRadarCard = memo(function PerformanceRadarCard({
  metrics,
  loopCount,
  highlighted = false,
}: PerformanceRadarCardProps) {
  const resolvedLoopCount = loopCount ?? metrics.totalLoops;
  const spark = buildSparklineGeometry(metrics.sparklinePoints);
  const formattedHealth =
    metrics.avgHealthScore >= 0
      ? `+${metrics.avgHealthScore}`
      : `${metrics.avgHealthScore}`;

  return (
    <BentoCard
      id="gateway-radar"
      className="bento-cell-radar"
      highlighted={highlighted}
      ariaLabelledBy="radar-card-heading"
    >
      <div className="bento-header compact">
        <div>
          <div className="bento-eyebrow">
            <Activity size={13} className="text-cyan" aria-hidden="true" />
            <span>
              {metrics.isLiveMetrics ? '实时效能雷达' : '效能雷达'}
            </span>
          </div>
          <h2 id="radar-card-heading" className="bento-title-sm">
            {resolvedLoopCount} 角色效能雷达
          </h2>
        </div>

        <span
          className="trend-pill positive mono-value"
          data-testid="radar-trend-pill"
          title={
            metrics.isLiveMetrics
              ? SHOW_GITHUB_UI
                ? `基于 GitHub 实时 PR (${metrics.mergedPrCount}/${metrics.totalPrCount} 已合入) 与 CI 遥测计算`
                : `基于实时 PR (${metrics.mergedPrCount}/${metrics.totalPrCount} 已合入) 与 CI 遥测计算`
              : '基于当前任务流水线状态计算'
          }
        >
          <TrendingUp size={12} aria-hidden="true" />
          {metrics.totalPrCount > 0
            ? `合入 ${metrics.prMergeRate}%`
            : `CI ${metrics.ciPassRate}%`}
        </span>
      </div>

      {/* Dynamic SVG Sparkline driven by real workflow run / sprint progress */}
      <div className="sparkline-box" aria-hidden="true">
        <div className="sparkline-stage">
          <svg
            className="sparkline-svg"
            viewBox="0 0 220 82"
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient
                id="spark-stroke"
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1="0"
                x2="220"
                y2="0"
              >
                <stop offset="0%" stopColor="#06B6D4" />
                <stop offset="55%" stopColor="#4CD7F6" />
                <stop offset="100%" stopColor="#8B5CF6" />
              </linearGradient>
              <linearGradient id="spark-area" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Subtle horizontal reference gridlines */}
            <line x1="0" y1="20" x2="220" y2="20" stroke="rgba(148,163,184,0.12)" strokeDasharray="3 4" />
            <line x1="0" y1="44" x2="220" y2="44" stroke="rgba(148,163,184,0.12)" strokeDasharray="3 4" />
            <line x1="0" y1="68" x2="220" y2="68" stroke="rgba(148,163,184,0.12)" strokeDasharray="3 4" />

            <path d={spark.areaPath} fill="url(#spark-area)" />
            <path
              d={spark.linePath}
              fill="none"
              stroke="url(#spark-stroke)"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              className="sparkline-glow-path"
            />
          </svg>
          <span
            className="sparkline-endpoint-dot"
            aria-hidden="true"
            style={{
              left: `${(spark.lastX / 220) * 100}%`,
              top: `${(spark.lastY / 82) * 100}%`,
            }}
          />
        </div>
      </div>

      {/* Balanced Loop Efficiency Breakdown */}
      <div
        className="radar-breakdown-list"
        role="list"
        aria-label="效能维度拆解"
      >
        <div className="radar-breakdown-row" role="listitem">
          <div className="radar-breakdown-head">
            <span>PR 合入交付率</span>
            <span
              className="mono-value text-emerald"
              data-testid="radar-pr-merge-rate"
            >
              {metrics.prMergeRate}% ({metrics.mergedPrCount}/{metrics.totalPrCount})
            </span>
          </div>
          <div className="radar-bar-track">
            <span
              className="radar-bar-fill tone-emerald"
              style={{
                width: `${Math.min(100, Math.max(0, metrics.prMergeRate))}%`,
              }}
            />
          </div>
        </div>
        <div className="radar-breakdown-row" role="listitem">
          <div className="radar-breakdown-head">
            <span>CI 门禁通过率</span>
            <span
              className="mono-value text-cyan"
              data-testid="radar-ci-pass-rate"
            >
              {metrics.ciPassRate}%
            </span>
          </div>
          <div className="radar-bar-track">
            <span
              className="radar-bar-fill tone-cyan"
              style={{
                width: `${Math.min(100, Math.max(0, metrics.ciPassRate))}%`,
              }}
            />
          </div>
        </div>
        <div className="radar-breakdown-row" role="listitem">
          <div className="radar-breakdown-head">
            <span>冲刺综合效能</span>
            <span className="mono-value text-violet">
              {Math.min(100, Math.round(metrics.efficiencyIndex))}%
            </span>
          </div>
          <div className="radar-bar-track">
            <span
              className="radar-bar-fill tone-violet"
              style={{ width: `${Math.min(100, Math.max(0, metrics.efficiencyIndex))}%` }}
            />
          </div>
        </div>
      </div>

      <div className="radar-footer">
        <div className="radar-score-row">
          <span className="radar-score-label">综合效能指数</span>
          <span
            className="radar-score-value mono-value"
            data-testid="efficiency-index"
          >
            {metrics.efficiencyIndex.toFixed(1)}
          </span>
        </div>

        <div className="radar-meta-grid">
          <div className="radar-meta-item">
            <span className="radar-meta-label">交付健康度</span>
            <span className="radar-meta-val mono-value text-emerald">
              {formattedHealth} · {metrics.healthStatusLabel}
            </span>
          </div>
          <div className="radar-meta-item">
            <span className="radar-meta-label">CI 通过率</span>
            <span className="radar-meta-val mono-value text-cyan">
              {metrics.passingCiCount}/{metrics.totalCiPipelines}
            </span>
          </div>
        </div>
      </div>
    </BentoCard>
  );
});
