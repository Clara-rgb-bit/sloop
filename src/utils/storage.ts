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

function isValidTask(item: unknown): item is KanbanTask {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.title === 'string' &&
    typeof candidate.description === 'string' &&
    typeof candidate.loopId === 'string' &&
    VALID_LOOP_IDS.has(candidate.loopId) &&
    typeof candidate.insightSummary === 'string' &&
    typeof candidate.updatedAt === 'string' &&
    typeof candidate.stage === 'string' &&
    VALID_STAGES.has(candidate.stage) &&
    typeof candidate.priority === 'string' &&
    VALID_PRIORITIES.has(candidate.priority) &&
    typeof candidate.altitude === 'string' &&
    VALID_ALTITUDES.has(candidate.altitude)
  );
}

export function loadTasksFromStorage(): KanbanTask[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return SEED_TASKS;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return SEED_TASKS;
    const valid = parsed.filter(isValidTask);
    return valid.length > 0 ? valid : SEED_TASKS;
  } catch {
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
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidTask).map((task) => ({
      ...task,
      isLocalDraft: true,
      // Never retain fabricated pull/1290..1379 synthetic pipelines on local drafts
      pipeline: undefined,
    }));
  } catch {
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

export function buildTaskDispatchTemplate(
  task: Pick<
    KanbanTask,
    'id' | 'title' | 'description' | 'priority' | 'altitude' | 'stage' | 'loopId'
  >,
  loop?: LoopAgent,
): string {
  const stageLabel =
    KANBAN_STAGES.find((s) => s.id === task.stage)?.label ?? task.stage;
  const loopLabel = loop ? `${loop.name} (${loop.id})` : task.loopId;
  return [
    `## [Feature Spec] ${task.title}`,
    '',
    `- **草稿编号**: ${task.id}`,
    `- **归属 Loop**: ${loopLabel}`,
    `- **优先级 / 层级**: ${task.priority} · ${task.altitude}`,
    `- **期望初始阶段**: ${stageLabel}`,
    '',
    '### 需求说明与验收目标',
    task.description || '待补充具体业务背景与验收标准。',
    '',
    '### 5 阶段验收检查（提交至 GitHub Issue / Clara 派发）',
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
