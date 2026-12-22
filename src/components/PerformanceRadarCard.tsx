import { Activity, TrendingUp } from 'lucide-react';
import type { OverviewMetricsData } from '../utils/metrics';
import { BentoCard } from './BentoCard';

interface PerformanceRadarCardProps {
  metrics: OverviewMetricsData;
  highlighted?: boolean;
}

export function PerformanceRadarCard({
  metrics,
  highlighted = false,
}: PerformanceRadarCardProps) {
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
            <span>EFFICIENCY RADAR</span>
          </div>
          <h2 id="radar-card-heading" className="bento-title-sm">
            7 Loop 效能雷达
          </h2>
        </div>

        <span className="trend-pill positive mono-value">
          <TrendingUp size={12} aria-hidden="true" />
          +14.8%
        </span>
      </div>

      {/* Glowing SVG Sparkline */}
      <div className="sparkline-box" aria-hidden="true">
        <svg
          className="sparkline-svg"
          viewBox="0 0 220 74"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="spark-stroke" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#06B6D4" />
              <stop offset="55%" stopColor="#4CD7F6" />
              <stop offset="100%" stopColor="#8B5CF6" />
            </linearGradient>
            <linearGradient id="spark-area" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0" />
            </linearGradient>
          </defs>

          <path
            d="M4,60 C24,52 36,54 56,46 C76,38 92,42 114,30 C136,18 158,24 182,13 C196,8 206,10 216,6 L216,74 L4,74 Z"
            fill="url(#spark-area)"
          />
          <path
            d="M4,60 C24,52 36,54 56,46 C76,38 92,42 114,30 C136,18 158,24 182,13 C196,8 206,10 216,6"
            fill="none"
            stroke="url(#spark-stroke)"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="sparkline-glow-path"
          />
          <circle cx="216" cy="6" r="4" fill="#A78BFA" />
          <circle cx="216" cy="6" r="8" fill="#8B5CF6" fillOpacity="0.28" />
        </svg>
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
            <span className="radar-meta-label">平均健康度</span>
            <span className="radar-meta-val mono-value text-emerald">
              +{metrics.avgHealthScore} · {metrics.healthStatusLabel}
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
}
