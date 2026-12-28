import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LivePrStreamCard } from '../components/LivePrStreamCard';
import type { GitHubPullRequest } from '../types/github';
import globalCssRaw from '../styles/global.css?raw';

describe('PR stream card branch, diff, and list clipping safeguards', () => {
  it('renders title={pr.branch} on live GitHub PR branch labels for full branch inspection', () => {
    const longBranch =
      'stitch/fix-art-batch-1-visual-3d-polish-very-long-branch-name-for-tooltip-check';
    const pulls: GitHubPullRequest[] = [
      {
        number: 165,
        title: 'Polish radar sparkline and PR stream clipping',
        state: 'OPEN',
        isDraft: false,
        branch: longBranch,
        author: 'clara',
        url: 'https://github.com/Clara-rgb-bit/sloop/pull/165',
        updatedAt: new Date().toISOString(),
      },
    ];

    // Hidden by default when SHOW_GITHUB_UI is false
    const { container: defaultContainer, unmount: unmountDefault } = render(
      <LivePrStreamCard
        prTasks={[]}
        activePrTask={null}
        loopMap={new Map()}
        githubPulls={pulls}
        githubSource="live"
        onSelectPrTask={vi.fn()}
        onMergePr={vi.fn()}
        onInspectTask={vi.fn()}
      />,
    );
    expect(defaultContainer.querySelector('.github-pr-branch')).toBeNull();
    expect(defaultContainer.textContent).not.toContain(longBranch);
    unmountDefault();

    // Visible with full tooltip when showGitHubUi is enabled
    const { container } = render(
      <LivePrStreamCard
        prTasks={[]}
        activePrTask={null}
        loopMap={new Map()}
        githubPulls={pulls}
        githubSource="live"
        showGitHubUi={true}
        onSelectPrTask={vi.fn()}
        onMergePr={vi.fn()}
        onInspectTask={vi.fn()}
      />,
    );

    const branchEl = container.querySelector('.github-pr-branch');
    expect(branchEl).not.toBeNull();
    expect(branchEl?.getAttribute('title')).toBe(longBranch);
    const branchSpan = branchEl?.querySelector('span');
    expect(branchSpan?.textContent).toBe(longBranch);
  });

  it('defines branch ellipsis truncation on .github-pr-branch > span with non-shrinking icon', () => {
    const branchRule = globalCssRaw.match(/(?:^|\n)\.github-pr-branch\s*\{([^}]*)\}/);
    expect(branchRule).not.toBeNull();
    expect(branchRule![1]).toContain('min-width: 0;');

    const iconRule = globalCssRaw.match(/(?:^|\n)\.github-pr-branch\s*>\s*svg\s*\{([^}]*)\}/);
    expect(iconRule).not.toBeNull();
    expect(iconRule![1]).toContain('flex-shrink: 0;');

    const spanRule = globalCssRaw.match(/(?:^|\n)\.github-pr-branch\s*>\s*span\s*\{([^}]*)\}/);
    expect(spanRule).not.toBeNull();
    expect(spanRule![1]).toContain('min-width: 0;');
    expect(spanRule![1]).toContain('overflow: hidden;');
    expect(spanRule![1]).toContain('text-overflow: ellipsis;');
    expect(spanRule![1]).toContain('white-space: nowrap;');
  });

  it('allows wide .diff-line rows to scroll horizontally with full-width row highlights', () => {
    const diffLineRule = globalCssRaw.match(/(?:^|\n)\.diff-line\s*\{([^}]*)\}/);
    expect(diffLineRule).not.toBeNull();
    const body = diffLineRule![1];
    expect(body).toContain('width: max-content;');
    expect(body).toContain('min-width: 100%;');
    expect(body).toContain('grid-template-columns: 14px 28px 10px max-content;');
  });

  it('applies subtle edge fade masks to .terminal-diff-body, .github-pr-list, and .pr-switcher-row', () => {
    for (const selector of ['.terminal-diff-body', '.github-pr-list', '.pr-switcher-row']) {
      const escaped = selector.replace('.', '\\.');
      const match = globalCssRaw.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`));
      expect(match, `Expected CSS rule for ${selector}`).not.toBeNull();
      expect(match![1]).toContain('mask-image:');
      expect(match![1]).toContain('-webkit-mask-image:');
    }
  });
});
