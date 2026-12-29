import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const PM_ACCEPTANCE_GATES = [
  {
    id: 'five_stage_transitions',
    label: 'Gate 1 — 5-Stage Transitions',
    pattern: /5[\s-]*stage|5\s*阶段|派活|lifecycle\s*phase/i,
  },
  {
    id: 'flicker_free_3d_orbit',
    label: 'Gate 2 — Flicker-Free 3D Orbit',
    pattern: /3d\s*orbit|flicker[\s-]*free|轨道|黑屏|webgl/i,
  },
  {
    id: 'deadlock_free_navigation',
    label: 'Gate 3 — Deadlock-Free Navigation',
    pattern: /deadlock|navigation|corridor|导航|寻路|死锁/i,
  },
  {
    id: 'zero_console_errors',
    label: 'Gate 4 — Zero Console Errors',
    pattern: /console[\s.]*error|pageerror|零报错|0\s*console|零控制台/i,
  },
];

export const NA_EXEMPT_PATH_PREFIXES = [
  'README.md',
  'LICENSE',
  'docs/',
  '.github/ISSUE_TEMPLATE/',
  '.github/PULL_REQUEST_TEMPLATE.md',
];

const CHECKBOX_LINE_RE = /^\s*[-*]\s+\[([ xX])\]\s+(.+)$/;
const NA_TOKEN_RE = /\bN\/A\b/i;
const BACKTICK_FENCE_OPEN_RE = /^\s{0,3}(`{3,})[^`]*$/;
const TILDE_FENCE_OPEN_RE = /^\s{0,3}(~{3,}).*$/;
const PM_SECTION_HEADING_RE = /^\s{0,3}##\s+PM\s+Acceptance\s+Gates(?:\s+#+)?\s*$/i;
const LEVEL_1_OR_2_HEADING_RE = /^\s{0,3}#{1,2}(?!#)\s+\S/;

/**
 * Strips fenced code blocks (backtick and tilde fences) and HTML comments
 * (`<!-- ... -->`) from Markdown text before heading or checkbox extraction.
 */
function stripNonRenderedMarkdown(rawBody) {
  const lines = rawBody.split(/\r?\n/);
  const cleanedLines = [];
  /** @type {{ char: string; length: number } | null} */
  let activeFence = null;
  let inHtmlComment = false;

  for (const rawLine of lines) {
    if (activeFence) {
      const trimmedLine = rawLine.trim();
      const isClosingFence =
        trimmedLine.length >= activeFence.length &&
        [...trimmedLine].every((ch) => ch === activeFence.char);
      if (isClosingFence) {
        activeFence = null;
      }
      continue;
    }

    let line = rawLine;

    if (inHtmlComment) {
      const closeIdx = line.indexOf('-->');
      if (closeIdx === -1) {
        continue;
      }
      line = line.slice(closeIdx + 3);
      inHtmlComment = false;
    }

    // Check for fenced code block start when not inside an HTML comment
    if (!line.includes('<!--')) {
      const backtickMatch = line.match(BACKTICK_FENCE_OPEN_RE);
      if (backtickMatch) {
        activeFence = { char: '`', length: backtickMatch[1].length };
        continue;
      }
      const tildeMatch = line.match(TILDE_FENCE_OPEN_RE);
      if (tildeMatch) {
        activeFence = { char: '~', length: tildeMatch[1].length };
        continue;
      }
    }

    // Strip inline and multiline HTML comments on this line
    let output = '';
    let cursor = 0;
    while (cursor < line.length) {
      const openIdx = line.indexOf('<!--', cursor);
      if (openIdx === -1) {
        output += line.slice(cursor);
        break;
      }
      output += line.slice(cursor, openIdx);
      const closeIdx = line.indexOf('-->', openIdx + 4);
      if (closeIdx === -1) {
        inHtmlComment = true;
        break;
      }
      cursor = closeIdx + 3;
    }

    // If stripping an inline comment left a fenced code block opener, track it
    const backtickAfter = output.match(BACKTICK_FENCE_OPEN_RE);
    if (backtickAfter) {
      activeFence = { char: '`', length: backtickAfter[1].length };
      continue;
    }
    const tildeAfter = output.match(TILDE_FENCE_OPEN_RE);
    if (tildeAfter) {
      activeFence = { char: '~', length: tildeAfter[1].length };
      continue;
    }

    cleanedLines.push(output);
  }

  return cleanedLines;
}

