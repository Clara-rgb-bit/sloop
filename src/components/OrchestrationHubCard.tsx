import { Cpu, RotateCcw, Sparkles } from 'lucide-react';
import { AUTONOMY_META, ROLE_GROUPS } from '../data/seedData';
import type { LoopAgent } from '../types/stitch';
import { getHealthMeta } from '../utils/metrics';
import { BentoCard } from './BentoCard';

interface OrchestrationHubCardProps {
  loops: LoopAgent[];
  selectedLoopId: string | 'ALL';
  taskCountByLoop: Map<string, number>;
  closureRate: string;
  highlighted?: boolean;
  onSelectLoop: (loopId: string) => void;
  onClearLoopFilter: () => void;
}

interface NodePosition {
  x: number;
  y: number;
  leftPct: string;
  topPct: string;
  dashed?: boolean;
}

const NODE_POSITIONS: Record<string, NodePosition> = {
  nOMWV1Hacco: { x: 300, y: 128, leftPct: '50%', topPct: '49%' },
  yEfP99g5IZw: { x: 112, y: 46, leftPct: '18.5%', topPct: '17.5%', dashed: true },
  bJ12_be9kYk: { x: 96, y: 158, leftPct: '16%', topPct: '61%' },
  KLtMgzvhtP8: { x: 208, y: 222, leftPct: '34.5%', topPct: '85.5%' },
  Up1trh_F8Hw: { x: 468, y: 46, leftPct: '78%', topPct: '17.5%' },
  '6q03Q_Kh-H4': { x: 480, y: 158, leftPct: '80%', topPct: '61%', dashed: true },
  Z5RnqIOqgY4: { x: 392, y: 222, leftPct: '65.5%', topPct: '85.5%' },
};

