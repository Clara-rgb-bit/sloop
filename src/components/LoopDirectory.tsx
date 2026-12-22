import { ChevronDown, ChevronUp, Users } from 'lucide-react';
import { AUTONOMY_META, ROLE_GROUPS } from '../data/seedData';
import type { HealthScore, LoopAgent } from '../types/stitch';
import { getHealthMeta } from '../utils/metrics';
import { handleSpotlightMouseMove } from '../utils/spotlight';

interface LoopDirectoryProps {
  loops: LoopAgent[];
  selectedLoopId: string | 'ALL';
  taskCountByLoop: Map<string, number>;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onSelectLoop: (loopId: string) => void;
}

function HealthScale({ score }: { score: HealthScore }) {
  const { label, tone } = getHealthMeta(score);
  const filledCount = score + 4;
  const fillClass =
    score >= 1
      ? 'filled-good'
      : score === 0
        ? 'filled-neutral'
        : score === -1
          ? 'filled-warn'
          : 'filled-bad';

  const formatted = score > 0 ? `+${score}` : `${score}`;

  return (
    <div
      className="health-meter"
      aria-label={`健康度评分 ${formatted}，状态 ${label}`}
    >
      <span className="health-dots" aria-hidden="true">
        {[1, 2, 3, 4, 5, 6, 7].map((step) => (
          <span
            key={step}
            className={`health-dot ${step <= filledCount ? fillClass : ''}`}
          />
        ))}
      </span>
      <span className={`badge badge-${tone} tabular-nums`}>
        {formatted} {label}
      </span>
    </div>
  );
}

export function LoopDirectory({
  loops,
  selectedLoopId,
  taskCountByLoop,
  isExpanded,
  onToggleExpand,
  onSelectLoop,
}: LoopDirectoryProps) {
  return (
    <section aria-labelledby="loop-directory-heading">
      <div className="section-header">
        <div className="section-title-group">
          <h2 id="loop-directory-heading" className="section-title">
            <Users size={17} aria-hidden="true" />
            Loop 角色架构与健康度
          </h2>
          <p className="section-desc">
            点击任意 Loop 卡片即可筛选下方看板中属于该角色的研发任务
          </p>
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-sm"
          aria-expanded={isExpanded}
          onClick={onToggleExpand}
        >
          {isExpanded ? (
            <>
              <ChevronUp size={14} aria-hidden="true" />
              收起架构视图
            </>
          ) : (
            <>
              <ChevronDown size={14} aria-hidden="true" />
              展开架构视图
            </>
          )}
        </button>
      </div>

      {isExpanded && (
        <div className="loop-groups-container">
          {ROLE_GROUPS.map((group) => {
            const groupLoops = loops.filter((l) => l.roleGroup === group.id);
            return (
              <div
                key={group.id}
                className="loop-group-block"
                aria-label={`${group.label}分组`}
              >
                <div className="loop-group-head">
                  <h3 className="loop-group-title">
                    {group.label}
                    <span className="loop-group-en">{group.englishLabel}</span>
                    <span className="badge badge-neutral tabular-nums">
                      {groupLoops.length} 个 Loop
                    </span>
                  </h3>
                  <span className="section-desc">{group.description}</span>
                </div>

                <div className="loop-cards-grid">
                  {groupLoops.map((loop) => {
                    const isSelected = selectedLoopId === loop.id;
                    const taskCount = taskCountByLoop.get(loop.id) ?? 0;
                    const autonomy = AUTONOMY_META[loop.autonomyLevel];

                    return (
                      <button
                        key={loop.id}
                        type="button"
                        className={`loop-card spotlight-card ${isSelected ? 'is-selected' : ''}`}
                        aria-pressed={isSelected}
                        onMouseMove={handleSpotlightMouseMove}
                        onClick={() => onSelectLoop(loop.id)}
                      >
                        <div className="loop-card-top">
                          <div>
                            <div className="loop-name">{loop.name}</div>
                            <span className="loop-id mono">{loop.id}</span>
                          </div>
                          <span className="badge badge-cyan tabular-nums">
                            {taskCount} 项任务
                          </span>
                        </div>

                        <p className="loop-resp">{loop.responsibility}</p>

                        <div className="loop-meta-row">
                          <span
                            className="autonomy-code mono"
                            title={`${autonomy.shortLabel}：${autonomy.description}`}
                          >
                            {loop.autonomyLevel}
                          </span>
                          <HealthScale score={loop.healthScore} />
                        </div>

                        <div className="loop-metrics-row">
                          {loop.metrics.map((metric) => (
                            <div
                              className="loop-metric-item"
                              key={metric.label}
                            >
                              <span className="loop-metric-label">
                                {metric.label}
                              </span>
                              <span className="loop-metric-val tabular-nums">
                                {metric.value}
                              </span>
                            </div>
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
