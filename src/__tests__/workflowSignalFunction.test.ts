import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractSignalFromMarkdown,
  isTrustedPullRequest,
  isTrustedSignalAuthor,
  normalizeSignalTtlMinutes,
  onRequestGet,
  onRequestPost,
  resetWorkflowEdgeCachesForTests,
  sanitizeGitHubHandle,
  sanitizeShortText,
  timingSafeEqualString,
  WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL,
  WORKFLOW_GITHUB_COMMITS_URL,
  WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL,
  WORKFLOW_GITHUB_PULLS_URL,
  WORKFLOW_GITHUB_RUNS_URL,
  WORKFLOW_GITHUB_SIGNAL_ISSUES_URL,
  type WorkflowEnv,
  type WorkflowPagesContext,
} from '../../functions/api/workflow';
import {
  applyHandoffTransition,
  mergeGatewayTelemetry,
  normalizeAndSynthesizeGatewayTelemetry,
  STAGE_METADATA as EDGE_STAGE_METADATA,
} from '../../functions/api/_workflow/roles';
import { STAGE_METADATA as CANONICAL_STAGE_METADATA } from '../../shared/workflowContracts';
import { SHARED_STAGE_METADATA } from '../../shared/workflowEngine';
import { onRequestPost as signalRouteOnRequestPost } from '../../functions/api/workflow/signal';
import {
  GITHUB_API_BASE as PROXY_GITHUB_API_BASE,
  onRequestGet as githubProxyOnRequestGet,
} from '../../functions/api/github';
import {
  DEFAULT_WORKFLOW_STATE,
  deriveLiveWorkflowState,
} from '../services/workflowState';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createGetContext(
  env: WorkflowEnv = {},
  url = 'https://sloop-4tt.pages.dev/api/workflow',
): {
  context: WorkflowPagesContext;
  waitUntilMock: ReturnType<typeof vi.fn>;
} {
  const waitUntilMock = vi.fn();
  return {
    context: {
      request: new Request(url, { method: 'GET' }),
      env,
      waitUntil: waitUntilMock,
    },
    waitUntilMock,
  };
}

function createPostContext(
  body: unknown,
  options: {
    env?: WorkflowEnv;
    authHeader?: string;
    url?: string;
    rawBody?: string;
  } = {},
): {
  context: WorkflowPagesContext;
  waitUntilMock: ReturnType<typeof vi.fn>;
} {
  const waitUntilMock = vi.fn();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.authHeader !== undefined) {
    headers.Authorization = options.authHeader;
  }
  return {
    context: {
      request: new Request(
        options.url ?? 'https://sloop-4tt.pages.dev/api/workflow',
        {
          method: 'POST',
          headers,
          body: options.rawBody ?? JSON.stringify(body),
        },
      ),
      env: options.env ?? {},
      waitUntil: waitUntilMock,
    },
    waitUntilMock,
  };
}

describe('Pre-PR Workflow Signal Helpers', () => {
  it('extracts structured JSON signal blocks from fenced markdown and raw JSON', () => {
    const fenced = extractSignalFromMarkdown(`
      Starting intake for new request:
      \`\`\`json
      {
        "stage": "intake_translate",
        "task": "Add live pre-PR signal",
        "summary": "Clara translating user request",
        "requestedBy": "@Clara-rgb-bit",
        "ttlMinutes": 45
      }
      \`\`\`
    `);
    expect(fenced).toMatchObject({
      stage: 'intake_translate',
      task: 'Add live pre-PR signal',
      summary: 'Clara translating user request',
      requestedBy: 'Clara-rgb-bit',
      ttlMinutes: 45,
    });

    const raw = extractSignalFromMarkdown(
      JSON.stringify({
        stage: 'pm_analysis',
        summary: 'Decomposing user stories',
      }),
    );
    expect(raw).toMatchObject({
      stage: 'pm_analysis',
      summary: 'Decomposing user stories',
    });

    expect(extractSignalFromMarkdown('not json at all')).toBeNull();
    expect(extractSignalFromMarkdown('```json\n{broken\n```')).toBeNull();
  });

  it('sanitizes text, rejects email/PII in requestedBy, caps TTL, and compares secrets in constant time', () => {
    expect(sanitizeShortText('  hello\n\t<script>world</script>  ', 50)).toBe(
      'hello scriptworld/script',
    );
    expect(sanitizeShortText('a'.repeat(200), 20)?.length).toBeLessThanOrEqual(
      20,
    );

    expect(sanitizeGitHubHandle('@Clara-rgb-bit')).toBe('Clara-rgb-bit');
    expect(sanitizeGitHubHandle('clara@example.com')).toBeUndefined();
    expect(sanitizeGitHubHandle('Clara Smith')).toBeUndefined();
    expect(sanitizeGitHubHandle('-bad-handle')).toBeUndefined();

    expect(normalizeSignalTtlMinutes(undefined)).toBe(30);
    expect(normalizeSignalTtlMinutes(-10)).toBe(30);
    expect(normalizeSignalTtlMinutes(500)).toBe(120);
    expect(normalizeSignalTtlMinutes(15)).toBe(15);

    expect(timingSafeEqualString('super-secret', 'super-secret')).toBe(true);
    expect(timingSafeEqualString('super-secret', 'super-secrex')).toBe(false);
    expect(timingSafeEqualString('short', 'longer-secret')).toBe(false);
  });
});

describe('Cloudflare Pages Function: GET /api/workflow pre-PR signal polling', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns fresh pre-PR signal from workflow-signal issue body when no open PR or running CI exists', async () => {
    const nowIso = new Date().toISOString();
    const oldMergedIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();

    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 110,
                title: 'feat: previous release',
                state: 'closed',
                merged_at: oldMergedIso,
                updated_at: oldMergedIso,
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 9001,
                  name: 'Deploy to Cloudflare Pages',
                  status: 'completed',
                  conclusion: 'success',
                  head_branch: 'main',
                  updated_at: oldMergedIso,
                },
              ],
            }),
          );
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 404,
                title: '[workflow-signal] Pre-PR intake',
                state: 'open',
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: `\`\`\`json\n${JSON.stringify({
                  stage: 'intake_translate',
                  task: 'Add pre-PR workflow signal',
                  summary: 'Clara translating user request into spec',
                  requestedBy: '@Clara-rgb-bit',
                  updatedAt: nowIso,
                  ttlMinutes: 45,
                })}\n\`\`\``,
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const { context } = createGetContext({ GITHUB_TOKEN: 'ghp_test_token' });
    const res = await onRequestGet(context);
    expect(res.status).toBe(200);
    const data = (await res.json()) as Record<string, unknown>;
    expect(data.stage).toBe('intake_translate');
    expect(data.lifecyclePhase).toBe('intake');
    expect(data.requirementId).toBe('ISSUE #404');
    expect(data.requirementTitle).toBe('Add pre-PR workflow signal');
    expect(data.activeTaskSummary).toBe(
      'Clara translating user request into spec',
    );
    expect(data.broadcast).toContain('@Clara-rgb-bit');
    expect(data.source).toBe('live_github');
    expect(data.prNumber).toBeNull();
    expect(data.signalMeta).toMatchObject({
      issueNumber: 404,
      requestedBy: 'Clara-rgb-bit',
      ttlMinutes: 45,
    });
  });

  it('prefers latest comment signal over issue body and falls back to [workflow-signal] title prefix', async () => {
    const bodyIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const commentIso = new Date(Date.now() - 1 * 60 * 1000).toISOString();

    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 501,
                title: '[workflow-signal] Active sprint signal',
                state: 'open',
                comments: 2,
                updated_at: commentIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [],
                body: JSON.stringify({
                  stage: 'intake_translate',
                  summary: 'Old body stage',
                  updatedAt: bodyIso,
                }),
              },
            ]),
          );
        }
        if (url.includes('/issues/501/comments')) {
          return Promise.resolve(
            jsonResponse([
              {
                id: 1,
                created_at: commentIso,
                updated_at: commentIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                body: '```json\n{"stage":"pm_analysis","task":"Design signal contract","summary":"PM breaking down acceptance criteria"}\n```',
              },
              {
                id: 2,
                created_at: commentIso,
                updated_at: commentIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                body: 'Human note without JSON block',
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const { context } = createGetContext();
    const res = await onRequestGet(context);
    const data = (await res.json()) as Record<string, unknown>;
    expect(data.stage).toBe('pm_analysis');
    expect(data.requirementId).toBe('ISSUE #501');
    expect(data.requirementTitle).toBe('Design signal contract');
    expect(data.activeTaskSummary).toBe('PM breaking down acceptance criteria');
  });

  it('enforces precedence: open PR and running CI override fresh pre-PR signals', async () => {
    const nowIso = new Date().toISOString();

    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 700,
                title: 'feat: open PR takes precedence',
                state: 'open',
                draft: false,
                merged_at: null,
                updated_at: nowIso,
                head: {
                  ref: 'feat/pr-priority',
                  repo: { full_name: 'Clara-rgb-bit/sloop' },
                },
                author_association: 'OWNER',
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 502,
                title: '[workflow-signal] Should be overridden by open PR',
                state: 'open',
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'intake_translate',
                  summary: 'Pre-PR signal',
                  updatedAt: nowIso,
                }),
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const { context } = createGetContext();
    const res = await onRequestGet(context);
    const data = (await res.json()) as Record<string, unknown>;
    expect(data.stage).toBe('pr_review');
    expect(data.prNumber).toBe(700);
  });

  it('enforces precedence against recent deploy_release based on merged_at timestamp', async () => {
    const mergedAtIso = new Date(Date.now() - 4 * 60 * 1000).toISOString();
    const newerSignalIso = new Date(Date.now() - 1 * 60 * 1000).toISOString();
    const olderSignalIso = new Date(Date.now() - 8 * 60 * 1000).toISOString();

    const makeFetchMock = (signalUpdatedAt: string) =>
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 710,
                title: 'feat: recently merged PR',
                state: 'closed',
                merged_at: mergedAtIso,
                updated_at: mergedAtIso,
                head: {
                  ref: 'feat/recent-release',
                  repo: { full_name: 'Clara-rgb-bit/sloop' },
                },
                author_association: 'OWNER',
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 9100,
                  name: 'Deploy to Cloudflare Pages',
                  status: 'completed',
                  conclusion: 'success',
                  head_branch: 'main',
                  updated_at: mergedAtIso,
                },
              ],
            }),
          );
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 503,
                title: '[workflow-signal] Next task',
                state: 'open',
                comments: 0,
                updated_at: signalUpdatedAt,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'dev_dispatch',
                  summary: 'Dispatching next task',
                  updatedAt: signalUpdatedAt,
                  ttlMinutes: 30,
                }),
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      });

    vi.stubGlobal('caches', undefined);

    // 1. Signal newer than merged_at -> pre-PR signal wins
    vi.stubGlobal('fetch', makeFetchMock(newerSignalIso));
    const newerRes = await onRequestGet(createGetContext().context);
    const newerData = (await newerRes.json()) as Record<string, unknown>;
    expect(newerData.stage).toBe('dev_dispatch');
    expect(newerData.requirementId).toBe('ISSUE #503');

    // 2. Signal older than merged_at while deploy_release is still in release window -> deploy_release wins
    vi.stubGlobal('fetch', makeFetchMock(olderSignalIso));
    const olderRes = await onRequestGet(createGetContext().context);
    const olderData = (await olderRes.json()) as Record<string, unknown>;
    expect(olderData.stage).toBe('deploy_release');
    expect(olderData.lifecyclePhase).toBe('release');
    expect(olderData.prNumber).toBe(710);
  });

  it('expires stale pre-PR signals past ttlMinutes and ignores non-allowlisted stages or API failures', async () => {
    const expiredIso = new Date(Date.now() - 45 * 60 * 1000).toISOString();
    const oldMainRunIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();

    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 9200,
                  name: 'Deploy to Cloudflare Pages',
                  status: 'completed',
                  conclusion: 'success',
                  head_branch: 'main',
                  updated_at: oldMainRunIso,
                },
              ],
            }),
          );
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 504,
                title: '[workflow-signal] Stale signal',
                state: 'open',
                comments: 0,
                updated_at: expiredIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'intake_translate',
                  summary: 'Expired task',
                  updatedAt: expiredIso,
                  ttlMinutes: 30,
                }),
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const expiredRes = await onRequestGet(createGetContext().context);
    const expiredData = (await expiredRes.json()) as Record<string, unknown>;
    expect(expiredData.stage).toBe('deploy_release');
    expect(expiredData.lifecyclePhase).toBe('idle');

    // Non-allowlisted stage ('pr_review') & Issues API 500 error both gracefully fall back
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 9201,
                  name: 'Deploy to Cloudflare Pages',
                  status: 'completed',
                  conclusion: 'success',
                  head_branch: 'main',
                  updated_at: oldMainRunIso,
                },
              ],
            }),
          );
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(jsonResponse({ message: 'Internal Error' }, 500));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const errorRes = await onRequestGet(createGetContext().context);
    expect(errorRes.status).toBe(200);
    const errorData = (await errorRes.json()) as Record<string, unknown>;
    expect(errorData.stage).toBe('deploy_release');
  });

  it('ignores untrusted external comments on trusted labeled issues and untrusted fallback [workflow-signal] issues', async () => {
    const nowIso = new Date().toISOString();
    const olderIso = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    const oldMainRunIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();

    expect(isTrustedSignalAuthor({ author_association: 'OWNER' })).toBe(true);
    expect(isTrustedSignalAuthor({ author_association: 'MEMBER' })).toBe(true);
    expect(isTrustedSignalAuthor({ author_association: 'COLLABORATOR' })).toBe(true);
    expect(
      isTrustedSignalAuthor({
        author_association: 'NONE',
        user: { login: 'Clara-rgb-bit' },
      }),
    ).toBe(true);
    expect(
      isTrustedSignalAuthor({
        author_association: 'NONE',
        user: { login: 'external-attacker' },
      }),
    ).toBe(false);
    expect(isTrustedSignalAuthor({})).toBe(false);

    vi.stubGlobal('caches', undefined);

    // Case 1: External comment (author_association: 'NONE') cannot spoof or clear trusted issue body
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 404,
                title: '[workflow-signal] Owner signal',
                state: 'open',
                comments: 2,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'dev_dispatch',
                  task: 'LEGIT_OWNER_TASK',
                  summary: 'Owner task in progress',
                  updatedAt: olderIso,
                  ttlMinutes: 30,
                }),
              },
            ]),
          );
        }
        if (url.includes('/issues/404/comments')) {
          return Promise.resolve(
            jsonResponse([
              {
                id: 10,
                created_at: nowIso,
                updated_at: nowIso,
                author_association: 'NONE',
                user: { login: 'external-attacker' },
                body: '```json\n{"stage":"pm_analysis","task":"CANARY_COMMENT_SPOOF_TASK","updatedAt":"' + nowIso + '"}\n```',
              },
              {
                id: 11,
                created_at: nowIso,
                updated_at: nowIso,
                author_association: 'NONE',
                user: { login: 'external-attacker' },
                body: '```json\n{"stage":"idle","updatedAt":"' + nowIso + '"}\n```',
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const case1Res = await onRequestGet(
      createGetContext({ GITHUB_TOKEN: 'test-gh-token' }).context,
    );
    expect(case1Res.status).toBe(200);
    const case1Data = (await case1Res.json()) as Record<string, unknown>;
    expect(case1Data.stage).toBe('dev_dispatch');
    expect(case1Data.requirementTitle).toBe('LEGIT_OWNER_TASK');
    expect(case1Data.requirementTitle).not.toBe('CANARY_COMMENT_SPOOF_TASK');

    // Case 2: External fallback '[workflow-signal]' issue #999 is ignored
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 9300,
                  name: 'Deploy to Cloudflare Pages',
                  status: 'completed',
                  conclusion: 'success',
                  head_branch: 'main',
                  updated_at: oldMainRunIso,
                },
              ],
            }),
          );
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 999,
                title: '[workflow-signal] External spoof issue',
                state: 'open',
                comments: 0,
                updated_at: nowIso,
                author_association: 'NONE',
                user: { login: 'external-attacker' },
                labels: [],
                body: JSON.stringify({
                  stage: 'intake_translate',
                  task: 'SPOOFED_ISSUE_TASK',
                  updatedAt: nowIso,
                  ttlMinutes: 60,
                }),
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const case2Res = await onRequestGet(
      createGetContext({ GITHUB_TOKEN: 'test-gh-token' }).context,
    );
    expect(case2Res.status).toBe(200);
    const case2Data = (await case2Res.json()) as Record<string, unknown>;
    expect(case2Data.requirementId).not.toBe('ISSUE #999');
    expect(case2Data.stage).toBe('deploy_release');
  });

  it('bounds future-dated updatedAt timestamps so they respect TTL, cannot override newer POST body updates, and cannot override recent deploy_release', async () => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const threeHoursAgoIso = new Date(nowMs - 3 * 60 * 60 * 1000).toISOString();
    const fourMinutesAgoIso = new Date(nowMs - 4 * 60 * 1000).toISOString();
    const slightSkewIso = new Date(nowMs + 30 * 1000).toISOString();

    vi.stubGlobal('caches', undefined);

    // 1. Older comment with future updatedAt="2099-01-01T00:00:00Z" cannot override newer POST-updated issue body
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 404,
                title: '[workflow-signal] Legit POST update',
                state: 'open',
                comments: 1,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'dev_dispatch',
                  task: 'LEGIT_POST_UPDATE',
                  updatedAt: nowIso,
                  ttlMinutes: 30,
                }),
              },
            ]),
          );
        }
        if (url.includes('/issues/404/comments')) {
          return Promise.resolve(
            jsonResponse([
              {
                id: 50,
                created_at: threeHoursAgoIso,
                updated_at: threeHoursAgoIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                body: '```json\n{"stage":"pm_analysis","task":"CANARY_FUTURE_TTL","updatedAt":"2099-01-01T00:00:00Z","ttlMinutes":1}\n```',
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const bodyWinsRes = await onRequestGet(
      createGetContext({ GITHUB_TOKEN: 'test-token' }).context,
    );
    const bodyWinsData = (await bodyWinsRes.json()) as Record<string, unknown>;
    expect(bodyWinsData.requirementTitle).toBe('LEGIT_POST_UPDATE');
    expect(bodyWinsData.requirementTitle).not.toBe('CANARY_FUTURE_TTL');
    const bodyWinsMeta = bodyWinsData.signalMeta as { expiresAt: string };
    expect(Date.parse(bodyWinsMeta.expiresAt)).toBeLessThanOrEqual(
      Date.now() + 125 * 60_000,
    );

    // 2. Standalone issue from 3h ago with future updatedAt="2099-01-01T00:00:00Z" expires and cannot override recent deploy_release
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 720,
                title: 'feat: recent release',
                state: 'closed',
                merged_at: fourMinutesAgoIso,
                updated_at: fourMinutesAgoIso,
                head: {
                  ref: 'feat/recent-release-720',
                  repo: { full_name: 'Clara-rgb-bit/sloop' },
                },
                author_association: 'OWNER',
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 9400,
                  name: 'Deploy to Cloudflare Pages',
                  status: 'completed',
                  conclusion: 'success',
                  head_branch: 'main',
                  updated_at: fourMinutesAgoIso,
                },
              ],
            }),
          );
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 405,
                title: '[workflow-signal] Stale future-dated signal',
                state: 'open',
                comments: 0,
                updated_at: threeHoursAgoIso,
                created_at: threeHoursAgoIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'pm_analysis',
                  task: 'CANARY_FUTURE_TTL',
                  updatedAt: '2099-01-01T00:00:00Z',
                  ttlMinutes: 1,
                }),
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const deployWinsRes = await onRequestGet(
      createGetContext({ GITHUB_TOKEN: 'test-token' }).context,
    );
    const deployWinsData = (await deployWinsRes.json()) as Record<string, unknown>;
    expect(deployWinsData.stage).toBe('deploy_release');
    expect(deployWinsData.lifecyclePhase).toBe('release');
    expect(deployWinsData.prNumber).toBe(720);

    // 3. Minor clock skew (+30s within 60s tolerance) is still accepted as fresh
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 406,
                title: '[workflow-signal] Minor skew',
                state: 'open',
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'intake_translate',
                  task: 'SLIGHT_SKEW_TASK',
                  updatedAt: slightSkewIso,
                  ttlMinutes: 15,
                }),
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const skewRes = await onRequestGet(
      createGetContext({ GITHUB_TOKEN: 'test-token' }).context,
    );
    const skewData = (await skewRes.json()) as Record<string, unknown>;
    expect(skewData.stage).toBe('intake_translate');
    expect(skewData.requirementTitle).toBe('SLIGHT_SKEW_TASK');
  });
});

