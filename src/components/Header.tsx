import type { RefObject } from 'react';
import {
  GitBranch,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';

interface HeaderProps {
  search: string;
  onSearchChange: (value: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onOpenCreateModal: () => void;
  onResetDemoData: () => void;
  totalTasks: number;
}

export function Header({
  search,
  onSearchChange,
  searchInputRef,
  onOpenCreateModal,
  onResetDemoData,
  totalTasks,
}: HeaderProps) {
  return (
    <div className="command-nav-shell">
      <header className="command-navbar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <RefreshCw size={18} strokeWidth={2.2} />
          </div>
          <div className="brand-copy">
            <div className="brand-title-row">
              <h1 className="brand-title">可视化 Stitch Loop 看板</h1>
              <span className="repo-pill mono">Clara-rgb-bit/sloop</span>
              <span className="branch-pill mono" title="当前跟踪分支 main">
                <GitBranch size={11} aria-hidden="true" />
                main
              </span>
              <span
                className="status-live-pill"
                title="GitHub Pages 在线运行中"
              >
                <span className="live-dot" aria-hidden="true" />
                Pages Live
              </span>
            </div>
            <p className="brand-subtitle">
              Obsidian Command Deck · 7 Loop 全链路自治研发工作台（
              <span className="tabular-nums">{totalTasks}</span> 项任务）
            </p>
          </div>
        </div>

        <div className="cmd-search-wrap" role="search" aria-label="快捷命令搜索">
          <Search size={15} className="cmd-search-icon" aria-hidden="true" />
          <label htmlFor="kanban-search" className="sr-only">
            搜索任务标题、Loop、分支或 PR 编号
          </label>
          <input
            ref={searchInputRef}
            id="kanban-search"
            type="search"
            className="cmd-search-input"
            placeholder="搜索任务、Loop、分支或 PR..."
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.currentTarget.blur();
              }
            }}
          />
          {search ? (
            <button
              type="button"
              className="cmd-search-clear"
              aria-label="清空搜索关键词"
              onClick={() => {
                onSearchChange('');
                searchInputRef.current?.focus();
              }}
            >
              <X size={13} aria-hidden="true" />
            </button>
          ) : (
            <span className="cmd-kbd-group" aria-hidden="true">
              <kbd className="kbd-key">⌘K</kbd>
              <kbd className="kbd-key">/</kbd>
            </span>
          )}
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onResetDemoData}
            title="重置为初始 7-Loop 演示数据"
          >
            <RotateCcw size={14} aria-hidden="true" />
            重置演示数据
          </button>
          <button
            type="button"
            className="btn btn-cta-primary"
            onClick={onOpenCreateModal}
          >
            <Plus size={15} strokeWidth={2.4} aria-hidden="true" />
            新建研发任务
          </button>
        </div>
      </header>
    </div>
  );
}
