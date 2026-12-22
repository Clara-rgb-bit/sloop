import { GitBranch, GitPullRequest } from 'lucide-react';
import type { KanbanTask, LoopAgent } from '../types/stitch';
import { getPipelineOverallCiStatus } from '../utils/metrics';
import { handleSpotlightMouseMove } from '../utils/spotlight';

interface PipelineOverviewProps {
  tasks: KanbanTask[];
  loopMap: Map<string, LoopAgent>;
  onSelectTask: (task: KanbanTask) => void;
}

const PR_STATUS_TEXT: Record<string, string> = {
  draft: 'Draft',
  open: 'Open',
  changes_requested: '需修改',
  merged: 'Merged',
};

const CI_TEXT: Record<string, string> = {
  passed: 'CI 全绿',
  running: 'CI 运行中',
  failed: 'CI 失败',
  pending: 'CI 待触发',
};

export function PipelineOverview({
  tasks,
  loopMap,
  onSelectTask,
}: PipelineOverviewProps) {
  const pipelineTasks = tasks.filter((t) => Boolean(t.pipeline));

  return (
    <section aria-labelledby="pipeline-overview-heading">
      <div className="section-header">
        <div className="section-title-group">
          <h2 id="pipeline-overview-heading" className="section-title">
            <GitPullRequest size={17} aria-hidden="true" />
            编码任务与 PR 交付流水线
          </h2>
          <p className="section-desc">
            展示已进入编码或评审阶段的分支、PR 状态与 CI 检查项，点击卡片查看完整检查明细
          </p>
        </div>
      </div>

      <div className="pipeline-strip">
        {pipelineTasks.map((task) => {
          const pipeline = task.pipeline!;
          const loop = loopMap.get(task.loopId);
          const overallCi = getPipelineOverallCiStatus(pipeline.checks);
          const passedCount = pipeline.checks.filter(
            (c) => c.status === 'passed',
          ).length;

          return (
            <button
              key={task.id}
              type="button"
              className="pipeline-card spotlight-card"
              onMouseMove={handleSpotlightMouseMove}
              onClick={() => onSelectTask(task)}
              aria-label={`查看 ${pipeline.codingTaskId} ${task.title} 的 PR 与 CI 详情`}
            >
              <div className="pipeline-card-head">
                <span className="pipeline-id mono">
                  {pipeline.codingTaskId}
                  {pipeline.prNumber ? ` · PR #${pipeline.prNumber}` : ''}
                </span>
                <div className="task-badges">
                  {pipeline.prStatus && (
                    <span className={`badge badge-${pipeline.prStatus}`}>
                      {PR_STATUS_TEXT[pipeline.prStatus] ?? pipeline.prStatus}
                    </span>
                  )}
                  <span className={`badge badge-${overallCi} tabular-nums`}>
                    {overallCi === 'running' && (
                      <span className="ci-pulse-dot" aria-hidden="true" />
                    )}
                    {CI_TEXT[overallCi]} ({passedCount}/{pipeline.checks.length})
                  </span>
                </div>
              </div>

              <p className="pipeline-title">{task.title}</p>

              <div className="pipeline-branch mono">
                <GitBranch
                  size={12}
                  style={{ verticalAlign: 'middle', marginRight: 5 }}
                  aria-hidden="true"
                />
                {pipeline.branch}
              </div>

              <div className="pipeline-checks-mini">
                <span className="badge badge-neutral">
                  {loop?.name ?? task.loopId}
                </span>
                <span className={`badge priority-${task.priority}`}>
                  {task.priority}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
