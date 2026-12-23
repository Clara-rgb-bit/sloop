import { describe, expect, it } from 'vitest';

interface GateResult {
  id: string;
  label: string;
  status: 'passed' | 'na' | 'na_missing_rationale' | 'unchecked' | 'missing';
  detail: string;
}

interface ValidationResult {
  isEmpty: boolean;
  overallStatus: 'complete' | 'incomplete';
  gates: GateResult[];
  warnings: string[];
}

interface ValidatorModule {
  validatePrAcceptanceBody(rawBody: string | null | undefined): ValidationResult;
  formatJobSummary(result: ValidationResult): string;
}

interface MinimalFs {
  readFileSync(filePath: string, encoding: string): string;
}

interface MinimalPath {
  resolve(...paths: string[]): string;
}

async function loadValidator(): Promise<ValidatorModule> {
  const specifier = '../../scripts/validate-pr-acceptance.mjs';
  return (await import(/* @vite-ignore */ specifier)) as ValidatorModule;
}

async function loadNodeFsAndPath(): Promise<{
  fs: MinimalFs;
  path: MinimalPath;
  cwd: string;
}> {
  const fsSpecifier = 'node:fs';
  const pathSpecifier = 'node:path';
  const [fs, path] = (await Promise.all([
    import(/* @vite-ignore */ fsSpecifier),
    import(/* @vite-ignore */ pathSpecifier),
  ])) as [MinimalFs, MinimalPath];
  const proc = (globalThis as { process?: { cwd?: () => string } }).process;
  const cwd = proc?.cwd?.() ?? '.';
  return { fs, path, cwd };
}

describe('PR acceptance validator (scripts/validate-pr-acceptance.mjs)', () => {
  it('passes when all 4 PM acceptance gates are checked', async () => {
    const { validatePrAcceptanceBody, formatJobSummary } = await loadValidator();
    const body = `
## Summary
Implement Step 5 UX cleanup.

## PM Acceptance Gates
- [x] **Gate 1 — 5-Stage Transitions**: Verified 5-stage transitions.
- [x] **Gate 2 — Flicker-Free 3D Orbit**: Verified 3D orbit smoke test.
- [x] **Gate 3 — Deadlock-Free Navigation**: Verified corridor pathfinding.
- [x] **Gate 4 — Zero Console Errors**: Verified 0 console errors.
`;

    const result = validatePrAcceptanceBody(body);
    expect(result.isEmpty).toBe(false);
    expect(result.overallStatus).toBe('complete');
    expect(result.warnings).toHaveLength(0);
    expect(result.gates.every((g) => g.status === 'passed')).toBe(true);

    const summary = formatJobSummary(result);
    expect(summary).toContain('All 4 PM acceptance gates are satisfied.');
    expect(summary).toContain('✅ Checked');
  });

  it('warns on partial completion (unchecked or missing gates)', async () => {
    const { validatePrAcceptanceBody, formatJobSummary } = await loadValidator();
    const body = `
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

    const summary = formatJobSummary(result);
    expect(summary).toContain('non-blocking');
    expect(summary).toContain('⚠️ Unchecked');
    expect(summary).toContain('⚠️ Missing');
  });

  it('accepts N/A exemptions with rationale and warns when N/A lacks a rationale', async () => {
    const { validatePrAcceptanceBody } = await loadValidator();
    const validNaBody = `
- [x] **Gate 1 — 5-Stage Transitions**: N/A — docs-only change
- [x] **Gate 2 — Flicker-Free 3D Orbit**: N/A (workflow YAML only)
- [x] **Gate 3 — Deadlock-Free Navigation**: N/A: no navigation edits
- [x] **Gate 4 — Zero Console Errors**: N/A — no runtime code modified
`;
    const validResult = validatePrAcceptanceBody(validNaBody);
    expect(validResult.overallStatus).toBe('complete');
    expect(validResult.warnings).toHaveLength(0);
    expect(validResult.gates.every((g) => g.status === 'na')).toBe(true);

    const bareNaBody = `
- [x] **Gate 1 — 5-Stage Transitions**: N/A
- [x] **Gate 2 — Flicker-Free 3D Orbit**: Verified.
- [x] **Gate 3 — Deadlock-Free Navigation**: Verified.
- [x] **Gate 4 — Zero Console Errors**: Verified.
`;
    const bareResult = validatePrAcceptanceBody(bareNaBody);
    expect(bareResult.overallStatus).toBe('incomplete');
    expect(
      bareResult.gates.find((g) => g.id === 'five_stage_transitions')?.status,
    ).toBe('na_missing_rationale');
    expect(bareResult.warnings).toHaveLength(1);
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

  it('ships valid GitHub issue templates, PR template, acceptance doc, and advisory workflow', async () => {
    const { fs, path, cwd } = await loadNodeFsAndPath();

    const featureSpec = fs.readFileSync(
      path.resolve(cwd, '.github/ISSUE_TEMPLATE/feature-spec.yml'),
      'utf8',
    );
    expect(featureSpec).toContain('name: 5-Stage Feature Specification');
    expect(featureSpec).toContain('five-stage-transitions');
    expect(featureSpec).toContain('scene-orbit-smoothness');
    expect(featureSpec).toContain('navigation-behavior');
    expect(featureSpec).toContain('console-error-expectations');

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

    const gatesDoc = fs.readFileSync(
      path.resolve(cwd, 'docs/product-acceptance-gates.md'),
      'utf8',
    );
    expect(gatesDoc).toContain('npm run test:webgl');
    expect(gatesDoc).toContain('N/A');

    const workflow = fs.readFileSync(
      path.resolve(cwd, '.github/workflows/pr-acceptance-check.yml'),
      'utf8',
    );
    expect(workflow).toContain('pull_request:');
    expect(workflow).toContain('contents: read');
    expect(workflow).toContain('pull-requests: read');
    expect(workflow).toContain('scripts/validate-pr-acceptance.mjs');
  });
});
