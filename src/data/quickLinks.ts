export type QuickLinkIcon = 'github';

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
];