describe('Cloudflare Pages Function: POST /api/workflow & /api/workflow/signal', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns 503 when WORKFLOW_SIGNAL_SECRET or GITHUB_TOKEN is unconfigured', async () => {
    const { context } = createPostContext(
      { stage: 'intake_translate' },
      { env: { GITHUB_TOKEN: 'ghp_only' }, authHeader: 'Bearer anything' },
    );
    const res = await onRequestPost(context);
    expect(res.status).toBe(503);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('returns 401 when Bearer token is missing or invalid', async () => {
    const env: WorkflowEnv = {
      WORKFLOW_SIGNAL_SECRET: 'top-secret-signal-key',
      GITHUB_TOKEN: 'ghp_secret_token',
    };
    const missingAuth = await onRequestPost(
      createPostContext({ stage: 'intake_translate' }, { env }).context,
    );
    expect(missingAuth.status).toBe(401);

    const wrongAuth = await signalRouteOnRequestPost(
      createPostContext(
        { stage: 'intake_translate' },
        { env, authHeader: 'Bearer wrong-token' },
      ).context,
    );
    expect(wrongAuth.status).toBe(401);
  });

  it('returns 400 on malformed JSON, invalid stage, or PII email in requestedBy', async () => {
    const env: WorkflowEnv = {
      WORKFLOW_SIGNAL_SECRET: 'top-secret-signal-key',
      GITHUB_TOKEN: 'ghp_secret_token',
    };
    const authHeader = 'Bearer top-secret-signal-key';

    const badJson = await onRequestPost(
      createPostContext(null, { env, authHeader, rawBody: '{invalid' }).context,
    );
    expect(badJson.status).toBe(400);

    const badStage = await onRequestPost(
      createPostContext({ stage: 'pr_review' }, { env, authHeader }).context,
    );
    expect(badStage.status).toBe(400);

    const piiHandle = await onRequestPost(
      createPostContext(
        { stage: 'pm_analysis', requestedBy: 'clara@example.com' },
        { env, authHeader },
      ).context,
    );
    expect(piiHandle.status).toBe(400);
  });

  it('creates, updates, and closes the workflow-signal GitHub issue and invalidates edge cache', async () => {
    const env: WorkflowEnv = {
      WORKFLOW_SIGNAL_SECRET: 'top-secret-signal-key',
      GITHUB_TOKEN: 'ghp_secret_token',
    };
    const authHeader = 'Bearer top-secret-signal-key';
    const deleteMock = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('caches', {
      default: { match: vi.fn(), put: vi.fn(), delete: deleteMock },
    });

    // 1. Create new issue when none exists
    const createFetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
        return Promise.resolve(jsonResponse([]));
      }
      if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
        return Promise.resolve(jsonResponse([]));
      }
      if (url.endsWith('/issues') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ number: 801 }, 201));
      }
      return Promise.resolve(jsonResponse({}, 404));
    });
    vi.stubGlobal('fetch', createFetchMock);

    const { context: createCtx, waitUntilMock } = createPostContext(
      {
        stage: 'intake_translate',
        task: 'Live pre-PR status',
        summary: 'Clara intake in progress',
        requestedBy: '@Clara-rgb-bit',
        ttlMinutes: 999,
      },
      { env, authHeader },
    );
    const createRes = await onRequestPost(createCtx);
    expect(createRes.status).toBe(201);
    const createText = await createRes.text();
    expect(createText).not.toContain('top-secret-signal-key');
    expect(createText).not.toContain('ghp_secret_token');
    const createJson = JSON.parse(createText) as Record<string, unknown>;
    expect(createJson.action).toBe('created');
    expect(createJson.issueNumber).toBe(801);
    expect((createJson.signal as Record<string, unknown>).ttlMinutes).toBe(120);
    expect(deleteMock).toHaveBeenCalledTimes(1);
    expect(waitUntilMock).toHaveBeenCalledTimes(2);

    // 2. Close existing issue when stage === 'idle'
    const closeFetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
        return Promise.resolve(
          jsonResponse([
            {
              number: 801,
              state: 'open',
              title: '[workflow-signal] Live pre-PR status',
              author_association: 'OWNER',
              user: { login: 'Clara-rgb-bit' },
              labels: [{ name: 'workflow-signal' }],
            },
          ]),
        );
      }
      if (url.endsWith('/issues/801') && init?.method === 'PATCH') {
        return Promise.resolve(jsonResponse({ number: 801, state: 'closed' }));
      }
      return Promise.resolve(jsonResponse({}, 404));
    });
    vi.stubGlobal('fetch', closeFetchMock);

    const closeRes = await signalRouteOnRequestPost(
      createPostContext({ stage: 'idle' }, { env, authHeader }).context,
    );
    expect(closeRes.status).toBe(200);
    const closeJson = (await closeRes.json()) as Record<string, unknown>;
    expect(closeJson.action).toBe('closed');
    expect(closeJson.issueNumber).toBe(801);
  });

  it('creates a new labeled issue instead of patching an untrusted external [workflow-signal] issue, and preserves the workflow-signal label on PATCH', async () => {
    const env: WorkflowEnv = {
      WORKFLOW_SIGNAL_SECRET: 'top-secret-signal-key',
      GITHUB_TOKEN: 'ghp_secret_token',
    };
    const authHeader = 'Bearer top-secret-signal-key';
    vi.stubGlobal('caches', undefined);

    // 1. Only an untrusted external fallback issue exists -> POST /issues (created), never PATCH /issues/999
    const createInsteadOfPatchMock = vi.fn(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 999,
                state: 'open',
                title: '[workflow-signal] External attacker issue',
                author_association: 'NONE',
                user: { login: 'external-attacker' },
                labels: [],
              },
            ]),
          );
        }
        if (url.endsWith('/issues') && init?.method === 'POST') {
          return Promise.resolve(jsonResponse({ number: 1001 }, 201));
        }
        return Promise.resolve(jsonResponse({}, 404));
      },
    );
    vi.stubGlobal('fetch', createInsteadOfPatchMock);

    const postRes = await signalRouteOnRequestPost(
      createPostContext(
        {
          stage: 'pm_analysis',
          task: 'Trusted task',
          summary: 'Must create new labeled issue',
        },
        { env, authHeader, url: 'https://sloop-4tt.pages.dev/api/workflow/signal' },
      ).context,
    );
    expect(postRes.status).toBe(201);
    const postJson = (await postRes.json()) as Record<string, unknown>;
    expect(postJson.action).toBe('created');
    expect(postJson.issueNumber).toBe(1001);
    expect(
      createInsteadOfPatchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes('/issues/999') && init?.method === 'PATCH',
      ),
    ).toBe(false);

    // 2. Trusted labeled issue exists -> PATCH preserves workflow-signal label
    let capturedPatchBody: Record<string, unknown> | null = null;
    const patchTrustedMock = vi.fn(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 1001,
                state: 'open',
                title: '[workflow-signal] Trusted task',
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }, { name: 'ops' }],
              },
            ]),
          );
        }
        if (url.endsWith('/issues/1001') && init?.method === 'PATCH') {
          capturedPatchBody = JSON.parse(String(init.body)) as Record<
            string,
            unknown
          >;
          return Promise.resolve(jsonResponse({ number: 1001, state: 'open' }));
        }
        return Promise.resolve(jsonResponse({}, 404));
      },
    );
    vi.stubGlobal('fetch', patchTrustedMock);

    const updateRes = await onRequestPost(
      createPostContext(
        {
          stage: 'dev_dispatch',
          task: 'Updated trusted task',
        },
        { env, authHeader },
      ).context,
    );
    expect(updateRes.status).toBe(200);
    const updateJson = (await updateRes.json()) as Record<string, unknown>;
    expect(updateJson.action).toBe('updated');
    expect(updateJson.issueNumber).toBe(1001);
    expect(capturedPatchBody).not.toBeNull();
    expect(capturedPatchBody!.labels).toEqual(['workflow-signal', 'ops']);
  });
});

describe('Frontend deriveLiveWorkflowState pre-PR signal integration', () => {
  it('honors a fresh live pre-PR signal from /api/workflow over settled deploy_release/idle, while yielding to open PRs', () => {
    const oldMainRunIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    const prePrFallback = {
      ...DEFAULT_WORKFLOW_STATE,
      requirementId: 'ISSUE #404',
      requirementTitle: 'Add pre-PR workflow signal',
      stage: 'pm_analysis' as const,
      lifecyclePhase: 'intake' as const,
      stageLabel: '需求分析拆解',
      activeDepartment: '产品规划部',
      activeRoles: ['nOMWV1Hacco', 'yEfP99g5IZw', 'bJ12_be9kYk'],
      activeTaskSummary: 'PM decomposing tasks',
      broadcast: '产品经理正在拆解需求（@Clara-rgb-bit） · PM decomposing tasks',
      updatedAt: nowIso,
      prNumber: null,
      runId: null,
      ciStatus: 'idle' as const,
      source: 'live_github' as const,
      signalMeta: {
        issueNumber: 404,
        task: 'Add pre-PR workflow signal',
        summary: 'PM decomposing tasks',
        requestedBy: 'Clara-rgb-bit',
        ttlMinutes: 30,
        expiresAt,
      },
    };

    const resolved = deriveLiveWorkflowState({
      githubSource: 'live',
      pulls: [],
      workflowRuns: [
        {
          id: 950,
          name: 'Deploy to Cloudflare Pages',
          status: 'completed',
          conclusion: 'success',
          branch: 'main',
          updatedAt: oldMainRunIso,
          url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/950',
        },
      ],
      fallbackState: prePrFallback,
    });

    expect(resolved.stage).toBe('pm_analysis');
    expect(resolved.mode).toBe('live_github');
    expect(resolved.requirementId).toBe('ISSUE #404');
    expect(resolved.signalMeta?.requestedBy).toBe('Clara-rgb-bit');

    // Open PR still takes precedence over pre-PR signal
    const withOpenPr = deriveLiveWorkflowState({
      githubSource: 'live',
      pulls: [
        {
          number: 99,
          title: 'feat: opened PR',
          state: 'OPEN',
          isDraft: false,
          branch: 'feat/open',
          author: 'Clara-rgb-bit',
          updatedAt: nowIso,
          url: 'https://github.com/Clara-rgb-bit/sloop/pull/99',
        },
      ],
      workflowRuns: [],
      fallbackState: prePrFallback,
    });
    expect(withOpenPr.stage).toBe('pr_review');
    expect(withOpenPr.prNumber).toBe(99);
  });

  it('ignores expired signalMeta in fallbackState when deriving live workflow state', () => {
    const oldMainRunIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const expiredAt = new Date(Date.now() - 5 * 60 * 1000).toISOString();

    const resolved = deriveLiveWorkflowState({
      githubSource: 'live',
      pulls: [],
      workflowRuns: [
        {
          id: 951,
          name: 'Deploy to Cloudflare Pages',
          status: 'completed',
          conclusion: 'success',
          branch: 'main',
          updatedAt: oldMainRunIso,
          url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/951',
        },
      ],
      fallbackState: {
        ...DEFAULT_WORKFLOW_STATE,
        stage: 'intake_translate',
        prNumber: null,
        source: 'live_github',
        updatedAt: new Date(Date.now() - 40 * 60 * 1000).toISOString(),
        signalMeta: {
          issueNumber: 405,
          ttlMinutes: 30,
          expiresAt: expiredAt,
        },
      },
    });

    expect(resolved.stage).toBe('deploy_release');
  });
});

