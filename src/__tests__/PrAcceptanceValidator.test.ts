import { describe, expect, it } from 'vitest';

interface GateResult {
  id: string;
  label: string;
  status:
    | 'passed'
    | 'na'
    | 'na_missing_rationale'
    | 'na_disallowed_for_paths'
    | 'ambiguous_gate_line'
    | 'duplicate_gate_entry'
    | 'unchecked'
    | 'missing';
  detail: string;
}

interface ValidationResult {
  isEmpty: boolean;
  overallStatus: 'complete' | 'incomplete';
  matchedProtectedPaths: string[];
  gates: GateResult[];
  warnings: string[];
}

interface ValidatorModule {
  NA_EXEMPT_PATH_PREFIXES: string[];
  isNaExemptPath(filePath: string): boolean;
  getMatchedProtectedPaths(changedFiles?: string[]): string[];
  validatePrAcceptanceBody(
    rawBody: string | null | undefined,
    options?: { changedFiles?: string[] },
  ): ValidationResult;
  formatJobSummary(
    result: ValidationResult,
    options?: { strict?: boolean },
  ): string;
}

interface MinimalFs {
  existsSync(filePath: string): boolean;
  readFileSync(filePath: string, encoding: string): string;
}

interface MinimalPath {
  resolve(...paths: string[]): string;
}

interface MinimalChildProcess {
  spawnSync(
    command: string,
    args: string[],
    options: {
      cwd?: string;
      env?: Record<string, string | undefined>;
      encoding: 'utf8';
    },
  ): { status: number | null; stdout: string; stderr: string };
}

async function loadValidator(): Promise<ValidatorModule> {
  const specifier = '../../scripts/validate-pr-acceptance.mjs';
  return (await import(/* @vite-ignore */ specifier)) as ValidatorModule;
}

async function loadNodeModules(): Promise<{
  fs: MinimalFs;
  path: MinimalPath;
  childProcess: MinimalChildProcess;
  cwd: string;
  execPath: string;
}> {
  const fsSpecifier = 'node:fs';
  const pathSpecifier = 'node:path';
  const cpSpecifier = 'node:child_process';
  const [fs, path, childProcess] = (await Promise.all([
    import(/* @vite-ignore */ fsSpecifier),
    import(/* @vite-ignore */ pathSpecifier),
    import(/* @vite-ignore */ cpSpecifier),
  ])) as [MinimalFs, MinimalPath, MinimalChildProcess];
  const proc = (
    globalThis as {
      process?: { cwd?: () => string; execPath?: string };
    }
  ).process;
  const cwd = proc?.cwd?.() ?? '.';
  const execPath = proc?.execPath ?? 'node';
  return { fs, path, childProcess, cwd, execPath };
}

const VALID_ALL_CHECKED_BODY = `
## Summary
Implement Step 5 UX cleanup.

## PM Acceptance Gates
- [x] **Gate 1 — 5-Stage Transitions**: Verified 5-stage transitions.
- [x] **Gate 2 — Flicker-Free 3D Orbit**: Verified 3D orbit smoke test.
- [x] **Gate 3 — Deadlock-Free Navigation**: Verified corridor pathfinding.
- [x] **Gate 4 — Zero Console Errors**: Verified 0 console errors.
`;

const VALID_ALL_NA_BODY = `
## Summary
Documentation and template updates only.

## PM Acceptance Gates
- [x] **Gate 1 — 5-Stage Transitions**: N/A — docs-only change
- [x] **Gate 2 — Flicker-Free 3D Orbit**: N/A (template documentation only)
- [x] **Gate 3 — Deadlock-Free Navigation**: N/A: no navigation edits
- [x] **Gate 4 — Zero Console Errors**: N/A — no runtime code modified
`;

