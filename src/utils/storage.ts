import { isValidCiFailureSummary } from '../../shared/ciFailureSummary';
import { SHOW_GITHUB_UI } from '../config/features';
import type { KanbanTask, LoopAgent } from '../types/stitch';
import { KANBAN_STAGES, SEED_TASKS, VALID_LOOP_IDS } from '../data/seedData';

export const STORAGE_KEY = 'sloop_dashboard_tasks_v3';
export const USER_TASKS_STORAGE_KEY = 'sloop_user_tasks_v1';

const VALID_STAGES = new Set([
  'discovery',
  'solutions',
  'coding',
  'review_qa',
  'done',
]);

const VALID_PRIORITIES = new Set(['P0', 'P1', 'P2', 'P3']);
const VALID_ALTITUDES = new Set(['HIGH', 'MEDIUM', 'LOW']);
const VALID_CODING_STATUSES = new Set([
  'queued',
  'running',
  'completed',
  'failed',
]);
const VALID_PR_STATUSES = new Set([
  'draft',
  'open',
  'changes_requested',
  'merged',
  'closed',
]);
const VALID_CI_CHECK_STATUSES = new Set([
  'passed',
  'running',
  'failed',
  'pending',
]);
const VALID_DIFF_LINE_TYPES = new Set(['context', 'add', 'remove']);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isValidDiffLine(item: unknown): boolean {
  if (!isPlainRecord(item)) return false;
  return (
    typeof item.type === 'string' &&
    VALID_DIFF_LINE_TYPES.has(item.type) &&
    typeof item.lineNumber === 'number' &&
    Number.isFinite(item.lineNumber) &&
    typeof item.content === 'string'
  );
}

function isValidDiffPreview(value: unknown): boolean {
  if (!isPlainRecord(value)) return false;
  return (
    typeof value.filePath === 'string' &&
    typeof value.additions === 'number' &&
    Number.isFinite(value.additions) &&
    typeof value.deletions === 'number' &&
    Number.isFinite(value.deletions) &&
    Array.isArray(value.lines) &&
    value.lines.every(isValidDiffLine)
  );
}

function isValidCICheckItem(item: unknown): boolean {
  if (!isPlainRecord(item)) return false;
  return (
    typeof item.name === 'string' &&
    typeof item.status === 'string' &&
    VALID_CI_CHECK_STATUSES.has(item.status) &&
    typeof item.duration === 'string' &&
    (item.failureSummary === undefined ||
      item.failureSummary === null ||
      isValidCiFailureSummary(item.failureSummary))
  );
}

function isValidPipeline(value: unknown): boolean {
  if (!isPlainRecord(value)) return false;
  if (
    typeof value.codingTaskId !== 'string' ||
    value.codingTaskId.trim().length === 0
  ) {
    return false;
  }
  if (
    typeof value.codingStatus !== 'string' ||
    !VALID_CODING_STATUSES.has(value.codingStatus)
  ) {
    return false;
  }
  if (typeof value.branch !== 'string' || value.branch.trim().length === 0) {
    return false;
  }
  if (
    value.prNumber !== undefined &&
    (typeof value.prNumber !== 'number' || !Number.isFinite(value.prNumber))
  ) {
    return false;
  }
  if (value.prTitle !== undefined && typeof value.prTitle !== 'string') {
    return false;
  }
  if (value.prUrl !== undefined && typeof value.prUrl !== 'string') {
    return false;
  }
  if (
    value.prStatus !== undefined &&
    (typeof value.prStatus !== 'string' || !VALID_PR_STATUSES.has(value.prStatus))
  ) {
    return false;
  }
  if (!Array.isArray(value.checks) || !value.checks.every(isValidCICheckItem)) {
    return false;
  }
  if (value.diffPreview !== undefined && !isValidDiffPreview(value.diffPreview)) {
    return false;
  }
  return true;
}

export function isValidTask(item: unknown): item is KanbanTask {
  if (!isPlainRecord(item)) return false;
  const candidate = item;
  if (
    typeof candidate.id !== 'string' ||
    typeof candidate.title !== 'string' ||
    typeof candidate.description !== 'string' ||
    typeof candidate.loopId !== 'string' ||
    !VALID_LOOP_IDS.has(candidate.loopId) ||
    typeof candidate.insightSummary !== 'string' ||
    typeof candidate.updatedAt !== 'string' ||
    typeof candidate.stage !== 'string' ||
    !VALID_STAGES.has(candidate.stage) ||
    typeof candidate.priority !== 'string' ||
    !VALID_PRIORITIES.has(candidate.priority) ||
    typeof candidate.altitude !== 'string' ||
    !VALID_ALTITUDES.has(candidate.altitude)
  ) {
    return false;
  }
  if (
    candidate.solutionProposal !== undefined &&
    typeof candidate.solutionProposal !== 'string'
  ) {
    return false;
  }
  if (
    candidate.progress !== undefined &&
    (typeof candidate.progress !== 'number' || !Number.isFinite(candidate.progress))
  ) {
    return false;
  }
  if (
    candidate.isLocalDraft !== undefined &&
    typeof candidate.isLocalDraft !== 'boolean'
  ) {
    return false;
  }
  if (candidate.pipeline !== undefined && !isValidPipeline(candidate.pipeline)) {
    return false;
  }
  return true;
}

