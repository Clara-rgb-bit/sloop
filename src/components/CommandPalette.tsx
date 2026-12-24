import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  Compass,
  ExternalLink,
  FileCode2,
  Github,
  Globe,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { QUICK_LINKS, type QuickLinkIcon } from '../data/quickLinks';
import { useOverlayFocus } from '../hooks/useOverlayFocus';
import type { GitHubDataSource } from '../types/github';
import type { KanbanTask, LoopAgent } from '../types/stitch';
import type { NavSectionId } from './TopNavbar';

export interface CommandPaletteProps {
  isOpen: boolean;
  tasks: KanbanTask[];
  loops: LoopAgent[];
  githubSource?: GitHubDataSource;
  onClose: () => void;
  onSelectTask: (task: KanbanTask) => void;
  onFilterByLoop: (loopId: string) => void;
  onClearFilters: () => void;
  onNavigateSection: (sectionId: NavSectionId) => void;
  onOpenCreateModal: () => void;
  onResetDemoData: () => void;
  onRefreshGitHub?: () => void;
}

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  subtitle: string;
  shortcut?: string;
  kind: 'action' | 'link' | 'loop' | 'task';
  href?: string;
  linkIcon?: QuickLinkIcon;
  onExecute: () => void;
}

function ExternalLinkIconGlyph({ icon }: { icon?: QuickLinkIcon }) {
  switch (icon) {
    case 'github':
      return <Github size={15} />;
    case 'actions':
      return <Activity size={15} />;
    case 'design':
      return <Palette size={15} />;
    case 'live':
      return <Globe size={15} />;
    default:
      return <ExternalLink size={15} />;
  }
}

