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

const CHECKBOX_LINE_RE = /^\s*[-*]\s+\[([ xX])\]\s+(.+)$/;
const NA_TOKEN_RE = /\bN\/A\b/i;

/**
 * Extracts whether an N/A checkbox line includes a non-empty rationale.
 * Accepts forms like:
 *   "- [x] **Gate 2 — Flicker-Free 3D Orbit**: N/A — docs-only change"
 *   "- [x] Gate 2: N/A (workflow YAML only)"
 */
function hasNaRationale(lineText) {
  const match = lineText.match(/\bN\/A\b\s*(?:[-–—:：((\[]\s*)?(.+)?$/i);
  if (!match) return false;
  const trailing = (match[1] ?? '').replace(/[)\]]+$/, '').trim();
  return trailing.length >= 3;
}

/**
 * Parses and validates a PR body against the 4 PM acceptance gates.
 * Always returns a structured result (never throws).
 */
export function validatePrAcceptanceBody(rawBody) {
  const body = typeof rawBody === 'string' ? rawBody : '';
  const trimmed = body.trim();

  if (!trimmed) {
    return {
      isEmpty: true,
      overallStatus: 'incomplete',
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

  const lines = body.split(/\r?\n/);
  const checkboxEntries = [];
  for (const line of lines) {
    const m = line.match(CHECKBOX_LINE_RE);
    if (m) {
      checkboxEntries.push({
        checked: m[1].toLowerCase() === 'x',
        text: m[2].trim(),
      });
    }
  }

  const gates = [];
  const warnings = [];

  for (const gate of PM_ACCEPTANCE_GATES) {
    const matched = checkboxEntries.find((entry) => gate.pattern.test(entry.text));
    if (!matched) {
      gates.push({
        id: gate.id,
        label: gate.label,
        status: 'missing',
        detail: 'Checklist item not found in PR body.',
      });
      warnings.push(`Missing acceptance gate checklist item: ${gate.label}`);
      continue;
    }

    const isNa = NA_TOKEN_RE.test(matched.text);
    if (isNa) {
      if (hasNaRationale(matched.text)) {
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

    if (matched.checked) {
      gates.push({
        id: gate.id,
        label: gate.label,
        status: 'passed',
        detail: 'Checked.',
      });
    } else {
      gates.push({
        id: gate.id,
        label: gate.label,
        status: 'unchecked',
        detail: 'Checkbox is unchecked.',
      });
      warnings.push(`Unchecked acceptance gate: ${gate.label}`);
    }
  }

  const allSatisfied = gates.every(
    (g) => g.status === 'passed' || g.status === 'na',
  );

  return {
    isEmpty: false,
    overallStatus: allSatisfied ? 'complete' : 'incomplete',
    gates,
    warnings,
  };
}

export function formatJobSummary(result) {
  const statusIcon = {
    passed: '✅ Checked',
    na: '➖ N/A (with rationale)',
    na_missing_rationale: '⚠️ N/A (missing rationale)',
    unchecked: '⚠️ Unchecked',
    missing: '⚠️ Missing',
  };

  const rows = result.gates.map(
    (gate) =>
      `| ${gate.label} | ${statusIcon[gate.status] ?? gate.status} | ${gate.detail} |`,
  );

  const headerLine =
    result.overallStatus === 'complete'
      ? 'All 4 PM acceptance gates are satisfied.'
      : 'Advisory check: one or more PM acceptance gates are missing or unchecked (non-blocking).';

  return [
    '## PM Acceptance Gates Check (Advisory)',
    '',
    headerLine,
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

function runCli() {
  const body = readPrBodyFromEnv();
  const result = validatePrAcceptanceBody(body);
  const summary = formatJobSummary(result);

  for (const warning of result.warnings) {
    console.log(`::warning::${warning}`);
  }

  console.log(summary);

  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (summaryFile) {
    try {
      fs.appendFileSync(summaryFile, `${summary}\n`, 'utf8');
    } catch {
      // Best-effort summary write; never fail advisory check
    }
  }

  // Advisory check: always exit 0 so CI and auto-merge.yml are never blocked
  process.exitCode = 0;
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  runCli();
}