export function loadTasksFromStorage(): KanbanTask[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return SEED_TASKS;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      console.warn(
        `[storage] Dropped malformed ${STORAGE_KEY} payload; falling back to seed tasks.`,
      );
      return SEED_TASKS;
    }
    const valid = parsed.filter(isValidTask);
    if (valid.length < parsed.length) {
      console.warn(
        `[storage] Dropped ${parsed.length - valid.length} malformed task record(s) from ${STORAGE_KEY}.`,
      );
    }
    return valid.length > 0 ? valid : SEED_TASKS;
  } catch {
    console.warn(
      `[storage] Failed to parse ${STORAGE_KEY}; falling back to seed tasks.`,
    );
    return SEED_TASKS;
  }
}

export function saveTasksToStorage(tasks: KanbanTask[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  } catch {
    // Ignore storage quota or private browsing errors gracefully
  }
}

export function clearTasksStorage(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors gracefully
  }
}

export function loadUserTasksFromStorage(): KanbanTask[] {
  try {
    const raw = window.localStorage.getItem(USER_TASKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      console.warn(
        `[storage] Dropped malformed ${USER_TASKS_STORAGE_KEY} payload.`,
      );
      return [];
    }
    const valid = parsed.filter(isValidTask);
    if (valid.length < parsed.length) {
      console.warn(
        `[storage] Dropped ${parsed.length - valid.length} malformed user draft record(s) from ${USER_TASKS_STORAGE_KEY}.`,
      );
    }
    return valid.map((task) => ({
      ...task,
      isLocalDraft: true,
      // Never retain fabricated pull/1290..1379 synthetic pipelines on local drafts
      pipeline: undefined,
    }));
  } catch {
    console.warn(
      `[storage] Failed to parse ${USER_TASKS_STORAGE_KEY}; returning empty user drafts.`,
    );
    return [];
  }
}

export function saveUserTasksToStorage(tasks: KanbanTask[]): void {
  try {
    window.localStorage.setItem(USER_TASKS_STORAGE_KEY, JSON.stringify(tasks));
  } catch {
    // Ignore storage quota or private browsing errors gracefully
  }
}

export function clearUserTasksStorage(): void {
  try {
    window.localStorage.removeItem(USER_TASKS_STORAGE_KEY);
  } catch {
    // Ignore storage errors gracefully
  }
}

export interface UnifiedInitialTasks {
  offlineTasks: KanbanTask[];
  userTasks: KanbanTask[];
}

/**
 * Loads offline demo tasks and unified local drafts on startup, migrating any legacy
 * `isLocalDraft` entries stored in `sloop_dashboard_tasks_v3` into `sloop_user_tasks_v1`
 * without duplicate IDs and stripping any synthetic pipelines from migrated drafts.
 */
export function loadInitialTasksAndDrafts(): UnifiedInitialTasks {
  const loadedOffline = loadTasksFromStorage();
  const loadedUserTasks = loadUserTasksFromStorage();

  const legacyDrafts = loadedOffline.filter((task) => Boolean(task.isLocalDraft));
  if (legacyDrafts.length === 0) {
    return {
      offlineTasks: loadedOffline,
      userTasks: loadedUserTasks,
    };
  }

  const remainingOffline = loadedOffline.filter((task) => !task.isLocalDraft);
  const nextOffline = remainingOffline.length > 0 ? remainingOffline : SEED_TASKS;

  const existingIds = new Set(loadedUserTasks.map((task) => task.id));
  const migratedDrafts: KanbanTask[] = [];
  for (const draft of legacyDrafts) {
    if (existingIds.has(draft.id)) continue;
    existingIds.add(draft.id);
    migratedDrafts.push({
      ...draft,
      isLocalDraft: true,
      pipeline: undefined,
    });
  }

  const nextUserTasks = [...loadedUserTasks, ...migratedDrafts];
  saveTasksToStorage(nextOffline);
  saveUserTasksToStorage(nextUserTasks);

  return {
    offlineTasks: nextOffline,
    userTasks: nextUserTasks,
  };
}

export function buildTaskDispatchTemplate(
  task: Pick<
    KanbanTask,
    'id' | 'title' | 'description' | 'priority' | 'altitude' | 'stage' | 'loopId'
  >,
  loop?: LoopAgent,
  showGitHubUi: boolean = SHOW_GITHUB_UI,
): string {
  const stageLabel =
    KANBAN_STAGES.find((s) => s.id === task.stage)?.label ?? task.stage;
  const loopLabel = loop
    ? showGitHubUi
      ? `${loop.name} (${loop.id})`
      : loop.name
    : task.loopId;
  return [
    `## [Feature Spec] ${task.title}`,
    '',
    `- **草稿编号**: ${task.id}`,
    `- **归属角色**: ${loopLabel}`,
    `- **优先级 / 层级**: ${task.priority} · ${task.altitude}`,
    `- **期望初始阶段**: ${stageLabel}`,
    '',
    '### 需求说明与验收目标',
    task.description || '待补充具体业务背景与验收标准。',
    '',
    showGitHubUi
      ? '### 5 阶段验收检查（提交至 GitHub Issue / Clara 派发）'
      : '### 5 阶段验收检查（提交至 Clara 派发）',
    '- [ ] 5 阶段流转（派活 → 分发 → 工作 → 上线 → 待机）状态一致',
    '- [ ] 3D 轨道拖拽与缩放无黑屏闪烁',
    '- [ ] 角色走廊寻路与导航无死锁',
    '- [ ] 浏览器控制台 0 console.error / 0 pageerror',
  ].join('\n');
}

export function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
