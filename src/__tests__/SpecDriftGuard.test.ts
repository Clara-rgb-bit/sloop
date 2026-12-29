import { describe, expect, it } from 'vitest';
import {
  PERMANENT_LOOP_IDS,
  PERMANENT_LOOP_ROSTER,
  TEMP_COLLABORATOR_ROSTER,
  type PermanentLoopRosterEntry,
} from '../../shared/loopRoster';
import { SHOW_GITHUB_UI } from '../config/features';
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
  NA_EXEMPT_PATH_PREFIXES: string[];
}

interface CharacterGlbValidatorModule {
  FLAGSHIP_CHARACTER_FILES: string[];
  FURNITURE_GLB_FILES: string[];
  MAX_FURNITURE_BYTES: number;
  MAX_FURNITURE_TRIANGLES: number;
  MAX_FURNITURE_TEXTURE_DIMENSION: number;
  MAX_TOTAL_MODELS_BYTES: number;
}

interface FurnitureBudgets {
  maxFurnitureKiB: number;
  maxFurnitureTriangles: number;
  maxFurnitureTexturePx: number;
  maxTotalModelsMiB: number;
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
  naExemptPathPrefixes: string[];
  flagshipCharacterFiles: string[];
  furnitureGlbFiles: string[];
  furnitureBudgets: FurnitureBudgets;
}> {
  const prValidatorSpecifier = '../../scripts/validate-pr-acceptance.mjs';
  const glbValidatorSpecifier = '../../scripts/validate-character-glbs.mjs';
  const [prValidator, glbValidator] = (await Promise.all([
    import(/* @vite-ignore */ prValidatorSpecifier),
    import(/* @vite-ignore */ glbValidatorSpecifier),
  ])) as [PrValidatorModule, CharacterGlbValidatorModule];
  return {
    naExemptPathPrefixes: prValidator.NA_EXEMPT_PATH_PREFIXES,
    flagshipCharacterFiles: glbValidator.FLAGSHIP_CHARACTER_FILES,
    furnitureGlbFiles: glbValidator.FURNITURE_GLB_FILES,
    furnitureBudgets: {
      maxFurnitureKiB: Math.round(glbValidator.MAX_FURNITURE_BYTES / 1024),
      maxFurnitureTriangles: glbValidator.MAX_FURNITURE_TRIANGLES,
      maxFurnitureTexturePx: glbValidator.MAX_FURNITURE_TEXTURE_DIMENSION,
      maxTotalModelsMiB: Number(
        (glbValidator.MAX_TOTAL_MODELS_BYTES / (1024 * 1024)).toFixed(1),
      ),
    },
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
  const match = ciWorkflowContent.match(/(?<![A-Z_])LIMIT_BYTES=(\d+)/);
  if (!match) {
    throw new Error('Could not find LIMIT_BYTES in .github/workflows/ci.yml');
  }
  const limitBytes = Number(match[1]);
  return Math.round(limitBytes / 1024);
}

function extractCiCssLimitKiB(ciWorkflowContent: string): number {
  const match = ciWorkflowContent.match(/CSS_LIMIT_BYTES=(\d+)/);
  if (!match) {
    throw new Error('Could not find CSS_LIMIT_BYTES in .github/workflows/ci.yml');
  }
  const limitBytes = Number(match[1]);
  return Math.round(limitBytes / 1024);
}

function extractCiHasReadyForReview(ciWorkflowContent: string): boolean {
  return /types:\s*\[[^\]]*\bready_for_review\b[^\]]*\]/.test(ciWorkflowContent);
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

function findCssBudgetDrift(content: string, expectedCssKiB: number): string[] {
  const issues: string[] = [];
  const expectedPattern = new RegExp(
    `<\\s*${expectedCssKiB}\\s*KiB\\s*\`?\\s*raw`,
    'i',
  );
  if (!expectedPattern.test(content)) {
    issues.push(`missing "< ${expectedCssKiB} KiB" raw CSS budget`);
  }
  return issues;
}

