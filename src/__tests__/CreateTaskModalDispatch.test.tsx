import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CreateTaskModal,
  DISPATCH_TOKEN_STORAGE_KEY,
} from '../components/CreateTaskModal';
import { SEED_LOOPS } from '../data/seedData';
import overlaysCssRaw from '../styles/overlays.css?raw';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('CreateTaskModal authenticated real-dispatch UX', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  afterEach(() => {
    window.sessionStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('defaults to locked local draft mode and saves to local draft without calling /api/workflow/dispatch', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const onCreate = vi.fn();
    const onClose = vi.fn();
    const user = userEvent.setup();

    render(
      <CreateTaskModal
        isOpen
        enableGitHubDispatch
        loops={SEED_LOOPS}
        onClose={onClose}
        onCreate={onCreate}
      />,
    );

    expect(screen.getByTestId('create-modal-draft-badge')).toHaveTextContent(
      '本地草稿',
    );
    expect(
      screen.getByTestId('dispatch-unlock-toggle-btn'),
    ).toHaveTextContent('解锁真实派发');

    await user.type(screen.getByLabelText(/任务标题/), '匿名本地草稿测试');
    await user.click(screen.getByTestId('create-modal-submit-btn'));

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate.mock.calls[0][0]).toMatchObject({
      title: '匿名本地草稿测试',
      isLocalDraft: true,
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('supports unlock -> sessionStorage persistence -> show/hide toggle -> lock/clear flow', async () => {
    const user = userEvent.setup();
    render(
      <CreateTaskModal
        isOpen
        enableGitHubDispatch
        loops={SEED_LOOPS}
        onClose={vi.fn()}
        onCreate={vi.fn()}
      />,
    );

    await user.click(screen.getByTestId('dispatch-unlock-toggle-btn'));
    const tokenInput = screen.getByLabelText(/派发口令/);
    expect(tokenInput).toHaveAttribute('type', 'password');

    await user.click(screen.getByTestId('dispatch-token-visibility-btn'));
    expect(tokenInput).toHaveAttribute('type', 'text');

    await user.type(tokenInput, 'my-secret-passphrase');
    await user.click(screen.getByTestId('dispatch-unlock-confirm-btn'));

    expect(window.sessionStorage.getItem(DISPATCH_TOKEN_STORAGE_KEY)).toBe(
      'my-secret-passphrase',
    );
    expect(screen.getByTestId('dispatch-unlocked-badge')).toHaveTextContent(
      '已解锁真实派发 (GitHub Issue)',
    );
    expect(screen.getByTestId('create-modal-submit-btn')).toHaveTextContent(
      '派发至 GitHub Issue',
    );

    // Lock / clear token
    await user.click(screen.getByTestId('dispatch-lock-btn'));
    expect(
      window.sessionStorage.getItem(DISPATCH_TOKEN_STORAGE_KEY),
    ).toBeNull();
    expect(screen.getByTestId('create-modal-draft-badge')).toBeInTheDocument();
  });

  it('dispatches to POST /api/workflow/dispatch when unlocked, shows Issue link, and calls onDispatched', async () => {
    window.sessionStorage.setItem(
      DISPATCH_TOKEN_STORAGE_KEY,
      'valid-dispatch-token',
    );
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        {
          ok: true,
          issueNumber: 321,
          issueUrl: 'https://github.com/Clara-rgb-bit/sloop/issues/321',
          title: '[Task][P0] 真实派发闭环测试',
          labels: ['stitch-task'],
          signalUpdated: true,
        },
        201,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const onDispatched = vi.fn();
    const onCreate = vi.fn();
    const user = userEvent.setup();

    render(
      <CreateTaskModal
        isOpen
        enableGitHubDispatch
        loops={SEED_LOOPS}
        onClose={vi.fn()}
        onCreate={onCreate}
        onDispatched={onDispatched}
      />,
    );

    await user.type(screen.getByLabelText(/任务标题/), '真实派发闭环测试');
    await user.type(screen.getByLabelText(/任务描述/), '验收标准：创建 Issue 并推进 3D 办公室');
    await user.selectOptions(screen.getByLabelText(/优先级/), 'P0');
    await user.click(screen.getByTestId('create-modal-submit-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('dispatch-success-panel')).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('/api/workflow/dispatch');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer valid-dispatch-token',
    );
    expect(JSON.parse(String(init.body))).toMatchObject({
      title: '真实派发闭环测试',
      description: '验收标准：创建 Issue 并推进 3D 办公室',
      priority: 'P0',
    });

    const issueLink = screen.getByTestId('dispatch-success-issue-link');
    expect(issueLink).toHaveAttribute(
      'href',
      'https://github.com/Clara-rgb-bit/sloop/issues/321',
    );
    expect(issueLink).toHaveAttribute('target', '_blank');
    expect(issueLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByTestId('dispatch-success-panel')).toHaveTextContent(
      'intake_translate',
    );
    expect(onDispatched).toHaveBeenCalledTimes(1);
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('preserves all form inputs on 401/403/503 errors and supports 1-click fallback to local draft', async () => {
    window.sessionStorage.setItem(DISPATCH_TOKEN_STORAGE_KEY, 'test-token');
    const statuses: Array<{ status: number; expectedHint: string }> = [
      { status: 401, expectedHint: 'HTTP 401' },
      { status: 403, expectedHint: 'Issues: Read & Write' },
      { status: 503, expectedHint: 'TASK_DISPATCH_SECRET' },
    ];

    for (const { status, expectedHint } of statuses) {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          jsonResponse({ error: 'err', message: 'failed' }, status),
        ),
      );
      const onClose = vi.fn();
      const onCreate = vi.fn();
      const user = userEvent.setup();

      const { unmount } = render(
        <CreateTaskModal
          isOpen
          enableGitHubDispatch
          loops={SEED_LOOPS}
          onClose={onClose}
          onCreate={onCreate}
        />,
      );

      await user.type(screen.getByLabelText(/任务标题/), '不要丢失我的标题');
      await user.type(screen.getByLabelText(/任务描述/), '不要丢失我的描述内容');
      await user.selectOptions(screen.getByLabelText(/优先级/), 'P2');
      await user.selectOptions(screen.getByLabelText(/层级/), 'HIGH');
      await user.click(screen.getByTestId('create-modal-submit-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('dispatch-error-banner')).toBeInTheDocument();
      });

      // Modal stays open and all form inputs are preserved
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByTestId('dispatch-error-banner')).toHaveAttribute(
        'role',
        'alert',
      );
      expect(screen.getByTestId('dispatch-error-banner')).toHaveTextContent(
        expectedHint,
      );
      expect(screen.getByLabelText(/任务标题/)).toHaveValue('不要丢失我的标题');
      expect(screen.getByLabelText(/任务描述/)).toHaveValue(
        '不要丢失我的描述内容',
      );
      expect(screen.getByLabelText(/优先级/)).toHaveValue('P2');
      expect(screen.getByLabelText(/层级/)).toHaveValue('HIGH');

      if (status === 401) {
        expect(
          screen.getByTestId('dispatch-reenter-token-btn'),
        ).toBeInTheDocument();
      }

      // 1-click fallback to local draft preserves text and closes cleanly
      await user.click(screen.getByTestId('dispatch-fallback-draft-btn'));
      expect(onCreate).toHaveBeenCalledTimes(1);
      expect(onCreate.mock.calls[0][0]).toMatchObject({
        title: '不要丢失我的标题',
        description: '不要丢失我的描述内容',
        priority: 'P2',
        altitude: 'HIGH',
        isLocalDraft: true,
      });
      expect(onClose).toHaveBeenCalledTimes(1);

      unmount();
    }
  });

  it('wraps .panel-body and .panel-footer in a flex-column .modal-form so mobile viewports scroll body without clipping submit button', () => {
    const { container } = render(
      <CreateTaskModal
        isOpen
        enableGitHubDispatch
        loops={SEED_LOOPS}
        onClose={vi.fn()}
        onCreate={vi.fn()}
      />,
    );

    const modalPanel = container.querySelector('.modal-panel');
    expect(modalPanel).not.toBeNull();
    const form = modalPanel!.querySelector(':scope > form.modal-form');
    expect(form).not.toBeNull();
    expect(form!.querySelector('.panel-body')).not.toBeNull();
    const footer = form!.querySelector('.panel-footer');
    expect(footer).not.toBeNull();
    expect(footer!.querySelector('[data-testid="create-modal-submit-btn"]')).not.toBeNull();

    // Verify overlays.css flex-column chain keeps .panel-footer pinned and .panel-body scrollable
    expect(overlaysCssRaw).toMatch(
      /\.modal-panel\s*>\s*form,\s*\.modal-form\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*flex:\s*1;[^}]*min-height:\s*0;[^}]*overflow:\s*hidden;/,
    );
    expect(overlaysCssRaw).toMatch(/\.panel-header\s*\{[^}]*flex-shrink:\s*0;/);
    expect(overlaysCssRaw).toMatch(/\.panel-body\s*\{[^}]*overflow-y:\s*auto;[^}]*flex:\s*1;[^}]*min-height:\s*0;/);
    expect(overlaysCssRaw).toMatch(/\.panel-footer\s*\{[^}]*flex-shrink:\s*0;/);
  });
});
