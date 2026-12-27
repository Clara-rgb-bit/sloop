/**
 * Pure, runtime-agnostic CI failure summary contract, sanitizer, and formatting
 * helpers shared between Cloudflare Pages Functions (`functions/api/_githubSnapshot.ts`)
 * and the Vite React frontend (`src/`).
 *
 * Uses only standard ES2022 APIs (zero DOM, React, or Worker globals).
 */

export type CiFailureSummarySource =
  | 'check_output'
  | 'annotation'
  | 'workflow_job';

export interface CiFailureSummary {
  /** Failed job or check run name (e.g., "Typecheck, Lint, Test & Build") */
  checkName?: string;
  /** Failed workflow step name if available (e.g., "Run unit tests") */
  stepName?: string;
  /** Concise 1–2 line sanitized failure reason */
  summary: string;
  /** Source from which this summary was extracted */
  source?: CiFailureSummarySource;
}

export const CI_FAILURE_FALLBACK_SUMMARY = '检查未通过（暂无详细摘要）';
export const MAX_CI_FAILURE_SUMMARY_LENGTH = 220;
export const MAX_CI_FAILURE_NAME_LENGTH = 80;

const VALID_SOURCES = new Set<string>([
  'check_output',
  'annotation',
  'workflow_job',
]);

/**
 * Removes ANSI CSI/OSC escape sequences and ASCII control characters
 * (preserving `\n` for line splitting) without using control-char regexes.
 */
function stripAnsiAndControlChars(input: string): string {
  let out = '';
  let i = 0;
  while (i < input.length) {
    const code = input.charCodeAt(i);
    // ESC (0x1b) followed by CSI `[` ... final byte 0x40..0x7e
    if (code === 0x1b && i + 1 < input.length && input.charCodeAt(i + 1) === 0x5b) {
      i += 2;
      while (i < input.length) {
        const c = input.charCodeAt(i);
        i += 1;
        if (c >= 0x40 && c <= 0x7e) break;
      }
      continue;
    }
    if (code === 0x0a || code === 0x0d) {
      out += '\n';
    } else if (code < 0x20 || code === 0x7f) {
      out += ' ';
    } else {
      out += input[i];
    }
    i += 1;
  }
  return out;
}

function redactSensitiveText(text: string): string {
  return (
    text
      // Authorization headers & Bearer tokens
      .replace(/Authorization\s*:\s*Bearer\s+[^\s'",;]+/gi, 'Authorization: [REDACTED]')
      .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi, 'Bearer [REDACTED]')
      // GitHub personal/OAuth/App/fine-grained tokens
      .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{10,}\b/g, '[REDACTED]')
      .replace(/\bgithub_pat_[A-Za-z0-9_]{10,}\b/gi, '[REDACTED]')
      // Common cloud / API keys & JWTs
      .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]')
      .replace(/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED]')
      .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED]')
      .replace(
        /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
        '[REDACTED]',
      )
      // Generic key=value / key: value secret assignments
      .replace(
        /\b(token|secret|password|passwd|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|github[_-]?token)\s*([:=])\s*['"]?[^\s'",;]{6,}['"]?/gi,
        '$1$2[REDACTED]',
      )
      // Raw github.com URLs and repo slugs / owner / bot handles
      .replace(/https?:\/\/(?:www\.)?(?:api\.)?github\.com\/\S+/gi, ' ')
      .replace(/\b(?:www\.)?(?:api\.)?github\.com\/\S+/gi, ' ')
      .replace(/\bClara-rgb-bit\/sloop\b/gi, ' ')
      .replace(/\bClara-rgb-bit\b/gi, 'Clara')
      .replace(/(?:app\/)?google-labs-stitch(?:\[bot\])?/gi, 'AI Office')
      .replace(/(?:app\/)?github-actions(?:\[bot\])?/gi, '自动流水线')
      .replace(/(?:app\/)?([a-z0-9][a-z0-9-]*)\[bot\]/gi, '$1')
      .replace(/\[bot\]/gi, '')
  );
}

