import { useState } from 'react';
import { KANBAN_STAGES } from '../data/seedData';
import type { KanbanStage, KanbanTask, LoopAgent } from '../types/stitch';
import { TaskCard } from './TaskCard';

interface KanbanBoardProps {
  tasks: KanbanTask[];
  loopMap: Map<string, LoopAgent>;
  onMoveStage: (taskId: string, nextStage: KanbanStage) => void;
  onSelectTask: (task: KanbanTask) => void;
}

export function KanbanBoard({
  tasks,
  loopMap,
  onMoveStage,
  onSelectTask,
}: KanbanBoardProps) {
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<KanbanStage | null>(null);

  return (
    <div
      className="kanban-board"
      role="region"
      aria-label="Stitch Loop 研发流转看板"
    >
      {KANBAN_STAGES.map((stage) => {
        const columnTasks = tasks.filter((t) => t.stage === stage.id);
        const isDragOver = dragOverStage === stage.id;

        return (
          <section
            key={stage.id}
            className={`kanban-column ${isDragOver ? 'is-drag-over' : ''}`}
            aria-labelledby={`col-heading-${stage.id}`}
            data-testid={`kanban-column-${stage.id}`}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (dragOverStage !== stage.id) {
                setDragOverStage(stage.id);
              }
            }}
            onDragLeave={() => {
              if (dragOverStage === stage.id) {
                setDragOverStage(null);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              const droppedId =
                e.dataTransfer.getData('text/plain') || draggedTaskId;
              if (droppedId) {
                onMoveStage(droppedId, stage.id);
              }
              setDraggedTaskId(null);
              setDragOverStage(null);
            }}
          >
            <div className="column-header">
              <div className="column-title-wrap">
                <span
                  className="column-dot"
                  style={{ backgroundColor: stage.accent }}
                  aria-hidden="true"
                />
                <div>
                  <h3 id={`col-heading-${stage.id}`} className="column-title">
                    {stage.label}
                  </h3>
                  <span className="column-en">{stage.englishLabel}</span>
                </div>
              </div>
              <span
                className="column-count tabular-nums"
                aria-label={`${stage.label}阶段共 ${columnTasks.length} 项任务`}
              >
                {columnTasks.length}
              </span>
            </div>

            <div className="column-cards">
              {columnTasks.length === 0 ? (
                <div className="column-empty">暂无匹配任务</div>
              ) : (
                columnTasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    loop={loopMap.get(task.loopId)}
                    onMoveStage={onMoveStage}
                    onSelectTask={onSelectTask}
                    onDragStart={setDraggedTaskId}
                  />
                ))
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