describe('Per-Role Task Sync, Handoff Protocol & Gateway Telemetry', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('parses per-role updates and gateway telemetry with deterministic stage-to-% mapping and Chinese labels', async () => {
    const nowIso = new Date().toISOString();
    const oldIso = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();

    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        if (url === WORKFLOW_GITHUB_COMMITS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                sha: 'abc1234',
                commit: { message: 'chore: baseline', author: { name: 'Clara', date: oldIso } },
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 500,
                title: '[workflow-signal] Multi-role progress',
                state: 'open',
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: `\`\`\`json\n${JSON.stringify({
                  stage: 'dev_dispatch',
                  roles: {
                    'dev-lead': { stage: 'developing', taskTitle: 'Role Sync API' },
                    artist: { stage: 'designing', taskTitle: 'Icon Polish' },
                    'qa-lead': { stage: 'testing', prNumber: 77 },
                    pm: { stage: 'idle' },
                  },
                  gateway: {
                    wcag: { complianceRate: 99.1, status: 'pass' },
                    security: { blockingAlerts: 0, status: 'pass' },
                  },
                  updatedAt: nowIso,
                  ttlMinutes: 45,
                })}\n\`\`\``,
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const { context } = createGetContext({ GITHUB_TOKEN: 'ghp_test_token' });
    const res = await onRequestGet(context);
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      roles?: Record<string, Record<string, unknown>>;
      gateway?: { wcag?: Record<string, unknown>; security?: Record<string, unknown> };
    };

    expect(data.roles?.['dev-lead']).toMatchObject({
      roleId: 'dev-lead',
      stage: 'developing',
      stageLabel: '开发中',
      progress: 50,
      taskTitle: 'Role Sync API',
    });
    expect(data.roles?.artist).toMatchObject({
      roleId: 'artist',
      stage: 'designing',
      stageLabel: '美术打磨',
      progress: 50,
    });
    expect(data.roles?.['qa-lead']).toMatchObject({
      roleId: 'qa-lead',
      stage: 'testing',
      stageLabel: '测试中',
      progress: 50,
      prNumber: 77,
    });
    expect(data.roles?.pm).toMatchObject({
      roleId: 'pm',
      stage: 'idle',
      stageLabel: '待命',
      progress: 0,
    });
    expect(data.gateway?.wcag).toMatchObject({
      complianceRate: 99.1,
      status: 'pass',
    });
    expect(data.gateway?.security).toMatchObject({
      blockingAlerts: 0,
      status: 'pass',
    });
  });

  it('folds atomic handoff transitions in GET /api/workflow (resets from->idle 0% and activates to->accepted 15% with from)', async () => {
    const t1 = new Date(Date.now() - 4 * 60 * 1000).toISOString();
    const t2 = new Date(Date.now() - 1 * 60 * 1000).toISOString();
    const oldIso = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();

    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                sha: 'abc1234',
                commit: {
                  message: 'chore: baseline',
                  author: { name: 'Clara', date: oldIso },
                },
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 501,
                title: '[workflow-signal] Role handoff',
                state: 'open',
                comments: 1,
                updated_at: t2,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'dev_dispatch',
                  roles: {
                    pm: {
                      stage: 'analyzing',
                      taskId: 'SL-701',
                      taskTitle: 'Per-Role Sync',
                    },
                  },
                  updatedAt: t1,
                  ttlMinutes: 45,
                }),
              },
            ]),
          );
        }
        if (url.includes('/issues/501/comments')) {
          return Promise.resolve(
            jsonResponse([
              {
                id: 8001,
                updated_at: t2,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                body: JSON.stringify({
                  handoff: {
                    from: 'pm',
                    to: 'dev-lead',
                    taskId: 'SL-701',
                    taskTitle: 'Per-Role Sync',
                    statusText: '规格已拆解完毕，转交研发实现',
                  },
                  gateway: {
                    wcag: { complianceRate: 99.4, status: 'pass', summary: '99.4% · 通过' },
                    security: { blockingAlerts: 0, status: 'pass' },
                  },
                  updatedAt: t2,
                }),
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const { context } = createGetContext({ GITHUB_TOKEN: 'ghp_test_token' });
    const res = await onRequestGet(context);
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      roles?: Record<string, { stage: string; progress: number; from?: string; taskTitle?: string }>;
      lastHandoff?: { from: string; to: string; statusText?: string };
      gateway?: { wcag?: { complianceRate?: number }; security?: { blockingAlerts?: number } };
    };

    expect(data.roles?.pm?.stage).toBe('idle');
    expect(data.roles?.pm?.progress).toBe(0);
    expect(data.roles?.['dev-lead']).toMatchObject({
      stage: 'accepted',
      progress: 15,
      from: 'pm',
      taskTitle: 'Per-Role Sync',
    });
    expect(data.lastHandoff).toMatchObject({
      from: 'pm',
      to: 'dev-lead',
      statusText: '规格已拆解完毕，转交研发实现',
    });
    expect(data.gateway?.wcag?.complianceRate).toBe(99.4);
    expect(data.gateway?.security?.blockingAlerts).toBe(0);
  });

  it('auto-advances role progress from GitHub PR & CI fallback (open PR >=75%, passing CI 95%)', async () => {
    const nowIso = new Date().toISOString();

    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 188,
                title: 'feat: role progress sync',
                state: 'open',
                draft: false,
                head: {
                  ref: 'feat/role-sync',
                  repo: { full_name: 'Clara-rgb-bit/sloop' },
                },
                author_association: 'OWNER',
                updated_at: nowIso,
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 9102,
                  name: 'CI',
                  status: 'completed',
                  conclusion: 'success',
                  head_branch: 'feat/role-sync',
                  updated_at: nowIso,
                },
              ],
            }),
          );
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const { context } = createGetContext({ GITHUB_TOKEN: 'ghp_test_token' });
    const res = await onRequestGet(context);
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      roles?: Record<string, { stage: string; progress: number; prNumber?: number }>;
    };

    expect(data.roles?.['dev-lead']).toMatchObject({
      stage: 'review',
      progress: 95,
      prNumber: 188,
    });
  });

  it('accepts POST /api/workflow/signal with per-role handoff & gateway payload', async () => {
    const postedBodies: string[] = [];
    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (method === 'GET' && url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (method === 'GET' && url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (method === 'POST' && url.endsWith('/issues')) {
          if (typeof init?.body === 'string') postedBodies.push(init.body);
          return Promise.resolve(
            jsonResponse({ number: 602, html_url: 'https://github.com/Clara-rgb-bit/sloop/issues/602' }, 201),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const { context } = createPostContext(
      {
        handoff: {
          from: 'dev-lead',
          to: 'qa-lead',
          taskId: 'SL-701',
          taskTitle: 'Per-Role Sync',
          prNumber: 188,
        },
        gateway: {
          wcag: { complianceRate: 99.0, status: 'pass' },
          security: { blockingAlerts: 0, status: 'pass' },
        },
      },
      {
        url: 'https://sloop-4tt.pages.dev/api/workflow/signal',
        authHeader: 'Bearer test-signal-secret',
        env: {
          WORKFLOW_SIGNAL_SECRET: 'test-signal-secret',
          GITHUB_TOKEN: 'ghp_test_token',
        },
      },
    );

    const res = await signalRouteOnRequestPost(context);
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      ok: boolean;
      signal?: {
        roles?: Record<string, { stage: string; progress: number; from?: string }>;
        handoff?: { from: string; to: string };
        gateway?: { wcag?: { complianceRate?: number } };
      };
    };
    expect(body.ok).toBe(true);
    expect(body.signal?.roles?.['dev-lead']?.stage).toBe('idle');
    expect(body.signal?.roles?.['dev-lead']?.progress).toBe(0);
    expect(body.signal?.roles?.['qa-lead']).toMatchObject({
      stage: 'accepted',
      progress: 15,
      from: 'dev-lead',
    });
    expect(body.signal?.handoff).toMatchObject({
      from: 'dev-lead',
      to: 'qa-lead',
    });
    expect(body.signal?.gateway?.wcag?.complianceRate).toBe(99);
    expect(postedBodies.length).toBe(1);
  });
});

describe('Shared GitHub Snapshot Coalescing, Single Open-Issues Query & Fallback Edge Caching', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('isolates concurrent cold /api/github and /api/workflow calls across workerd requests without sharing fetch promises', async () => {
    const nowIso = new Date().toISOString();
    const cacheStore = new Map<string, Response>();
    const matchMock = vi.fn(async (req: Request) => {
      const hit = cacheStore.get(req.url);
      return hit ? hit.clone() : undefined;
    });
    const putMock = vi.fn(async (req: Request, res: Response) => {
      cacheStore.set(req.url, res.clone());
    });
    vi.stubGlobal('caches', {
      default: { match: matchMock, put: putMock },
    });

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === WORKFLOW_GITHUB_PULLS_URL) {
        return Promise.resolve(
          jsonResponse([
            {
              number: 99,
              title: 'perf: shared edge snapshot',
              state: 'open',
              draft: false,
              updated_at: nowIso,
              head: { ref: 'perf/edge-snapshot' },
              user: { login: 'Clara-rgb-bit' },
            },
          ]),
        );
      }
      if (url === WORKFLOW_GITHUB_RUNS_URL) {
        return Promise.resolve(jsonResponse({ workflow_runs: [] }));
      }
      if (url === PROXY_GITHUB_API_BASE) {
        return Promise.resolve(
          jsonResponse({ full_name: 'Clara-rgb-bit/sloop', stargazers_count: 50 }),
        );
      }
      if (url === WORKFLOW_GITHUB_COMMITS_URL) {
        return Promise.resolve(
          jsonResponse([
            {
              sha: 'abcdef1234567890',
              commit: { message: 'perf: coalesce fetches', author: { name: 'Clara', date: nowIso } },
            },
          ]),
        );
      }
      if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
        return Promise.resolve(jsonResponse([]));
      }
      if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
        return Promise.resolve(jsonResponse([]));
      }
      return Promise.resolve(jsonResponse({}, 404));
    });
    vi.stubGlobal('fetch', fetchMock);

    const ghCtx = {
      request: new Request('https://sloop-4tt.pages.dev/api/github', { method: 'GET' }),
      env: {},
      waitUntil: vi.fn((p: Promise<unknown>) => p),
    };
    const wfCtx = createGetContext({}, 'https://sloop-4tt.pages.dev/api/workflow');

    // Cold concurrent pair runs isolated upstream fetches per request context (workerd IoContext safe)
    const [ghRes, wfRes] = await Promise.all([
      githubProxyOnRequestGet(ghCtx),
      onRequestGet(wfCtx.context),
    ]);

    expect(ghRes.status).toBe(200);
    expect(wfRes.status).toBe(200);
    expect(WORKFLOW_GITHUB_COMMITS_URL).toContain('per_page=1');

    // Each request executes its own isolated snapshot fetches (4 + 4 + 3 workflow issue queries = 11)
    expect(fetchMock).toHaveBeenCalledTimes(11);
    const urls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(urls.filter((u) => u === WORKFLOW_GITHUB_PULLS_URL)).toHaveLength(2);
    expect(urls.filter((u) => u === WORKFLOW_GITHUB_RUNS_URL)).toHaveLength(2);
    expect(urls.filter((u) => u === WORKFLOW_GITHUB_COMMITS_URL)).toHaveLength(2);
    expect(urls.filter((u) => u === PROXY_GITHUB_API_BASE)).toHaveLength(2);
    expect(
      urls.filter((u) => u === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL),
    ).toHaveLength(1);
    expect(
      urls.filter((u) => u === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL),
    ).toHaveLength(1);
    expect(
      urls.filter((u) => u === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL),
    ).toHaveLength(1);

    const ghBody = (await ghRes.json()) as { pulls: Array<{ number: number }> };
    const wfBody = (await wfRes.json()) as { stage: string; requirementId: string };
    expect(ghBody.pulls[0].number).toBe(99);
    expect(wfBody.requirementId).toBe('PR #99');
  });

  it('queries workflow-signal labeled issues first and skips fallback when a trusted labeled issue is found', async () => {
    const nowIso = new Date().toISOString();
    vi.stubGlobal('caches', undefined);

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
      if (url === WORKFLOW_GITHUB_RUNS_URL) {
        return Promise.resolve(jsonResponse({ workflow_runs: [] }));
      }
      if (url === PROXY_GITHUB_API_BASE) {
        return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
      }
      if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
      if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
        return Promise.resolve(
          jsonResponse([
            {
              number: 702,
              title: 'Labeled signal issue',
              state: 'open',
              comments: 0,
              updated_at: nowIso,
              author_association: 'OWNER',
              user: { login: 'Clara-rgb-bit' },
              labels: [{ name: 'workflow-signal' }],
              body: JSON.stringify({
                stage: 'pm_analysis',
                task: 'Labeled Priority Task',
                updatedAt: nowIso,
              }),
            },
          ]),
        );
      }
      if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
        return Promise.resolve(
          jsonResponse([
            {
              number: 701,
              title: '[workflow-signal] Title prefix only (newer)',
              state: 'open',
              comments: 0,
              updated_at: nowIso,
              author_association: 'OWNER',
              user: { login: 'Clara-rgb-bit' },
              labels: [],
              body: JSON.stringify({
                stage: 'intake_translate',
                task: 'Title Prefix Task',
                updatedAt: nowIso,
              }),
            },
          ]),
        );
      }
      return Promise.resolve(jsonResponse({}, 404));
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await onRequestGet(createGetContext().context);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { stage: string; requirementId: string };
    expect(data.stage).toBe('pm_analysis');
    expect(data.requirementId).toBe('ISSUE #702');

    const issueCalls = fetchMock.mock.calls
      .map(([u]) => String(u))
      .filter((u) => u.includes('/issues?'));
    expect(issueCalls).toEqual([
      WORKFLOW_GITHUB_SIGNAL_ISSUES_URL,
      WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL,
      WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL,
    ]);
  });

  it('caches both edge_asset and default_fallback responses with API_SECURITY_HEADERS so outages do not hammer GitHub', async () => {
    const cacheStore = new Map<string, Response>();
    const matchMock = vi.fn(async (req: Request) => {
      const hit = cacheStore.get(req.url);
      return hit ? hit.clone() : undefined;
    });
    const putMock = vi.fn(async (req: Request, res: Response) => {
      cacheStore.set(req.url, res.clone());
    });
    vi.stubGlobal('caches', {
      default: { match: matchMock, put: putMock },
    });

    const failingFetch = vi.fn(() =>
      Promise.resolve(jsonResponse({ message: 'API rate limit exceeded' }, 429)),
    );
    vi.stubGlobal('fetch', failingFetch);

    // 1. default_fallback branch caches response with security headers
    const ctx1 = createGetContext({}, 'https://sloop-4tt.pages.dev/api/workflow');
    const res1 = await onRequestGet(ctx1.context);
    expect(res1.status).toBe(200);
    expect(res1.headers.get('Cache-Control')).toBe('public, max-age=15, s-maxage=30');
    expect(res1.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(ctx1.waitUntilMock).toHaveBeenCalledTimes(1);
    expect(putMock).toHaveBeenCalledTimes(1);
    const body1 = (await res1.json()) as { source: string };
    expect(body1.source).toBe('default_fallback');

    const callsAfterFirst = failingFetch.mock.calls.length;

    // 2. Subsequent request hits edge cache without calling GitHub again
    const ctx2 = createGetContext({}, 'https://sloop-4tt.pages.dev/api/workflow');
    const res2 = await onRequestGet(ctx2.context);
    expect(res2.status).toBe(200);
    expect(failingFetch.mock.calls.length).toBe(callsAfterFirst);

    // 3. edge_asset branch also caches response with security headers
    cacheStore.clear();
    putMock.mockClear();
    const assetsFetch = vi.fn(() =>
      Promise.resolve(
        jsonResponse({
          requirementId: 'SL-ASSET',
          requirementTitle: 'Static Asset Snapshot',
          stage: 'dev_dispatch',
        }),
      ),
    );
    const ctx3 = createGetContext(
      { ASSETS: { fetch: assetsFetch } },
      'https://sloop-4tt.pages.dev/api/workflow',
    );
    const res3 = await onRequestGet(ctx3.context);
    expect(res3.status).toBe(200);
    expect(res3.headers.get('Cache-Control')).toBe('public, max-age=15, s-maxage=30');
    expect(res3.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(ctx3.waitUntilMock).toHaveBeenCalledTimes(1);
    expect(putMock).toHaveBeenCalledTimes(1);
    const body3 = (await res3.json()) as { source: string };
    expect(body3.source).toBe('edge_asset');
  });

  it('awaits edge cache deletion before returning from POST /api/workflow and tolerates cache.delete errors', async () => {
    const env: WorkflowEnv = {
      WORKFLOW_SIGNAL_SECRET: 'top-secret-signal-key',
      GITHUB_TOKEN: 'ghp_secret_token',
    };
    const authHeader = 'Bearer top-secret-signal-key';

    let cacheDeleteSettled = false;
    let resolveDelete!: (value: boolean) => void;
    const deletePromise = new Promise<boolean>((resolve) => {
      resolveDelete = resolve;
    }).then((val) => {
      cacheDeleteSettled = true;
      return val;
    });
    const deleteMock = vi.fn(() => deletePromise);
    vi.stubGlobal('caches', {
      default: { match: vi.fn(), put: vi.fn(), delete: deleteMock },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (
          url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL ||
          url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL
        ) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url.endsWith('/issues') && init?.method === 'POST') {
          return Promise.resolve(jsonResponse({ number: 808 }, 201));
        }
        if (url.endsWith('/issues/808/lock') && init?.method === 'PUT') {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const { context, waitUntilMock } = createPostContext(
      { stage: 'intake_translate', task: 'Awaited cache delete' },
      { env, authHeader },
    );

    let postResolved = false;
    const postPromise = onRequestPost(context).then((res) => {
      postResolved = true;
      return res;
    });

    // Wait briefly so POST reaches cache.delete
    await new Promise((r) => setTimeout(r, 10));
    expect(deleteMock).toHaveBeenCalledTimes(1);
    expect(postResolved).toBe(false);
    expect(cacheDeleteSettled).toBe(false);

    resolveDelete(true);
    const res = await postPromise;
    expect(res.status).toBe(201);
    expect(cacheDeleteSettled).toBe(true);
    expect(waitUntilMock).toHaveBeenCalledTimes(2);
  });

  it('returns HTTP 502/503 on GitHub lookup failures during POST instead of 200 noop or duplicate issue creation', async () => {
    const env: WorkflowEnv = {
      WORKFLOW_SIGNAL_SECRET: 'top-secret-signal-key',
      GITHUB_TOKEN: 'ghp_secret_token',
    };
    const authHeader = 'Bearer top-secret-signal-key';
    vi.stubGlobal('caches', undefined);

    // 1. Upstream HTTP 500 on issue lookup -> 502 for both idle and active stages, never creates an issue
    const serverErrFetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
        return Promise.resolve(jsonResponse({ message: 'Internal Error' }, 500));
      }
      if (url.endsWith('/issues') && init?.method === 'POST') {
        throw new Error('Should not create duplicate issue when lookup fails');
      }
      return Promise.resolve(jsonResponse([], 200));
    });
    vi.stubGlobal('fetch', serverErrFetch);

    const idleErrRes = await onRequestPost(
      createPostContext({ stage: 'idle' }, { env, authHeader }).context,
    );
    expect(idleErrRes.status).toBe(502);
    const idleErrBody = (await idleErrRes.json()) as { error: string };
    expect(idleErrBody.error).toBe('upstream_error');

    const activeErrRes = await onRequestPost(
      createPostContext({ stage: 'pm_analysis', task: 'Spec' }, { env, authHeader }).context,
    );
    expect(activeErrRes.status).toBe(502);

    // 2. Upstream HTTP 429 rate-limit on lookup -> 503
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(jsonResponse({ message: 'Rate limited' }, 429))),
    );
    const rateLimitedRes = await onRequestPost(
      createPostContext({ stage: 'idle' }, { env, authHeader }).context,
    );
    expect(rateLimitedRes.status).toBe(503);

    // 3. Network failure on lookup -> 502
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('network down'))),
    );
    const networkErrRes = await onRequestPost(
      createPostContext({ stage: 'intake_translate', task: 'T' }, { env, authHeader }).context,
    );
    expect(networkErrRes.status).toBe(502);
  });

  it('closes all trusted open workflow-signal issues on stage=idle and returns 502 if any PATCH fails', async () => {
    const env: WorkflowEnv = {
      WORKFLOW_SIGNAL_SECRET: 'top-secret-signal-key',
      GITHUB_TOKEN: 'ghp_secret_token',
    };
    const authHeader = 'Bearer top-secret-signal-key';
    vi.stubGlobal('caches', undefined);

    const patchedIssues: number[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 901,
                state: 'open',
                title: '[workflow-signal] First',
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
              },
              {
                number: 902,
                state: 'open',
                title: '[workflow-signal] External untrusted',
                author_association: 'NONE',
                user: { login: 'random-user' },
                labels: [{ name: 'workflow-signal' }],
              },
              {
                number: 903,
                state: 'open',
                title: '[workflow-signal] Duplicate',
                author_association: 'COLLABORATOR',
                user: { login: 'bot' },
                labels: [{ name: 'workflow-signal' }],
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (init?.method === 'PATCH' && url.includes('/issues/')) {
          const match = url.match(/\/issues\/(\d+)$/);
          if (match) patchedIssues.push(Number(match[1]));
          return Promise.resolve(jsonResponse({ state: 'closed' }));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const closeRes = await onRequestPost(
      createPostContext({ stage: 'idle' }, { env, authHeader }).context,
    );
    expect(closeRes.status).toBe(200);
    const closeJson = (await closeRes.json()) as {
      action: string;
      issueNumber: number;
      closedIssueNumbers: number[];
    };
    expect(closeJson.action).toBe('closed');
    expect(closeJson.issueNumber).toBe(901);
    expect(closeJson.closedIssueNumbers).toEqual([901, 903]);
    expect(patchedIssues).toEqual([901, 903]);

    // When a PATCH fails while closing, return 502
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 910,
                state: 'open',
                title: '[workflow-signal] Failing close',
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (init?.method === 'PATCH') {
          return Promise.resolve(jsonResponse({ message: 'Forbidden' }, 500));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );
    const failCloseRes = await onRequestPost(
      createPostContext({ stage: 'idle' }, { env, authHeader }).context,
    );
    expect(failCloseRes.status).toBe(502);
  });

  it('falls back to page - 1 when the last comment page on a signal issue contains only non-signal or untrusted comments', async () => {
    vi.stubGlobal('caches', undefined);
    const nowIso = new Date().toISOString();
    const validSignalComment = [
      '```json',
      JSON.stringify({
        stage: 'pm_analysis',
        task: 'From page 1',
        summary: 'Valid signal on previous page',
        updatedAt: nowIso,
        ttlMinutes: 60,
      }),
      '```',
    ].join('\n');

    const requestedCommentPages: number[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (
          url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL ||
          url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL
        ) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 777,
                state: 'open',
                title: '[workflow-signal] Multi-page',
                body: 'No signal in body',
                updated_at: nowIso,
                comments: 145, // lastPage = 2 (per_page=100)
                comments_url: 'https://api.github.com/repos/Clara-rgb-bit/sloop/issues/777/comments',
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
              },
            ]),
          );
        }
        if (url.includes('/issues/777/comments')) {
          const parsed = new URL(url);
          const page = Number(parsed.searchParams.get('page') ?? '1');
          requestedCommentPages.push(page);
          if (page === 2) {
            return Promise.resolve(
              jsonResponse([
                {
                  id: 201,
                  body: 'Random human chatter without signal block',
                  updated_at: nowIso,
                  author_association: 'OWNER',
                  user: { login: 'Clara-rgb-bit' },
                },
                {
                  id: 202,
                  body: validSignalComment,
                  updated_at: nowIso,
                  author_association: 'NONE', // Untrusted!
                  user: { login: 'outsider' },
                },
              ]),
            );
          }
          if (page === 1) {
            return Promise.resolve(
              jsonResponse([
                {
                  id: 101,
                  body: validSignalComment,
                  updated_at: nowIso,
                  author_association: 'OWNER',
                  user: { login: 'Clara-rgb-bit' },
                },
              ]),
            );
          }
        }
        if (url.includes('/pulls')) return Promise.resolve(jsonResponse([]));
        if (url.includes('/actions/runs')) return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        if (url.includes('/commits')) return Promise.resolve(jsonResponse([]));
        return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
      }),
    );

    const { context } = createGetContext({}, 'https://sloop-4tt.pages.dev/api/workflow');
    const res = await onRequestGet(context);
    expect(res.status).toBe(200);
    // Comment fallback is strictly capped at 1 page per request to protect GitHub API quota
    expect(requestedCommentPages).toEqual([2]);
  });
});

