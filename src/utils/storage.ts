import type { KanbanTask } from '../types/stitch';
import { SEED_LOOPS, SEED_TASKS } from '../data/seedData';

export const LEGACY_STORAGE_KEY_V1 = 'sloop_dashboard_tasks_v1';
export const STORAGE_KEY = 'sloop_dashboard_tasks_v2';

const VALID_STAGES = new Set([
  'discovery',
  'solutions',
  'coding',
  'review_qa',
  'done',
]);

const VALID_PRIORITIES = new Set(['P0', 'P1', 'P2', 'P3']);
const VALID_ALTITUDES = new Set(['HIGH', 'MEDIUM', 'LOW']);
const VALID_LOOP_IDS = new Set(SEED_LOOPS.map((loop) => loop.id));

const LEGACY_LOOP_MIGRATION_MAP: Record<string, string> = {
  t5srfNtaqY8: 'bJ12_be9kYk', // 原研发工程师 -> 研发主管
  vsSHTRnZ9p8: 'KLtMgzvhtP8', // 原测试工程师 -> 测试主管
  SwgMsOzqiuw: 'bJ12_be9kYk', // 原运维工程师 -> 研发主管
};

function isValidTask(item: unknown): item is KanbanTask {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.title === 'string' &&
    typeof candidate.description === 'string' &&
    typeof candidate.loopId === 'string' &&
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

function normalizeTaskLoopId(task: KanbanTask): KanbanTask {
  if (VALID_LOOP_IDS.has(task.loopId)) {
    return task;
  }
  const migratedLoopId =
    LEGACY_LOOP_MIGRATION_MAP[task.loopId] ?? SEED_LOOPS[0].id;
  return {
    ...task,
    loopId: migratedLoopId,
  };
}

export function loadTasksFromStorage(): KanbanTask[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      // Clean up legacy 10-Loop v1 key so stale caches never linger
      window.localStorage.removeItem(LEGACY_STORAGE_KEY_V1);
      return SEED_TASKS;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return SEED_TASKS;
    const valid = parsed.filter(isValidTask).map(normalizeTaskLoopId);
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
    window.localStorage.removeItem(LEGACY_STORAGE_KEY_V1);
  } catch {
    // Ignore storage errors gracefully
  }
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
