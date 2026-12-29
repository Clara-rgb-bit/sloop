import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatCiFailureCopyText,
  formatCiFailureSingleLine,
  isValidCiFailureSummary,
} from '../../shared/ciFailureSummary';
import {
  MOBILE_VIEWPORT_MEDIA_QUERY,
  useIsMobileViewport,
} from '../hooks/useIsMobileViewport';
import {
  cancelClaraDispatchCard,
  clearClaraMemoryNotice,
  confirmClaraDispatchCard,
  getClaraChatStoreSnapshot,
  resetClaraChatOnConfigClear,
  sendClaraChatMessage,
} from '../services/claraChatStore';
import {
  CLARA_CHAT_HISTORY_STORAGE_KEY,
  formatClaraLlmBubble,
  isLocalEndpoint,
  streamClaraChatCompletion,
  testClaraLlmConnection,
  validateClaraLlmConfig,
  type ClaraLlmConfig,
  type ClaraOfficeContextSnapshot,
} from '../services/claraLlm';

describe('QA Batch 2 targeted coverage: shared/ciFailureSummary.ts', () => {
  it('validates CiFailureSummary payloads across all structural and enum branches', () => {
    expect(isValidCiFailureSummary(null)).toBe(false);
    expect(isValidCiFailureSummary('string')).toBe(false);
    expect(isValidCiFailureSummary([])).toBe(false);
    expect(isValidCiFailureSummary({ summary: '   ' })).toBe(false);
    expect(isValidCiFailureSummary({ summary: 'ok', checkName: 123 })).toBe(false);
    expect(isValidCiFailureSummary({ summary: 'ok', stepName: false })).toBe(false);
    expect(isValidCiFailureSummary({ summary: 'ok', source: 'invalid_source' })).toBe(false);
    expect(isValidCiFailureSummary({ summary: 'ok', source: 42 })).toBe(false);

    expect(
      isValidCiFailureSummary({
        checkName: 'Verify',
        stepName: 'Lint',
        summary: 'Unused var',
        source: 'annotation',
      }),
    ).toBe(true);
    expect(isValidCiFailureSummary({ summary: 'Minimal valid summary' })).toBe(true);
  });

  it('falls back to "CI" label when fallbackCheckName sanitizes to empty', () => {
    const singleLine = formatCiFailureSingleLine(
      'https://github.com/Clara-rgb-bit/sloop/runs/1',
      null,
    );
    expect(singleLine).toContain('CI · ');

    const copyText = formatCiFailureCopyText(
      'https://github.com/Clara-rgb-bit/sloop/runs/1',
      null,
    );
    expect(copyText).toContain('[CI 失败摘要] CI');
  });
});

describe('QA Batch 2 targeted coverage: src/hooks/useIsMobileViewport.ts', () => {
  const originalMatchMedia = window.matchMedia;

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it('updates state on MediaQueryList change events and cleans up listener', () => {
    let listener: ((event: MediaQueryListEvent) => void) | null = null;
    const removeEventListener = vi.fn();
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: (_type: string, cb: (event: MediaQueryListEvent) => void) => {
        listener = cb;
      },
      removeEventListener,
    }));

    const { result, unmount } = renderHook(() => useIsMobileViewport());
    expect(result.current).toBe(false);
    expect(window.matchMedia).toHaveBeenCalledWith(MOBILE_VIEWPORT_MEDIA_QUERY);

    act(() => {
      listener?.({ matches: true } as MediaQueryListEvent);
    });
    expect(result.current).toBe(true);

    unmount();
    expect(removeEventListener).toHaveBeenCalledTimes(1);
  });

  it('supports legacy addListener/removeListener and gracefully handles missing listener APIs', () => {
    let legacyListener: ((event: MediaQueryListEvent) => void) | null = null;
    const removeListener = vi.fn();
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: true,
      media: query,
      addListener: (cb: (event: MediaQueryListEvent) => void) => {
        legacyListener = cb;
      },
      removeListener,
    }));

    const { result, unmount } = renderHook(() => useIsMobileViewport());
    expect(result.current).toBe(true);

    act(() => {
      legacyListener?.({ matches: false } as MediaQueryListEvent);
    });
    expect(result.current).toBe(false);

    unmount();
    expect(removeListener).toHaveBeenCalledTimes(1);

    // Neither addEventListener nor addListener present
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
    }));
    const { result: res2, unmount: unmount2 } = renderHook(() => useIsMobileViewport());
    expect(res2.current).toBe(false);
    unmount2();
  });
});