function findMissingNaExemptPaths(
  content: string,
  naExemptPaths: readonly string[],
): string[] {
  return naExemptPaths.filter((prefix) => !content.includes(prefix));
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

function findFurnitureGlbDocDrift(
  content: string,
  furnitureFiles: readonly string[],
  budgets: FurnitureBudgets,
): string[] {
  const issues: string[] = [];
  for (const fileName of furnitureFiles) {
    if (!content.includes(fileName)) {
      issues.push(`missing furniture GLB "${fileName}"`);
    }
  }
  const triFormatted = budgets.maxFurnitureTriangles.toLocaleString('en-US');
  const requiredChecks: readonly [string, RegExp][] = [
    [
      `${budgets.maxFurnitureKiB} KiB furniture size budget`,
      new RegExp(`\\b${budgets.maxFurnitureKiB}\\s*KiB\\b`, 'i'),
    ],
    [
      `${triFormatted} furniture triangle budget`,
      new RegExp(`\\b${triFormatted.replace(',', ',?')}\\b`),
    ],
    [
      `${budgets.maxFurnitureTexturePx}px furniture texture budget`,
      new RegExp(`\\b${budgets.maxFurnitureTexturePx}\\s*px\\b`, 'i'),
    ],
    [
      `${budgets.maxTotalModelsMiB} MiB total models budget`,
      new RegExp(`\\b${budgets.maxTotalModelsMiB}\\s*MiB\\b`, 'i'),
    ],
    [
      'multi-angle close-up 3D visual check',
      /(multi-angle\s+close-up|多角度特写)/i,
    ],
  ];
  for (const [label, pattern] of requiredChecks) {
    if (!pattern.test(content)) {
      issues.push(`missing "${label}"`);
    }
  }
  return issues;
}

function findNeutralityDocDrift(content: string): string[] {
  const issues: string[] = [];
  if (!/SHOW_GITHUB_UI\s*=\s*false/.test(content)) {
    issues.push('missing "SHOW_GITHUB_UI=false" neutrality rule');
  }
  if (!/\bAI\s+Office\b/.test(content)) {
    issues.push('missing "AI Office" branding');
  }
  return issues;
}

function findReadmeWorkflowAndRosterDrift(
  readmeContent: string,
  expectedRosterCodes: readonly string[],
): string[] {
  const issues: string[] = [];
  if (!readmeContent.includes('ready_for_review')) {
    issues.push('missing "ready_for_review" PR trigger');
  }
  if (!readmeContent.includes('gh workflow run ci.yml --ref main')) {
    issues.push('missing "gh workflow run ci.yml --ref main" post-merge CI dispatch');
  }
  if (/workflow_call.*post-merge-ci|post-merge-ci.*workflow_call/i.test(readmeContent)) {
    issues.push('contains stale "workflow_call" claim for post-merge-ci');
  }
  if (readmeContent.includes('GitHub 仓库入口')) {
    issues.push('contains stale hidden GitHub navbar link description');
  }
  for (const code of expectedRosterCodes) {
    if (!readmeContent.includes(`\`${code}\``)) {
      issues.push(`missing employee code "${code}"`);
    }
  }
  return issues;
}

function findRosterStaticJsMetricDrift(
  roster: readonly Pick<PermanentLoopRosterEntry, 'loopId' | 'metrics'>[],
  jsLimitKiB: number,
): string[] {
  const issues: string[] = [];
  for (const entry of roster) {
    for (const metric of entry.metrics) {
      if (!/JS\s*体积/i.test(metric.label)) continue;
      const numericMatch = metric.value.match(/(\d+(?:\.\d+)?)\s*(KiB|KB)/i);
      if (!numericMatch) {
        issues.push(
          `loop ${entry.loopId} metric "${metric.label}" has unparseable JS size "${metric.value}"`,
        );
        continue;
      }
      const sizeValue = Number(numericMatch[1]);
      if (sizeValue >= jsLimitKiB) {
        issues.push(
          `loop ${entry.loopId} metric "${metric.label}" (${metric.value}) exceeds CI JS budget (< ${jsLimitKiB} KiB)`,
        );
      }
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
  it('keeps PR template, issue form, README, and acceptance gates aligned with live CI budgets, fail-closed N/A allowlist, character+furniture GLBs, neutrality, workflow dispatch, and 001-011 roster', async () => {
    const { fs, path, cwd } = await loadNodeModules();
    const {
      naExemptPathPrefixes,
      flagshipCharacterFiles,
      furnitureGlbFiles,
      furnitureBudgets,
    } = await loadScriptConstants();

    const ciWorkflow = fs.readFileSync(
      path.resolve(cwd, '.github/workflows/ci.yml'),
      'utf8',
    );
    const autoMergeWorkflow = fs.readFileSync(
      path.resolve(cwd, '.github/workflows/auto-merge.yml'),
      'utf8',
    );
    const limitKiB = extractCiLimitKiB(ciWorkflow);
    const cssLimitKiB = extractCiCssLimitKiB(ciWorkflow);
    expect(limitKiB).toBe(100);
    expect(cssLimitKiB).toBe(70);
    expect(extractCiHasReadyForReview(ciWorkflow)).toBe(true);
    expect(autoMergeWorkflow).toContain('gh workflow run ci.yml');
    expect(autoMergeWorkflow).toContain('--ref main');
    expect(SHOW_GITHUB_UI).toBe(false);

    expect(flagshipCharacterFiles.length).toBeGreaterThanOrEqual(11);
    expect(furnitureGlbFiles.length).toBe(5);
    expect(PERMANENT_LOOP_IDS.length).toBe(8);

    const allRosterCodes = [
      ...PERMANENT_LOOP_ROSTER.map((entry) => entry.employeeCode),
      ...TEMP_COLLABORATOR_ROSTER.map((entry) => entry.employeeCode),
    ];
    expect(allRosterCodes).toEqual([
      '001',
      '002',
      '003',
      '004',
      '005',
      '006',
      '007',
      '008',
      '009',
      '010',
      '011',
    ]);

    const prTemplate = fs.readFileSync(
      path.resolve(cwd, '.github/PULL_REQUEST_TEMPLATE.md'),
      'utf8',
    );
    expect(findBudgetDrift(prTemplate, limitKiB)).toEqual([]);
    expect(findCssBudgetDrift(prTemplate, cssLimitKiB)).toEqual([]);
    expect(findMissingNaExemptPaths(prTemplate, naExemptPathPrefixes)).toEqual(
      [],
    );
    expect(
      findFurnitureGlbDocDrift(prTemplate, furnitureGlbFiles, furnitureBudgets),
    ).toEqual([]);
    expect(findNeutralityDocDrift(prTemplate)).toEqual([]);

    const featureSpec = fs.readFileSync(
      path.resolve(cwd, '.github/ISSUE_TEMPLATE/feature-spec.yml'),
      'utf8',
    );
    expect(findBudgetDrift(featureSpec, limitKiB)).toEqual([]);
    expect(findCssBudgetDrift(featureSpec, cssLimitKiB)).toEqual([]);
    expect(
      findMissingNaExemptPaths(featureSpec, naExemptPathPrefixes),
    ).toEqual([]);
    expect(
      findFurnitureGlbDocDrift(featureSpec, furnitureGlbFiles, furnitureBudgets),
    ).toEqual([]);
    expect(findNeutralityDocDrift(featureSpec)).toEqual([]);
    expect(featureSpec).not.toMatch(/\bSloop\b/);
    expect(featureSpec).not.toContain('Ctrl+K');

    const readme = fs.readFileSync(path.resolve(cwd, 'README.md'), 'utf8');
    expect(findBudgetDrift(readme, limitKiB)).toEqual([]);
    expect(findCssBudgetDrift(readme, cssLimitKiB)).toEqual([]);
    expect(findMissingNaExemptPaths(readme, naExemptPathPrefixes)).toEqual([]);
    expect(
      findFurnitureGlbDocDrift(readme, furnitureGlbFiles, furnitureBudgets),
    ).toEqual([]);
    expect(findNeutralityDocDrift(readme)).toEqual([]);
    expect(
      findReadmeWorkflowAndRosterDrift(readme, allRosterCodes),
    ).toEqual([]);
    expect(readme).toContain(STORAGE_KEY);
    expect(readme).toContain(USER_TASKS_STORAGE_KEY);
    expect(readme).toContain(`${PERMANENT_LOOP_IDS.length} 个常驻 Loop`);

    const gatesDoc = fs.readFileSync(
      path.resolve(cwd, 'docs/product-acceptance-gates.md'),
      'utf8',
    );
    expect(findBudgetDrift(gatesDoc, limitKiB)).toEqual([]);
    expect(findCssBudgetDrift(gatesDoc, cssLimitKiB)).toEqual([]);
    expect(findMissingNaExemptPaths(gatesDoc, naExemptPathPrefixes)).toEqual(
      [],
    );
    expect(findGlbDocDrift(gatesDoc, flagshipCharacterFiles)).toEqual([]);
    expect(
      findFurnitureGlbDocDrift(gatesDoc, furnitureGlbFiles, furnitureBudgets),
    ).toEqual([]);
    expect(findNeutralityDocDrift(gatesDoc)).toEqual([]);
    expect(gatesDoc).toContain('ready_for_review');
  });

  it('ensures offline seed data, DEMO_GITHUB_SNAPSHOT, loopRoster metrics, and office dialogue have zero retired copy and match live CI budget & roster', async () => {
    const { fs, path, cwd } = await loadNodeModules();
    const ciWorkflow = fs.readFileSync(
      path.resolve(cwd, '.github/workflows/ci.yml'),
      'utf8',
    );
    const limitKiB = extractCiLimitKiB(ciWorkflow);
    const loopCount = PERMANENT_LOOP_IDS.length;

    expect(
      findRosterStaticJsMetricDrift(PERMANENT_LOOP_ROSTER, limitKiB),
    ).toEqual([]);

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

  it('fails drift-guard checks when fixtures inject stale budgets, missing CSS/furniture/neutrality rules, wrong dispatch wording, missing roster codes, or stale loopRoster JS metrics', async () => {
    const {
      naExemptPathPrefixes,
      flagshipCharacterFiles,
      furnitureGlbFiles,
      furnitureBudgets,
    } = await loadScriptConstants();

    // Stale JS budget fixture
    expect(
      findBudgetDrift('- [ ] `npm run build` (entry JS `< 200 KiB` gzip)', 100),
    ).toEqual([
      'missing "< 100 KiB" gzip budget',
      'contains stale 200 KiB budget',
    ]);

    // Missing CSS raw budget fixture
    expect(
      findCssBudgetDrift('- [ ] `npm run build` (entry JS `< 100 KiB` gzip)', 70),
    ).toEqual(['missing "< 70 KiB" raw CSS budget']);

    // Missing fail-closed N/A allowlist path fixture
    const incompleteAllowlistDoc = naExemptPathPrefixes
      .filter((p) => p !== '.github/PULL_REQUEST_TEMPLATE.md')
      .join(', ');
    expect(
      findMissingNaExemptPaths(incompleteAllowlistDoc, naExemptPathPrefixes),
    ).toEqual(['.github/PULL_REQUEST_TEMPLATE.md']);

    // Wrong character GLB count & missing invariants fixture
    const staleGlbDoc =
      'All 5 flagship character GLBs load cleanly (clara.glb only).';
    const glbIssues = findGlbDocDrift(staleGlbDoc, flagshipCharacterFiles);
    expect(glbIssues).toContain(
      `missing "${flagshipCharacterFiles.length} flagship" GLB count`,
    );
    expect(glbIssues).toContain('missing flagship character GLB "ops.glb"');
    expect(glbIssues).toContain('missing visual invariant "0 handheld mugs"');

    // Missing furniture GLBs, limits & multi-angle close-up check fixture
    const staleFurnitureDoc = 'Only glam-velvet-sofa.glb is documented.';
    const furnitureIssues = findFurnitureGlbDocDrift(
      staleFurnitureDoc,
      furnitureGlbFiles,
      furnitureBudgets,
    );
    expect(furnitureIssues).toContain('missing furniture GLB "mech-keyboard.glb"');
    expect(furnitureIssues).toContain('missing "300 KiB furniture size budget"');
    expect(furnitureIssues).toContain('missing "15,000 furniture triangle budget"');
    expect(furnitureIssues).toContain('missing "256px furniture texture budget"');
    expect(furnitureIssues).toContain('missing "4.5 MiB total models budget"');
    expect(furnitureIssues).toContain(
      'missing "multi-angle close-up 3D visual check"',
    );

    // Missing SHOW_GITHUB_UI=false / AI Office neutrality fixture
    expect(findNeutralityDocDrift('Stitch Loop dashboard with GitHub links')).toEqual([
      'missing "SHOW_GITHUB_UI=false" neutrality rule',
      'missing "AI Office" branding',
    ]);

    // Wrong workflow dispatch wording, missing ready_for_review, hidden navbar link, and missing roster codes
    const staleReadme =
      '顶部导航栏含 GitHub 仓库入口；合并后通过 workflow_call 触发 post-merge-ci；仅列举 `001`。';
    const readmeIssues = findReadmeWorkflowAndRosterDrift(staleReadme, [
      '001',
      '009',
      '011',
    ]);
    expect(readmeIssues).toContain('missing "ready_for_review" PR trigger');
    expect(readmeIssues).toContain(
      'missing "gh workflow run ci.yml --ref main" post-merge CI dispatch',
    );
    expect(readmeIssues).toContain(
      'contains stale "workflow_call" claim for post-merge-ci',
    );
    expect(readmeIssues).toContain(
      'contains stale hidden GitHub navbar link description',
    );
    expect(readmeIssues).toContain('missing employee code "009"');
    expect(readmeIssues).toContain('missing employee code "011"');

    // Stale shared/loopRoster.ts static JS metric fixture
    const staleRosterFixture = [
      {
        loopId: '6q03Q_Kh-H4',
        metrics: [{ label: '首屏 JS 体积', value: '118KB', trend: 'down' as const }],
      },
    ];
    expect(findRosterStaticJsMetricDrift(staleRosterFixture, 100)).toEqual([
      'loop 6q03Q_Kh-H4 metric "首屏 JS 体积" (118KB) exceeds CI JS budget (< 100 KiB)',
    ]);

    // Retired copy fixture
    const staleCopy =
      '7-loop constellation command palette 7/7 命令面板 星图 200 KiB';
    expect(findRetiredCopyViolations(staleCopy)).toHaveLength(
      RETIRED_COPY_PATTERNS.length,
    );
  });
});
