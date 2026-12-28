import { sanitizeDemoIdentity } from '../config/features';
import { formatRelativeTime } from '../services/github';
import type { GitHubCommitSummary, GitHubPullRequest } from '../types/github';
import type { ResolvedWorkflowState } from '../types/workflow';

export interface LiveDeploymentReceipt {
  label: string;
  versionTag: string;
  timeLabel?: string;
  tooltip: string;
}

export interface ResolveLiveDeploymentReceiptInput {
  workflow?: ResolvedWorkflowState | null;
  latestCommit?: GitHubCommitSummary | null;
  githubPulls?: GitHubPullRequest[];
  now?: number;
}

function formatValidRelativeTime(
  iso: string | null | undefined,
  now?: number,
): string | undefined {
  if (!iso || typeof iso !== 'string') return undefined;
  const trimmed = iso.trim();
  if (!trimmed || Number.isNaN(Date.parse(trimmed))) return undefined;
  const formatted = formatRelativeTime(trimmed, now);
  return formatted === '未知时间' ? undefined : formatted;
}

/**
 * Resolves a compact, privacy-safe "最新改动已上线生效" deployment receipt
 * when the latest merged change is deployed/live (via `workflow.recentCommit`,
 * `deploy_release`, or merged PR + latest commit on main).
 */
export function resolveLiveDeploymentReceipt(
  input: ResolveLiveDeploymentReceiptInput,
): LiveDeploymentReceipt | null {
  const { workflow, latestCommit, githubPulls = [], now } = input;
  const recentCommit = workflow?.recentCommit ?? null;
  const commit = recentCommit ?? latestCommit ?? null;
  const latestMergedPr =
    githubPulls.find((pr) => pr.state === 'MERGED') ?? null;

  const isDeployStage =
    workflow?.stage === 'deploy_release' ||
    workflow?.lifecyclePhase === 'release';
  const hasRecentCommit = Boolean(recentCommit?.shortSha?.trim());
  const hasMergedLiveCommit = Boolean(
    latestCommit?.shortSha?.trim() && latestMergedPr,
  );

  if (!isDeployStage && !hasRecentCommit && !hasMergedLiveCommit) {
    return null;
  }

  const rawShortSha = commit?.shortSha?.trim();
  const versionTag = rawShortSha
    ? rawShortSha.slice(0, 7)
    : latestMergedPr
      ? `PR #${latestMergedPr.number}`
      : '已发布';

  const deployIso =
    commit?.date ??
    latestMergedPr?.mergedAt ??
    latestMergedPr?.updatedAt ??
    (isDeployStage ? workflow?.updatedAt : null);
  const timeLabel = formatValidRelativeTime(deployIso, now);

  const sanitizedMessage = commit?.message
    ? sanitizeDemoIdentity(commit.message)
    : latestMergedPr?.title
      ? sanitizeDemoIdentity(latestMergedPr.title)
      : '';

  const tooltipParts = ['最新改动已上线生效', `版本 ${versionTag}`];
  if (timeLabel) {
    tooltipParts.push(timeLabel);
  }
  if (sanitizedMessage) {
    tooltipParts.push(sanitizedMessage);
  }

  return {
    label: '最新改动已上线生效',
    versionTag,
    ...(timeLabel ? { timeLabel } : {}),
    tooltip: tooltipParts.join(' · '),
  };
}