describe('QA Batch 2 targeted coverage: src/services/claraChatStore.ts & claraLlm.ts', () => {
  const sampleConfig: ClaraLlmConfig = {
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5',
    apiKey: '',
  };

  const sampleSnapshot: ClaraOfficeContextSnapshot = {
    workflow: {
      mode: 'live_github',
      stageIndex: 3,
      stage: 'pr_review',
      stageLabel: '代码审查',
      activeDepartment: '研发工程部',
      activeOwners: [],
      activeTaskSummary: 'Test requirement',
      lastSyncedAt: '2026-06-01T12:00:00Z',
      lifecyclePhase: 'working',
      requirementId: 'SL-999',
      requirementTitle: 'Test requirement',
      prNumber: 99,
      runId: 1,
      ciStatus: 'passing',
      activeRoles: ['clara'],
      broadcast: 'All green',
      updatedAt: '2026-06-01T12:00:00Z',
      source: 'live_github',
    },
    tasks: [],
  };

  beforeEach(() => {
    window.localStorage.clear();
    resetClaraChatOnConfigClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('covers dispatch card confirm failure recovery and cancellation in claraChatStore', async () => {
    const fetchMock: typeof fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '好的，我来帮你派发这个任务。',
                tool_calls: [
                  {
                    id: 'call_dispatch_1',
                    function: {
                      name: 'dispatch_task',
                      arguments: JSON.stringify({
                        targetRole: 'dev-lead',
                        title: '修复 PR CI 状态回退',
                        summary: '确保已关闭未合并 PR 不显示运行中',
                        priority: 'P1',
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    await sendClaraChatMessage({
      config: sampleConfig,
      text: '帮我派发给研发主管修复 PR CI 状态回退',
      snapshot: sampleSnapshot,
      fetchImpl: fetchMock,
    });

    const msgWithDispatch = getClaraChatStoreSnapshot().messages.find((m) => m.dispatchIntent);
    expect(msgWithDispatch).toBeDefined();
    expect(msgWithDispatch?.dispatchStatus).toBe('pending');

    // Confirm fails -> reverts to pending with error note
    await confirmClaraDispatchCard(msgWithDispatch!.id, async () => {
      throw new Error('network error');
    });
    const afterFail = getClaraChatStoreSnapshot().messages.find(
      (m) => m.id === msgWithDispatch!.id,
    );
    expect(afterFail?.dispatchStatus).toBe('pending');
    expect(afterFail?.dispatchNote).toContain('异常');

    // Cancel pending card
    cancelClaraDispatchCard(msgWithDispatch!.id);
    const afterCancel = getClaraChatStoreSnapshot().messages.find(
      (m) => m.id === msgWithDispatch!.id,
    );
    expect(afterCancel?.dispatchStatus).toBe('cancelled');

    // No-op confirm on already cancelled card
    await confirmClaraDispatchCard(msgWithDispatch!.id);
    expect(
      getClaraChatStoreSnapshot().messages.find((m) => m.id === msgWithDispatch!.id)
        ?.dispatchStatus,
    ).toBe('cancelled');

    // clearClaraMemoryNotice no-op when empty
    clearClaraMemoryNotice();
    expect(window.localStorage.getItem(CLARA_CHAT_HISTORY_STORAGE_KEY)).toBeTruthy();
  });

  it('covers claraLlm config validation, bubble formatting, HTTP errors, and connection test branches', async () => {
    expect(isLocalEndpoint('not-a-url')).toBe(false);
    expect(isLocalEndpoint('ftp://localhost:11434')).toBe(false);
    expect(isLocalEndpoint('http://127.0.0.1:11434/v1')).toBe(true);

    expect(validateClaraLlmConfig({ baseUrl: '', model: 'm', apiKey: '' }).valid).toBe(false);
    expect(validateClaraLlmConfig({ baseUrl: '://bad', model: 'm', apiKey: '' }).valid).toBe(false);
    expect(
      validateClaraLlmConfig({ baseUrl: 'http://api.example.com/v1', model: 'm', apiKey: 'k' })
        .valid,
    ).toBe(false);
    expect(
      validateClaraLlmConfig({ baseUrl: 'https://api.example.com/v1', model: '', apiKey: 'k' })
        .valid,
    ).toBe(false);
    expect(
      validateClaraLlmConfig({ baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: '' })
        .valid,
    ).toBe(false);

    expect(formatClaraLlmBubble('thinking')).toBe('Clara 正在思考…');
    expect(formatClaraLlmBubble('streaming', '```json\n{}\n```')).toBe('Clara 正在回复…');
    expect(formatClaraLlmBubble('streaming', '这是一个超过二十二个字符的非常长的回复测试文本用于截断校验')).toMatch(/…$/);

    // HTTP error formatting branches (401, 404, 429, 500, 400)
    for (const status of [401, 404, 429, 500, 400]) {
      const res = await testClaraLlmConnection(
        sampleConfig,
        vi.fn().mockResolvedValue(new Response('err', { status })),
      );
      expect(res.ok).toBe(false);
    }

    // Network/CORS failure in streamClaraChatCompletion
    await expect(
      streamClaraChatCompletion({
        config: sampleConfig,
        messages: [{ role: 'user', content: 'hi' }],
        fetchImpl: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
      }),
    ).rejects.toThrow();

    // AbortError rethrows directly
    const abortErr = new DOMException('Aborted', 'AbortError');
    await expect(
      streamClaraChatCompletion({
        config: sampleConfig,
        messages: [{ role: 'user', content: 'hi' }],
        fetchImpl: vi.fn().mockRejectedValue(abortErr),
      }),
    ).rejects.toThrow('Aborted');
  });
});

describe('QA Batch 2 targeted coverage: scripts/validate-character-glbs.mjs dynamic discovery', () => {
  it('discovers extra .glb files in characters/ and furniture/ and flags unexpected .glb files elsewhere', async () => {
    const fsSpecifier = 'node:fs';
    const osSpecifier = 'node:os';
    const pathSpecifier = 'node:path';
    const validatorSpecifier = '../../scripts/validate-character-glbs.mjs';
    const fsMod = (await import(/* @vite-ignore */ fsSpecifier)) as {
      mkdtempSync(prefix: string): string;
      mkdirSync(dir: string, opts?: { recursive?: boolean }): void;
      writeFileSync(file: string, data: string): void;
      rmSync(target: string, opts?: { recursive?: boolean; force?: boolean }): void;
    };
    const osMod = (await import(/* @vite-ignore */ osSpecifier)) as {
      tmpdir(): string;
    };
    const pathMod = (await import(/* @vite-ignore */ pathSpecifier)) as {
      join(...parts: string[]): string;
    };
    const validatorMod = (await import(/* @vite-ignore */ validatorSpecifier)) as {
      FLAGSHIP_CHARACTER_FILES: string[];
      FURNITURE_GLB_FILES: string[];
      discoverModelGlbs: (dir?: string) => {
        characterFiles: string[];
        furnitureFiles: string[];
        unexpectedGlbs: string[];
      };
    };

    const tmpDir = fsMod.mkdtempSync(pathMod.join(osMod.tmpdir(), 'sloop-glb-disc-'));
    try {
      fsMod.mkdirSync(pathMod.join(tmpDir, 'characters'), { recursive: true });
      fsMod.mkdirSync(pathMod.join(tmpDir, 'furniture'), { recursive: true });
      fsMod.mkdirSync(pathMod.join(tmpDir, 'misc'), { recursive: true });
      fsMod.writeFileSync(pathMod.join(tmpDir, 'characters', 'extra-char.glb'), 'stub');
      fsMod.writeFileSync(pathMod.join(tmpDir, 'furniture', 'extra-desk.glb'), 'stub');
      fsMod.writeFileSync(pathMod.join(tmpDir, 'stray-root.glb'), 'stub');
      fsMod.writeFileSync(pathMod.join(tmpDir, 'misc', 'stray-nested.glb'), 'stub');

      const discovered = validatorMod.discoverModelGlbs(tmpDir);
      expect(discovered.characterFiles).toContain('extra-char.glb');
      expect(discovered.characterFiles.length).toBe(
        validatorMod.FLAGSHIP_CHARACTER_FILES.length + 1,
      );
      expect(discovered.furnitureFiles).toContain('extra-desk.glb');
      expect(discovered.furnitureFiles.length).toBe(
        validatorMod.FURNITURE_GLB_FILES.length + 1,
      );
      expect(discovered.unexpectedGlbs).toEqual([
        'misc/stray-nested.glb',
        'stray-root.glb',
      ]);
    } finally {
      fsMod.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
