import {
  buildSnapshotNotModifiedResponse,
  FULL_CACHE_CONTROL,
  GITHUB_ACTIONS_RUNS_URL,
  GITHUB_API_BASE,
  GITHUB_COMMITS_URL,
  GITHUB_PULLS_URL,
  GITHUB_REPO,
  getSharedGitHubSnapshot,
  matchesSnapshotIfNoneMatch,
  MAX_FAILED_RUNS_TO_ENRICH,
  MAX_FAILURE_ENRICHMENT_REQUESTS,
  MAX_SNAPSHOT_PULLS,
  resetGitHubSnapshotCachesForTests,
  type SnapshotEnv,
  type SnapshotPagesContext,
} from './_githubSnapshot';

export type Env = SnapshotEnv;
export type PagesFunctionContext<TEnv = Env> = SnapshotPagesContext<TEnv>;

export {
  GITHUB_ACTIONS_RUNS_URL,
  GITHUB_API_BASE,
  GITHUB_COMMITS_URL,
  GITHUB_PULLS_URL,
  GITHUB_REPO,
  MAX_FAILED_RUNS_TO_ENRICH,
  MAX_FAILURE_ENRICHMENT_REQUESTS,
  MAX_SNAPSHOT_PULLS,
  resetGitHubSnapshotCachesForTests,
};

export async function onRequestGet(
  context: PagesFunctionContext<Env>,
): Promise<Response> {
  const result = await getSharedGitHubSnapshot(context);
  if (result.ok) {
    const etag = result.response.headers.get('ETag');
    const ifNoneMatch = context.request.headers.get('If-None-Match');
    if (etag && matchesSnapshotIfNoneMatch(ifNoneMatch, etag)) {
      return buildSnapshotNotModifiedResponse(
        etag,
        result.response.headers.get('Cache-Control') ?? FULL_CACHE_CONTROL,
      );
    }
  }
  return result.response;
}
