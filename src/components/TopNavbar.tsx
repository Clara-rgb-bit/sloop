import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Github,
  Globe,
  Keyboard,
  Menu,
  Network,
  Palette,
  Search,
  X,
} from 'lucide-react';
import { QUICK_LINKS, type QuickLinkIcon } from '../data/quickLinks';
import type { GitHubDataSource } from '../types/github';
import type { OverviewMetricsData } from '../utils/metrics';

export type NavSectionId =
  | 'showcase-top'
  | 'orchestration-hub'
  | 'pr-stream'
  | 'active-sprint'
  | 'gateway-radar';

interface TopNavbarProps {
  activeSection: NavSectionId;
  githubSource?: GitHubDataSource;
  metrics?: OverviewMetricsData;
  singleKeyShortcutsEnabled?: boolean;
  onToggleSingleKeyShortcuts?: () => void;
  onNavigateSection: (sectionId: NavSectionId) => void;
  onOpenCommandPalette: () => void;
  onOpenCreateModal: () => void;
}

const NAV_ITEMS: { id: NavSectionId; label: string }[] = [
  { id: 'showcase-top', label: '概览展示台' },
  { id: 'orchestration-hub', label: '3D 办公室' },
  { id: 'pr-stream', label: 'PR 代码流' },
  { id: 'active-sprint', label: '冲刺任务' },
  { id: 'gateway-radar', label: '门禁与效能' },
];

function QuickLinkIconGlyph({ icon }: { icon: QuickLinkIcon }) {
  switch (icon) {
    case 'github':
      return <Github size={14} aria-hidden="true" />;
    case 'actions':
      return <Activity size={14} aria-hidden="true" />;
    case 'design':
      return <Palette size={14} aria-hidden="true" />;
    case 'live':
      return <Globe size={14} aria-hidden="true" />;
  }
}

