export interface WorkflowEnv {
  ASSETS?: {
    fetch(request: Request | string): Promise<Response>;
  };
}

export interface WorkflowPagesContext<TEnv = WorkflowEnv> {
  request: Request;
  env: TEnv;
  waitUntil(promise: Promise<unknown>): void;
}

export const DEFAULT_EDGE_WORKFLOW_STATE = {
  requirementId: 'SL-408',
  requirementTitle: '异步调度引擎重构与优先级队列背压控制',
  stage: 'pr_review',
  activeRoles: ['bJ12_be9kYk', 'KLtMgzvhtP8'],
  broadcast: '研发主管已提交 PR #1284，全息 PR 立方体正沿能量弧移交测试主管审查',
  updatedAt: '2026-12-21T22:50:00Z',
  prNumber: 1284,
  runId: null,
} as const;

const CACHE_CONTROL = 'public, max-age=15, s-maxage=30';

export async function onRequestGet(
  context: WorkflowPagesContext<WorkflowEnv>,
): Promise<Response> {
  if (context.env?.ASSETS) {
    try {
      const assetUrl = new URL('/workflow-state.json', context.request.url);
      const assetResponse = await context.env.ASSETS.fetch(assetUrl.toString());
      if (assetResponse.ok) {
        const body = await assetResponse.text();
        return new Response(body, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': CACHE_CONTROL,
          },
        });
      }
    } catch {
      // Fall through to default edge workflow state
    }
  }

  return new Response(JSON.stringify(DEFAULT_EDGE_WORKFLOW_STATE), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': CACHE_CONTROL,
    },
  });
}