/**
 * Extracts lines strictly within `## PM Acceptance Gates`, ending at the next
 * level-1 or level-2 Markdown heading.
 */
function extractPmAcceptanceGatesSection(cleanedLines) {
  let hasSection = false;
  let inSection = false;
  const sectionLines = [];

  for (const line of cleanedLines) {
    if (PM_SECTION_HEADING_RE.test(line)) {
      hasSection = true;
      inSection = true;
      continue;
    }
    if (inSection && LEVEL_1_OR_2_HEADING_RE.test(line)) {
      inSection = false;
      continue;
    }
    if (inSection) {
      sectionLines.push(line);
    }
  }

  return { hasSection, sectionLines };
}

function normalizeFilePath(filePath) {
  const raw = String(filePath ?? '').trim();
  if (!raw) return '';
  const normalized = path.posix
    .normalize(raw.replace(/\\/g, '/'))
    .replace(/^\.\//, '');
  return normalized === '.' ? '' : normalized;
}

/**
 * Returns true only when a changed file falls inside the explicit documentation
 * and GitHub template allowlist where `N/A` gate exemptions are permitted.
 */
export function isNaExemptPath(filePath) {
  const file = normalizeFilePath(filePath);
  if (!file) return false;
  return NA_EXEMPT_PATH_PREFIXES.some((prefix) =>
    prefix.endsWith('/') ? file.startsWith(prefix) : file === prefix,
  );
}

/**
 * Fail-closed path check: returns all changed files outside the explicit
 * documentation/template `NA_EXEMPT_PATH_PREFIXES` allowlist. Any file outside
 * the allowlist is protected and disallows `N/A` gate exemptions.
 */
export function getMatchedProtectedPaths(changedFiles) {
  if (!Array.isArray(changedFiles) || changedFiles.length === 0) {
    return [];
  }
  const matched = [];
  const seen = new Set();
  for (const rawFile of changedFiles) {
    const file = normalizeFilePath(rawFile);
    if (!file || seen.has(file)) continue;
    if (!isNaExemptPath(file)) {
      seen.add(file);
      matched.push(file);
    }
  }
  return matched;
}

/**
 * Extracts whether an N/A checkbox line includes a non-empty rationale.
 * Accepts forms like:
 *   "- [x] **Gate 2 — Flicker-Free 3D Orbit**: N/A — docs-only change"
 *   "- [x] Gate 2: N/A (workflow YAML only)"
 */
function hasNaRationale(lineText) {
  const match = lineText.match(/\bN\/A\b\s*(?:[-–—:：([]\s*)?(.+)?$/i);
  if (!match) return false;
  const trailing = (match[1] ?? '').replace(/[)\]]+$/, '').trim();
  return trailing.length >= 3;
}

/**
 * Parses and validates a PR body against the 4 PM acceptance gates.
 * Always returns a structured result (never throws).
 *
 * @param {string | null | undefined} rawBody
 * @param {{ changedFiles?: string[] }} [options]
 */
export function validatePrAcceptanceBody(rawBody, options = {}) {
  const body = typeof rawBody === 'string' ? rawBody : '';
  const trimmed = body.trim();
  const matchedProtectedPaths = getMatchedProtectedPaths(options?.changedFiles);

  if (!trimmed) {
    return {
      isEmpty: true,
      overallStatus: 'incomplete',
      matchedProtectedPaths,
      gates: PM_ACCEPTANCE_GATES.map((gate) => ({
        id: gate.id,
        label: gate.label,
        status: 'missing',
        detail: 'PR body is empty; missing acceptance checklist item.',
      })),
      warnings: [
        'PR description is empty. Please fill out the 4 PM acceptance gates checklist from .github/PULL_REQUEST_TEMPLATE.md.',
      ],
    };
  }

  const cleanedLines = stripNonRenderedMarkdown(body);
  const { hasSection, sectionLines } =
    extractPmAcceptanceGatesSection(cleanedLines);

  if (!hasSection) {
    return {
      isEmpty: false,
      overallStatus: 'incomplete',
      matchedProtectedPaths,
      gates: PM_ACCEPTANCE_GATES.map((gate) => ({
        id: gate.id,
        label: gate.label,
        status: 'missing',
        detail: 'Missing "## PM Acceptance Gates" section in PR body.',
      })),
      warnings: [
        'Missing "## PM Acceptance Gates" section in PR body. Please copy the 4 PM acceptance gates checklist from .github/PULL_REQUEST_TEMPLATE.md.',
      ],
    };
  }

  const checkboxEntries = [];
  for (const line of sectionLines) {
    const m = line.match(CHECKBOX_LINE_RE);
    if (m) {
      checkboxEntries.push({
        checked: m[1].toLowerCase() === 'x',
        text: m[2].trim(),
      });
    }
  }

  if (checkboxEntries.length === 0) {
    return {
      isEmpty: false,
      overallStatus: 'incomplete',
      matchedProtectedPaths,
      gates: PM_ACCEPTANCE_GATES.map((gate) => ({
        id: gate.id,
        label: gate.label,
        status: 'missing',
        detail: 'No checklist items found in "## PM Acceptance Gates" section.',
      })),
      warnings: [
        '"## PM Acceptance Gates" section is empty. Please fill out the 4 PM acceptance gates checklist from .github/PULL_REQUEST_TEMPLATE.md.',
      ],
    };
  }

  const annotatedEntries = checkboxEntries.map((entry, index) => {
    const matchedGateIds = PM_ACCEPTANCE_GATES.filter((gate) =>
      gate.pattern.test(entry.text),
    ).map((gate) => gate.id);
    return {
      ...entry,
      index,
      matchedGateIds,
    };
  });

  const gates = [];
  const warnings = [];

  for (const gate of PM_ACCEPTANCE_GATES) {
    const matchingEntries = annotatedEntries.filter((entry) =>
      entry.matchedGateIds.includes(gate.id),
    );

    if (matchingEntries.length === 0) {
      gates.push({
        id: gate.id,
        label: gate.label,
        status: 'missing',
        detail: 'Checklist item not found in PR body.',
      });
      warnings.push(`Missing acceptance gate checklist item: ${gate.label}`);
      continue;
    }

    if (matchingEntries.length > 1) {
      gates.push({
        id: gate.id,
        label: gate.label,
        status: 'duplicate_gate_entry',
        detail: `Multiple checklist items (${matchingEntries.length}) matched this gate. Keep exactly one checkbox line per gate.`,
      });
      warnings.push(
        `Duplicate acceptance gate entries for ${gate.label} (${matchingEntries.length} matching checkbox lines). Keep exactly one checkbox line per gate.`,
      );
      continue;
    }

    const matched = matchingEntries[0];

    if (matched.matchedGateIds.length > 1) {
      const collidingLabels = PM_ACCEPTANCE_GATES.filter(
        (other) =>
          other.id !== gate.id && matched.matchedGateIds.includes(other.id),
      ).map((other) => other.label);
      gates.push({
        id: gate.id,
        label: gate.label,
        status: 'ambiguous_gate_line',
        detail: `Single checkbox line matches multiple gates (also matches: ${collidingLabels.join(', ')}). Use one dedicated checkbox line per gate.`,
      });
      warnings.push(
        `Ambiguous acceptance gate line for ${gate.label}: single checkbox matches multiple gates (${collidingLabels.join(', ')}). Use one dedicated checkbox line per gate.`,
      );
      continue;
    }

    // Check checkbox state BEFORE N/A token so unchecked "- [ ] ... N/A" fails as unchecked.
    if (!matched.checked) {
      gates.push({
        id: gate.id,
        label: gate.label,
        status: 'unchecked',
        detail: 'Checkbox is unchecked.',
      });
      warnings.push(`Unchecked acceptance gate: ${gate.label}`);
      continue;
    }

    const isNa = NA_TOKEN_RE.test(matched.text);
    if (isNa) {
      if (matchedProtectedPaths.length > 0) {
        const pathList = matchedProtectedPaths.join(', ');
        gates.push({
          id: gate.id,
          label: gate.label,
          status: 'na_disallowed_for_paths',
          detail: `N/A is not allowed when non-exempt paths are modified: ${pathList}`,
        });
        warnings.push(
          `${gate.label} cannot be marked N/A because non-exempt paths were modified: ${pathList}`,
        );
      } else if (hasNaRationale(matched.text)) {
        gates.push({
          id: gate.id,
          label: gate.label,
          status: 'na',
          detail: 'Marked N/A with rationale.',
        });
      } else {
        gates.push({
          id: gate.id,
          label: gate.label,
          status: 'na_missing_rationale',
          detail: 'Marked N/A without a short rationale.',
        });
        warnings.push(
          `${gate.label} is marked N/A without a rationale. Add a brief reason after "N/A — ...".`,
        );
      }
      continue;
    }

    gates.push({
      id: gate.id,
      label: gate.label,
      status: 'passed',
      detail: 'Checked.',
    });
  }

  const allSatisfied = gates.every(
    (g) => g.status === 'passed' || g.status === 'na',
  );

  return {
    isEmpty: false,
    overallStatus: allSatisfied ? 'complete' : 'incomplete',
    matchedProtectedPaths,
    gates,
    warnings,
  };
}

export function formatJobSummary(result, options = {}) {
  const strict = Boolean(options?.strict);
  const statusIcon = {
    passed: '✅ Checked',
    na: '➖ N/A (with rationale)',
    na_missing_rationale: '⚠️ N/A (missing rationale)',
    na_disallowed_for_paths: '❌ N/A disallowed (protected paths)',
    ambiguous_gate_line: '❌ Ambiguous (multi-gate line)',
    duplicate_gate_entry: '❌ Duplicate gate entry',
    unchecked: '⚠️ Unchecked',
    missing: '⚠️ Missing',
  };

  const rows = result.gates.map(
    (gate) =>
      `| ${gate.label} | ${statusIcon[gate.status] ?? gate.status} | ${gate.detail} |`,
  );

  const title = strict
    ? '## PM Acceptance Gates Check (Blocking)'
    : '## PM Acceptance Gates Check (Advisory)';

  const headerLine =
    result.overallStatus === 'complete'
      ? 'All 4 PM acceptance gates are satisfied.'
      : strict
        ? 'Blocking check failed: one or more PM acceptance gates are missing, unchecked, duplicated, ambiguous, or improperly marked N/A.'
        : 'Advisory check: one or more PM acceptance gates are missing, unchecked, duplicated, or ambiguous (non-blocking).';

  const protectedPathsSection =
    Array.isArray(result.matchedProtectedPaths) &&
    result.matchedProtectedPaths.length > 0
      ? [
          '',
          `Non-exempt paths modified (\`N/A\` disallowed; only docs/templates are exempt): ${result.matchedProtectedPaths.map((p) => `\`${p}\``).join(', ')}`,
        ]
      : [];

  return [
    title,
    '',
    headerLine,
    ...protectedPathsSection,
    '',
    '| Gate | Status | Details |',
    '| --- | --- | --- |',
    ...rows,
    '',
    'See `docs/product-acceptance-gates.md` for local verification steps and valid `N/A` exemption rules.',
    '',
  ].join('\n');
}

function readPrBodyFromEnv() {
  if (typeof process.env.PR_BODY === 'string') {
    return process.env.PR_BODY;
  }
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (eventPath && fs.existsSync(eventPath)) {
    try {
      const payload = JSON.parse(fs.readFileSync(eventPath, 'utf8'));
      return typeof payload?.pull_request?.body === 'string'
        ? payload.pull_request.body
        : '';
    } catch {
      return '';
    }
  }
  return '';
}

function parseChangedFilesInput(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    return [];
  }
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item ?? '').trim()).filter(Boolean);
      }
    } catch {
      // Fall through to newline-delimited parsing
    }
  }
  return trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function readChangedFilesFromEnv() {
  if (typeof process.env.PR_CHANGED_FILES === 'string') {
    return parseChangedFilesInput(process.env.PR_CHANGED_FILES);
  }
  return [];
}

function isStrictMode(argv = process.argv.slice(2)) {
  if (argv.includes('--strict')) {
    return true;
  }
  const envStrict = String(process.env.PR_ACCEPTANCE_STRICT ?? '')
    .trim()
    .toLowerCase();
  return envStrict === 'true' || envStrict === '1';
}

function runCli() {
  const strict = isStrictMode();
  const body = readPrBodyFromEnv();
  const changedFiles = readChangedFilesFromEnv();
  const result = validatePrAcceptanceBody(body, { changedFiles });
  const summary = formatJobSummary(result, { strict });
  const annotationLevel = strict ? 'error' : 'warning';

  for (const warning of result.warnings) {
    console.log(`::${annotationLevel}::${warning}`);
  }

  console.log(summary);

  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (summaryFile) {
    try {
      fs.appendFileSync(summaryFile, `${summary}\n`, 'utf8');
    } catch {
      // Best-effort summary write
    }
  }

  if (strict && result.overallStatus === 'incomplete') {
    process.exitCode = 1;
  } else {
    process.exitCode = 0;
  }
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  runCli();
}
