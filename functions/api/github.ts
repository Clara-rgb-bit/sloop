import {
  GITHUB_ACTIONS_RUNS_URL,
  GITHUB_API_BASE,
  GITHUB_COMMITS_URL,
  GITHUB_PULLS_URL,
  GITHUB_REPO,
  getSharedGitHubSnapshot,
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
};

export async function onRequestGet(
  context: PagesFunctionContext<Env>,
): Promise<Response> {
  const result = await getSharedGitHubSnapshot(context);
  return result.response;
}