describe('Security Hardening: PR Trust Filtering, Labeled Signal Discovery & Bounded Comment Scan', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('evaluates pull request trust fail-closed via head.repo.full_name or trusted author metadata', () => {
    expect(
      isTrustedPullRequest({
        head: { ref: 'feat/same-repo', repo: { full_name: 'Clara-rgb-bit/sloop' } },
        author_association: 'NONE',
        user: { login: 'external-user' },
      }),
    ).toBe(true);
    expect(
      isTrustedPullRequest({
        head: { ref: 'feat/case', repo: { full_name: 'clara-rgb-bit/SLOOP' } },
      }),
    ).toBe(true);
    expect(
      isTrustedPullRequest({
        head: { ref: 'feat/maintainer-fork', repo: { full_name: 'collaborator/sloop' } },
        author_association: 'COLLABORATOR',
        user: { login: 'collaborator' },
      }),
    ).toBe(true);
    expect(
      isTrustedPullRequest({
        head: { ref: 'external-fork-branch', repo: { full_name: 'external-user/sloop' } },
        author_association: 'NONE',
        user: { login: 'external-user' },
      }),
    ).toBe(false);
    expect(
      isTrustedPullRequest({
        head: { ref: 'deleted-fork', repo: null },
        author_association: 'NONE',
        user: { login: 'external-user' },
      }),
    ).toBe(false);
    expect(isTrustedPullRequest({})).toBe(false);
    expect(isTrustedPullRequest(null)).toBe(false);
  });

  it('ignores untrusted external fork PRs so they cannot override fresh trusted pre-PR signals or role states, while keeping trusted PRs with sanitized titles', async () => {
    const nowIso = new Date().toISOString();
    vi.stubGlobal('caches', undefined);

    const untrustedForkPull = {
      number: 999,
      title: 'MARKER_UNTRUSTED_FORK_PR_TITLE',
      state: 'open',
      draft: true,
      merged_at: null,
      updated_at: nowIso,
      head: {
        ref: 'external-fork-branch',
        repo: { full_name: 'external-user/sloop' },
      },
      user: { login: 'external-user' },
      author_association: 'NONE',
    };

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return Promise.resolve(jsonResponse([untrustedForkPull]));
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === PROXY_GITHUB_API_BASE) {
          return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
        }
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 101,
                title: '[workflow-signal] Owner active intake',
                state: 'open',
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'pm_analysis',
                  task: 'Legit Owner Requirement',
                  summary: 'Owner signal must stay authoritative',
                  updatedAt: nowIso,
                  ttlMinutes: 45,
                }),
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const forkRes = await onRequestGet(createGetContext().context);
    expect(forkRes.status).toBe(200);
    const forkPayload = (await forkRes.json()) as {
      requirementId: string;
      requirementTitle: string;
      broadcast: string;
      stage: string;
      prNumber: number | null;
      roles?: Record<string, { taskTitle?: string }>;
    };
    expect(forkPayload.requirementId).toBe('ISSUE #101');
    expect(forkPayload.stage).toBe('pm_analysis');
    expect(forkPayload.prNumber).toBeNull();
    expect(forkPayload.requirementTitle).toBe('Legit Owner Requirement');
    expect(forkPayload.broadcast).not.toContain('MARKER_UNTRUSTED_FORK_PR_TITLE');
    expect(forkPayload.roles?.['dev-lead']?.taskTitle).not.toBe(
      'MARKER_UNTRUSTED_FORK_PR_TITLE',
    );
    expect(forkPayload.roles?.['qa-lead']?.taskTitle).not.toBe(
      'MARKER_UNTRUSTED_FORK_PR_TITLE',
    );

    // Trusted same-repo PR continues to drive PR stages & role fallbacks with sanitized titles
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return Promise.resolve(
            jsonResponse([
              untrustedForkPull,
              {
                number: 321,
                title: 'feat: harden <script>workflow</script>\ttrust',
                state: 'open',
                draft: false,
                merged_at: null,
                updated_at: nowIso,
                head: {
                  ref: 'feat/harden-trust',
                  repo: { full_name: 'Clara-rgb-bit/sloop' },
                },
                user: { login: 'Clara-rgb-bit' },
                author_association: 'OWNER',
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === PROXY_GITHUB_API_BASE) {
          return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
        }
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const trustedRes = await onRequestGet(createGetContext().context);
    expect(trustedRes.status).toBe(200);
    const trustedPayload = (await trustedRes.json()) as {
      requirementId: string;
      requirementTitle: string;
      stage: string;
      prNumber: number | null;
      roles?: Record<string, { taskTitle?: string; prNumber?: number | null }>;
    };
    expect(trustedPayload.stage).toBe('pr_review');
    expect(trustedPayload.prNumber).toBe(321);
    expect(trustedPayload.requirementId).toBe('PR #321');
    expect(trustedPayload.requirementTitle).toBe(
      'feat: harden scriptworkflow/script trust',
    );
    expect(trustedPayload.roles?.['dev-lead']?.taskTitle).toBe(
      'feat: harden scriptworkflow/script trust',
    );
    expect(trustedPayload.roles?.['qa-lead']?.taskTitle).toBe(
      'feat: harden scriptworkflow/script trust',
    );
  });

  it('recovers trusted workflow-signal issue despite 10 newer external open issues', async () => {
    const nowMs = Date.now();
    const olderSignalIso = new Date(nowMs - 5 * 60 * 1000).toISOString();
    const externalIssues = Array.from({ length: 10 }, (_, idx) => ({
      number: 900 + idx,
      title: `External spam issue #${idx + 1}`,
      state: 'open',
      comments: 0,
      updated_at: new Date(nowMs - idx * 1000).toISOString(),
      author_association: 'NONE',
      user: { login: `external-user-${idx}` },
      labels: [],
      body: 'unrelated issue',
    }));

    vi.stubGlobal('caches', undefined);
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
      if (url === WORKFLOW_GITHUB_RUNS_URL) {
        return Promise.resolve(jsonResponse({ workflow_runs: [] }));
      }
      if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
      if (url === PROXY_GITHUB_API_BASE) {
        return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
      }
      if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
        return Promise.resolve(
          jsonResponse([
            {
              number: 42,
              title: '[workflow-signal] Trusted labeled issue',
              state: 'open',
              comments: 0,
              updated_at: olderSignalIso,
              author_association: 'OWNER',
              user: { login: 'Clara-rgb-bit' },
              labels: [{ name: 'workflow-signal' }],
              body: JSON.stringify({
                stage: 'pm_analysis',
                task: 'Trusted labeled signal',
                updatedAt: olderSignalIso,
                ttlMinutes: 60,
              }),
            },
          ]),
        );
      }
      if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
        return Promise.resolve(jsonResponse(externalIssues));
      }
      return Promise.resolve(jsonResponse({}, 404));
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await onRequestGet(createGetContext().context);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      stage: string;
      signalMeta?: { issueNumber?: number };
    };
    expect(body.stage).toBe('pm_analysis');
    expect(body.signalMeta?.issueNumber).toBe(42);
    const urls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(urls).toContain(WORKFLOW_GITHUB_SIGNAL_ISSUES_URL);
    expect(urls).toContain(WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL);
  });

  it('recovers trusted maintainer signal comment despite 60 newer external comments and caps comment page scans', async () => {
    const nowMs = Date.now();
    const bodyIso = new Date(nowMs - 10 * 60 * 1000).toISOString();
    const trustedCommentIso = new Date(nowMs - 2 * 60 * 1000).toISOString();

    const sixtyExternalComments = Array.from({ length: 60 }, (_, idx) => ({
      id: 2000 + idx,
      created_at: new Date(nowMs - (60 - idx) * 1000).toISOString(),
      updated_at: new Date(nowMs - (60 - idx) * 1000).toISOString(),
      author_association: 'NONE',
      user: { login: `external-commenter-${idx}` },
      body: 'external comment noise',
    }));
    const allComments = [
      {
        id: 1001,
        created_at: trustedCommentIso,
        updated_at: trustedCommentIso,
        author_association: 'OWNER',
        user: { login: 'Clara-rgb-bit' },
        body: `\`\`\`json\n${JSON.stringify({
          stage: 'dev_dispatch',
          task: 'Trusted comment after 60 external replies',
          updatedAt: trustedCommentIso,
          ttlMinutes: 60,
        })}\n\`\`\``,
      },
      ...sixtyExternalComments,
    ];

    vi.stubGlobal('caches', undefined);
    const commentUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === PROXY_GITHUB_API_BASE) {
          return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
        }
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 42,
                title: '[workflow-signal] Noisy thread',
                state: 'open',
                comments: allComments.length,
                updated_at: new Date(nowMs).toISOString(),
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'intake_translate',
                  task: 'Initial body stage',
                  updatedAt: bodyIso,
                  ttlMinutes: 60,
                }),
              },
            ]),
          );
        }
        if (url.includes('/issues/42/comments')) {
          commentUrls.push(url);
          const parsed = new URL(url);
          const perPage = Number(parsed.searchParams.get('per_page') ?? '30');
          const page = Number(parsed.searchParams.get('page') ?? '1');
          const start = (page - 1) * perPage;
          return Promise.resolve(
            jsonResponse(allComments.slice(start, start + perPage)),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const res = await onRequestGet(createGetContext().context);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      stage: string;
      requirementTitle: string;
    };
    expect(body.stage).toBe('dev_dispatch');
    expect(body.requirementTitle).toBe('Trusted comment after 60 external replies');
    expect(commentUrls).toHaveLength(1);
    expect(commentUrls[0]).toContain('per_page=100');

    // Verify bounded page cap (at most 5 pages) on a huge untrusted comment stream
    const scannedPages: number[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === PROXY_GITHUB_API_BASE) {
          return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
        }
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 43,
                title: '[workflow-signal] Huge comment flood',
                state: 'open',
                comments: 750,
                updated_at: new Date(nowMs).toISOString(),
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'pm_analysis',
                  task: 'Body fallback survives flood',
                  updatedAt: bodyIso,
                  ttlMinutes: 60,
                }),
              },
            ]),
          );
        }
        if (url.includes('/issues/43/comments')) {
          const parsed = new URL(url);
          scannedPages.push(Number(parsed.searchParams.get('page') ?? '1'));
          return Promise.resolve(
            jsonResponse([
              {
                id: 9999,
                created_at: new Date(nowMs).toISOString(),
                updated_at: new Date(nowMs).toISOString(),
                author_association: 'NONE',
                user: { login: 'flood-bot' },
                body: 'untrusted flood comment',
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const floodRes = await onRequestGet(createGetContext().context);
    expect(floodRes.status).toBe(200);
    const floodBody = (await floodRes.json()) as {
      stage: string;
      requirementTitle: string;
    };
    expect(scannedPages).toEqual([8]);
    expect(floodBody.stage).toBe('pm_analysis');
    expect(floodBody.requirementTitle).toBe('Body fallback survives flood');
  });
});

describe('P2 Runtime & Edge Stability: Upserts, Coalescing, Parallelization, ETag & Shared Contracts', () => {
  const TEST_ENV: WorkflowEnv = {
    WORKFLOW_SIGNAL_SECRET: 'p2-stability-secret',
    GITHUB_TOKEN: 'ghp_p2_stability_token',
  };
  const AUTH_HEADER = 'Bearer p2-stability-secret';

  afterEach(() => {
    resetWorkflowEdgeCachesForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('unifies STAGE_METADATA across shared/workflowContracts.ts, shared/workflowEngine.ts, and functions/api/_workflow/roles.ts', () => {
    expect(SHARED_STAGE_METADATA).toBe(CANONICAL_STAGE_METADATA);
    expect(EDGE_STAGE_METADATA).toBe(CANONICAL_STAGE_METADATA);
    expect(EDGE_STAGE_METADATA.pm_analysis.label).toBe('需求分析拆解');
    expect(SHARED_STAGE_METADATA.pm_analysis.label).toBe('需求分析拆解');
    expect(EDGE_STAGE_METADATA.intake_translate.defaultDepartment).toBe(
      SHARED_STAGE_METADATA.intake_translate.defaultDepartment,
    );
  });

  it('updates an existing unlabeled [workflow-signal] issue, preserves comment-derived role states, and clears top-level stage on explicit stage: idle', async () => {
    const nowIso = new Date().toISOString();
    let patchedUrl = '';
    let patchedBody: Record<string, unknown> | null = null;
    let postCreatedIssue = false;

    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 612,
                title: '[workflow-signal] Unlabeled title-prefix issue',
                state: 'open',
                comments: 1,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [],
                body: `\`\`\`json\n${JSON.stringify({
                  stage: 'pm_analysis',
                  task: 'Existing task',
                  updatedAt: nowIso,
                  ttlMinutes: 60,
                })}\n\`\`\``,
              },
            ]),
          );
        }
        if (url.includes('/issues/612/comments')) {
          return Promise.resolve(
            jsonResponse([
              {
                id: 901,
                created_at: nowIso,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                body: `\`\`\`json\n${JSON.stringify({
                  roles: {
                    artist: {
                      stage: 'designing',
                      taskTitle: 'Polish character rig',
                      progress: 65,
                    },
                  },
                })}\n\`\`\``,
              },
            ]),
          );
        }
        if (url.endsWith('/issues/612') && init?.method === 'PATCH') {
          patchedUrl = url;
          patchedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return Promise.resolve(jsonResponse({ number: 612 }, 200));
        }
        if (url.endsWith('/issues') && init?.method === 'POST') {
          postCreatedIssue = true;
          return Promise.resolve(jsonResponse({ number: 999 }, 201));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const { context } = createPostContext(
      {
        stage: 'idle',
        gateway: {
          wcag: { status: 'pass', complianceRate: 99.5, summary: 'WCAG AA pass' },
        },
      },
      { env: TEST_ENV, authHeader: AUTH_HEADER },
    );

    const res = await onRequestPost(context);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      action: string;
      issueNumber: number;
      signal: Record<string, unknown>;
    };
    expect(json.ok).toBe(true);
    expect(json.action).toBe('updated');
    expect(json.issueNumber).toBe(612);
    expect(postCreatedIssue).toBe(false);
    expect(patchedUrl).toContain('/issues/612');
    expect(patchedBody).not.toBeNull();
    // Explicit stage: 'idle' with gateway clears top-level stage while preserving comment-derived role state
    expect(json.signal.stage).toBeUndefined();
    expect(
      (json.signal.roles as Record<string, { stage: string; taskTitle?: string }>)
        ?.artist,
    ).toMatchObject({
      stage: 'designing',
      taskTitle: 'Polish character rig',
    });
    expect(json.signal.gateway).toBeDefined();
  });

  it('coalesces 10 concurrent cold GET /api/workflow calls into a single upstream signal fetch with independent Response bodies', async () => {
    const nowIso = new Date().toISOString();
    let signalFetchCount = 0;
    let releaseSignalFetch!: () => void;
    const signalGate = new Promise<void>((resolve) => {
      releaseSignalFetch = resolve;
    });

    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          signalFetchCount += 1;
          await signalGate;
          return jsonResponse([
            {
              number: 701,
              title: '[workflow-signal] Coalesced read',
              state: 'open',
              comments: 0,
              updated_at: nowIso,
              author_association: 'OWNER',
              user: { login: 'Clara-rgb-bit' },
              labels: [{ name: 'workflow-signal' }],
              body: JSON.stringify({
                stage: 'intake_translate',
                task: 'Coalesce cold misses',
                updatedAt: nowIso,
                ttlMinutes: 60,
              }),
            },
          ]);
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return jsonResponse([]);
        }
        if (url === WORKFLOW_GITHUB_PULLS_URL) return jsonResponse([]);
        if (url === WORKFLOW_GITHUB_RUNS_URL) return jsonResponse({ workflow_runs: [] });
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return jsonResponse([]);
        return jsonResponse({ full_name: 'Clara-rgb-bit/sloop' });
      }),
    );

    const requests = Array.from({ length: 10 }, () =>
      onRequestGet(createGetContext({ GITHUB_TOKEN: 'ghp_token' }).context),
    );

    await new Promise((resolve) => setTimeout(resolve, 10));
    releaseSignalFetch();

    const responses = await Promise.all(requests);
    expect(signalFetchCount).toBe(10);
    const payloads = (await Promise.all(responses.map((r) => r.json()))) as Array<
      Record<string, unknown>
    >;
    const { lastSyncedAt: _firstSynced, ...firstStable } = payloads[0];
    for (let i = 0; i < responses.length; i += 1) {
      expect(responses[i].status).toBe(200);
      expect(responses[i].headers.get('ETag')).toBeTruthy();
      const { lastSyncedAt: _synced, ...stable } = payloads[i];
      expect(stable).toEqual(firstStable);
    }
  });

  it('closes 3 open signal issues concurrently in POST /api/workflow/signal, preserves order, and schedules cache.delete via waitUntil', async () => {
    const nowIso = new Date().toISOString();
    const dispatchedPatches: number[] = [];
    const patchResolvers = new Map<number, () => void>();
    const deleteMock = vi.fn(async () => true);

    vi.stubGlobal('caches', {
      default: { match: vi.fn(), put: vi.fn(), delete: deleteMock },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse(
              [101, 102, 103].map((num) => ({
                number: num,
                title: `[workflow-signal] Issue ${num}`,
                state: 'open',
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({ stage: 'pm_analysis', updatedAt: nowIso }),
              })),
            ),
          );
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        const patchMatch = /\/issues\/(\d+)$/.exec(url);
        if (patchMatch && init?.method === 'PATCH') {
          const num = Number(patchMatch[1]);
          dispatchedPatches.push(num);
          return new Promise<Response>((resolve) => {
            patchResolvers.set(num, () => resolve(jsonResponse({ number: num }, 200)));
          });
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const { context, waitUntilMock } = createPostContext(
      { stage: 'idle' },
      {
        env: TEST_ENV,
        authHeader: AUTH_HEADER,
        url: 'https://sloop-4tt.pages.dev/api/workflow/signal',
      },
    );

    const postPromise = signalRouteOnRequestPost(context);
    await new Promise((resolve) => setTimeout(resolve, 15));

    // All 3 PATCH requests must be dispatched concurrently before any completes
    expect(dispatchedPatches).toEqual([101, 102, 103]);

    // Resolve in reverse order to prove closedIssueNumbers preserves input order
    patchResolvers.get(103)?.();
    patchResolvers.get(102)?.();
    patchResolvers.get(101)?.();

    const res = await postPromise;
    expect(res.status).toBe(200);
    const json = (await res.json()) as { closedIssueNumbers: number[] };
    expect(json.closedIssueNumbers).toEqual([101, 102, 103]);
    expect(deleteMock).toHaveBeenCalledTimes(1);
    expect(waitUntilMock).toHaveBeenCalledTimes(1);
  });

  it('supports upstream ETag/304 revalidation, clears upstream ETag on POST, and returns downstream 304 Not Modified on matching If-None-Match', async () => {
    const nowIso = new Date().toISOString();
    let seenIfNoneMatch: string | null = null;
    let signalRequestCount = 0;

    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const reqHeaders = new Headers(init?.headers);
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          signalRequestCount += 1;
          seenIfNoneMatch = reqHeaders.get('If-None-Match');
          if (seenIfNoneMatch === '"gh-etag-v1"') {
            return Promise.resolve(new Response(null, { status: 304 }));
          }
          return Promise.resolve(
            new Response(
              JSON.stringify([
                {
                  number: 801,
                  title: '[workflow-signal] ETag cached signal',
                  state: 'open',
                  comments: 0,
                  updated_at: nowIso,
                  author_association: 'OWNER',
                  user: { login: 'Clara-rgb-bit' },
                  labels: [{ name: 'workflow-signal' }],
                  body: JSON.stringify({
                    stage: 'dev_dispatch',
                    task: 'ETag test task',
                    updatedAt: nowIso,
                    ttlMinutes: 60,
                  }),
                },
              ]),
              {
                status: 200,
                headers: {
                  'Content-Type': 'application/json',
                  ETag: '"gh-etag-v1"',
                },
              },
            ),
          );
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
      }),
    );

    // 1st GET populates upstream ETag cache and returns downstream ETag
    const res1 = await onRequestGet(createGetContext({ GITHUB_TOKEN: 'ghp_etag' }).context);
    expect(res1.status).toBe(200);
    const downstreamEtag = res1.headers.get('ETag');
    expect(downstreamEtag).toBeTruthy();
    const body1 = (await res1.json()) as { stage: string; requirementTitle: string };
    expect(body1.stage).toBe('dev_dispatch');
    expect(body1.requirementTitle).toBe('ETag test task');

    // 2nd GET sends If-None-Match upstream, receives 304, reuses cached payload, and returns 200
    const res2 = await onRequestGet(createGetContext({ GITHUB_TOKEN: 'ghp_etag' }).context);
    expect(signalRequestCount).toBe(2);
    expect(seenIfNoneMatch).toBe('"gh-etag-v1"');
    expect(res2.status).toBe(200);
    const body2 = (await res2.json()) as { stage: string; requirementTitle: string };
    expect(body2.stage).toBe('dev_dispatch');
    expect(body2.requirementTitle).toBe('ETag test task');

    // 3rd GET with matching downstream If-None-Match returns 304 Not Modified with empty body
    const ctx3 = {
      request: new Request('https://sloop-4tt.pages.dev/api/workflow', {
        method: 'GET',
        headers: { 'If-None-Match': res2.headers.get('ETag')! },
      }),
      env: { GITHUB_TOKEN: 'ghp_etag' },
      waitUntil: vi.fn(),
    };
    const res3 = await onRequestGet(ctx3);
    expect(res3.status).toBe(304);
    expect(res3.headers.get('ETag')).toBe(res2.headers.get('ETag'));
    expect(await res3.text()).toBe('');
  });
});

