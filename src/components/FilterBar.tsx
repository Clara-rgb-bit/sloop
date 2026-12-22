import { Search, X } from 'lucide-react';
import { PRIORITY_OPTIONS, ROLE_GROUPS } from '../data/seedData';
import type { LoopAgent, Priority, RoleGroup, TaskFilters } from '../types/stitch';

interface FilterBarProps {
  filters: TaskFilters;
  loops: LoopAgent[];
  filteredCount: number;
  totalCount: number;
  onChangeFilters: (next: TaskFilters) => void;
  onResetFilters: () => void;
}

export function FilterBar({
  filters,
  loops,
  filteredCount,
  totalCount,
  onChangeFilters,
  onResetFilters,
}: FilterBarProps) {
  const hasActiveFilter =
    filters.loopId !== 'ALL' ||
    filters.roleGroup !== 'ALL' ||
    filters.priority !== 'ALL' ||
    filters.search.trim().length > 0;

  return (
    <div className="filter-bar" role="region" aria-label="看板筛选与搜索">
      <div className="filter-controls">
        <div className="search-box">
          <Search size={15} className="search-icon" aria-hidden="true" />
          <label htmlFor="kanban-search" className="sr-only">
            搜索任务标题、Loop、分支或 PR 编号
          </label>
          <input
            id="kanban-search"
            type="search"
            className="input search-input"
            placeholder="搜索标题、Loop、分支或 PR..."
            value={filters.search}
            onChange={(e) =>
              onChangeFilters({ ...filters, search: e.target.value })
            }
          />
        </div>

        <div>
          <label htmlFor="role-group-filter" className="sr-only">
            按职级分组筛选
          </label>
          <select
            id="role-group-filter"
            aria-label="按职级分组筛选"
            className="select filter-select"
            value={filters.roleGroup}
            onChange={(e) =>
              onChangeFilters({
                ...filters,
                roleGroup: e.target.value as RoleGroup | 'ALL',
              })
            }
          >
            <option value="ALL">全部职级分组</option>
            {ROLE_GROUPS.map((group) => (
              <option key={group.id} value={group.id}>
                {group.label} ({group.englishLabel})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="loop-filter" className="sr-only">
            按所属 Loop 筛选
          </label>
          <select
            id="loop-filter"
            aria-label="按所属 Loop 筛选"
            className="select filter-select"
            value={filters.loopId}
            onChange={(e) =>
              onChangeFilters({ ...filters, loopId: e.target.value })
            }
          >
            <option value="ALL">全部 Loop ({loops.length})</option>
            {loops.map((loop) => (
              <option key={loop.id} value={loop.id}>
                {loop.name} ({loop.id})
              </option>
            ))}
          </select>
        </div>

        <div
          className="priority-pills"
          role="group"
          aria-label="按优先级筛选"
        >
          <button
            type="button"
            className="pill-btn"
            aria-pressed={filters.priority === 'ALL'}
            onClick={() => onChangeFilters({ ...filters, priority: 'ALL' })}
          >
            全部
          </button>
          {PRIORITY_OPTIONS.map((priority: Priority) => (
            <button
              key={priority}
              type="button"
              className="pill-btn"
              aria-pressed={filters.priority === priority}
              onClick={() => onChangeFilters({ ...filters, priority })}
            >
              {priority}
            </button>
          ))}
        </div>
      </div>

      <div className="filter-summary">
        <span>
          显示 <strong>{filteredCount}</strong> / {totalCount} 项任务
        </span>
        {hasActiveFilter && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onResetFilters}
          >
            <X size={14} aria-hidden="true" />
            清除筛选
          </button>
        )}
      </div>
    </div>
  );
}
