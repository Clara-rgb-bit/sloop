import { describe, expect, it } from 'vitest';
import { PERMANENT_LOOP_IDS } from '../../shared/loopRoster';
import { SEED_TASKS } from '../data/seedData';
import { DEMO_GITHUB_SNAPSHOT } from '../services/github';
import { DEPARTMENT_SUMMON_SCRIPT_POOLS } from '../three/handoffDialogue';
import { STORAGE_KEY, USER_TASKS_STORAGE_KEY } from '../utils/storage';

interface MinimalFs {
  readFileSync(filePath: string, encoding: string): string;
}

interface MinimalPath {
  resolve(...paths: string[]): string;
}

interface PrValidatorModule {
  PROTECTED_PATH_PREFIXES: string[];
}

interface CharacterGlbValidatorModule {
  FLAGSHIP_CHARACTER_FILES: string[];
}

async function loadNodeModules(): Promise<{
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
  return { fs, path, cwd: proc?.cwd?.() ?? '.' };
}

async function loadScriptConstants(): Promise<{
  protectedPathPrefixes: string[];
  flagshipCharacterFiles: string[];
}> {
  const prValidatorSpecifier = '../../scripts/validate-pr-acceptance.mjs';
  const glbValidatorSpecifier = '../../scripts/validate-character-glbs.mjs';
  const [prValidator, glbValidator] = (await Promise.all([
    import(/* @vite-ignore */ prValidatorSpecifier),
    import(/* @vite-ignore */ glbValidatorSpecifier),
  ])) as [PrValidatorModule, CharacterGlbValidatorModule];
  return {
    protectedPathPrefixes: prValidator.PROTECTED_PATH_PREFIXES,
    flagshipCharacterFiles: glbValidator.FLAGSHIP_CHARACTER_FILES,
  };
}

const RETIRED_COPY_PATTERNS: readonly RegExp[] = [
  /\b7[\s-]*loop/i,
  /\b7\/7\b/,
  /command\s+palette/i,
  /命令面板/,
  /\bconstellation\b/i,
  /星图/,
  /\b200\s*KiB\b/i,
];

function extractCiLimitKiB(ciWorkflowContent: string): number {
  const match = ciWorkflowContent.match(/LIMIT_BYTES=(\d+)/);
  if (!match) {
    throw new Error('Could not find LIMIT_BYTES in .github/workflows/ci.yml');
  }
  const limitBytes = Number(match[1]);
  return Math.round(limitBytes / 1024);
}

function findBudgetDrift(content: string, expectedKiB: number): string[] {
  const issues: string[] = [];
  const expectedPattern = new RegExp(`<\\s*${expectedKiB}\\s*KiB\\s*\`?\\s*gzip`, 'i');
  if (!expectedPattern.test(content)) {
    issues.push(`missing "< ${expectedKiB} KiB" gzip budget`);
  }
  if (/\b200\s*KiB\b/i.test(content)) {
    issues.push('contains stale 200 KiB budget');
  }
  return issues;
}

function findMissingProtectedPaths(
  content: string,
  protectedPaths: readonly string[],
): string[] {
  return protectedPaths.filter((prefix) => !content.includes(prefix));
}

function findGlbDocDrift(
  content: string,
  flagshipFiles: readonly string[],
): string[] {
  const issues: string[] = [];
  const expectedCountPattern = new RegExp(
    `\\b${flagshipFiles.length}\\s+flagship\\b`,
    'i',
  );
  if (!expectedCountPattern.test(content)) {
    issues.push(`missing "${flagshipFiles.length} flagship" GLB count`);
  }
  for (const fileName of flagshipFiles) {
    if (!content.includes(fileName)) {
      issues.push(`missing flagship character GLB "${fileName}"`);
    }
  }
  const requiredInvariants: readonly [string, RegExp][] = [
    ['11/11 GLB rigs', /11\/11\s+GLB\s+rigs/i],
    ['0 handheld mugs', /0\s+handheld\s+mugs/i],
    ['no solo talking gestures', /no\s+solo\s+talking\s+gestures/i],
    ['seated hand grounding', /seated\s+hand\s+grounding/i],
    ['0 compact overhead badges', /0\s+compact\s+overhead\s+badges/i],
  ];
  for (const [label, pattern] of requiredInvariants) {
    if (!pattern.test(content)) {
      issues.push(`missing visual invariant "${label}"`);
    }
  }
  return issues;
}

function findRetiredCopyViolations(content: string): string[] {
  return RETIRED_COPY_PATTERNS.filter((re) => re.test(content)).map((re) =>
    re.toString(),
  );
}