describe('Closed workflow-signal gateway fallback & patrol persistence', () => {
  afterEach(() => {
    resetWorkflowEdgeCachesForTests();
    vi.unstubAllGlobals();
  });

  const SAMPLE_CLOSED_GATEWAY = {
    wcag: {
      status: 'pass' as const,
      complianceRate: 99.4,
      summary: 'WCAG 2.2 AA 全部通过',
      updatedAt: '2026-12-23T10:00:00.000Z',
    },
    security: {
      status: 'pass' as const,
      highVulnCount: 0,
      criticalVulnCount: 0,
      blockingAlerts: 0,
      summary: '0 高危漏洞 · 安全放行',
      updatedAt: '2026-12-23T10:00:00.000Z',
    },
    loops: {
      a11y: { status: 'pass' as const, value: '99.4% 通过' },
      perf: { status: 'pass' as const, value: 'LCP 0.8s' },
      security: { status: 'pass' as const, value: '0 高危' },
    },
    updatedAt: '2026-12-23T10:00:00.000Z',
  };

  it('falls back to the newest closed trusted workflow-signal gateway when no open signal exists (ignoring untrusted authors and PRs)', async () => {
    const nowIso = new Date().toISOString();
    const oldMergedIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    vi.stubGlobal('caches', undefined);

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 180,
                title: 'chore: previous merged PR',
                state: 'closed',
                merged_at: oldMergedIso,
                updated_at: oldMergedIso,
                author_association: 'OWNER',
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              // Pull request with workflow-signal label must be ignored
              {
                number: 999,
                title: '[workflow-signal] Fake PR',
                state: 'closed',
                pull_request: { url: 'https://api.github.com/repos/Clara-rgb-bit/sloop/pulls/999' },
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'idle',
                  gateway: { wcag: { status: 'fail', summary: 'Spoofed PR' } },
                }),
              },
              // Untrusted external author must be ignored
              {
                number: 998,
                title: '[workflow-signal] Untrusted user',
                state: 'closed',
                updated_at: nowIso,
                author_association: 'NONE',
                user: { login: 'random-outsider' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'idle',
                  gateway: { wcag: { status: 'fail', summary: 'Untrusted' } },
                }),
              },
              // Recent closed trusted issue WITHOUT gateway (skipped)
              {
                number: 997,
                title: '[workflow-signal] Patrol without gateway',
                state: 'closed',
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({ stage: 'idle', updatedAt: nowIso }),
              },
              // Newest closed trusted issue WITH valid gateway
              {
                number: 996,
                title: '[workflow-signal] Verified patrol gateway',
                state: 'closed',
                comments: 0,
                updated_at: '2026-12-23T10:00:00.000Z',
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'idle',
                  updatedAt: '2026-12-23T10:00:00.000Z',
                  gateway: SAMPLE_CLOSED_GATEWAY,
                }),
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const res = await onRequestGet(
      createGetContext({ GITHUB_TOKEN: 'ghp_test' }).context,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      gateway?: {
        wcag?: { status: string; complianceRate?: number };
        security?: { status: string; highVulnCount?: number };
        loops?: { a11y?: { status: string }; perf?: { status: string }; security?: { status: string } };
      };
    };
    expect(body.gateway).toBeDefined();
    expect(body.gateway?.wcag?.status).toBe('pass');
    expect(body.gateway?.wcag?.complianceRate).toBe(99.4);
    expect(body.gateway?.security?.status).toBe('pass');
    expect(body.gateway?.security?.highVulnCount).toBe(0);
    expect(body.gateway?.loops?.a11y?.status).toBe('pass');
    expect(body.gateway?.loops?.perf?.status).toBe('pass');
    expect(body.gateway?.loops?.security?.status).toBe('pass');
  });

  it('merges partial live open-issue gateway over closed-issue fallback via mergeGatewayTelemetry', async () => {
    const nowIso = new Date().toISOString();
    vi.stubGlobal('caches', undefined);

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 1010,
                title: '[workflow-signal] Partial WCAG update',
                state: 'open',
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'dev_dispatch',
                  task: 'Partial gateway sync',
                  updatedAt: nowIso,
                  ttlMinutes: 45,
                  gateway: {
                    wcag: {
                      status: 'pass',
                      complianceRate: 100,
                      summary: 'WCAG 2.2 AA 100% 实测通过',
                    },
                  },
                }),
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 1005,
                title: '[workflow-signal] Previous full gateway',
                state: 'closed',
                comments: 0,
                updated_at: '2026-12-23T10:00:00.000Z',
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'idle',
                  updatedAt: '2026-12-23T10:00:00.000Z',
                  gateway: SAMPLE_CLOSED_GATEWAY,
                }),
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const res = await onRequestGet(
      createGetContext({ GITHUB_TOKEN: 'ghp_test' }).context,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      stage: string;
      gateway?: {
        wcag?: { status: string; complianceRate?: number; summary?: string };
        security?: { status: string; highVulnCount?: number };
        loops?: { a11y?: { value: string }; perf?: { value: string }; security?: { value: string } };
      };
    };
    expect(body.stage).toBe('dev_dispatch');
    // Live open-issue WCAG overrides fallback
    expect(body.gateway?.wcag?.complianceRate).toBe(100);
    expect(body.gateway?.wcag?.summary).toBe('WCAG 2.2 AA 100% 实测通过');
    // Security & loops preserved from closed-issue fallback
    expect(body.gateway?.security?.status).toBe('pass');
    expect(body.gateway?.security?.highVulnCount).toBe(0);
    expect(body.gateway?.loops?.perf?.value).toBe('LCP 0.8s');
    expect(body.gateway?.loops?.security?.value).toBe('0 高危');
  });

  it('skips closed-issue comment fetches and preserves complete live gateway without merging fallback data', async () => {
    const nowIso = new Date().toISOString();
    vi.stubGlobal('caches', undefined);

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
      if (url === WORKFLOW_GITHUB_RUNS_URL) return Promise.resolve(jsonResponse({ workflow_runs: [] }));
      if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
      if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
        return Promise.resolve(
          jsonResponse([
            {
              number: 1020,
              title: '[workflow-signal] Complete live gateway',
              state: 'open',
              comments: 0,
              updated_at: nowIso,
              author_association: 'OWNER',
              user: { login: 'Clara-rgb-bit' },
              labels: [{ name: 'workflow-signal' }],
              body: JSON.stringify({
                stage: 'pm_analysis',
                task: 'Complete gateway check',
                updatedAt: nowIso,
                ttlMinutes: 30,
                gateway: SAMPLE_CLOSED_GATEWAY,
              }),
            },
          ]),
        );
      }
      if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
        return Promise.resolve(jsonResponse([]));
      }
      if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
        return Promise.resolve(
          jsonResponse([
            {
              number: 1019,
              title: '[workflow-signal] Older closed issue with comments',
              state: 'closed',
              comments: 2,
              updated_at: '2026-12-20T00:00:00.000Z',
              author_association: 'OWNER',
              user: { login: 'Clara-rgb-bit' },
              labels: [{ name: 'workflow-signal' }],
              body: 'no inline gateway',
            },
          ]),
        );
      }
      return Promise.resolve(jsonResponse({}, 404));
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await onRequestGet(
      createGetContext({ GITHUB_TOKEN: 'ghp_test' }).context,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      gateway?: { wcag?: { complianceRate?: number } };
    };
    expect(body.gateway?.wcag?.complianceRate).toBe(99.4);
    const urls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(urls.some((u) => u.includes('/issues/1019/comments'))).toBe(false);
  });

  it('preserves existing gateway block when POST /api/workflow/signal closes an open issue with stage: "idle"', async () => {
    const nowIso = new Date().toISOString();
    vi.stubGlobal('caches', undefined);

    let patchedBody: { state?: string; body?: string } | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 1030,
                title: '[workflow-signal] Active patrol with gateway',
                state: 'open',
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'dev_dispatch',
                  updatedAt: nowIso,
                  gateway: SAMPLE_CLOSED_GATEWAY,
                }),
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url.endsWith('/issues/1030') && init?.method === 'PATCH') {
          patchedBody = JSON.parse(String(init.body)) as { state?: string; body?: string };
          return Promise.resolve(jsonResponse({ number: 1030, state: 'closed' }));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const { context } = createPostContext(
      { stage: 'idle' },
      {
        env: {
          WORKFLOW_SIGNAL_SECRET: 'test-secret',
          GITHUB_TOKEN: 'ghp_write_token',
        },
        authHeader: 'Bearer test-secret',
      },
    );
    const res = await onRequestPost(context);
    expect(res.status).toBe(200);
    expect(patchedBody).not.toBeNull();
    expect(patchedBody!.state).toBe('closed');
    const parsedClosed = extractSignalFromMarkdown(patchedBody!.body);
    expect(parsedClosed?.stage).toBe('idle');
    expect(parsedClosed?.gateway?.wcag?.complianceRate).toBe(99.4);
    expect(parsedClosed?.gateway?.security?.highVulnCount).toBe(0);
    expect(parsedClosed?.gateway?.loops?.a11y?.value).toBe('99.4% 通过');
  });

  it('carries forward latest persisted closed-issue gateway when creating a new open workflow-signal issue without payload.gateway', async () => {
    vi.stubGlobal('caches', undefined);

    let createdIssueBody: string | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 1040,
                title: '[workflow-signal] Last closed patrol',
                state: 'closed',
                comments: 0,
                updated_at: '2026-12-23T10:00:00.000Z',
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'idle',
                  updatedAt: '2026-12-23T10:00:00.000Z',
                  gateway: SAMPLE_CLOSED_GATEWAY,
                }),
              },
            ]),
          );
        }
        if (url.endsWith('/issues') && init?.method === 'POST') {
          const parsed = JSON.parse(String(init.body)) as { body?: string };
          createdIssueBody = parsed.body ?? null;
          return Promise.resolve(jsonResponse({ number: 1041, state: 'open' }, 201));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const { context } = createPostContext(
      {
        stage: 'pm_analysis',
        task: 'New patrol cycle without explicit gateway',
        summary: 'PM analyzing next iteration',
      },
      {
        env: {
          WORKFLOW_SIGNAL_SECRET: 'test-secret',
          GITHUB_TOKEN: 'ghp_write_token',
        },
        authHeader: 'Bearer test-secret',
      },
    );
    const res = await onRequestPost(context);
    expect(res.status).toBe(201);
    expect(createdIssueBody).not.toBeNull();
    const parsedCreated = extractSignalFromMarkdown(createdIssueBody);
    expect(parsedCreated?.stage).toBe('pm_analysis');
    expect(parsedCreated?.gateway?.wcag?.complianceRate).toBe(99.4);
    expect(parsedCreated?.gateway?.security?.highVulnCount).toBe(0);
    expect(parsedCreated?.gateway?.loops?.perf?.value).toBe('LCP 0.8s');
  });
});