export function CommandPalette({
  isOpen,
  tasks,
  loops,
  githubSource = 'demo',
  onClose,
  onSelectTask,
  onFilterByLoop,
  onClearFilters,
  onNavigateSection,
  onOpenCreateModal,
  onResetDemoData,
  onRefreshGitHub,
}: CommandPaletteProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useOverlayFocus({
    isOpen,
    containerRef: panelRef,
    initialFocusRef: inputRef,
    mode: 'modal',
    onClose,
  });

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActiveIndex(0);
  }, [isOpen]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();

    const quickActions: PaletteItem[] = [
      {
        id: 'action-create-task',
        group: '快捷操作',
        label: '新建研发任务',
        subtitle: `打开创建弹窗并分配给 ${loops.length} 个真实 Loop 之一`,
        kind: 'action',
        onExecute: () => {
          onClose();
          onOpenCreateModal();
        },
      },
      ...(onRefreshGitHub
        ? [
            {
              id: 'action-refresh-github',
              group: '快捷操作' as const,
              label: '刷新 GitHub 实时数据',
              subtitle: '强制绕过本地缓存，重新同步 PR、CI 与最新提交',
              kind: 'action' as const,
              onExecute: () => {
                onClose();
                onRefreshGitHub();
              },
            },
          ]
        : []),
      {
        id: 'action-nav-hub',
        group: '快捷操作',
        label: '跳转至 Clara · 主控编排中枢',
        subtitle: `查看 ${loops.length} Loop 星图拓扑与吞吐量遥测`,
        kind: 'action',
        onExecute: () => {
          onClose();
          onNavigateSection('orchestration-hub');
        },
      },
      {
        id: 'action-nav-pr',
        group: '快捷操作',
        label: '跳转至实时 PR 代码流',
        subtitle: '查看实时 PR 差异、CI 检查状态、auto-merge.yml 自动合入与 GitHub 审查入口',
        kind: 'action',
        onExecute: () => {
          onClose();
          onNavigateSection('pr-stream');
        },
      },
      {
        id: 'action-clear-filters',
        group: '快捷操作',
        label: '清除全部筛选条件',
        subtitle: '恢复展示全部冲刺研发任务',
        kind: 'action',
        onExecute: () => {
          onClose();
          onClearFilters();
        },
      },
      {
        id: 'action-reset-demo',
        group: '快捷操作',
        label:
          githubSource === 'live'
            ? '清空本地任务并同步实时数据'
            : '重置演示数据 (v3)',
        subtitle:
          githubSource === 'live'
            ? '移除本地手动创建的任务，仅保留 GitHub 与工作流实时数据'
            : `清空本地持久化并恢复 ${loops.length}-Loop 初始演示集`,
        kind: 'action',
        onExecute: () => {
          onClose();
          onResetDemoData();
        },
      },
    ];

    const externalLinkItems: PaletteItem[] = QUICK_LINKS.map((link) => ({
      id: link.id,
      group: '常用入口链接',
      label: link.label,
      subtitle: `${link.description} · ${link.url}`,
      shortcut: '↗',
      kind: 'link',
      href: link.url,
      linkIcon: link.icon,
      onExecute: () => {
        onClose();
        window.open(link.url, '_blank', 'noopener,noreferrer');
      },
    }));

    const loopItems: PaletteItem[] = loops.map((loop) => ({
      id: `loop-${loop.id}`,
      group: `Loop 编排节点 (${loops.length})`,
      label: `按 Loop 筛选：${loop.name}`,
      subtitle: `${loop.id} · ${loop.responsibility}`,
      kind: 'loop',
      onExecute: () => {
        onClose();
        onFilterByLoop(loop.id);
      },
    }));

    const taskItems: PaletteItem[] = tasks.map((task) => ({
      id: `task-${task.id}`,
      group: '研发任务',
      label: `${task.id} · ${task.title}`,
      subtitle: task.pipeline?.prNumber
        ? `PR #${task.pipeline.prNumber} · ${task.pipeline.branch}`
        : task.insightSummary,
      kind: 'task',
      onExecute: () => {
        onClose();
        onSelectTask(task);
      },
    }));

    const all = [
      ...quickActions,
      ...externalLinkItems,
      ...loopItems,
      ...taskItems,
    ];
    if (!q) return all;

    return all.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q),
    );
  }, [
    query,
    tasks,
    loops,
    githubSource,
    onClose,
    onSelectTask,
    onFilterByLoop,
    onClearFilters,
    onNavigateSection,
    onOpenCreateModal,
    onResetDemoData,
    onRefreshGitHub,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) =>
          items.length > 0 ? (prev + 1) % items.length : 0,
        );
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) =>
          items.length > 0 ? (prev - 1 + items.length) % items.length : 0,
        );
      } else if (event.key === 'Enter' && items[activeIndex]) {
        event.preventDefault();
        items[activeIndex].onExecute();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, items, activeIndex]);

  const safeActiveIndex =
    items.length > 0 ? Math.min(activeIndex, items.length - 1) : -1;
  const activeOptionId =
    safeActiveIndex >= 0 && items[safeActiveIndex]
      ? `command-option-${items[safeActiveIndex].id}`
      : undefined;

  useEffect(() => {
    if (!isOpen || !activeOptionId) return;
    const activeEl = document.getElementById(activeOptionId);
    activeEl?.scrollIntoView?.({ block: 'nearest' });
  }, [isOpen, activeOptionId]);

  if (!isOpen) return null;

  const grouped = new Map<PaletteItem['group'], PaletteItem[]>();
  for (const item of items) {
    const list = grouped.get(item.group) ?? [];
    list.push(item);
    grouped.set(item.group, list);
  }

  let runningIndex = -1;

  return (
    <div
      className="overlay-backdrop is-centered"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        className="command-palette-panel"
        role="dialog"
        aria-modal="true"
        aria-label="快速命令面板"
        tabIndex={-1}
      >
        <div className="command-search-row">
          <Search size={17} className="text-cyan" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={items.length > 0}
            aria-autocomplete="list"
            aria-controls={items.length > 0 ? 'command-palette-listbox' : undefined}
            aria-activedescendant={items.length > 0 ? activeOptionId : undefined}
            className="command-search-input"
            placeholder={`搜索任务编号、PR、${loops.length} 个 Loop 或输入快捷命令...`}
            aria-label="搜索命令、任务或 Loop"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="button"
            className="cmd-esc-btn"
            onClick={onClose}
            aria-describedby="cmd-esc-btn-hint"
          >
            <span>ESC</span>
            <X size={13} aria-hidden="true" />
          </button>
          <span id="cmd-esc-btn-hint" className="sr-only">
            关闭快速命令面板
          </span>
        </div>

        <div
          id={items.length > 0 ? 'command-palette-listbox' : undefined}
          className="command-results-list"
          role={items.length > 0 ? 'listbox' : undefined}
          aria-label={items.length > 0 ? '命令结果' : undefined}
          tabIndex={-1}
        >
          {items.length === 0 ? (
            <div className="command-empty-state" role="status">
              未找到匹配「{query}」的任务、Loop 或快捷命令
            </div>
          ) : (
            Array.from(grouped.entries()).map(([groupName, groupItems], groupIdx) => {
              const groupTitleId = `command-group-title-${groupIdx}`;
              return (
              <div
                key={groupName}
                className="command-group"
                role="group"
                aria-labelledby={groupTitleId}
              >
                <div
                  id={groupTitleId}
                  className="command-group-title"
                  role="presentation"
                >
                  {groupName}
                </div>
                {groupItems.map((item) => {
                  runningIndex += 1;
                  const idx = runningIndex;
                  const isActive = idx === safeActiveIndex;
                  const itemIcon =
                    item.id === 'action-create-task' ? (
                      <Plus size={15} />
                    ) : item.id === 'action-refresh-github' ? (
                      <RefreshCw size={15} />
                    ) : item.id === 'action-reset-demo' ? (
                      <RotateCcw size={15} />
                    ) : item.kind === 'link' ? (
                      <ExternalLinkIconGlyph icon={item.linkIcon} />
                    ) : item.kind === 'loop' ? (
                      <Bot size={15} />
                    ) : item.kind === 'task' ? (
                      <FileCode2 size={15} />
                    ) : (
                      <Compass size={15} />
                    );

                  if (item.kind === 'link' && item.href) {
                    return (
                      <a
                        key={item.id}
                        id={`command-option-${item.id}`}
                        href={item.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        role="option"
                        tabIndex={-1}
                        aria-selected={isActive}
                        className={`command-item-btn command-item-link${isActive ? ' is-active' : ''}`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={onClose}
                      >
                        <span className="command-item-icon" aria-hidden="true">
                          {itemIcon}
                        </span>
                        <span className="command-item-text">
                          <span className="command-item-label">
                            {item.label}
                          </span>
                          <span className="command-item-sub">
                            {item.subtitle}
                          </span>
                        </span>
                        <kbd className="command-item-kbd mono-value">
                          {item.shortcut ?? '↗'}
                        </kbd>
                      </a>
                    );
                  }

                  return (
                    <button
                      key={item.id}
                      id={`command-option-${item.id}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={isActive}
                      className={`command-item-btn${isActive ? ' is-active' : ''}`}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={item.onExecute}
                    >
                      <span className="command-item-icon" aria-hidden="true">
                        {itemIcon}
                      </span>
                      <span className="command-item-text">
                        <span className="command-item-label">{item.label}</span>
                        <span className="command-item-sub">{item.subtitle}</span>
                      </span>
                      {item.shortcut && (
                        <kbd className="command-item-kbd mono-value">
                          {item.shortcut}
                        </kbd>
                      )}
                    </button>
                  );
                })}
              </div>
              );
            })
          )}
        </div>

        <div className="command-palette-footer">
          <span className="command-footer-hint">
            <Sparkles size={12} className="text-cyan" aria-hidden="true" />
            <span>↑↓ 导航 · Enter 执行 · ESC 关闭</span>
          </span>
          <span className="mono-value command-footer-count">
            {items.length} 项可用
          </span>
        </div>
      </div>
    </div>
  );
}
