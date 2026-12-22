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
          viewBox="0 0 220 82"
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

          {/* Subtle horizontal reference gridlines */}
          <line x1="0" y1="20" x2="220" y2="20" stroke="rgba(148,163,184,0.12)" strokeDasharray="3 4" />
          <line x1="0" y1="44" x2="220" y2="44" stroke="rgba(148,163,184,0.12)" strokeDasharray="3 4" />
          <line x1="0" y1="68" x2="220" y2="68" stroke="rgba(148,163,184,0.12)" strokeDasharray="3 4" />

          <path
            d="M4,66 C24,58 36,60 56,52 C76,44 92,48 114,34 C136,20 158,26 182,15 C196,10 206,12 216,8 L216,82 L4,82 Z"
            fill="url(#spark-area)"
          />
          <path
            d="M4,66 C24,58 36,60 56,52 C76,44 92,48 114,34 C136,20 158,26 182,15 C196,10 206,12 216,8"
            fill="none"
            stroke="url(#spark-stroke)"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="sparkline-glow-path"
          />
          <circle cx="216" cy="8" r="4" fill="#A78BFA" />
          <circle cx="216" cy="8" r="8" fill="#8B5CF6" fillOpacity="0.28" />
        </svg>
      </div>

      {/* Balanced Loop Efficiency Breakdown */}
      <div className="radar-breakdown-list" aria-label="效能维度拆解">
        <div className="radar-breakdown-row">
          <div className="radar-breakdown-head">
            <span>协同健康度</span>
            <span className="mono-value text-emerald">
              +{metrics.avgHealthScore} · {metrics.healthStatusLabel}
            </span>
          </div>
          <div className="radar-bar-track">
            <span
              className="radar-bar-fill tone-emerald"
              style={{
                width: `${Math.min(100, Math.max(12, Math.round(((metrics.avgHealthScore + 3) / 6) * 100)))}%`,
              }}
            />
          </div>
        </div>
        <div className="radar-breakdown-row">
          <div className="radar-breakdown-head">
            <span>CI 门禁一次通过</span>
            <span className="mono-value text-cyan">
              {metrics.totalCiPipelines > 0
                ? Math.round((metrics.passingCiCount / metrics.totalCiPipelines) * 100)
                : 100}
              %
            </span>
          </div>
          <div className="radar-bar-track">
            <span
              className="radar-bar-fill tone-cyan"
              style={{
                width: `${
                  metrics.totalCiPipelines > 0
                    ? Math.round((metrics.passingCiCount / metrics.totalCiPipelines) * 100)
                    : 100
                }%`,
              }}
            />
          </div>
        </div>
        <div className="radar-breakdown-row">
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