describe('Bundled Security, Persistence, Cache & Gateway Hardening Regressions', () => {
  const TEST_ENV: WorkflowEnv = {
    WORKFLOW_SIGNAL_SECRET: 'hardening-secret',
    GITHUB_TOKEN: 'ghp_hardening_token',
  };
  const AUTH_HEADER = 'Bearer hardening-secret';

  afterEach(() => {
    resetWorkflowEdgeCachesForTests();
    vi.unstubAllGlobals();
  });

  it('ignores untrusted fork CI runs so fresh trusted pm_analysis signal stays intact', async () => {
    const nowIso = new Date().toISOString();
    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 999,
                title: 'MARKER_UNTRUSTED_FORK_PR',
                state: 'open',
                draft: false,
                updated_at: nowIso,
                author_association: 'NONE',
                user: { login: 'external-user' },
                head: { ref: 'fork-branch', repo: { full_name: 'external-user/sloop' } },
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 99901,
                  name: 'CI',
                  status: 'in_progress',
                  conclusion: null,
                  head_branch: 'fork-branch',
                  head_repository: { full_name: 'external-user/sloop' },
                  event: 'pull_request',
                  actor: { login: 'external-user' },
                  updated_at: nowIso,
                },
              ],
            }),
          );
        }
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 101,
                title: '[workflow-signal] Trusted PM analysis',
                state: 'open',
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'pm_analysis',
                  task: 'Trusted PM task',
                  summary: 'PM analyzing',
                  updatedAt: nowIso,
                  ttlMinutes: 60,
                  gateway: {
                    wcag: { status: 'pass', summary: 'WCAG ok' },
                    security: { status: 'pass', summary: 'Security ok' },
                  },
                }),
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
      }),
    );

    const res = await onRequestGet(createGetContext().context);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { stage: string; runId: number | null; requirementTitle: string };
    expect(body.stage).toBe('pm_analysis');
    expect(body.runId).toBeNull();
    expect(body.requirementTitle).toBe('Trusted PM task');
  });

  it('prevents 10 untrusted fork PRs from blinding trusted PR #101 and caps upstream calls <= 10 under comment floods', async () => {
    const nowIso = new Date().toISOString();
    vi.stubGlobal('caches', undefined);

    const untrustedForkPrs = Array.from({ length: 10 }, (_, idx) => ({
      number: 900 + idx,
      title: `Untrusted fork PR ${idx}`,
      state: 'open',
      draft: false,
      updated_at: nowIso,
      author_association: 'NONE',
      user: { login: `outsider-${idx}` },
      head: { ref: `fork-${idx}`, repo: { full_name: `outsider-${idx}/sloop` } },
    }));

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === WORKFLOW_GITHUB_PULLS_URL) {
        return Promise.resolve(
          jsonResponse([
            ...untrustedForkPrs,
            {
              number: 101,
              title: 'Trusted repo PR',
              state: 'open',
              draft: false,
              updated_at: nowIso,
              author_association: 'OWNER',
              user: { login: 'Clara-rgb-bit' },
              head: { ref: 'feat/trusted', repo: { full_name: 'Clara-rgb-bit/sloop' } },
            },
          ]),
        );
      }
      if (url === WORKFLOW_GITHUB_RUNS_URL) return Promise.resolve(jsonResponse({ workflow_runs: [] }));
      if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
      if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
        return Promise.resolve(
          jsonResponse([
            {
              number: 201,
              title: '[workflow-signal] Active open issue',
              state: 'open',
              comments: 600,
              updated_at: nowIso,
              author_association: 'OWNER',
              user: { login: 'Clara-rgb-bit' },
              labels: [{ name: 'workflow-signal' }],
              body: JSON.stringify({
                stage: 'pm_analysis',
                task: 'Trusted body signal',
                updatedAt: nowIso,
                ttlMinutes: 60,
              }),
            },
          ]),
        );
      }
      if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) return Promise.resolve(jsonResponse([]));
      if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
        return Promise.resolve(
          jsonResponse(
            Array.from({ length: 10 }, (_, idx) => ({
              number: 300 + idx,
              title: `[workflow-signal] Closed ${idx}`,
              state: 'closed',
              comments: 600,
              updated_at: nowIso,
              author_association: 'OWNER',
              user: { login: 'Clara-rgb-bit' },
              labels: [{ name: 'workflow-signal' }],
              body: JSON.stringify({
                stage: 'idle',
                updatedAt: nowIso,
                ...(idx === 0
                  ? {
                      gateway: {
                        wcag: { status: 'pass', complianceRate: 99.1 },
                        security: { status: 'pass', blockingAlerts: 0 },
                      },
                    }
                  : {}),
              }),
            })),
          ),
        );
      }
      if (url.includes('/comments')) {
        return Promise.resolve(
          jsonResponse([
            {
              id: 5000,
              body: 'untrusted spam',
              updated_at: nowIso,
              author_association: 'NONE',
              user: { login: 'spammer' },
            },
          ]),
        );
      }
      return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await onRequestGet(createGetContext().context);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      prNumber: number | null;
      gateway?: { wcag?: { complianceRate?: number } };
    };
    expect(body.prNumber).toBe(101);
    expect(body.gateway?.wcag?.complianceRate).toBe(99.1);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(10);
  });

  it('rejects prototype-chain keys on POST /api/workflow and falls back safely on GET fallback assets', async () => {
    vi.stubGlobal('caches', undefined);

    const { context: postCtx } = createPostContext(
      { handoff: { from: 'constructor', to: '__proto__', statusText: 'MARKER_PROTO_TEST' } },
      { env: TEST_ENV, authHeader: AUTH_HEADER },
    );
    const postRes = await onRequestPost(postCtx);
    expect(postRes.status).toBe(400);

    // GET fallback asset with stage: 'toString' and activeRoles: ['toString']
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(jsonResponse({}, 500))));
    const getCtx = {
      request: new Request('https://sloop-4tt.pages.dev/api/workflow', { method: 'GET' }),
      env: {
        ASSETS: {
          fetch: vi.fn(() =>
            Promise.resolve(
              jsonResponse({
                stage: 'toString',
                activeRoles: ['toString', 'constructor'],
              }),
            ),
          ),
        },
      },
      waitUntil: vi.fn(),
    };
    const getRes = await onRequestGet(getCtx);
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as {
      stage: string;
      stageLabel: string;
      activeOwners: unknown[];
    };
    expect(getBody.stage).toBe(DEFAULT_WORKFLOW_STATE.stage);
    expect(getBody.stageLabel).toBeTruthy();
    expect(getBody.activeOwners).toEqual([]);
  });

  it('round-trips triple backticks in signal text through POST -> GET -> follow-up POST without dropping state', async () => {
    vi.stubGlobal('caches', undefined);
    let storedBody = '';
    const lockCalls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse(
              storedBody
                ? [
                    {
                      number: 101,
                      title: '[workflow-signal] Backtick test',
                      state: 'open',
                      comments: 0,
                      updated_at: new Date().toISOString(),
                      author_association: 'OWNER',
                      user: { login: 'Clara-rgb-bit' },
                      labels: [{ name: 'workflow-signal' }],
                      body: storedBody,
                    },
                  ]
                : [],
            ),
          );
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url.endsWith('/issues') && init?.method === 'POST') {
          const parsed = JSON.parse(String(init.body)) as { body: string };
          storedBody = parsed.body;
          return Promise.resolve(jsonResponse({ number: 101, state: 'open' }, 201));
        }
        if (url.endsWith('/issues/101') && init?.method === 'PATCH') {
          const parsed = JSON.parse(String(init.body)) as { body: string };
          storedBody = parsed.body;
          return Promise.resolve(jsonResponse({ number: 101, state: 'open' }, 200));
        }
        if (url.endsWith('/issues/101/lock') && init?.method === 'PUT') {
          lockCalls.push(url);
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
      }),
    );

    const post1 = await onRequestPost(
      createPostContext(
        {
          stage: 'pm_analysis',
          task: 'MARKER_CODE_FENCE_TASK',
          summary: 'Reviewing ```code``` block in signal payload',
          ttlMinutes: 60,
          gateway: { security: { status: 'pass', summary: 'baseline ok' } },
        },
        { env: TEST_ENV, authHeader: AUTH_HEADER },
      ).context,
    );
    expect(post1.status).toBe(201);
    expect(lockCalls).toHaveLength(1);

    const getRes = await onRequestGet(createGetContext().context);
    const getBody = (await getRes.json()) as {
      stage: string;
      signalMeta?: { issueNumber?: number; summary?: string };
      gateway?: { security?: { status?: string } };
    };
    expect(getBody.stage).toBe('pm_analysis');
    expect(getBody.signalMeta?.issueNumber).toBe(101);
    expect(getBody.signalMeta?.summary).toBe('Reviewing ```code``` block in signal payload');
    expect(getBody.gateway?.security?.status).toBe('pass');

    // Follow-up role-only POST preserves gateway.security.status === 'pass'
    const post2 = await onRequestPost(
      createPostContext(
        { roles: { 'dev-lead': { stage: 'developing', progress: 50 } } },
        { env: TEST_ENV, authHeader: AUTH_HEADER },
      ).context,
    );
    expect(post2.status).toBe(200);
    const post2Json = (await post2.json()) as {
      signal?: { gateway?: { security?: { status?: string } } };
    };
    expect(post2Json.signal?.gateway?.security?.status).toBe('pass');
  });

  it('prevents older trusted comments from overwriting newer PATCHed issue body roles and gateway', async () => {
    const olderIso = new Date(Date.now() - 10 * 60_000).toISOString();
    const newerIso = new Date(Date.now() - 1 * 60_000).toISOString();
    vi.stubGlobal('caches', undefined);

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 501,
                title: '[workflow-signal] Newer body',
                state: 'open',
                comments: 1,
                updated_at: newerIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'dev_dispatch',
                  updatedAt: newerIso,
                  ttlMinutes: 60,
                  roles: { 'dev-lead': { stage: 'review', progress: 90, updatedAt: newerIso } },
                  gateway: {
                    wcag: { status: 'pass', complianceRate: 99.5 },
                    security: { status: 'pass', blockingAlerts: 0 },
                  },
                }),
              },
            ]),
          );
        }
        if (url.includes('/issues/501/comments')) {
          return Promise.resolve(
            jsonResponse([
              {
                id: 1,
                created_at: olderIso,
                updated_at: olderIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                body: JSON.stringify({
                  stage: 'intake_translate',
                  updatedAt: olderIso,
                  roles: { 'dev-lead': { stage: 'developing', progress: 20, updatedAt: olderIso } },
                  gateway: {
                    security: { status: 'fail', blockingAlerts: 3 },
                  },
                }),
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
      }),
    );

    const res = await onRequestGet(createGetContext().context);
    const body = (await res.json()) as {
      stage: string;
      roles?: Record<string, { progress: number }>;
      gateway?: { security?: { status?: string; blockingAlerts?: number } };
    };
    expect(body.stage).toBe('dev_dispatch');
    expect(body.roles?.['dev-lead']?.progress).toBe(90);
    expect(body.gateway?.security?.status).toBe('pass');
    expect(body.gateway?.security?.blockingAlerts).toBe(0);
  });

  it('preserves omitted handoff prNumber as undefined so sender prNumber carries over while explicit null clears it', () => {
    const parsedOmitted = extractSignalFromMarkdown(
      JSON.stringify({ handoff: { from: 'dev-lead', to: 'qa-lead', statusText: 'Review please' } }),
    );
    expect(parsedOmitted?.handoff?.prNumber).toBeUndefined();

    const parsedNull = extractSignalFromMarkdown(
      JSON.stringify({ handoff: { from: 'dev-lead', to: 'qa-lead', prNumber: null } }),
    );
    expect(parsedNull?.handoff?.prNumber).toBeNull();

    const nowIso = new Date().toISOString();
    const carried = applyHandoffTransition(
      {
        'dev-lead': {
          roleId: 'dev-lead',
          stage: 'developing',
          stageLabel: '开发中',
          progress: 60,
          statusText: 'PR #42',
          prNumber: 42,
          updatedAt: nowIso,
          ttlMinutes: 30,
          expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
        },
      },
      parsedOmitted!.handoff!,
      nowIso,
    );
    expect(carried.roles['qa-lead'].prNumber).toBe(42);
    expect(carried.handoffEvent.prNumber).toBe(42);

    const cleared = applyHandoffTransition(
      carried.roles,
      { from: 'qa-lead', to: 'pm', prNumber: null },
      nowIso,
    );
    expect(cleared.roles.pm.prNumber).toBeUndefined();
  });

  it('prevents an in-flight GET started before POST from re-poisoning caches.default and swallows cache.put rejections', async () => {
    const putMock = vi.fn().mockRejectedValue(new Error('cache put failed'));
    const deleteMock = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('caches', {
      default: {
        match: vi.fn().mockResolvedValue(undefined),
        put: putMock,
        delete: deleteMock,
      },
    });

    let releaseGetFetch!: () => void;
    const getGate = new Promise<void>((resolve) => {
      releaseGetFetch = resolve;
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === 'POST' && url.endsWith('/issues')) {
          return jsonResponse({ number: 601, state: 'open' }, 201);
        }
        if (init?.method === 'PUT' && url.endsWith('/lock')) {
          return new Response(null, { status: 204 });
        }
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          await getGate;
          return jsonResponse([]);
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) return jsonResponse({ workflow_runs: [] });
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return jsonResponse([]);
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) return jsonResponse([]);
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) return jsonResponse([]);
        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) return jsonResponse([]);
        return jsonResponse({ full_name: 'Clara-rgb-bit/sloop' });
      }),
    );

    const getPromise = onRequestGet(createGetContext().context);
    await new Promise((r) => setTimeout(r, 10));

    // POST completes while GET is still in flight
    const postRes = await onRequestPost(
      createPostContext(
        { stage: 'intake_translate', task: 'Fresh write' },
        { env: TEST_ENV, authHeader: AUTH_HEADER },
      ).context,
    );
    expect(postRes.status).toBe(201);
    expect(deleteMock).toHaveBeenCalledTimes(1);

    // Release stale GET: it must NOT call cache.put for /api/workflow because write generation advanced
    releaseGetFetch();
    const getRes = await getPromise;
    expect(getRes.status).toBe(200);
    const workflowPutsBefore = putMock.mock.calls.filter(([req]) =>
      String((req as Request).url ?? req).includes('/api/workflow'),
    );
    expect(workflowPutsBefore).toHaveLength(0);

    // Subsequent GET calls cache.put for /api/workflow and safely swallows rejection passed to waitUntil
    const waitUntilPromises: Promise<unknown>[] = [];
    const getCtx2 = {
      request: new Request('https://sloop-4tt.pages.dev/api/workflow', { method: 'GET' }),
      env: {},
      waitUntil: vi.fn((p: Promise<unknown>) => {
        waitUntilPromises.push(p);
      }),
    };
    const getRes2 = await onRequestGet(getCtx2);
    expect(getRes2.status).toBe(200);
    const workflowPutsAfter = putMock.mock.calls.filter(([req]) =>
      String((req as Request).url ?? req).includes('/api/workflow'),
    );
    expect(workflowPutsAfter).toHaveLength(1);
    await expect(Promise.all(waitUntilPromises)).resolves.toBeDefined();
  });

  it('deep-merges gateway metrics, skips closed-issue scan on GET when wcag+security exist, merges partial closed issues, and synthesizes loops with warnings on POST', async () => {
    const nowIso = new Date().toISOString();
    vi.stubGlobal('caches', undefined);

    // 1. GET skips closed-issue comment scan and preserves live status-only wcag + security without merging fallback
    let closedCommentScanCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 700,
                title: '[workflow-signal] Closed fallback issue',
                state: 'closed',
                comments: 1,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'idle',
                  gateway: {
                    wcag: { status: 'fail', complianceRate: 50, summary: 'Should not merge' },
                    loops: { perf: { status: 'pass', value: 'Should not merge' } },
                  },
                }),
              },
            ]),
          );
        }
        if (url.includes('/issues/700/comments')) {
          closedCommentScanCount += 1;
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 701,
                title: '[workflow-signal] Status-only gateway',
                state: 'open',
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'pm_analysis',
                  updatedAt: nowIso,
                  ttlMinutes: 60,
                  gateway: {
                    wcag: { status: 'pass', complianceRate: 99, summary: 'WCAG pass' },
                    security: { status: 'pass', blockingAlerts: 0, summary: 'Security pass' },
                    loops: { perf: { status: 'pass', value: 'LCP 0.9s' } },
                  },
                }),
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
      }),
    );

    const statusOnlyGet = await onRequestGet(createGetContext().context);
    expect(statusOnlyGet.status).toBe(200);
    expect(closedCommentScanCount).toBe(0);
    const statusOnlyBody = (await statusOnlyGet.json()) as {
      gateway?: { wcag?: { summary?: string }; loops?: { perf?: { value?: string } } };
    };
    expect(statusOnlyBody.gateway?.wcag?.summary).toBe('WCAG pass');
    expect(statusOnlyBody.gateway?.loops?.perf?.value).toBe('LCP 0.9s');

    // 2. Closed-issue fallback merges newer wcag-only closed issue with older security+loops closed issue
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 710,
                title: '[workflow-signal] Newer wcag only',
                state: 'closed',
                comments: 0,
                updated_at: '2026-12-24T12:00:00.000Z',
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'idle',
                  updatedAt: '2026-12-24T12:00:00.000Z',
                  gateway: {
                    wcag: { status: 'pass', complianceRate: 99.6, summary: 'Newer WCAG' },
                  },
                }),
              },
              {
                number: 709,
                title: '[workflow-signal] Older security + perf loop',
                state: 'closed',
                comments: 0,
                updated_at: '2026-12-23T12:00:00.000Z',
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'idle',
                  updatedAt: '2026-12-23T12:00:00.000Z',
                  gateway: {
                    wcag: { status: 'warn', complianceRate: 91.0, summary: 'Older WCAG' },
                    security: { status: 'pass', blockingAlerts: 0, summary: 'Older security' },
                    loops: { perf: { status: 'pass', value: 'LCP 0.9s' } },
                  },
                }),
              },
            ]),
          );
        }
        if (url.endsWith('/issues') && init?.method === 'POST') {
          return Promise.resolve(jsonResponse({ number: 711, state: 'open' }, 201));
        }
        if (url.endsWith('/lock') && init?.method === 'PUT') {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
      }),
    );

    const mergedGet = await onRequestGet(createGetContext().context);
    const mergedGetBody = (await mergedGet.json()) as {
      gateway?: {
        wcag?: { complianceRate?: number; summary?: string };
        security?: { blockingAlerts?: number };
        loops?: Record<string, { value: string }>;
      };
    };
    expect(mergedGetBody.gateway?.wcag?.complianceRate).toBe(99.6);
    expect(mergedGetBody.gateway?.security?.blockingAlerts).toBe(0);
    expect(mergedGetBody.gateway?.loops?.perf?.value).toBe('LCP 0.9s');

    // 3. POST with status-only gateway preserves prior numeric metrics, synthesizes loops.a11y/security, and returns warnings
    const partialPost = await onRequestPost(
      createPostContext(
        {
          stage: 'pm_analysis',
          gateway: {
            wcag: { status: 'pass', summary: 'Patrol WCAG pass' },
            security: { status: 'pass', summary: 'Patrol security pass' },
          },
        },
        { env: TEST_ENV, authHeader: AUTH_HEADER },
      ).context,
    );
    expect(partialPost.status).toBe(201);
    const partialPostBody = (await partialPost.json()) as {
      warnings?: string[];
      signal?: {
        gateway?: {
          wcag?: { complianceRate?: number };
          security?: { blockingAlerts?: number };
          loops?: Record<string, { value: string; status: string }>;
        };
      };
    };
    expect(partialPostBody.signal?.gateway?.wcag?.complianceRate).toBe(99.6);
    expect(partialPostBody.signal?.gateway?.security?.blockingAlerts).toBe(0);
    expect(partialPostBody.signal?.gateway?.loops?.a11y?.value).toBe('99.6%');
    expect(partialPostBody.signal?.gateway?.loops?.security?.value).toBe('0 告警');
    expect(partialPostBody.signal?.gateway?.loops?.perf?.value).toBe('LCP 0.9s');
    expect(partialPostBody.warnings?.length).toBeGreaterThanOrEqual(3);
  });

  it('prefetches WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL in Wave 1 and skips closed-issue comment fetches when open signal has full gateway metrics', async () => {
    const nowIso = new Date().toISOString();
    vi.stubGlobal('caches', undefined);

    let closedFetchCount = 0;
    let closedCommentsFetchCount = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 1200,
                title: '[workflow-signal] Full metrics open',
                state: 'open',
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'dev_dispatch',
                  updatedAt: nowIso,
                  gateway: {
                    wcag: { status: 'pass', complianceRate: 99.5 },
                    security: { status: 'pass', blockingAlerts: 0 },
                    loops: { perf: { status: 'pass', value: 'LCP 0.8s' } },
                  },
                }),
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
          closedFetchCount += 1;
          return Promise.resolve(
            jsonResponse([
              {
                number: 1199,
                title: '[workflow-signal] Older closed',
                state: 'closed',
                comments: 2,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: 'No gateway in body',
              },
            ]),
          );
        }
        if (url.includes('/issues/1199/comments')) {
          closedCommentsFetchCount += 1;
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
      }),
    );

    const resFull = await onRequestGet(
      createGetContext({ GITHUB_TOKEN: 'ghp_cond_full' }).context,
    );
    expect(resFull.status).toBe(200);
    // Speculative Wave 1 closed-issues list prefetch runs once, but closed-issue comment fallback is skipped
    expect(closedFetchCount).toBe(1);
    expect(closedCommentsFetchCount).toBe(0);

    // When no open signal exists, Wave 1 prefetched closed issues populate fallback gateway without a second list fetch
    closedFetchCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
          closedFetchCount += 1;
          return Promise.resolve(
            jsonResponse([
              {
                number: 1201,
                title: '[workflow-signal] Closed gateway',
                state: 'closed',
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'idle',
                  updatedAt: nowIso,
                  gateway: {
                    wcag: { status: 'pass', complianceRate: 99.8 },
                    security: { status: 'pass', blockingAlerts: 0 },
                  },
                }),
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
      }),
    );

    const res = await onRequestGet(
      createGetContext({ GITHUB_TOKEN: 'ghp_wave1' }).context,
    );
    expect(res.status).toBe(200);
    expect(closedFetchCount).toBe(1);
    const body = (await res.json()) as {
      gateway?: { wcag?: { complianceRate?: number } };
    };
    expect(body.gateway?.wcag?.complianceRate).toBe(99.8);
  });

  it('scopes ETag invalidation on POST: preserves closed-issues ETag on non-closing writes and evicts it on idle close or duplicate close', async () => {
    const nowIso = new Date().toISOString();
    vi.stubGlobal('caches', undefined);
    const env: WorkflowEnv = {
      WORKFLOW_SIGNAL_SECRET: 'secret-scope',
      GITHUB_TOKEN: 'ghp_scope',
    };
    const authHeader = 'Bearer secret-scope';
    const closedIfNoneMatchHistory: Array<string | null> = [];
    const openIfNoneMatchHistory: Array<string | null> = [];
    let includeDuplicate = false;

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        const reqHeaders = new Headers(init?.headers);

        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
          const inm = reqHeaders.get('If-None-Match');
          closedIfNoneMatchHistory.push(inm);
          if (inm === '"closed-etag-v1"') {
            return Promise.resolve(new Response(null, { status: 304 }));
          }
          return Promise.resolve(
            new Response(
              JSON.stringify([
                {
                  number: 1300,
                  title: '[workflow-signal] Closed baseline',
                  state: 'closed',
                  comments: 0,
                  updated_at: nowIso,
                  author_association: 'OWNER',
                  user: { login: 'Clara-rgb-bit' },
                  labels: [{ name: 'workflow-signal' }],
                  body: JSON.stringify({
                    stage: 'idle',
                    gateway: {
                      wcag: { status: 'pass', complianceRate: 99.5 },
                      security: { status: 'pass', blockingAlerts: 0 },
                      loops: { perf: { status: 'pass', value: 'LCP 0.9s' } },
                    },
                  }),
                },
              ]),
              {
                status: 200,
                headers: {
                  'Content-Type': 'application/json',
                  ETag: '"closed-etag-v1"',
                },
              },
            ),
          );
        }

        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          const inm = reqHeaders.get('If-None-Match');
          openIfNoneMatchHistory.push(inm);
          const openIssues = [
            {
              number: 1301,
              title: '[workflow-signal] Active open',
              state: 'open',
              locked: true,
              comments: 0,
              updated_at: nowIso,
              author_association: 'OWNER',
              user: { login: 'Clara-rgb-bit' },
              labels: [{ name: 'workflow-signal' }],
              body: JSON.stringify({
                stage: 'pm_analysis',
                updatedAt: nowIso,
                ttlMinutes: 60,
                gateway: {
                  wcag: { status: 'pass', complianceRate: 99.5 },
                  security: { status: 'pass', blockingAlerts: 0 },
                },
              }),
            },
            ...(includeDuplicate
              ? [
                  {
                    number: 1302,
                    title: '[workflow-signal] Duplicate open',
                    state: 'open',
                    comments: 0,
                    updated_at: nowIso,
                    author_association: 'OWNER',
                    user: { login: 'Clara-rgb-bit' },
                    labels: [{ name: 'workflow-signal' }],
                    body: JSON.stringify({ stage: 'pm_analysis' }),
                  },
                ]
              : []),
          ];
          return Promise.resolve(
            new Response(JSON.stringify(openIssues), {
              status: 200,
              headers: {
                'Content-Type': 'application/json',
                ETag: '"open-etag-v1"',
              },
            }),
          );
        }

        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url.endsWith('/issues/1301') && method === 'PATCH') {
          return Promise.resolve(jsonResponse({ number: 1301 }));
        }
        if (url.endsWith('/issues/1302') && method === 'PATCH') {
          return Promise.resolve(jsonResponse({ number: 1302 }));
        }
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
      }),
    );

    // 1st GET populates both open and closed ETag entries
    const get1 = await onRequestGet(createGetContext(env).context);
    expect(get1.status).toBe(200);
    expect(closedIfNoneMatchHistory).toEqual([null]);

    // Non-closing POST update (with full gateway metrics so no closed lookup needed)
    const postUpdate = await onRequestPost(
      createPostContext(
        {
          stage: 'dev_dispatch',
          task: 'Non-closing update',
          gateway: {
            wcag: { status: 'pass', complianceRate: 100 },
            security: { status: 'pass', blockingAlerts: 0 },
            loops: { perf: { status: 'pass', value: 'LCP 0.8s' } },
          },
        },
        { env, authHeader },
      ).context,
    );
    expect(postUpdate.status).toBe(200);

    // 2nd GET must STILL send If-None-Match for closed issues, while open issues ETag was evicted
    const get2 = await onRequestGet(createGetContext(env).context);
    expect(get2.status).toBe(200);
    expect(closedIfNoneMatchHistory).toEqual([null, '"closed-etag-v1"']);
    expect(openIfNoneMatchHistory[openIfNoneMatchHistory.length - 1]).toBeNull();

    // POST update that closes a duplicate issue must evict closed-issues ETag
    includeDuplicate = true;
    const postDupClose = await onRequestPost(
      createPostContext(
        {
          stage: 'dev_dispatch',
          task: 'Update with duplicate close',
          gateway: {
            wcag: { status: 'pass', complianceRate: 100 },
            security: { status: 'pass', blockingAlerts: 0 },
            loops: { perf: { status: 'pass', value: 'LCP 0.8s' } },
          },
        },
        { env, authHeader },
      ).context,
    );
    expect(postDupClose.status).toBe(200);

    // 3rd GET must NOT send If-None-Match for closed issues (evicted by duplicate close)
    const get3 = await onRequestGet(createGetContext(env).context);
    expect(get3.status).toBe(200);
    expect(closedIfNoneMatchHistory).toEqual([null, '"closed-etag-v1"', null]);

    // stage: 'idle' close must also evict closed-issues ETag
    includeDuplicate = false;
    const postIdle = await onRequestPost(
      createPostContext({ stage: 'idle' }, { env, authHeader }).context,
    );
    expect(postIdle.status).toBe(200);
    const get4 = await onRequestGet(createGetContext(env).context);
    expect(get4.status).toBe(200);
    expect(closedIfNoneMatchHistory).toEqual([
      null,
      '"closed-etag-v1"',
      null,
      null,
    ]);
  });

  it('skips lock on locked: true, overlaps Wave 1 closed-gateway fetch on partial writes, and defers lock/duplicate cleanup to context.waitUntil', async () => {
    const nowIso = new Date().toISOString();
    vi.stubGlobal('caches', undefined);
    const env: WorkflowEnv = {
      WORKFLOW_SIGNAL_SECRET: 'secret-write-opt',
      GITHUB_TOKEN: 'ghp_write_opt',
    };
    const authHeader = 'Bearer secret-write-opt';

    // Case A: locked: true issue + partial gateway (missing loops.perf) -> overlaps closed-gateway in Wave 1 and skips PUT /lock
    let resolveOpenIssues!: (res: Response) => void;
    let closedStartedInWave1 = false;
    let openIssuesResolved = false;
    let lockCallCount = 0;
    let patchedBodyText = '';

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return new Promise<Response>((resolve) => {
            resolveOpenIssues = (res) => {
              openIssuesResolved = true;
              resolve(res);
            };
          });
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
          if (!openIssuesResolved) {
            closedStartedInWave1 = true;
          }
          return Promise.resolve(
            jsonResponse([
              {
                number: 1400,
                title: '[workflow-signal] Closed perf baseline',
                state: 'closed',
                comments: 0,
                updated_at: '2026-12-20T00:00:00.000Z',
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'idle',
                  gateway: {
                    wcag: { status: 'pass', complianceRate: 98.0 },
                    security: { status: 'pass', blockingAlerts: 0 },
                    loops: { perf: { status: 'pass', value: 'LCP 0.7s' } },
                  },
                }),
              },
            ]),
          );
        }
        if (url.endsWith('/issues/1401') && method === 'PATCH') {
          patchedBodyText = String(init?.body ?? '');
          return Promise.resolve(jsonResponse({ number: 1401 }));
        }
        if (url.endsWith('/issues/1401/lock') && method === 'PUT') {
          lockCallCount += 1;
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const postPromise = onRequestPost(
      createPostContext(
        {
          stage: 'dev_dispatch',
          task: 'Partial gateway update',
          gateway: {
            wcag: { status: 'pass', complianceRate: 100 },
            security: { status: 'pass', blockingAlerts: 0 },
          },
        },
        { env, authHeader },
      ).context,
    );

    await new Promise((r) => setTimeout(r, 10));
    expect(closedStartedInWave1).toBe(true);

    resolveOpenIssues(
      jsonResponse([
        {
          number: 1401,
          title: '[workflow-signal] Locked open issue',
          state: 'open',
          locked: true,
          comments: 0,
          updated_at: nowIso,
          author_association: 'OWNER',
          user: { login: 'Clara-rgb-bit' },
          labels: [{ name: 'workflow-signal' }],
          body: JSON.stringify({
            stage: 'pm_analysis',
            updatedAt: nowIso,
            ttlMinutes: 60,
            gateway: {
              wcag: { status: 'pass', complianceRate: 99.1 },
              security: { status: 'pass', blockingAlerts: 0 },
            },
          }),
        },
      ]),
    );

    const resA = await postPromise;
    expect(resA.status).toBe(200);
    expect(lockCallCount).toBe(0);
    // Precedence preserved: payload.gateway (100) > existing (99.1) > closed (98.0), while loops.perf inherited from closed
    expect(patchedBodyText).toContain('LCP 0.7s');
    const jsonA = (await resA.json()) as {
      signal: {
        gateway?: {
          wcag?: { complianceRate?: number };
          loops?: { perf?: { value?: string } };
        };
      };
    };
    expect(jsonA.signal.gateway?.wcag?.complianceRate).toBe(100);
    expect(jsonA.signal.gateway?.loops?.perf?.value).toBe('LCP 0.7s');

    // Case B: unlocked issue + duplicate open issue -> schedules lock & duplicate close in context.waitUntil without blocking HTTP 200
    let resolveLock!: () => void;
    let resolveDupClose!: () => void;
    let lockStarted = false;
    let dupCloseStarted = false;

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 1410,
                title: '[workflow-signal] Unlocked primary',
                state: 'open',
                locked: false,
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({ stage: 'pm_analysis' }),
              },
              {
                number: 1411,
                title: '[workflow-signal] Duplicate open',
                state: 'open',
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({ stage: 'pm_analysis' }),
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url.endsWith('/issues/1410') && method === 'PATCH') {
          return Promise.resolve(jsonResponse({ number: 1410 }));
        }
        if (url.endsWith('/issues/1410/lock') && method === 'PUT') {
          lockStarted = true;
          return new Promise<Response>((resolve) => {
            resolveLock = () => resolve(new Response(null, { status: 204 }));
          });
        }
        if (url.endsWith('/issues/1411') && method === 'PATCH') {
          dupCloseStarted = true;
          return new Promise<Response>((resolve) => {
            resolveDupClose = () => resolve(jsonResponse({ number: 1411 }));
          });
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const waitUntilPromises: Promise<unknown>[] = [];
    const { context: ctxB } = createPostContext(
      {
        stage: 'dev_dispatch',
        task: 'Deferred cleanup test',
        gateway: {
          wcag: { status: 'pass', complianceRate: 100 },
          security: { status: 'pass', blockingAlerts: 0 },
          loops: { perf: { status: 'pass', value: 'LCP 0.8s' } },
        },
      },
      { env, authHeader },
    );
    ctxB.waitUntil = vi.fn((p: Promise<unknown>) => {
      waitUntilPromises.push(p);
    });

    // Must return HTTP 200 BEFORE lock and duplicate close resolve
    const resB = await onRequestPost(ctxB);
    expect(resB.status).toBe(200);
    expect(lockStarted).toBe(true);
    expect(dupCloseStarted).toBe(true);
    expect(waitUntilPromises).toHaveLength(1);

    resolveLock();
    resolveDupClose();
    await expect(Promise.all(waitUntilPromises)).resolves.toBeDefined();
  });

  it('uses body-first parsing on stage: "idle" close (skipping comments when body has gateway, falling back to comments when absent, and skipping closed-gateway prefetch)', async () => {
    const nowIso = new Date().toISOString();
    vi.stubGlobal('caches', undefined);
    const env: WorkflowEnv = {
      WORKFLOW_SIGNAL_SECRET: 'secret-idle-opt',
      GITHUB_TOKEN: 'ghp_idle_opt',
    };
    const authHeader = 'Bearer secret-idle-opt';

    // 1. Issue body already has gateway + comments: 3 -> zero comment fetches & zero closed-gateway prefetch
    let commentFetchCount = 0;
    let closedPrefetchCount = 0;
    let patchedBody1 = '';

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 1501,
                title: '[workflow-signal] Body has gateway',
                state: 'open',
                comments: 3,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'dev_dispatch',
                  updatedAt: nowIso,
                  gateway: {
                    wcag: { status: 'pass', complianceRate: 99.7 },
                    security: { status: 'pass', blockingAlerts: 0 },
                  },
                }),
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
          closedPrefetchCount += 1;
          return Promise.resolve(jsonResponse([]));
        }
        if (url.includes('/issues/1501/comments')) {
          commentFetchCount += 1;
          return Promise.resolve(jsonResponse([]));
        }
        if (url.endsWith('/issues/1501') && method === 'PATCH') {
          patchedBody1 = String(init?.body ?? '');
          return Promise.resolve(jsonResponse({ number: 1501 }));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const idleRes1 = await onRequestPost(
      createPostContext({ stage: 'idle' }, { env, authHeader }).context,
    );
    expect(idleRes1.status).toBe(200);
    expect(commentFetchCount).toBe(0);
    expect(closedPrefetchCount).toBe(0);
    expect(patchedBody1).toContain('99.7');

    // 2. Issue body lacks gateway -> falls back to fetchTrustedSignalComments and preserves comment gateway
    let commentFetchCount2 = 0;
    let patchedBody2 = '';

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 1502,
                title: '[workflow-signal] Gateway in comments only',
                state: 'open',
                comments: 1,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'dev_dispatch',
                  updatedAt: nowIso,
                }),
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url.includes('/issues/1502/comments')) {
          commentFetchCount2 += 1;
          return Promise.resolve(
            jsonResponse([
              {
                id: 9001,
                created_at: nowIso,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                body: JSON.stringify({
                  stage: 'dev_dispatch',
                  updatedAt: nowIso,
                  gateway: {
                    wcag: { status: 'pass', complianceRate: 99.9 },
                    security: { status: 'pass', blockingAlerts: 0 },
                  },
                }),
              },
            ]),
          );
        }
        if (url.endsWith('/issues/1502') && method === 'PATCH') {
          patchedBody2 = String(init?.body ?? '');
          return Promise.resolve(jsonResponse({ number: 1502 }));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const idleRes2 = await onRequestPost(
      createPostContext({ stage: 'idle' }, { env, authHeader }).context,
    );
    expect(idleRes2.status).toBe(200);
    expect(commentFetchCount2).toBe(1);
    expect(patchedBody2).toContain('99.9');
  });
});