export function OrchestrationHubCard({
  loops,
  selectedLoopId,
  taskCountByLoop,
  closureRate,
  highlighted = false,
  onSelectLoop,
  onClearLoopFilter,
}: OrchestrationHubCardProps) {
  const centerLoop =
    loops.find((loop) => loop.id === 'nOMWV1Hacco') ?? loops[0];
  const outerLoops = loops.filter((loop) => loop.id !== centerLoop?.id);

  const inspectedLoop =
    selectedLoopId !== 'ALL'
      ? loops.find((loop) => loop.id === selectedLoopId) ?? centerLoop
      : centerLoop;

  const activeCount = loops.filter((l) => l.active).length;
  const healthMeta = inspectedLoop
    ? getHealthMeta(inspectedLoop.healthScore)
    : null;
  const roleLabel = inspectedLoop
    ? ROLE_GROUPS.find((g) => g.id === inspectedLoop.roleGroup)?.label ??
      inspectedLoop.roleGroup
    : '';

  return (
    <BentoCard
      id="orchestration-hub"
      className="bento-cell-hub"
      highlighted={highlighted}
      ariaLabelledBy="hub-card-heading"
    >
      <div className="bento-header">
        <div>
          <div className="bento-eyebrow">
            <span className="eyebrow-dot cyan" aria-hidden="true" />
            <span>ORCHESTRATION HUB</span>
          </div>
          <h2 id="hub-card-heading" className="bento-title">
            Clara · 主控编排中枢
          </h2>
        </div>

        <div className="bento-header-actions">
          {selectedLoopId !== 'ALL' && (
            <button
              type="button"
              className="ghost-pill-btn"
              onClick={onClearLoopFilter}
            >
              <RotateCcw size={12} aria-hidden="true" />
              <span>显示全部 7 Loop</span>
            </button>
          )}
          <span className="cyan-status-pill" data-testid="hub-active-badge">
            {activeCount} Loops 协同中
          </span>
        </div>
      </div>

      {/* Interactive 7-Loop Constellation */}
      <div
        className="constellation-stage"
        role="group"
        aria-label="7 个 Stitch Loop 编排拓扑星图"
      >
        <div className="constellation-dot-grid" aria-hidden="true" />

        <svg
          className="constellation-svg"
          viewBox="0 0 600 260"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id="constellation-line-grad"
              x1="0%"
              y1="0%"
              x2="100%"
              y2="0%"
            >
              <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0.45" />
            </linearGradient>
            <linearGradient
              id="constellation-line-active"
              x1="0%"
              y1="0%"
              x2="100%"
              y2="0%"
            >
              <stop offset="0%" stopColor="#4CD7F6" stopOpacity="1" />
              <stop offset="100%" stopColor="#C4B5FD" stopOpacity="0.95" />
            </linearGradient>
          </defs>

          {outerLoops.map((loop) => {
            const pos = NODE_POSITIONS[loop.id];
            if (!pos) return null;
            const isSelected = selectedLoopId === loop.id;
            return (
              <line
                key={loop.id}
                x1={300}
                y1={128}
                x2={pos.x}
                y2={pos.y}
                stroke={
                  isSelected
                    ? 'url(#constellation-line-active)'
                    : 'url(#constellation-line-grad)'
                }
                strokeWidth={isSelected ? 2.2 : 1.25}
                strokeDasharray={pos.dashed && !isSelected ? '4 4' : undefined}
              />
            );
          })}
        </svg>

        {/* Center Hub Node: Clara */}
        {centerLoop && (
          <button
            type="button"
            data-testid={`constellation-node-${centerLoop.id}`}
            className={`constellation-hub-node${selectedLoopId === centerLoop.id ? ' is-selected' : ''}`}
            style={{ left: '50%', top: '49%' }}
            aria-pressed={selectedLoopId === centerLoop.id}
            aria-label={`${centerLoop.name} (${centerLoop.id})，统筹中枢，点击筛选任务`}
            onClick={() => onSelectLoop(centerLoop.id)}
          >
            <span className="hub-core-badge node-pulse" aria-hidden="true">
              <Cpu size={24} />
            </span>
            <span className="hub-node-label">
              <span>{centerLoop.name}</span>
              <span className="node-id-mini">{centerLoop.id}</span>
            </span>
          </button>
        )}

        {/* 6 Outer Loop Nodes */}
        {outerLoops.map((loop) => {
          const pos = NODE_POSITIONS[loop.id];
          if (!pos) return null;
          const isSelected = selectedLoopId === loop.id;
          const taskCount = taskCountByLoop.get(loop.id) ?? 0;

          return (
            <button
              key={loop.id}
              type="button"
              data-testid={`constellation-node-${loop.id}`}
              className={`constellation-outer-node accent-${loop.accentColor}${isSelected ? ' is-selected' : ''}`}
              style={{ left: pos.leftPct, top: pos.topPct }}
              aria-pressed={isSelected}
              aria-label={`${loop.name} (${loop.id})，${taskCount} 项任务，点击筛选`}
              onClick={() => onSelectLoop(loop.id)}
            >
              <span className={`node-status-dot accent-${loop.accentColor}`} aria-hidden="true" />
              <span className="outer-node-text">
                <span className="outer-node-name">{loop.shortName}</span>
                <span className="outer-node-id">{loop.id}</span>
              </span>
              <span className="outer-node-count">{taskCount}</span>
            </button>
          );
        })}
      </div>

      {/* Selected / Inspected Loop Inspector Strip */}
      {inspectedLoop && healthMeta && (
        <div
          className="loop-inspector-strip"
          data-testid="loop-inspector"
          aria-live="polite"
        >
          <div className="loop-inspector-top">
            <div className="loop-inspector-identity">
              <Sparkles size={14} className="text-cyan" aria-hidden="true" />
              <strong className="loop-inspector-name">{inspectedLoop.name}</strong>
              <code className="mono-chip">{inspectedLoop.id}</code>
              <span className="role-pill">{roleLabel}</span>
            </div>

            <div className="loop-inspector-badges">
              <span className="autonomy-pill">
                {AUTONOMY_META[inspectedLoop.autonomyLevel].shortLabel}
              </span>
              <span className={`health-pill tone-${healthMeta.tone}`}>
                健康度 {inspectedLoop.healthScore > 0 ? `+${inspectedLoop.healthScore}` : inspectedLoop.healthScore} · {healthMeta.label}
              </span>
            </div>
          </div>

          <p className="loop-inspector-desc">{inspectedLoop.responsibility}</p>

          <div className="loop-inspector-metrics">
            {inspectedLoop.metrics.map((metric) => (
              <div key={metric.label} className="inspector-metric-item">
                <span className="inspector-metric-label">{metric.label}</span>
                <span className="inspector-metric-value mono-value">
                  {metric.value}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Key Orchestration Telemetry Footer */}
      <div className="hub-telemetry-grid">
        <div className="telemetry-tile">
          <span className="telemetry-label">实时吞吐量</span>
          <div className="telemetry-value mono-value">
            1,420 <span className="telemetry-unit text-cyan">ops/m</span>
          </div>
        </div>
        <div className="telemetry-tile">
          <span className="telemetry-label">并发调度延迟</span>
          <div className="telemetry-value mono-value">
            14.2 <span className="telemetry-unit text-violet">ms</span>
          </div>
        </div>
        <div className="telemetry-tile">
          <span className="telemetry-label">闭环成功率</span>
          <div className="telemetry-value mono-value">
            {closureRate}
          </div>
        </div>
        <div className="telemetry-tile">
          <span className="telemetry-label">活跃 Loop</span>
          <div
            className="telemetry-value mono-value"
            data-testid="active-loops-ratio"
          >
            {activeCount}
            <span className="telemetry-unit text-emerald">/{loops.length}</span>
          </div>
        </div>
      </div>
    </BentoCard>
  );
}
