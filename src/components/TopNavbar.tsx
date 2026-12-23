import {
  Activity,
  Github,
  Globe,
  Network,
  Palette,
  Search,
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
  onNavigateSection,
  onOpenCommandPalette,
  onOpenCreateModal,
}: TopNavbarProps) {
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
            onClick={onOpenCommandPalette}
            aria-label="打开快速命令面板"
          >
            <Search size={14} className="cmd-trigger-icon" aria-hidden="true" />
            <span>⌘K 快速命令</span>
            <kbd className="cmd-kbd">/</kbd>
          </button>
        </div>

        <div className="navbar-right">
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
    </header>
  );
}
