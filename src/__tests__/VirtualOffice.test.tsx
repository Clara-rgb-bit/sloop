import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import {
  clearGitHubCache,
  GITHUB_ACTIONS_RUNS_URL,
  GITHUB_API_BASE,
  GITHUB_COMMITS_URL,
  GITHUB_PULLS_URL,
} from '../services/github';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('2.5D Virtual Office Stage & Key Activity Handoffs', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearGitHubCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearGitHubCache();
  });

  it('renders the 3 distinct office zones and all 7 permanent 3D Q-version character assets', () => {
    render(<App />);

    const stage = screen.getByTestId('virtual-office-stage');
    expect(stage).toBeInTheDocument();

    // 3 distinct zones
    expect(within(stage).getByTestId('office-zone-meeting')).toBeInTheDocument();
    expect(
      within(stage).getByTestId('office-zone-workstations'),
    ).toBeInTheDocument();
    expect(within(stage).getByTestId('office-zone-gates')).toBeInTheDocument();

    // All 7 permanent Loop characters render with bundled PNG assets
    const expectedCharacters: { id: string; fileFragment: string }[] = [
      { id: 'nOMWV1Hacco', fileFragment: '07-secretary-clara' },
      { id: 'yEfP99g5IZw', fileFragment: '01-product-manager' },
      { id: 'bJ12_be9kYk', fileFragment: '02-dev-lead' },
      { id: 'KLtMgzvhtP8', fileFragment: '04-test-lead' },
      { id: 'Up1trh_F8Hw', fileFragment: '08-accessibility' },
      { id: '6q03Q_Kh-H4', fileFragment: '09-performance' },
      { id: 'Z5RnqIOqgY4', fileFragment: '10-security' },
    ];

    for (const { id, fileFragment } of expectedCharacters) {
      const standee = within(stage).getByTestId(`office-character-${id}`);
      const img = within(standee).getByRole('img');
      expect(img).toHaveAttribute('src');
      expect(img.getAttribute('src')).toContain(fileFragment);
    }

    // Quality gate telemetry pills
    expect(screen.getByTestId('gate-pill-Up1trh_F8Hw')).toHaveTextContent(
      'WCAG AA',
    );
    expect(screen.getByTestId('gate-pill-6q03Q_Kh-H4')).toHaveTextContent(
      'LCP',
    );
    expect(screen.getByTestId('gate-pill-Z5RnqIOqgY4')).toHaveTextContent(
      '0 告警',
    );
  });

  it('materializes the 3 temporary collaborators on 派发子任务 and hides them when switching to other scenarios', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Initially in pr_handoff — temporary collaborators are departed/hidden
    expect(
      screen.queryByTestId('temporary-collaborators-bay'),
    ).not.toBeInTheDocument();

    // Switch to 派发子任务 (dispatch)
    const dispatchTab = screen.getByTestId('office-scenario-dispatch');
    await user.click(dispatchTab);
    expect(dispatchTab).toHaveAttribute('aria-selected', 'true');

    const bay = screen.getByTestId('temporary-collaborators-bay');
    expect(bay).toBeInTheDocument();

    const expectedTemp = [
      { id: 'temp-dev-engineer', name: '研发工程师', file: '03-dev-engineer' },
      {
        id: 'temp-test-engineer',
        name: '测试工程师',
        file: '05-test-engineer',
      },
      { id: 'temp-ops-engineer', name: '运维工程师', file: '06-ops-engineer' },
    ];

    for (const temp of expectedTemp) {
      const card = within(bay).getByTestId(`temp-collaborator-${temp.id}`);
      expect(card).toHaveTextContent(temp.name);
      const img = within(card).getByRole('img');
      expect(img.getAttribute('src')).toContain(temp.file);
    }

    // Click a temporary collaborator to inspect their dispatched sub-task
    await user.click(
      within(bay).getByTestId('temp-collaborator-temp-dev-engineer'),
    );
    expect(screen.getByTestId('loop-inspector')).toHaveTextContent('研发工程师');
    expect(screen.getByTestId('loop-inspector')).toHaveTextContent(
      'SchedulerPool',
    );

    // Switch to 开会拆解 — temporary collaborators depart
    await user.click(screen.getByTestId('office-scenario-meeting'));
    expect(
      screen.queryByTestId('temporary-collaborators-bay'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('hub-active-badge')).toHaveTextContent(
      '焦点: 战术会议桌',
    );

    // Switch to 门禁巡检 — quality gate focus
    await user.click(screen.getByTestId('office-scenario-gate_guard'));
    expect(screen.getByTestId('hub-active-badge')).toHaveTextContent(
      '焦点: 三大专项门禁卡位',
    );
  });

  it('links PR handoff bridge and gate status to real live GitHub PRs and Actions runs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === GITHUB_PULLS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 95,
                title: 'feat(office): 2.5D virtual office stage',
                state: 'open',
                merged_at: null,
                draft: false,
                html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/95',
                updated_at: new Date().toISOString(),
                head: { ref: 'stitch/25d-virtual-office' },
                user: { login: 'Clara-rgb-bit' },
              },
            ]),
          );
        }
        if (url === GITHUB_ACTIONS_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 777,
                  name: 'CI',
                  status: 'completed',
                  conclusion: 'success',
                  head_branch: 'main',
                  updated_at: new Date().toISOString(),
                  html_url:
                    'https://github.com/Clara-rgb-bit/sloop/actions/runs/777',
                },
              ],
            }),
          );
        }
        if (url === GITHUB_API_BASE) {
          return Promise.resolve(
            jsonResponse({
              full_name: 'Clara-rgb-bit/sloop',
              default_branch: 'main',
              stargazers_count: 20,
              open_issues_count: 0,
              pushed_at: new Date().toISOString(),
              html_url: 'https://github.com/Clara-rgb-bit/sloop',
            }),
          );
        }
        if (url === GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('pr-handoff-pill')).toHaveTextContent('PR #95');
    });
    expect(screen.getByTestId('pr-handoff-pill')).toHaveTextContent('CI PASS');
    expect(screen.getByTestId('office-gates-ci-summary')).toHaveTextContent(
      'LIVE PASS',
    );
  });

  it('clicks a character to filter tasks, inspect Loop metrics, and open the TaskDetailDrawer', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Click 研发主管 (bJ12_be9kYk)
    await user.click(screen.getByTestId('office-character-bJ12_be9kYk'));

    const inspector = screen.getByTestId('loop-inspector');
    expect(inspector).toHaveTextContent('研发主管');
    expect(inspector).toHaveTextContent('bJ12_be9kYk');
    expect(inspector).toHaveTextContent('周均合入 PR');

    // Open associated task detail drawer directly from inspector
    const openDrawerBtn = screen.getByTestId('inspector-open-task-btn');
    await user.click(openDrawerBtn);

    expect(
      screen.getByRole('dialog', {
        name: '异步调度引擎重构与优先级队列背压控制',
      }),
    ).toBeInTheDocument();
  });
});