describe('Q-01 Edge Workflow, Cache Headers, Gateway Re-Synthesis & Queue Persistence', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    resetWorkflowEdgeCachesForTests();
  });

  it('returns PARTIAL_CACHE_CONTROL when snapshot has failedEndpoints and includes sort=updated&direction=desc on WORKFLOW_GITHUB_PULLS_URL', async () => {
    expect(WORKFLOW_GITHUB_PULLS_URL).toContain('sort=updated');
    expect(WORKFLOW_GITHUB_PULLS_URL).toContain('direction=desc');
    vi.stubGlobal('caches', undefined);

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return Promise.resolve(jsonResponse({ message: 'Upstream 502' }, 502));
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(
            jsonResponse({
              workflow_runs: [
                {
                  id: 9101,
                  name: 'CI',
                  status: 'completed',
                  conclusion: 'success',
                  head_branch: 'main',
                  head_repository: { full_name: 'Clara-rgb-bit/sloop' },
                  event: 'push',
                  actor: { login: 'Clara-rgb-bit' },
                  updated_at: new Date().toISOString(),
                },
              ],
            }),
          );
        }
        if (url === PROXY_GITHUB_API_BASE) {
          return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        return Promise.resolve(jsonResponse([]));
      }),
    );

    const res = await onRequestGet(createGetContext().context);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=15, s-maxage=30');
  });

  it('falls back to /workflow-state.json (edge_asset + FALLBACK_CACHE_CONTROL) when GitHub snapshot fails completely even if fallbackGateway is non-null', async () => {
    const nowIso = new Date().toISOString();
    vi.stubGlobal('caches', undefined);

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 1601,
                title: '[workflow-signal] Historical closed gateway',
                state: 'closed',
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'idle',
                  updatedAt: nowIso,
                  gateway: {
                    wcag: { status: 'pass', complianceRate: 99 },
                    security: { status: 'pass', blockingAlerts: 0 },
                  },
                }),
              },
            ]),
          );
        }
        if (
          url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL ||
          url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL
        ) {
          return Promise.resolve(jsonResponse([]));
        }
        // Complete failure for all snapshot endpoints
        return Promise.resolve(jsonResponse({ message: 'Service Unavailable' }, 503));
      }),
    );

    const assetsFetch = vi.fn(() =>
      Promise.resolve(
        jsonResponse({
          requirementId: 'SL-ASSET-1',
          requirementTitle: 'Edge Asset Fallback State',
          stage: 'pr_review',
          updatedAt: nowIso,
        }),
      ),
    );
    const { context } = createGetContext({
      ASSETS: { fetch: assetsFetch },
    });

    const res = await onRequestGet(context);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=15, s-maxage=30');
    expect(assetsFetch).toHaveBeenCalledTimes(1);
    const body = (await res.json()) as { source: string; requirementId: string };
    expect(body.source).toBe('edge_asset');
    expect(body.requirementId).toBe('SL-ASSET-1');
  });

  it('settles closedGatewayPrefetchPromise via context.waitUntil when findOpenSignalIssues fails and when hasFullGatewayMetrics is true', async () => {
    const nowIso = new Date().toISOString();
    vi.stubGlobal('caches', undefined);
    const env: WorkflowEnv = {
      WORKFLOW_SIGNAL_SECRET: 'secret-q01',
      GITHUB_TOKEN: 'ghp_q01',
    };
    const authHeader = 'Bearer secret-q01';

    // Case 1: findOpenSignalIssues fails
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        return Promise.resolve(jsonResponse({ message: 'Bad Gateway' }, 502));
      }),
    );

    const failCtx = createPostContext(
      { stage: 'dev_dispatch', task: 'Early error test' },
      { env, authHeader },
    );
    const failRes = await onRequestPost(failCtx.context);
    expect(failRes.status).toBe(502);
    expect(failCtx.waitUntilMock).toHaveBeenCalled();
    await Promise.all(
      failCtx.waitUntilMock.mock.calls.map((args) => args[0] as Promise<unknown>),
    );

    // Case 2: provisionalGateway already has full gateway metrics after merging existing open issue
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 1610,
                title: '[workflow-signal] Existing full metrics',
                state: 'open',
                locked: true,
                comments: 0,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'pm_analysis',
                  updatedAt: nowIso,
                  gateway: {
                    wcag: { status: 'pass', complianceRate: 100 },
                    security: { status: 'pass', blockingAlerts: 0 },
                    loops: { perf: { status: 'pass', value: 'LCP 0.8s' } },
                  },
                }),
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url.endsWith('/issues/1610') && method === 'PATCH') {
          return Promise.resolve(jsonResponse({ number: 1610 }));
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    const fullCtx = createPostContext(
      { stage: 'dev_dispatch', task: 'Full metrics existing' },
      { env, authHeader },
    );
    const fullRes = await onRequestPost(fullCtx.context);
    expect(fullRes.status).toBe(200);
    expect(fullCtx.waitUntilMock).toHaveBeenCalled();
    await Promise.all(
      fullCtx.waitUntilMock.mock.calls.map((args) => args[0] as Promise<unknown>),
    );
  });

  it('cancels the unread cached Response.body stream on caches.default hits when parsePayloadOnCacheHit is enabled', async () => {
    const nowIso = new Date().toISOString();
    const cancelSpy = vi.fn(() => Promise.resolve());
    const cachedSnapshotPayload = {
      repo: { full_name: 'Clara-rgb-bit/sloop' },
      pulls: [],
      actions: {
        workflow_runs: [
          {
            id: 9201,
            name: 'CI',
            status: 'completed',
            conclusion: 'success',
            head_branch: 'main',
            head_repository: { full_name: 'Clara-rgb-bit/sloop' },
            event: 'push',
            actor: { login: 'Clara-rgb-bit' },
            updated_at: nowIso,
          },
        ],
      },
      commits: [],
      fetchedAt: Date.now(),
      authenticated: true,
      partial: false,
    };

    const fakeCachedResponse = {
      ok: true,
      status: 200,
      bodyUsed: false,
      body: { cancel: cancelSpy },
      headers: new Headers({ 'Content-Type': 'application/json' }),
      clone: () =>
        new Response(JSON.stringify(cachedSnapshotPayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    } as unknown as Response;

    vi.stubGlobal('caches', {
      default: {
        match: vi.fn((req: Request) =>
          Promise.resolve(
            new URL(req.url).pathname === '/api/github'
              ? fakeCachedResponse
              : undefined,
          ),
        ),
        put: vi.fn(() => Promise.resolve()),
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(jsonResponse([]))),
    );

    const res = await onRequestGet(createGetContext().context);
    expect(res.status).toBe(200);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  it('re-synthesizes gateway.loops.a11y and gateway.loops.security on regression writes while preserving explicit loop overrides', async () => {
    const t1 = '2026-12-28T10:00:00.000Z';
    const t2 = '2026-12-28T10:05:00.000Z';

    const write1 = normalizeAndSynthesizeGatewayTelemetry(
      mergeGatewayTelemetry(
        null,
        {
          wcag: { status: 'pass', complianceRate: 100 },
          security: { status: 'pass', blockingAlerts: 0 },
          loops: { perf: { status: 'pass', value: 'LCP 0.8s' } },
          updatedAt: t1,
        },
        t1,
      ),
      t1,
    );
    expect(write1.loops?.a11y?.status).toBe('pass');
    expect(write1.loops?.security?.status).toBe('pass');

    // Write 2 flips both wcag and security to fail without explicit loops
    const write2 = normalizeAndSynthesizeGatewayTelemetry(
      mergeGatewayTelemetry(
        write1,
        {
          wcag: { status: 'fail', complianceRate: 82 },
          security: { status: 'fail', blockingAlerts: 2 },
          updatedAt: t2,
        },
        t2,
      ),
      t2,
    );
    expect(write2.loops?.a11y?.status).toBe('fail');
    expect(write2.loops?.a11y?.value).toBe('82%');
    expect(write2.loops?.security?.status).toBe('fail');
    expect(write2.loops?.security?.value).toBe('2 告警');
    expect(write2.loops?.perf?.value).toBe('LCP 0.8s');

    // Write 2 with explicit security loop override preserves the caller override
    const write2Override = normalizeAndSynthesizeGatewayTelemetry(
      mergeGatewayTelemetry(
        write1,
        {
          security: { status: 'fail', blockingAlerts: 2 },
          loops: { security: { status: 'warn', value: 'manual-override' } },
          updatedAt: t2,
        },
        t2,
      ),
      t2,
    );
    expect(write2Override.loops?.security).toEqual({
      status: 'warn',
      value: 'manual-override',
    });
  });

  it('writes queuedTasks: [] tombstone on queue-only clear so older comments cannot resurrect stale tasks', async () => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const tenMinAgoIso = new Date(nowMs - 10 * 60_000).toISOString();
    vi.stubGlobal('caches', undefined);
    const env: WorkflowEnv = {
      WORKFLOW_SIGNAL_SECRET: 'secret-tombstone',
      GITHUB_TOKEN: 'ghp_tombstone',
    };
    const authHeader = 'Bearer secret-tombstone';

    let patchedIssueBody = '';
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 1620,
                title: '[workflow-signal] Queue only',
                state: 'open',
                locked: true,
                comments: 1,
                updated_at: patchedIssueBody ? nowIso : tenMinAgoIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body:
                  patchedIssueBody ||
                  JSON.stringify({
                    updatedAt: tenMinAgoIso,
                    ttlMinutes: 60,
                    queuedTasks: [
                      { title: 'Stale Task', priority: 'P1', status: 'queued' },
                    ],
                  }),
              },
            ]),
          );
        }
        if (url.includes('/issues/1620/comments')) {
          return Promise.resolve(
            jsonResponse([
              {
                id: 1,
                created_at: tenMinAgoIso,
                updated_at: tenMinAgoIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                body: JSON.stringify({
                  updatedAt: tenMinAgoIso,
                  ttlMinutes: 60,
                  queuedTasks: [
                    { title: 'Old Comment Task', priority: 'P0', status: 'queued' },
                  ],
                }),
              },
            ]),
          );
        }
        if (url.endsWith('/issues/1620') && method === 'PATCH') {
          const bodyObj = JSON.parse(String(init?.body ?? '{}')) as { body?: string };
          patchedIssueBody = bodyObj.body ?? '';
          return Promise.resolve(jsonResponse({ number: 1620 }));
        }
        if (url === WORKFLOW_GITHUB_PULLS_URL) return Promise.resolve(jsonResponse([]));
        if (url === WORKFLOW_GITHUB_RUNS_URL) return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        if (url === WORKFLOW_GITHUB_COMMITS_URL) return Promise.resolve(jsonResponse([]));
        if (url === PROXY_GITHUB_API_BASE) {
          return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
        }
        return Promise.resolve(jsonResponse([]));
      }),
    );

    const postRes = await onRequestPost(
      createPostContext({ queuedTasks: [] }, { env, authHeader }).context,
    );
    expect(postRes.status).toBe(200);
    expect(patchedIssueBody).toContain('"queuedTasks": []');

    // Verify GET does not resurrect Old Comment Task from the 10-minute-older comment
    const getRes = await onRequestGet(createGetContext(env).context);
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as { queuedTasks?: unknown[] };
    expect(getBody.queuedTasks).toEqual([]);
  });

  it('recovers non-expired queuedTasks from recently closed signal issues, keeps queue alive past 30m during open PR, and does not inject dev-lead done on fresh dev_dispatch after merge', async () => {
    const nowMs = Date.now();
    const mergedAtIso = new Date(nowMs - 5 * 60_000).toISOString();
    const freshDispatchIso = new Date(nowMs - 1 * 60_000).toISOString();
    const closedQueueIso = new Date(nowMs - 4 * 60_000).toISOString();
    vi.stubGlobal('caches', undefined);

    // 1. Fresh dev_dispatch within 15m of merge must NOT inject dev-lead done (100%)
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 212,
                title: 'Recently merged PR',
                state: 'closed',
                merged_at: mergedAtIso,
                draft: false,
                updated_at: mergedAtIso,
                head: {
                  ref: 'stitch/pr-212',
                  sha: 'sha212',
                  repo: { full_name: 'Clara-rgb-bit/sloop' },
                },
                user: { login: 'Clara-rgb-bit' },
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === PROXY_GITHUB_API_BASE) {
          return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 213,
                title: '[workflow-signal] New dispatch after merge',
                state: 'open',
                comments: 0,
                updated_at: freshDispatchIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  stage: 'dev_dispatch',
                  task: 'Q-01 Follow-up',
                  updatedAt: freshDispatchIso,
                  ttlMinutes: 60,
                }),
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 211,
                title: '[workflow-signal] Closed with active queue',
                state: 'closed',
                comments: 0,
                updated_at: closedQueueIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  updatedAt: closedQueueIso,
                  ttlMinutes: 60,
                  queuedTasks: [
                    { id: 'Q-01', title: 'Recoverable Task', priority: 'P0', status: 'queued' },
                  ],
                }),
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse([]));
      }),
    );

    const dispatchRes = await onRequestGet(createGetContext().context);
    expect(dispatchRes.status).toBe(200);
    const dispatchBody = (await dispatchRes.json()) as {
      stage: string;
      roles?: Record<string, { stage: string; progress: number }>;
      queuedTasks?: Array<{ id?: string; title: string }>;
    };
    expect(dispatchBody.stage).toBe('dev_dispatch');
    expect(dispatchBody.roles?.['dev-lead']).toBeUndefined();
    expect(dispatchBody.queuedTasks?.[0]?.id).toBe('Q-01');

    // 2. Open PR lasting > 30m keeps queuedTasks visible past default 30m TTL
    const fortyFiveMinAgoIso = new Date(nowMs - 45 * 60_000).toISOString();
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 220,
                title: 'Long-running open PR',
                state: 'open',
                merged_at: null,
                draft: false,
                updated_at: fortyFiveMinAgoIso,
                head: {
                  ref: 'stitch/long-pr',
                  sha: 'sha220',
                  repo: { full_name: 'Clara-rgb-bit/sloop' },
                },
                user: { login: 'Clara-rgb-bit' },
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === PROXY_GITHUB_API_BASE) {
          return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(
            jsonResponse([
              {
                number: 221,
                title: '[workflow-signal] Long PR queue',
                state: 'open',
                comments: 0,
                updated_at: fortyFiveMinAgoIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: JSON.stringify({
                  updatedAt: fortyFiveMinAgoIso,
                  ttlMinutes: 30,
                  queuedTasks: [
                    { id: 'Q-LONG', title: 'Survives 45m Open PR', priority: 'P1', status: 'queued' },
                  ],
                }),
              },
            ]),
          );
        }
        return Promise.resolve(jsonResponse([]));
      }),
    );

    const openPrRes = await onRequestGet(createGetContext().context);
    expect(openPrRes.status).toBe(200);
    const openPrBody = (await openPrRes.json()) as {
      prNumber: number | null;
      queuedTasks?: Array<{ id?: string; title: string }>;
    };
    expect(openPrBody.prNumber).toBe(220);
    expect(openPrBody.queuedTasks?.[0]?.id).toBe('Q-LONG');
  });

  it('retains source updatedAt on merged closed-issue gateway metrics and drops stale entries past freshness threshold', () => {
    const nowMs = Date.parse('2026-12-28T12:00:00.000Z');
    const freshFallbackIso = '2026-12-27T10:00:00.000Z';
    const staleFallbackIso = '2026-12-10T10:00:00.000Z';
    const liveIso = '2026-12-28T11:55:00.000Z';

    const merged = mergeGatewayTelemetry(
      {
        wcag: { status: 'pass', complianceRate: 99, updatedAt: freshFallbackIso },
        security: { status: 'pass', blockingAlerts: 0, updatedAt: staleFallbackIso },
        updatedAt: freshFallbackIso,
      },
      {
        loops: { perf: { status: 'pass', value: 'LCP 0.8s', updatedAt: liveIso } },
        updatedAt: liveIso,
      },
      liveIso,
      { maxAgeMs: 7 * 24 * 60 * 60_000, nowMs },
    );

    expect(merged.wcag?.updatedAt).toBe(freshFallbackIso);
    expect(merged.security).toBeUndefined();
    expect(merged.loops?.perf?.updatedAt).toBe(liveIso);
  });

  it('starts closed-signal comment fallback before slow GitHub snapshot resolves and preserves hasActiveOpenPull queue TTL', async () => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    // 2 hours old: expired under default 30m signal TTL, but fresh under MAX_OPEN_PR_QUEUE_TTL_MS (24h)
    const agedQueueIso = new Date(nowMs - 2 * 60 * 60_000).toISOString();
    vi.stubGlobal('caches', undefined);

    let resolveSlowPulls!: () => void;
    let closedIssuesFetched = false;
    let closedCommentsStartedBeforePullsSettled = false;
    let pullsSettled = false;
    let closedCommentsFetchCount = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === WORKFLOW_GITHUB_SIGNAL_ISSUES_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_OPEN_ISSUES_FALLBACK_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        if (url === WORKFLOW_GITHUB_CLOSED_SIGNAL_ISSUES_URL) {
          closedIssuesFetched = true;
          return Promise.resolve(
            jsonResponse([
              {
                number: 1301,
                title: '[workflow-signal] Closed with comment gateway & aged queue',
                state: 'closed',
                comments: 1,
                updated_at: nowIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                labels: [{ name: 'workflow-signal' }],
                body: 'Closed issue body without inline JSON',
              },
            ]),
          );
        }
        if (url.includes('/issues/1301/comments')) {
          closedCommentsFetchCount += 1;
          if (!pullsSettled) {
            closedCommentsStartedBeforePullsSettled = true;
          }
          return Promise.resolve(
            jsonResponse([
              {
                id: 8801,
                created_at: agedQueueIso,
                updated_at: agedQueueIso,
                author_association: 'OWNER',
                user: { login: 'Clara-rgb-bit' },
                body: JSON.stringify({
                  stage: 'idle',
                  updatedAt: agedQueueIso,
                  gateway: {
                    wcag: { status: 'pass', complianceRate: 99.7, updatedAt: nowIso },
                    security: { status: 'pass', blockingAlerts: 0, updatedAt: nowIso },
                  },
                  queuedTasks: [
                    {
                      id: 'Q-DECOUPLED',
                      title: 'Preserved under open PR TTL',
                      priority: 'P1',
                    },
                  ],
                }),
              },
            ]),
          );
        }
        if (url === WORKFLOW_GITHUB_PULLS_URL) {
          return new Promise<Response>((resolve) => {
            resolveSlowPulls = () => {
              pullsSettled = true;
              resolve(
                jsonResponse([
                  {
                    number: 225,
                    title: 'feat: slow snapshot open PR',
                    state: 'open',
                    draft: false,
                    merged_at: null,
                    updated_at: nowIso,
                    html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/225',
                    user: { login: 'Clara-rgb-bit' },
                    author_association: 'OWNER',
                    head: {
                      ref: 'feat/slow-snapshot',
                      sha: 'sha_slow_225',
                      repo: { full_name: 'Clara-rgb-bit/sloop' },
                    },
                    base: {
                      ref: 'main',
                      repo: { full_name: 'Clara-rgb-bit/sloop' },
                    },
                  },
                ]),
              );
            };
          });
        }
        if (url === WORKFLOW_GITHUB_RUNS_URL) {
          return Promise.resolve(jsonResponse({ workflow_runs: [] }));
        }
        if (url === WORKFLOW_GITHUB_COMMITS_URL) {
          return Promise.resolve(jsonResponse([]));
        }
        return Promise.resolve(jsonResponse({ full_name: 'Clara-rgb-bit/sloop' }));
      }),
    );

    const pendingRes = onRequestGet(
      createGetContext({ GITHUB_TOKEN: 'ghp_decoupled_wave1' }).context,
    );

    // Closed-issues list and closed-issue comment fetch both execute while snapshot pulls are still pending
    await vi.waitFor(() => {
      expect(closedIssuesFetched).toBe(true);
      expect(closedCommentsFetchCount).toBe(1);
    });
    expect(closedCommentsStartedBeforePullsSettled).toBe(true);

    resolveSlowPulls();

    const res = await pendingRes;
    expect(res.status).toBe(200);
    // Re-evaluation for hasActiveOpenPull must reuse cached comments with 0 extra comment fetches
    expect(closedCommentsFetchCount).toBe(1);
    const body = (await res.json()) as {
      prNumber: number | null;
      gateway?: { wcag?: { complianceRate?: number } };
      queuedTasks?: Array<{ id?: string; title: string }>;
    };
    expect(body.prNumber).toBe(225);
    expect(body.gateway?.wcag?.complianceRate).toBe(99.7);
    expect(body.queuedTasks?.[0]?.id).toBe('Q-DECOUPLED');
  });
});