export function TopNavbar({
  activeSection,
  githubSource = 'demo',
  metrics,
  singleKeyShortcutsEnabled = true,
  onToggleSingleKeyShortcuts,
  onNavigateSection,
  onOpenCommandPalette,
  onOpenCreateModal,
}: TopNavbarProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileNavToggleRef = useRef<HTMLButtonElement>(null);
  const mobileNavPanelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!mobileNavOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMobileNavOpen(false);
        mobileNavToggleRef.current?.focus();
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (
        mobileNavPanelRef.current?.contains(target) ||
        mobileNavToggleRef.current?.contains(target)
      ) {
        return;
      }
      setMobileNavOpen(false);
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [mobileNavOpen]);

  const ciPassRate = metrics?.ciPassRate ?? 0;
  const openPrCount = metrics?.openPrCount ?? 0;
  const mergedPrCount = metrics?.mergedPrCount ?? 0;
  const isLive = githubSource === 'live';
  const statusLabel = isLive
    ? `CI ${ciPassRate}% · 实时`
    : `离线演示 · CI ${ciPassRate}%`;
  const statusTitle = isLive
    ? `GitHub 实时遥测：CI 通过率 ${ciPassRate}%（${metrics?.passingCiCount ?? 0}/${metrics?.totalCiPipelines ?? 0}）· ${openPrCount} Open / ${mergedPrCount} Merged PR`
    : `离线演示模式：本地任务 CI 通过率 ${ciPassRate}%`;

  return (
    <header className="top-navbar">
      <div className="top-navbar-inner">
        <div className="navbar-left">
          <a
            href="#showcase-top"
            className="brand-link"
            onClick={(e) => {
              e.preventDefault();
              onNavigateSection('showcase-top');
            }}
          >
            <span className="brand-icon-box" aria-hidden="true">
              <Network size={16} />
            </span>
            <span className="brand-name">Stitch Loop</span>
          </a>

          <span
            className="newyear-hud-badge"
            data-testid="newyear-hud-badge"
            title="新春贺岁 · 祝团队新年快乐、万事顺遂"
            aria-label="新春贺岁"
          >
            <span className="newyear-hud-dot" aria-hidden="true" />
            <span className="newyear-hud-label">新春</span>
          </span>

          <button
            ref={mobileNavToggleRef}
            type="button"
            className={`mobile-nav-toggle-btn${mobileNavOpen ? ' is-open' : ''}`}
            data-testid="mobile-nav-toggle"
            aria-expanded={mobileNavOpen}
            aria-controls="mobile-nav-disclosure"
            aria-label={mobileNavOpen ? '关闭导航菜单' : '打开导航菜单'}
            onClick={() => setMobileNavOpen((prev) => !prev)}
          >
            {mobileNavOpen ? (
              <X size={16} aria-hidden="true" />
            ) : (
              <Menu size={16} aria-hidden="true" />
            )}
          </button>

          <nav className="navbar-nav" aria-label="模块导航">
            {NAV_ITEMS.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-link-btn${isActive ? ' is-active' : ''}`}
                  aria-current={isActive ? 'location' : undefined}
                  onClick={() => onNavigateSection(item.id)}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="navbar-center">
          <button
            type="button"
            className="cmd-trigger-pill"
            data-testid="cmd-trigger-pill"
            onClick={onOpenCommandPalette}
            aria-describedby="cmd-trigger-pill-hint"
          >
            <Search size={14} className="cmd-trigger-icon" aria-hidden="true" />
            <span>⌘K 快速命令</span>
            {singleKeyShortcutsEnabled && <kbd className="cmd-kbd">/</kbd>}
          </button>
          <span id="cmd-trigger-pill-hint" className="sr-only">
            {singleKeyShortcutsEnabled
              ? '打开快速命令面板，支持 ⌘K 或 / 快捷键'
              : '打开快速命令面板，支持 ⌘K 快捷键（单键快捷键已关闭）'}
          </span>
        </div>

        <div className="navbar-right">
          {onToggleSingleKeyShortcuts && (
            <>
              <button
                type="button"
                className={`office-subtle-btn navbar-shortcuts-toggle${singleKeyShortcutsEnabled ? ' is-active' : ''}`}
                data-testid="navbar-shortcuts-toggle"
                aria-pressed={singleKeyShortcutsEnabled}
                aria-describedby="navbar-shortcuts-toggle-hint"
                onClick={onToggleSingleKeyShortcuts}
                title={
                  singleKeyShortcutsEnabled
                    ? '单键快捷键已开启（/、?、M、P、R、[、]、0-9、-），点击关闭'
                    : '单键快捷键已关闭（⌘K 与 Esc 仍可用），点击开启'
                }
              >
                <Keyboard size={13} aria-hidden="true" />
                <span>{singleKeyShortcutsEnabled ? '单键开' : '单键关'}</span>
              </button>
              <span id="navbar-shortcuts-toggle-hint" className="sr-only">
                {singleKeyShortcutsEnabled
                  ? '关闭全局单键快捷键，⌘K 与 Esc 始终可用'
                  : '开启全局单键快捷键'}
              </span>
            </>
          )}

          <div
            className="navbar-quick-links"
            role="group"
            aria-label="常用入口链接"
          >
            {QUICK_LINKS.map((link) => (
              <a
                key={link.id}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="quick-link-icon-btn"
                aria-label={link.label}
                title={`${link.label} — ${link.description}`}
              >
                <QuickLinkIconGlyph icon={link.icon} />
                <span className="quick-link-short-label">
                  {link.shortLabel}
                </span>
              </a>
            ))}
          </div>

          <div
            className="online-status-pill"
            role="status"
            data-testid="navbar-health-pill"
            aria-label={statusTitle}
            title={statusTitle}
          >
            <span className="pulse-dot-wrapper" aria-hidden="true">
              <span className="pulse-dot-ping" />
              <span className="pulse-dot-core" />
            </span>
            <span className="mono-value">{statusLabel}</span>
          </div>

          <button
            type="button"
            className="glow-cta-btn"
            onClick={onOpenCreateModal}
          >
            <span>+ 新建研发任务</span>
          </button>
        </div>
      </div>

      {mobileNavOpen && (
        <nav
          id="mobile-nav-disclosure"
          ref={mobileNavPanelRef}
          className="mobile-nav-disclosure"
          data-testid="mobile-nav-panel"
          aria-label="移动端模块导航"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`mobile-nav-item-btn${isActive ? ' is-active' : ''}`}
                aria-current={isActive ? 'location' : undefined}
                onClick={() => {
                  onNavigateSection(item.id);
                  setMobileNavOpen(false);
                }}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      )}
    </header>
  );
}