describe('PR acceptance validator (scripts/validate-pr-acceptance.mjs)', () => {
  it('passes when all 4 PM acceptance gates are checked', async () => {
    const { validatePrAcceptanceBody, formatJobSummary } = await loadValidator();
    const result = validatePrAcceptanceBody(VALID_ALL_CHECKED_BODY, {
      changedFiles: ['src/components/Office3DCanvas.tsx', 'public/models/characters/clara.glb'],
    });

    expect(result.isEmpty).toBe(false);
    expect(result.overallStatus).toBe('complete');
    expect(result.warnings).toHaveLength(0);
    expect(result.matchedProtectedPaths).toEqual([
      'src/components/Office3DCanvas.tsx',
      'public/models/characters/clara.glb',
    ]);
    expect(result.gates.every((g) => g.status === 'passed')).toBe(true);

    const summary = formatJobSummary(result, { strict: true });
    expect(summary).toContain('Blocking');
    expect(summary).toContain('All 4 PM acceptance gates are satisfied.');
    expect(summary).toContain('✅ Checked');
  });

  it('warns on partial completion (unchecked or missing gates)', async () => {
    const { validatePrAcceptanceBody, formatJobSummary } = await loadValidator();
    const body = `
## PM Acceptance Gates
- [x] **Gate 1 — 5-Stage Transitions**: Verified.
- [ ] **Gate 2 — Flicker-Free 3D Orbit**: Pending.
- [x] **Gate 4 — Zero Console Errors**: Verified.
`;

    const result = validatePrAcceptanceBody(body);
    expect(result.overallStatus).toBe('incomplete');
    expect(
      result.gates.find((g) => g.id === 'five_stage_transitions')?.status,
    ).toBe('passed');
    expect(
      result.gates.find((g) => g.id === 'flicker_free_3d_orbit')?.status,
    ).toBe('unchecked');
    expect(
      result.gates.find((g) => g.id === 'deadlock_free_navigation')?.status,
    ).toBe('missing');
    expect(
      result.gates.find((g) => g.id === 'zero_console_errors')?.status,
    ).toBe('passed');
    expect(result.warnings).toHaveLength(2);

    const advisorySummary = formatJobSummary(result);
    expect(advisorySummary).toContain('non-blocking');
    expect(advisorySummary).toContain('⚠️ Unchecked');
    expect(advisorySummary).toContain('⚠️ Missing');

    const strictSummary = formatJobSummary(result, { strict: true });
    expect(strictSummary).toContain('Blocking check failed');
  });

  it('fails unchecked lines containing N/A as unchecked (checkbox checked before N/A)', async () => {
    const { validatePrAcceptanceBody } = await loadValidator();
    const body = `
## PM Acceptance Gates
- [ ] **Gate 1 — 5-Stage Transitions**: N/A — docs-only change
- [x] **Gate 2 — Flicker-Free 3D Orbit**: Verified.
- [x] **Gate 3 — Deadlock-Free Navigation**: Verified.
- [x] **Gate 4 — Zero Console Errors**: Verified.
`;

    const result = validatePrAcceptanceBody(body, {
      changedFiles: ['README.md'],
    });
    expect(result.overallStatus).toBe('incomplete');
    expect(
      result.gates.find((g) => g.id === 'five_stage_transitions')?.status,
    ).toBe('unchecked');
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('Unchecked acceptance gate');
  });

  it('accepts checked N/A exemptions with rationale on docs/template-only PRs and rejects bare N/A', async () => {
    const { validatePrAcceptanceBody, NA_EXEMPT_PATH_PREFIXES } =
      await loadValidator();
    expect(NA_EXEMPT_PATH_PREFIXES).toEqual([
      'README.md',
      'LICENSE',
      'docs/',
      '.github/ISSUE_TEMPLATE/',
      '.github/PULL_REQUEST_TEMPLATE.md',
    ]);

    const validResult = validatePrAcceptanceBody(VALID_ALL_NA_BODY, {
      changedFiles: [
        'README.md',
        'LICENSE',
        'docs/product-acceptance-gates.md',
        '.github/ISSUE_TEMPLATE/feature-spec.yml',
        '.github/PULL_REQUEST_TEMPLATE.md',
      ],
    });
    expect(validResult.overallStatus).toBe('complete');
    expect(validResult.matchedProtectedPaths).toEqual([]);
    expect(validResult.warnings).toHaveLength(0);
    expect(validResult.gates.every((g) => g.status === 'na')).toBe(true);

    const bareNaBody = `
## PM Acceptance Gates
- [x] **Gate 1 — 5-Stage Transitions**: N/A
- [x] **Gate 2 — Flicker-Free 3D Orbit**: Verified.
- [x] **Gate 3 — Deadlock-Free Navigation**: Verified.
- [x] **Gate 4 — Zero Console Errors**: Verified.
`;
    const bareResult = validatePrAcceptanceBody(bareNaBody, {
      changedFiles: ['README.md'],
    });
    expect(bareResult.overallStatus).toBe('incomplete');
    expect(
      bareResult.gates.find((g) => g.id === 'five_stage_transitions')?.status,
    ).toBe('na_missing_rationale');
    expect(bareResult.warnings).toHaveLength(1);
  });

  it('rejects N/A gates for any non-exempt path (fail-closed default protection)', async () => {
    const { validatePrAcceptanceBody, formatJobSummary, isNaExemptPath } =
      await loadValidator();

    const nonExemptSamples = [
      'src/components/Office3DCanvas.tsx',
      'src/three/rigAdapter.ts',
      'src/styles/app.css',
      'src/App.tsx',
      'src/services/workflowState.ts',
      'src/hooks/useWorkflowEngine.ts',
      'src/types/workflow.ts',
      'src/config/features.ts',
      'public/models/characters/clara.glb',
      'shared/loopRoster.ts',
      'functions/api/workflow.ts',
      'index.html',
      'src/main.tsx',
      'src/data/seedData.ts',
      'src/utils/storage.ts',
      'public/_headers',
      'public/_routes.json',
      'public/workflow-state.json',
      'vite.config.ts',
      'package.json',
      '.github/workflows/ci.yml',
      '.github/workflows/auto-merge.yml',
      'scripts/validate-pr-acceptance.mjs',
      'scripts/webgl-smoke.mjs',
      'scripts/validate-character-glbs.mjs',
      'scripts/optimize-character-glbs.mjs',
      'packages/future-module/index.ts',
    ];

    for (const samplePath of nonExemptSamples) {
      expect(isNaExemptPath(samplePath)).toBe(false);
      const result = validatePrAcceptanceBody(VALID_ALL_NA_BODY, {
        changedFiles: ['README.md', samplePath],
      });
      expect(result.overallStatus).toBe('incomplete');
      expect(result.matchedProtectedPaths).toEqual([samplePath]);
      expect(
        result.gates.every((g) => g.status === 'na_disallowed_for_paths'),
      ).toBe(true);
      expect(result.gates[0]?.detail).toContain(samplePath);
      expect(result.warnings).toHaveLength(4);

      const summary = formatJobSummary(result, { strict: true });
      expect(summary).toContain('❌ N/A disallowed (protected paths)');
      expect(summary).toContain(samplePath);
    }

    // Path traversal attempting to spoof docs/ allowlist must be treated as non-exempt
    const traversalResult = validatePrAcceptanceBody(VALID_ALL_NA_BODY, {
      changedFiles: ['docs/../src/App.tsx'],
    });
    expect(traversalResult.overallStatus).toBe('incomplete');
    expect(traversalResult.matchedProtectedPaths).toEqual(['src/App.tsx']);
    expect(
      traversalResult.gates.every((g) => g.status === 'na_disallowed_for_paths'),
    ).toBe(true);
  });

  it('rejects single-line multi-gate stuffing (ambiguous_gate_line bypass regression)', async () => {
    const { validatePrAcceptanceBody, formatJobSummary } = await loadValidator();
    const stuffedSingleLineBody = `
## PM Acceptance Gates
- [x] Verified 5-stage transitions, flicker-free 3D orbit, deadlock-free navigation, and zero console errors.
`;

    const result = validatePrAcceptanceBody(stuffedSingleLineBody, {
      changedFiles: ['src/App.tsx'],
    });
    expect(result.overallStatus).toBe('incomplete');
    expect(
      result.gates.every((g) => g.status === 'ambiguous_gate_line'),
    ).toBe(true);
    expect(result.warnings).toHaveLength(4);
    expect(result.warnings[0]).toContain('Ambiguous acceptance gate line');

    const summary = formatJobSummary(result, { strict: true });
    expect(summary).toContain('❌ Ambiguous (multi-gate line)');
    expect(summary).toContain('Blocking check failed');

    // Partial collision: 1 line matches Gate 1 & Gate 2 while Gates 3 & 4 are distinct
    const partialCollisionBody = `
## PM Acceptance Gates
- [x] **Gate 1 & Gate 2**: Verified 5-stage transitions and 3D orbit.
- [x] **Gate 3 — Deadlock-Free Navigation**: Verified corridor pathing.
- [x] **Gate 4 — Zero Console Errors**: Verified 0 console errors.
`;
    const partialResult = validatePrAcceptanceBody(partialCollisionBody, {
      changedFiles: ['src/App.tsx'],
    });
    expect(partialResult.overallStatus).toBe('incomplete');
    expect(
      partialResult.gates.find((g) => g.id === 'five_stage_transitions')?.status,
    ).toBe('ambiguous_gate_line');
    expect(
      partialResult.gates.find((g) => g.id === 'flicker_free_3d_orbit')?.status,
    ).toBe('ambiguous_gate_line');
    expect(
      partialResult.gates.find((g) => g.id === 'deadlock_free_navigation')?.status,
    ).toBe('passed');
    expect(
      partialResult.gates.find((g) => g.id === 'zero_console_errors')?.status,
    ).toBe('passed');
  });

  it('rejects duplicate gate entries (checked-before-unchecked and double-checked bypass regressions)', async () => {
    const { validatePrAcceptanceBody, formatJobSummary } = await loadValidator();

    // Checked line ahead of an unchecked duplicate for Gate 1
    const checkedBeforeUncheckedBody = `
## PM Acceptance Gates
- [x] **Gate 1 — 5-Stage Transitions**: Verified 5-stage transitions.
- [ ] **Gate 1 — 5-Stage Transitions**: Still pending lifecycle phase check.
- [x] **Gate 2 — Flicker-Free 3D Orbit**: Verified 3D orbit smoke test.
- [x] **Gate 3 — Deadlock-Free Navigation**: Verified corridor pathfinding.
- [x] **Gate 4 — Zero Console Errors**: Verified 0 console errors.
`;
    const dupResult = validatePrAcceptanceBody(checkedBeforeUncheckedBody, {
      changedFiles: ['src/App.tsx'],
    });
    expect(dupResult.overallStatus).toBe('incomplete');
    expect(
      dupResult.gates.find((g) => g.id === 'five_stage_transitions')?.status,
    ).toBe('duplicate_gate_entry');
    expect(dupResult.warnings).toHaveLength(1);
    expect(dupResult.warnings[0]).toContain('Duplicate acceptance gate entries');

    const summary = formatJobSummary(dupResult, { strict: true });
    expect(summary).toContain('❌ Duplicate gate entry');

    // Two checked lines for Gate 2 must also fail as duplicate_gate_entry
    const doubleCheckedBody = `
## PM Acceptance Gates
- [x] **Gate 1 — 5-Stage Transitions**: Verified 5-stage transitions.
- [x] **Gate 2 — Flicker-Free 3D Orbit**: Verified 3D orbit smoke test.
- [x] **Gate 2 — WebGL Follow-up**: Verified WebGL orbit again.
- [x] **Gate 3 — Deadlock-Free Navigation**: Verified corridor pathfinding.
- [x] **Gate 4 — Zero Console Errors**: Verified 0 console errors.
`;
    const doubleResult = validatePrAcceptanceBody(doubleCheckedBody, {
      changedFiles: ['src/App.tsx'],
    });
    expect(doubleResult.overallStatus).toBe('incomplete');
    expect(
      doubleResult.gates.find((g) => g.id === 'flicker_free_3d_orbit')?.status,
    ).toBe('duplicate_gate_entry');
  });

  it('ignores ## Verification WebGL checkboxes when Gate 2 is missing from ## PM Acceptance Gates', async () => {
    const { validatePrAcceptanceBody } = await loadValidator();
    const body = `
## Summary
Update 3D camera damping.

## PM Acceptance Gates
- [x] **Gate 1 — 5-Stage Transitions**: Verified 5-stage transitions.
- [x] **Gate 3 — Deadlock-Free Navigation**: Verified corridor pathfinding.
- [x] **Gate 4 — Zero Console Errors**: Verified 0 console errors.

## Verification
- [x] \`npm run test:webgl\` (SwiftShader headless WebGL & 4-gate smoke)
`;
    const result = validatePrAcceptanceBody(body, {
      changedFiles: ['src/three/officeScene.ts'],
    });
    expect(result.overallStatus).toBe('incomplete');
    expect(
      result.gates.find((g) => g.id === 'flicker_free_3d_orbit')?.status,
    ).toBe('missing');
    expect(
      result.gates.find((g) => g.id === 'five_stage_transitions')?.status,
    ).toBe('passed');
    expect(
      result.gates.find((g) => g.id === 'deadlock_free_navigation')?.status,
    ).toBe('passed');
    expect(
      result.gates.find((g) => g.id === 'zero_console_errors')?.status,
    ).toBe('passed');
  });

  it('ignores checkboxes and headings inside backtick and tilde fenced code blocks', async () => {
    const { validatePrAcceptanceBody } = await loadValidator();
    const backtickBody = [
      '## Summary',
      'Example checklist:',
      '```markdown',
      '## PM Acceptance Gates',
      '- [x] **Gate 1 — 5-Stage Transitions**: Verified.',
      '- [x] **Gate 2 — Flicker-Free 3D Orbit**: Verified.',
      '- [x] **Gate 3 — Deadlock-Free Navigation**: Verified.',
      '- [x] **Gate 4 — Zero Console Errors**: Verified.',
      '```',
    ].join('\n');

    const backtickResult = validatePrAcceptanceBody(backtickBody);
    expect(backtickResult.overallStatus).toBe('incomplete');
    expect(backtickResult.gates.every((g) => g.status === 'missing')).toBe(true);
    expect(backtickResult.warnings.length).toBeGreaterThan(0);

    const tildeBody = [
      '## PM Acceptance Gates',
      '~~~md',
      '- [x] **Gate 1 — 5-Stage Transitions**: Verified.',
      '- [x] **Gate 2 — Flicker-Free 3D Orbit**: Verified.',
      '- [x] **Gate 3 — Deadlock-Free Navigation**: Verified.',
      '- [x] **Gate 4 — Zero Console Errors**: Verified.',
      '~~~',
    ].join('\n');

    const tildeResult = validatePrAcceptanceBody(tildeBody);
    expect(tildeResult.overallStatus).toBe('incomplete');
    expect(tildeResult.gates.every((g) => g.status === 'missing')).toBe(true);
    expect(tildeResult.warnings.length).toBeGreaterThan(0);
  });

  it('ignores checkboxes and headings inside single-line and multiline HTML comments', async () => {
    const { validatePrAcceptanceBody } = await loadValidator();
    const commentedSectionBody = `
## Summary
<!--
## PM Acceptance Gates
- [x] **Gate 1 — 5-Stage Transitions**: Verified.
- [x] **Gate 2 — Flicker-Free 3D Orbit**: Verified.
- [x] **Gate 3 — Deadlock-Free Navigation**: Verified.
- [x] **Gate 4 — Zero Console Errors**: Verified.
-->
`;
    const commentedSectionResult = validatePrAcceptanceBody(commentedSectionBody);
    expect(commentedSectionResult.overallStatus).toBe('incomplete');
    expect(
      commentedSectionResult.gates.every((g) => g.status === 'missing'),
    ).toBe(true);
    expect(commentedSectionResult.warnings.length).toBeGreaterThan(0);

    const inlineCommentedGatesBody = `
## PM Acceptance Gates
<!-- - [x] **Gate 1 — 5-Stage Transitions**: Verified. -->
<!-- - [x] **Gate 2 — Flicker-Free 3D Orbit**: Verified. -->
<!-- - [x] **Gate 3 — Deadlock-Free Navigation**: Verified. -->
<!-- - [x] **Gate 4 — Zero Console Errors**: Verified. -->
`;
    const inlineResult = validatePrAcceptanceBody(inlineCommentedGatesBody);
    expect(inlineResult.overallStatus).toBe('incomplete');
    expect(inlineResult.gates.every((g) => g.status === 'missing')).toBe(true);
  });

  it('does not let unchecked checkboxes in ## Summary shadow checked gates in ## PM Acceptance Gates', async () => {
    const { validatePrAcceptanceBody } = await loadValidator();
    const body = `
## Summary
- [ ] Follow up on navigation keyboard focus polish in a future PR

## PM Acceptance Gates
- [x] **Gate 1 — 5-Stage Transitions**: Verified 5-stage transitions.
- [x] **Gate 2 — Flicker-Free 3D Orbit**: Verified 3D orbit smoke test.
- [x] **Gate 3 — Deadlock-Free Navigation**: Verified corridor pathfinding.
- [x] **Gate 4 — Zero Console Errors**: Verified 0 console errors.

## Verification
- [ ] \`npm run test:webgl\`
`;
    const result = validatePrAcceptanceBody(body, {
      changedFiles: ['src/components/Office3DCanvas.tsx'],
    });
    expect(result.overallStatus).toBe('complete');
    expect(result.warnings).toHaveLength(0);
    expect(result.gates.every((g) => g.status === 'passed')).toBe(true);
  });

  it('marks all 4 gates missing with an actionable warning when ## PM Acceptance Gates is absent or empty', async () => {
    const { validatePrAcceptanceBody } = await loadValidator();
    const absentSectionResult = validatePrAcceptanceBody(`
## Summary
- [x] **Gate 1 — 5-Stage Transitions**: Verified.
- [x] **Gate 2 — Flicker-Free 3D Orbit**: Verified.
- [x] **Gate 3 — Deadlock-Free Navigation**: Verified.
- [x] **Gate 4 — Zero Console Errors**: Verified.
`);
    expect(absentSectionResult.isEmpty).toBe(false);
    expect(absentSectionResult.overallStatus).toBe('incomplete');
    expect(absentSectionResult.gates.every((g) => g.status === 'missing')).toBe(
      true,
    );
    expect(absentSectionResult.warnings[0]).toContain('## PM Acceptance Gates');

    const emptySectionResult = validatePrAcceptanceBody(`
## Summary
Update docs.

## PM Acceptance Gates

## Verification
- [x] \`npm test\`
`);
    expect(emptySectionResult.isEmpty).toBe(false);
    expect(emptySectionResult.overallStatus).toBe('incomplete');
    expect(emptySectionResult.gates.every((g) => g.status === 'missing')).toBe(
      true,
    );
    expect(emptySectionResult.warnings[0]).toContain('## PM Acceptance Gates');
  });

  it('handles empty or null PR bodies gracefully without throwing', async () => {
    const { validatePrAcceptanceBody } = await loadValidator();
    const emptyResult = validatePrAcceptanceBody('');
    expect(emptyResult.isEmpty).toBe(true);
    expect(emptyResult.overallStatus).toBe('incomplete');
    expect(emptyResult.gates).toHaveLength(4);
    expect(emptyResult.warnings.length).toBeGreaterThan(0);

    const nullResult = validatePrAcceptanceBody(null);
    expect(nullResult.isEmpty).toBe(true);
    expect(nullResult.overallStatus).toBe('incomplete');
  });

  it('enforces strict CLI exit codes and emits ::error:: annotations when incomplete', async () => {
    const { childProcess, path, cwd, execPath } = await loadNodeModules();
    const scriptPath = path.resolve(cwd, 'scripts/validate-pr-acceptance.mjs');

    // Strict mode fails (exit 1) with ::error:: when protected paths have N/A gates
    const failRun = childProcess.spawnSync(execPath, [scriptPath, '--strict'], {
      cwd,
      encoding: 'utf8',
      env: {
        PR_BODY: VALID_ALL_NA_BODY,
        PR_CHANGED_FILES: 'src/three/rigAdapter.ts\nREADME.md',
      },
    });
    expect(failRun.status).toBe(1);
    expect(failRun.stdout).toContain('::error::');
    expect(failRun.stdout).toContain('src/three/rigAdapter.ts');

    // Strict mode passes (exit 0) on docs-only PR with checked N/A rationales
    const passDocsRun = childProcess.spawnSync(execPath, [scriptPath, '--strict'], {
      cwd,
      encoding: 'utf8',
      env: {
        PR_BODY: VALID_ALL_NA_BODY,
        PR_CHANGED_FILES: 'README.md\ndocs/product-acceptance-gates.md',
      },
    });
    expect(passDocsRun.status).toBe(0);
    expect(passDocsRun.stdout).not.toContain('::error::');

    // Strict mode fails (exit 1) when newly protected build/data/routing paths have N/A gates
    const failNewProtectedRun = childProcess.spawnSync(
      execPath,
      [scriptPath, '--strict'],
      {
        cwd,
        encoding: 'utf8',
        env: {
          PR_BODY: VALID_ALL_NA_BODY,
          PR_CHANGED_FILES: 'vite.config.ts\npublic/_headers',
        },
      },
    );
    expect(failNewProtectedRun.status).toBe(1);
    expect(failNewProtectedRun.stdout).toContain('::error::');
    expect(failNewProtectedRun.stdout).toContain('vite.config.ts');

    // Strict mode fails (exit 1) when CI workflows, validator, types, or 3D scripts have N/A gates
    const failWorkflowRun = childProcess.spawnSync(
      execPath,
      [scriptPath, '--strict'],
      {
        cwd,
        encoding: 'utf8',
        env: {
          PR_BODY: VALID_ALL_NA_BODY,
          PR_CHANGED_FILES:
            '.github/workflows/ci.yml\nscripts/validate-pr-acceptance.mjs\nsrc/types/workflow.ts',
        },
      },
    );
    expect(failWorkflowRun.status).toBe(1);
    expect(failWorkflowRun.stdout).toContain('::error::');
    expect(failWorkflowRun.stdout).toContain('.github/workflows/ci.yml');

    // Strict mode fails (exit 1) on single-line multi-gate stuffing
    const failStuffedRun = childProcess.spawnSync(
      execPath,
      [scriptPath, '--strict'],
      {
        cwd,
        encoding: 'utf8',
        env: {
          PR_BODY:
            '## PM Acceptance Gates\n- [x] Verified 5-stage transitions, 3D orbit, navigation, and console.error.\n',
          PR_CHANGED_FILES: 'src/App.tsx',
        },
      },
    );
    expect(failStuffedRun.status).toBe(1);
    expect(failStuffedRun.stdout).toContain('::error::');
    expect(failStuffedRun.stdout).toContain('❌ Ambiguous (multi-gate line)');

    // Strict mode fails (exit 1) on duplicate gate entries
    const failDuplicateRun = childProcess.spawnSync(
      execPath,
      [scriptPath, '--strict'],
      {
        cwd,
        encoding: 'utf8',
        env: {
          PR_BODY: `${VALID_ALL_CHECKED_BODY}\n- [ ] **Gate 1 — 5-Stage Transitions**: Pending.\n`,
          PR_CHANGED_FILES: 'src/App.tsx',
        },
      },
    );
    expect(failDuplicateRun.status).toBe(1);
    expect(failDuplicateRun.stdout).toContain('::error::');
    expect(failDuplicateRun.stdout).toContain('❌ Duplicate gate entry');

    // Strict mode passes (exit 0) on protected-path PR with all 4 gates checked
    const passProtectedRun = childProcess.spawnSync(execPath, [scriptPath], {
      cwd,
      encoding: 'utf8',
      env: {
        PR_ACCEPTANCE_STRICT: 'true',
        PR_BODY: VALID_ALL_CHECKED_BODY,
        PR_CHANGED_FILES: 'src/App.tsx\npublic/models/characters/clara.glb',
      },
    });
    expect(passProtectedRun.status).toBe(0);
    expect(passProtectedRun.stdout).not.toContain('::error::');
  });

  it('ships valid GitHub issue templates, PR template, acceptance doc, and blocking CI workflows', async () => {
    const { fs, path, cwd } = await loadNodeModules();

    const featureSpec = fs.readFileSync(
      path.resolve(cwd, '.github/ISSUE_TEMPLATE/feature-spec.yml'),
      'utf8',
    );
    expect(featureSpec).toContain('name: 5-Stage Feature Specification');
    expect(featureSpec).toContain('five-stage-transitions');
    expect(featureSpec).toContain('scene-orbit-smoothness');
    expect(featureSpec).toContain('navigation-behavior');
    expect(featureSpec).toContain('console-error-expectations');
    expect(featureSpec).toContain('public/models/');
    expect(featureSpec).toContain('shared/');
    expect(featureSpec).toContain('npm run validate:characters');
    expect(featureSpec).toContain('npm run test:webgl');

    const issueConfig = fs.readFileSync(
      path.resolve(cwd, '.github/ISSUE_TEMPLATE/config.yml'),
      'utf8',
    );
    expect(issueConfig).toContain('blank_issues_enabled: true');

    const prTemplate = fs.readFileSync(
      path.resolve(cwd, '.github/PULL_REQUEST_TEMPLATE.md'),
      'utf8',
    );
    expect(prTemplate).toContain('Gate 1 — 5-Stage Transitions');
    expect(prTemplate).toContain('Gate 2 — Flicker-Free 3D Orbit');
    expect(prTemplate).toContain('Gate 3 — Deadlock-Free Navigation');
    expect(prTemplate).toContain('Gate 4 — Zero Console Errors');
    expect(prTemplate).toContain('npm run validate:characters');
    expect(prTemplate).toContain('public/models/');
    expect(prTemplate).toContain('shared/');

    const gatesDoc = fs.readFileSync(
      path.resolve(cwd, 'docs/product-acceptance-gates.md'),
      'utf8',
    );
    expect(gatesDoc).toContain('npm run test:webgl');
    expect(gatesDoc).toContain('npm run validate:characters');
    expect(gatesDoc).toContain('public/models/');
    expect(gatesDoc).toContain('shared/');
    expect(gatesDoc).toContain('pr-acceptance');
    expect(gatesDoc).toContain('N/A');
    expect(gatesDoc).toContain('src/config/');
    expect(gatesDoc).toContain('scripts/webgl-smoke.mjs');
    expect(gatesDoc).toContain('scripts/validate-character-glbs.mjs');

    // Standalone advisory workflow has been retired in favor of blocking CI job
    expect(
      fs.existsSync(path.resolve(cwd, '.github/workflows/pr-acceptance-check.yml')),
    ).toBe(false);

    const ciWorkflow = fs.readFileSync(
      path.resolve(cwd, '.github/workflows/ci.yml'),
      'utf8',
    );
    expect(ciWorkflow).toContain('workflow_call:');
    expect(ciWorkflow).toContain('workflow_dispatch:');
    expect(ciWorkflow).toContain(
      'types: [opened, edited, synchronize, reopened, ready_for_review]',
    );
    expect(ciWorkflow).toContain('pr-acceptance:');
    expect(ciWorkflow).toContain('pull-requests: read');
    expect(ciWorkflow).toContain('scripts/validate-pr-acceptance.mjs --strict');
    expect(ciWorkflow).toContain('npm run validate:characters');
    expect(ciWorkflow).toContain('Verify entry CSS bundle raw size (< 70 KiB)');
    expect(ciWorkflow).toContain('CSS_LIMIT_BYTES=71680');
    expect(ciWorkflow).toContain('timeout-minutes:');

    const autoMergeWorkflow = fs.readFileSync(
      path.resolve(cwd, '.github/workflows/auto-merge.yml'),
      'utf8',
    );
    expect(autoMergeWorkflow).toContain('group: auto-merge-main');
    expect(autoMergeWorkflow).toContain('cancel-in-progress: false');
    expect(autoMergeWorkflow).toContain('update-branch');
    expect(autoMergeWorkflow).toContain('post-merge-ci:');
    expect(autoMergeWorkflow).toContain('group: post-merge-ci-');
    expect(autoMergeWorkflow).toContain('gh workflow run ci.yml');
    expect(autoMergeWorkflow).toContain('--ref main');
    expect(autoMergeWorkflow).toContain('schedule:');
    expect(autoMergeWorkflow).not.toContain('uses: ./.github/workflows/ci.yml');
    // Concurrency must be scoped to jobs rather than workflow top level
    expect(autoMergeWorkflow).not.toMatch(/^concurrency:/m);
  });

  it('disallows N/A gates for PRs touching src/config/, CI workflows, or QA/validator scripts and validates real PR template cleanly', async () => {
    const { validatePrAcceptanceBody, getMatchedProtectedPaths } =
      await loadValidator();
    const { fs, path, cwd } = await loadNodeModules();

    for (const file of [
      'src/config/features.ts',
      '.github/workflows/ci.yml',
      '.github/workflows/auto-merge.yml',
      'scripts/validate-pr-acceptance.mjs',
      'scripts/webgl-smoke.mjs',
      'scripts/validate-character-glbs.mjs',
      'scripts/optimize-character-glbs.mjs',
      'src/types/workflow.ts',
    ]) {
      expect(getMatchedProtectedPaths([file])).toEqual([file]);
      const result = validatePrAcceptanceBody(VALID_ALL_NA_BODY, {
        changedFiles: [file],
      });
      expect(result.overallStatus).toBe('incomplete');
      expect(result.matchedProtectedPaths).toEqual([file]);
      expect(
        result.gates.every((g) => g.status === 'na_disallowed_for_paths'),
      ).toBe(true);
    }

    // Checking all 4 gates in .github/PULL_REQUEST_TEMPLATE.md must satisfy strict 1-to-1 matching
    const prTemplate = fs.readFileSync(
      path.resolve(cwd, '.github/PULL_REQUEST_TEMPLATE.md'),
      'utf8',
    );
    const checkedTemplate = prTemplate.replace(/- \[ \] \*\*Gate /g, '- [x] **Gate ');
    const templateResult = validatePrAcceptanceBody(checkedTemplate, {
      changedFiles: ['scripts/validate-pr-acceptance.mjs'],
    });
    expect(templateResult.overallStatus).toBe('complete');
    expect(templateResult.gates.every((g) => g.status === 'passed')).toBe(true);
  });
});
