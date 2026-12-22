import { Plus, RefreshCw, RotateCcw } from 'lucide-react';

interface HeaderProps {
  onOpenCreateModal: () => void;
  onResetDemoData: () => void;
  totalTasks: number;
}

export function Header({
  onOpenCreateModal,
  onResetDemoData,
  totalTasks,
}: HeaderProps) {
  return (
    <header className="app-header">
      <div className="header-inner">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <RefreshCw size={20} strokeWidth={2.3} />
          </div>
          <div>
            <div className="brand-title-row">
              <h1 className="brand-title">可视化 Stitch Loop 看板</h1>
              <span className="brand-pill">Clara-rgb-bit/sloop</span>
            </div>
            <p className="brand-subtitle">
              从洞察发现、方案评估、编码执行到 PR 评审与 CI 交付的全链路自治研发工作台（当前 {totalTasks} 项任务）
            </p>
          </div>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onResetDemoData}
          >
            <RotateCcw size={15} aria-hidden="true" />
            重置演示数据
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onOpenCreateModal}
          >
            <Plus size={16} aria-hidden="true" />
            新增演示任务
          </button>
        </div>
      </div>
    </header>
  );
}
