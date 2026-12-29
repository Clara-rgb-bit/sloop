/**
 * Centralized frontend feature flags for the AI Office web dashboard.
 *
 * Toggle `SHOW_GITHUB_UI` back to `true` (1-line change) to immediately restore
 * all user-facing GitHub links, repository slugs (`Clara-rgb-bit/sloop`),
 * GitHub Actions links, and authenticated GitHub Issue dispatch controls.
 *
 * Important:
 * - Internal background live data sync (`/api/workflow`, `/api/github`) stays
 *   active regardless of this flag so the 3D virtual office and dashboard cards
 *   continue animating with live telemetry.
 * - All underlying UI components, helper logic, and Cloudflare Pages Functions
 *   (`/api/workflow`, `/api/github`, `/api/workflow/dispatch`, `/api/mcp`) are
 *   preserved intact behind this flag.
 */
export const SHOW_GITHUB_UI = false;

/**
 * Masks implementation repo slugs, owner handles, and GitHub bot logins in
 * user-facing UI when `SHOW_GITHUB_UI` is disabled. Returns input unchanged
 * when `SHOW_GITHUB_UI` is `true`.
 */
export function sanitizeDemoIdentity(value: string): string {
  if (SHOW_GITHUB_UI) return value;
  return value
    .replace(/https?:\/\/github\.com\/\S+/gi, '')
    .replace(/Clara-rgb-bit\/sloop/gi, 'AI Office')
    .replace(/Clara-rgb-bit/gi, 'Clara')
    .replace(/(?:app\/)?google-labs-stitch(?:\[bot\])?/gi, 'AI Office')
    .replace(/(?:app\/)?github-actions(?:\[bot\])?/gi, '自动流水线')
    .replace(/(?:app\/)?dependabot(?:\[bot\])?/gi, '依赖助手')
    .replace(/(?:app\/)?([a-z0-9][a-z0-9-]*)\[bot\]/gi, '$1')
    .replace(/\[bot\]/gi, '')
    .trim();
}

/**
 * Neutralizes shared/static copy that mentions GitHub when `SHOW_GITHUB_UI` is disabled.
 * Returns input unchanged when `SHOW_GITHUB_UI` is `true`.
 */
export function sanitizeDemoCopy(value: string): string {
  if (SHOW_GITHUB_UI) return value;
  return sanitizeDemoIdentity(value)
    .replace(/同步\s*GitHub\s*与工作流/gi, '同步工作流')
    .replace(/轮询\s*GitHub\s*与工作流/gi, '轮询工作流')
    .replace(/GitHub\s*Actions/gi, '自动流水线')
    .replace(/GitHub\s*PR/gi, 'PR')
    .replace(/GitHub\s*CI/gi, 'CI')
    .replace(/GitHub/gi, '云端')
    .replace(/sloop_dashboard_tasks_v\d+/gi, 'ai_office_tasks_v3')
    .replace(/sloop_user_tasks_v\d+/gi, 'ai_office_user_tasks_v1');
}
