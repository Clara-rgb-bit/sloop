import { CheckCircle2, ShieldCheck } from 'lucide-react';
import type { LoopAgent } from '../types/stitch';
import { BentoCard } from './BentoCard';

interface SecurityGatewayCardProps {
  specializedLoops: LoopAgent[];
  selectedLoopId: string | 'ALL';
  highlighted?: boolean;
  onSelectLoop: (loopId: string) => void;
}

export function SecurityGatewayCard({
  specializedLoops,
  selectedLoopId,
  highlighted = false,
  onSelectLoop,
}: SecurityGatewayCardProps) {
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
            <span className="text-emerald">GATEWAY</span>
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