describe('Automated CI spec, template & demo copy drift guard', () => {
  it('keeps PR template, issue form, README, and acceptance gates aligned with CI limits, protected paths, GLB roster, and loop count', async () => {
    const { fs, path, cwd } = await loadNodeModules();
    const { protectedPathPrefixes, flagshipCharacterFiles } =
      await loadScriptConstants();

    const ciWorkflow = fs.readFileSync(
      path.resolve(cwd, '.github/workflows/ci.yml'),
      'utf8',
    );
    const limitKiB = extractCiLimitKiB(ciWorkflow);
    expect(limitKiB).toBe(100);
    expect(flagshipCharacterFiles.length).toBeGreaterThanOrEqual(11);
    expect(PERMANENT_LOOP_IDS.length).toBe(8);

    const prTemplate = fs.readFileSync(
      path.resolve(cwd, '.github/PULL_REQUEST_TEMPLATE.md'),
      'utf8',
    );
    expect(findBudgetDrift(prTemplate, limitKiB)).toEqual([]);
    expect(findMissingProtectedPaths(prTemplate, protectedPathPrefixes)).toEqual(
      [],
    );

    const featureSpec = fs.readFileSync(
      path.resolve(cwd, '.github/ISSUE_TEMPLATE/feature-spec.yml'),
      'utf8',
    );
    expect(findBudgetDrift(featureSpec, limitKiB)).toEqual([]);
    expect(
      findMissingProtectedPaths(featureSpec, protectedPathPrefixes),
    ).toEqual([]);
    expect(featureSpec).toContain('Stitch Loop');
    expect(featureSpec).not.toMatch(/\bSloop\b/);
    expect(featureSpec).not.toContain('Ctrl+K');

    const readme = fs.readFileSync(path.resolve(cwd, 'README.md'), 'utf8');
    expect(findBudgetDrift(readme, limitKiB)).toEqual([]);
    expect(findMissingProtectedPaths(readme, protectedPathPrefixes)).toEqual([]);
    expect(readme).toContain('Stitch Loop');
    expect(readme).toContain(STORAGE_KEY);
    expect(readme).toContain(USER_TASKS_STORAGE_KEY);
    expect(readme).toContain(`${PERMANENT_LOOP_IDS.length} 个常驻 Loop`);

    const gatesDoc = fs.readFileSync(
      path.resolve(cwd, 'docs/product-acceptance-gates.md'),
      'utf8',
    );
    expect(findBudgetDrift(gatesDoc, limitKiB)).toEqual([]);
    expect(findMissingProtectedPaths(gatesDoc, protectedPathPrefixes)).toEqual(
      [],
    );
    expect(findGlbDocDrift(gatesDoc, flagshipCharacterFiles)).toEqual([]);
    expect(gatesDoc).toContain('Stitch Loop');
  });

  it('ensures offline seed data, DEMO_GITHUB_SNAPSHOT, and office dialogue have zero retired copy and match live CI budget & roster', async () => {
    const { fs, path, cwd } = await loadNodeModules();
    const ciWorkflow = fs.readFileSync(
      path.resolve(cwd, '.github/workflows/ci.yml'),
      'utf8',
    );
    const limitKiB = extractCiLimitKiB(ciWorkflow);
    const loopCount = PERMANENT_LOOP_IDS.length;

    const serializedSeedTasks = JSON.stringify(SEED_TASKS);
    expect(findRetiredCopyViolations(serializedSeedTasks)).toEqual([]);
    expect(serializedSeedTasks).toContain(`${loopCount}/${loopCount}`);

    const serializedDemoSnapshot = JSON.stringify(DEMO_GITHUB_SNAPSHOT);
    expect(findRetiredCopyViolations(serializedDemoSnapshot)).toEqual([]);
    expect(serializedDemoSnapshot).toContain('AI Office');
    expect(serializedDemoSnapshot).not.toMatch(/bento|dark interactive|7-loop|8-loop/i);

    const perfDialogue = JSON.stringify(
      DEPARTMENT_SUMMON_SCRIPT_POOLS['6q03Q_Kh-H4'] ?? [],
    );
    expect(findRetiredCopyViolations(perfDialogue)).toEqual([]);
    expect(perfDialogue).toContain(`${limitKiB} KiB`);
  });

  it('fails drift-guard checks when fixtures inject stale budgets, missing protected paths, wrong GLB counts, or retired copy', async () => {
    const { protectedPathPrefixes, flagshipCharacterFiles } =
      await loadScriptConstants();

    // Stale budget fixture
    expect(
      findBudgetDrift('- [ ] `npm run build` (entry JS `< 200 KiB` gzip)', 100),
    ).toEqual([
      'missing "< 100 KiB" gzip budget',
      'contains stale 200 KiB budget',
    ]);

    // Missing protected path fixture
    const incompleteProtectedDoc = protectedPathPrefixes
      .filter((p) => p !== 'vite.config.ts')
      .join(', ');
    expect(
      findMissingProtectedPaths(incompleteProtectedDoc, protectedPathPrefixes),
    ).toEqual(['vite.config.ts']);

    // Wrong GLB count & missing invariants fixture
    const staleGlbDoc =
      'All 5 flagship character GLBs load cleanly (clara.glb only).';
    const glbIssues = findGlbDocDrift(staleGlbDoc, flagshipCharacterFiles);
    expect(glbIssues).toContain(
      `missing "${flagshipCharacterFiles.length} flagship" GLB count`,
    );
    expect(glbIssues).toContain('missing flagship character GLB "ops.glb"');
    expect(glbIssues).toContain('missing visual invariant "0 handheld mugs"');

    // Retired copy fixture
    const staleCopy =
      '7-loop constellation command palette 7/7 命令面板 星图 200 KiB';
    expect(findRetiredCopyViolations(staleCopy)).toHaveLength(
      RETIRED_COPY_PATTERNS.length,
    );
  });
});
