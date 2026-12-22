export type QuickLinkIcon = 'github' | 'actions' | 'design' | 'live';

export interface QuickLinkItem {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  url: string;
  icon: QuickLinkIcon;
}

export const QUICK_LINKS: QuickLinkItem[] = [
  {
    id: 'quick-link-github-repo',
    label: 'GitHub 仓库',
    shortLabel: 'GitHub',
    description: '访问 Clara-rgb-bit/sloop 源代码与 Pull Requests',
    url: 'https://github.com/Clara-rgb-bit/sloop',
    icon: 'github',
  },
  {
    id: 'quick-link-github-actions',
    label: 'GitHub Actions',
    shortLabel: 'Actions',
    description: '查看 CI 验证与 GitHub Pages 自动部署流水线',
    url: 'https://github.com/Clara-rgb-bit/sloop/actions',
    icon: 'actions',
  },
  {
    id: 'quick-link-stitch-design',
    label: 'Stitch Design 画板',
    shortLabel: 'Stitch',
    description: '打开 Stitch Design 项目设计稿与视觉原型',
    url: 'https://stitch.google.com/projects/7799964267428118560',
    icon: 'design',
  },
  {
    id: 'quick-link-live-site',
    label: '线上地址',
    shortLabel: '线上',
    description: '打开 GitHub Pages 部署的实时展示台站点',
    url: 'https://clara-rgb-bit.github.io/sloop/',
    icon: 'live',
  },
];