function cleanLineFormatting(line: string): string {
  return line
    .replace(/<[^>]+>/g, ' ')
    .replace(/`+/g, '')
    .replace(/^#+\s*/, '')
    .replace(/^[-*•]\s+/, '')
    .replace(/\([\s·\-:：,，;；]*\)/g, ' ')
    .replace(/（[\s·\-:：,，;；]*）/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s·\-:：,，;；]+|[\s·\-:：,，;；]+$/g, '')
    .trim();
}

/**
 * Sanitizes raw CI failure text into a concise, safe 1–2 line string.
 * Never leaks secrets, tokens, bearer strings, raw `github.com` URLs,
 * or raw `Clara-rgb-bit/sloop` repository slugs.
 */
export function sanitizeCiFailureText(
  raw: unknown,
  maxLength = MAX_CI_FAILURE_SUMMARY_LENGTH,
  maxLines = 2,
): string {
  if (typeof raw !== 'string') return '';
  const stripped = stripAnsiAndControlChars(raw);
  const redacted = redactSensitiveText(stripped);

  const lines: string[] = [];
  for (const rawLine of redacted.split('\n')) {
    const cleaned = cleanLineFormatting(rawLine);
    if (!cleaned) continue;
    if (lines.includes(cleaned)) continue;
    lines.push(cleaned);
    if (lines.length >= maxLines) break;
  }

  const joined = lines.join('\n').trim();
  if (!joined) return '';
  if (joined.length <= maxLength) return joined;
  return `${joined.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

export function isValidCiFailureSummary(
  value: unknown,
): value is CiFailureSummary {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.summary !== 'string' || !record.summary.trim()) {
    return false;
  }
  if (
    record.checkName !== undefined &&
    typeof record.checkName !== 'string'
  ) {
    return false;
  }
  if (record.stepName !== undefined && typeof record.stepName !== 'string') {
    return false;
  }
  if (
    record.source !== undefined &&
    (typeof record.source !== 'string' || !VALID_SOURCES.has(record.source))
  ) {
    return false;
  }
  return true;
}

export function normalizeCiFailureSummary(
  raw: unknown,
): CiFailureSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const summary = sanitizeCiFailureText(
    record.summary,
    MAX_CI_FAILURE_SUMMARY_LENGTH,
    2,
  );
  if (!summary) return null;

  const checkName = sanitizeCiFailureText(
    record.checkName,
    MAX_CI_FAILURE_NAME_LENGTH,
    1,
  );
  const stepName = sanitizeCiFailureText(
    record.stepName,
    MAX_CI_FAILURE_NAME_LENGTH,
    1,
  );
  const source =
    typeof record.source === 'string' && VALID_SOURCES.has(record.source)
      ? (record.source as CiFailureSummarySource)
      : undefined;

  return {
    ...(checkName ? { checkName } : {}),
    ...(stepName ? { stepName } : {}),
    summary,
    ...(source ? { source } : {}),
  };
}

/**
 * Formats a concise single-line snippet for compact PR check badges
 * (e.g. `Typecheck, Lint, Test & Build · Step: Lint · ...`).
 */
export function formatCiFailureSingleLine(
  fallbackCheckName: string,
  failureSummary?: CiFailureSummary | null,
): string {
  const normalized = normalizeCiFailureSummary(failureSummary);
  const label =
    normalized?.checkName ||
    sanitizeCiFailureText(fallbackCheckName, MAX_CI_FAILURE_NAME_LENGTH, 1) ||
    'CI';
  const summaryLine = normalized
    ? normalized.summary.replace(/\n+/g, ' · ')
    : CI_FAILURE_FALLBACK_SUMMARY;

  if (
    normalized?.stepName &&
    !summaryLine.toLowerCase().includes(normalized.stepName.toLowerCase())
  ) {
    return `${label} · ${normalized.stepName}: ${summaryLine}`;
  }
  return `${label} · ${summaryLine}`;
}

/**
 * Formats a clean, sanitized troubleshooting block for one-click clipboard copy.
 */
export function formatCiFailureCopyText(
  fallbackCheckName: string,
  failureSummary?: CiFailureSummary | null,
): string {
  const normalized = normalizeCiFailureSummary(failureSummary);
  const label =
    normalized?.checkName ||
    sanitizeCiFailureText(fallbackCheckName, MAX_CI_FAILURE_NAME_LENGTH, 1) ||
    'CI';
  const lines = [`[CI 失败摘要] ${label}`];
  if (normalized?.stepName) {
    lines.push(`失败步骤: ${normalized.stepName}`);
  }
  lines.push(`原因: ${normalized?.summary ?? CI_FAILURE_FALLBACK_SUMMARY}`);
  return lines.join('\n');
}
