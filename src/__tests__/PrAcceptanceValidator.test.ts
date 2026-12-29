import { describe, expect, it } from 'vitest';

interface GateResult {
  id: string;
  label: string;
  status:
    | 'passed'
    | 'na'
    | 'na_missing_rationale'
    | 'na_disallowed_for_paths'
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
  PROTECTED_PATH_PREFIXES: string[];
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
Documentation and workflow updates only.

## PM Acceptance Gates
- [x] **Gate 1 — 5-Stage Transitions**: N/A — docs-only change
- [x] **Gate 2 — Flicker-Free 3D Orbit**: N/A (workflow YAML only)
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

  it('accepts checked N/A exemptions with rationale on docs/workflow-only PRs and rejects bare N/A', async () => {
    const { validatePrAcceptanceBody } = await loadValidator();
    const validResult = validatePrAcceptanceBody(VALID_ALL_NA_BODY, {
      changedFiles: ['README.md', 'docs/product-acceptance-gates.md', '.github/workflows/ci.yml'],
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

  it('rejects N/A gates when any protected UI/3D/model/data/routing/build/shared path is modified', async () => {
    const { validatePrAcceptanceBody, formatJobSummary, PROTECTED_PATH_PREFIXES } =
      await loadValidator();

    expect(PROTECTED_PATH_PREFIXES).toEqual([
      'src/components/',
      'src/three/',
      'src/styles/',
      'src/App.tsx',
      'src/services/',
      'src/hooks/',
      'public/models/',
      'shared/',
      'functions/',
      'index.html',
      'src/main.tsx',
      'src/data/',
      'src/utils/',
      'src/config/',
      'public/_headers',
      'public/_routes.json',
      'public/workflow-state.json',
      'vite.config.ts',
      'package.json',
      'scripts/webgl-smoke.mjs',
      'scripts/validate-character-glbs.mjs',
    ]);

    const protectedSamples = [
      'src/components/Office3DCanvas.tsx',
      'src/three/rigAdapter.ts',
      'src/styles/app.css',
      'src/App.tsx',
      'src/services/workflowState.ts',
      'src/hooks/useWorkflowEngine.ts',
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
    ];

    for (const samplePath of protectedSamples) {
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

  it('disallows N/A gates for PRs touching src/config/ or QA validation scripts', async () => {
    const { validatePrAcceptanceBody, PROTECTED_PATH_PREFIXES } = await loadValidator();
    expect(PROTECTED_PATH_PREFIXES).toContain('src/config/');
    expect(PROTECTED_PATH_PREFIXES).toContain('scripts/webgl-smoke.mjs');
    expect(PROTECTED_PATH_PREFIXES).toContain('scripts/validate-character-glbs.mjs');

    for (const file of [
      'src/config/features.ts',
      'scripts/webgl-smoke.mjs',
      'scripts/validate-character-glbs.mjs',
    ]) {
      const result = validatePrAcceptanceBody(VALID_ALL_NA_BODY, {
        changedFiles: [file],
      });
      expect(result.overallStatus).toBe('incomplete');
      expect(result.matchedProtectedPaths).toEqual([file]);
      expect(result.gates.every((g) => g.status === 'na_disallowed_for_paths')).toBe(true);
    }
  });
});
