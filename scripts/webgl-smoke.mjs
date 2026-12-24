import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const FAILURE_ARTIFACT_DIR = path.join(REPO_ROOT, 'test-results', 'webgl-smoke');
const OPTIONAL_SCREENSHOT_DIR = process.env.WEBGL_SMOKE_SCREENSHOT_DIR?.trim() || '';

const DETERMINISTIC_NOW_ISO = '2026-06-01T12:00:00.000Z';

const FIXTURE_WORKFLOW_RESPONSE = {
  stage: 'pr_review',
  stageLabel: '提交 PR 与代码审查',
  department: '研发工程部 · 质量保障部',
  lifecyclePhase: 'working',
  requirementId: 'SL-480',
  requirementTitle: 'Headless WebGL Smoke & Orbit Stability Verification',
  prNumber: 48,
  runId: 9048,
  ciStatus: 'passing',
  activeRoles: ['clara', 'dev-lead', 'qa-lead'],
  broadcast: '正在验证 3D 虚拟办公室 WebGL 渲染与轨道交互稳定性',
  updatedAt: DETERMINISTIC_NOW_ISO,
  source: 'live_github',
};

const FIXTURE_GITHUB_PULLS = [
  {
    number: 48,
    title: 'perf(webgl): harden WebGL lifecycle and orbit camera stability',
    state: 'open',
    draft: false,
    merged_at: null,
    updated_at: DETERMINISTIC_NOW_ISO,
    html_url: 'https://github.com/Clara-rgb-bit/sloop/pull/48',
    head: { ref: 'stitch/webgl-smoke-fixture' },
    user: { login: 'Clara-rgb-bit' },
  },
];

const FIXTURE_GITHUB_ACTIONS = {
  workflow_runs: [
    {
      id: 9048,
      name: 'CI',
      status: 'completed',
      conclusion: 'success',
      head_branch: 'main',
      updated_at: DETERMINISTIC_NOW_ISO,
      html_url: 'https://github.com/Clara-rgb-bit/sloop/actions/runs/9048',
    },
  ],
};

const FIXTURE_GITHUB_REPO = {
  full_name: 'Clara-rgb-bit/sloop',
  default_branch: 'main',
  stargazers_count: 18,
  open_issues_count: 1,
  pushed_at: DETERMINISTIC_NOW_ISO,
  html_url: 'https://github.com/Clara-rgb-bit/sloop',
};

const FIXTURE_GITHUB_COMMITS = [
  {
    sha: 'abcdef1234567890abcdef1234567890abcdef12',
    html_url: 'https://github.com/Clara-rgb-bit/sloop/commit/abcdef1',
    commit: {
      message: 'test(ci): add headless SwiftShader WebGL smoke gate',
      author: {
        name: 'Clara-rgb-bit',
        date: DETERMINISTIC_NOW_ISO,
      },
    },
  },
];

const FIXTURE_GITHUB_PROXY_RESPONSE = {
  pulls: FIXTURE_GITHUB_PULLS,
  actions: FIXTURE_GITHUB_ACTIONS,
  repo: FIXTURE_GITHUB_REPO,
  commits: FIXTURE_GITHUB_COMMITS,
  fetchedAt: Date.parse(DETERMINISTIC_NOW_ISO),
  partial: false,
};

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('Failed to allocate ephemeral port for vite preview'));
        return;
      }
      const { port } = address;
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

function resolveChromiumExecutable() {
  const envPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim();
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }

  try {
    const defaultPath = chromium.executablePath();
    if (defaultPath && fs.existsSync(defaultPath)) {
      return defaultPath;
    }
  } catch {
    // Fall through to pre-installed system/cache discovery
  }

  const browsersRoots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    '/opt/ms-playwright',
    path.join(process.env.HOME || '', '.cache', 'ms-playwright'),
  ].filter(Boolean);

  for (const root of browsersRoots) {
    if (!fs.existsSync(root)) continue;
    const entries = fs
      .readdirSync(root)
      .filter((name) => name.startsWith('chromium-'))
      .sort()
      .reverse();
    for (const entry of entries) {
      for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const candidate = path.join(root, entry, rel);
        if (fs.existsSync(candidate)) {
          return candidate;
        }
      }
    }
  }

  for (const sysPath of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (fs.existsSync(sysPath)) {
      return sysPath;
    }
  }

  return undefined;
}

async function waitForServerReady(url, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
      lastError = new Error(`Unexpected HTTP status ${res.status} from ${url}`);
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(
    `Timed out waiting for vite preview server at ${url}: ${lastError?.message ?? 'no response'}`,
  );
}

async function startVitePreview(port) {
  const viteBin = path.join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!fs.existsSync(viteBin)) {
    throw new Error(`Vite CLI not found at ${viteBin}`);
  }

  const child = spawn(
    process.execPath,
    [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env },
    },
  );

  let stderrLog = '';
  child.stderr.on('data', (chunk) => {
    stderrLog += chunk.toString();
  });

  const url = `http://127.0.0.1:${port}/`;
  try {
    await waitForServerReady(url, 15_000);
  } catch (err) {
    child.kill('SIGKILL');
    throw new Error(`${err.message}\nvite preview stderr:\n${stderrLog}`);
  }

  const stop = async () => {
    if (child.exitCode !== null || child.killed) return;
    child.kill('SIGTERM');
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (child.exitCode === null) {
          child.kill('SIGKILL');
        }
        resolve();
      }, 2000);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  };

  return { url, stop };
}

/**
 * Verifies a PNG buffer captured from the WebGL canvas is non-blank (not a solid black/empty frame).
 * Parses PNG IHDR + IDAT chunks using Node's built-in zlib and samples pixel brightness/variance.
 */
function assertPngNonBlank(pngBuffer, label) {
  if (!Buffer.isBuffer(pngBuffer) || pngBuffer.length < 2000) {
    throw new Error(
      `Canvas screenshot [${label}] is unexpectedly small (${pngBuffer?.length ?? 0} bytes), indicating a blank frame.`,
    );
  }

  const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!pngBuffer.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error(`Canvas screenshot [${label}] is not a valid PNG buffer.`);
  }

  let width = 0;
  let height = 0;
  let colorType = 6;
  const idatChunks = [];
  let offset = 8;

  while (offset + 8 <= pngBuffer.length) {
    const length = pngBuffer.readUInt32BE(offset);
    const type = pngBuffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (type === 'IHDR' && length >= 13) {
      width = pngBuffer.readUInt32BE(dataStart);
      height = pngBuffer.readUInt32BE(dataStart + 4);
      colorType = pngBuffer[dataStart + 9];
    } else if (type === 'IDAT') {
      idatChunks.push(pngBuffer.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4; // skip CRC
  }

  if (width <= 0 || height <= 0 || idatChunks.length === 0) {
    throw new Error(`Canvas screenshot [${label}] has invalid PNG metadata (${width}x${height}).`);
  }

  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const rowStride = 1 + width * channels;

  // Count non-zero filtered bytes across sampled scanlines.
  // A solid all-black RGBA frame (0,0,0,255) has filter byte 0 and constant RGB=0 across every pixel.
  let nonZeroRgbSamples = 0;
  let distinctByteValues = new Set();
  const rowStep = Math.max(1, Math.floor(height / 40));
  const colStep = Math.max(1, Math.floor(width / 40));

  for (let y = 0; y < height; y += rowStep) {
    const rowOffset = y * rowStride;
    if (rowOffset + rowStride > raw.length) break;
    for (let x = 0; x < width; x += colStep) {
      const pxOffset = rowOffset + 1 + x * channels;
      const r = raw[pxOffset];
      const g = channels >= 3 ? raw[pxOffset + 1] : r;
      const b = channels >= 3 ? raw[pxOffset + 2] : r;
      if (r > 8 || g > 8 || b > 8) {
        nonZeroRgbSamples += 1;
      }
      distinctByteValues.add(r);
      distinctByteValues.add(g);
      distinctByteValues.add(b);
    }
  }

  if (nonZeroRgbSamples < 10 || distinctByteValues.size < 4) {
    throw new Error(
      `Canvas screenshot [${label}] appears blank or solid-black (nonZeroRgbSamples=${nonZeroRgbSamples}, distinctColors=${distinctByteValues.size}, bytes=${pngBuffer.length}).`,
    );
  }
}

async function setupDeterministicRoutes(page) {
  await page.route('**/api/workflow**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(FIXTURE_WORKFLOW_RESPONSE),
    });
  });

  await page.route('**/api/github**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(FIXTURE_GITHUB_PROXY_RESPONSE),
    });
  });

  await page.route('https://api.github.com/**', async (route) => {
    const reqUrl = route.request().url();
    let body = FIXTURE_GITHUB_REPO;
    if (reqUrl.includes('/pulls')) {
      body = FIXTURE_GITHUB_PULLS;
    } else if (reqUrl.includes('/actions/runs')) {
      body = FIXTURE_GITHUB_ACTIONS;
    } else if (reqUrl.includes('/commits')) {
      body = FIXTURE_GITHUB_COMMITS;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });
}

async function attachErrorCollectors(page) {
  const consoleErrors = [];
  const pageErrors = [];

  await page.addInitScript(() => {
    window.__webglContextLostCount = 0;
    window.addEventListener(
      'webglcontextlost',
      () => {
        window.__webglContextLostCount += 1;
      },
      true,
    );
    document.addEventListener(
      'webglcontextlost',
      () => {
        window.__webglContextLostCount += 1;
      },
      true,
    );
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err?.message || String(err));
  });

  return {
    consoleErrors,
    pageErrors,
    async getWebGLContextLostCount() {
      return page.evaluate(() => Number(window.__webglContextLostCount || 0));
    },
  };
}

async function waitAnimationFrames(page, frames = 4) {
  await page.evaluate(
    (count) =>
      new Promise((resolve) => {
        let remaining = count;
        function tick() {
          remaining -= 1;
          if (remaining <= 0) resolve();
          else requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }),
    frames,
  );
}

async function assertNoCompactOverheadBadges(page, label) {
  const selectors = [
    '.office-3d-dot-badge',
    '.office-3d-dot-glyph',
    '.office-3d-tag.is-compact',
  ];
  for (const sel of selectors) {
    const count = await page.locator(sel).count();
    if (count > 0) {
      throw new Error(
        `Unexpected compact 26x26px role-initials badge element "${sel}" (count=${count}) detected on ${label}`,
      );
    }
  }
}

async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  if (metrics.scrollWidth > metrics.innerWidth) {
    throw new Error(
      `Horizontal overflow detected on ${label}: scrollWidth (${metrics.scrollWidth}) > innerWidth (${metrics.innerWidth})`,
    );
  }
  return metrics;
}

async function saveFailureArtifacts(context, page, name) {
  fs.mkdirSync(FAILURE_ARTIFACT_DIR, { recursive: true });
  try {
    await page.screenshot({
      path: path.join(FAILURE_ARTIFACT_DIR, `${name}-failure.png`),
      fullPage: false,
    });
  } catch {
    // Best-effort failure screenshot
  }
  try {
    await context.tracing.stop({
      path: path.join(FAILURE_ARTIFACT_DIR, `${name}-trace.zip`),
    });
  } catch {
    // Best-effort failure trace
  }
}

async function runDesktopChecks(browser, baseUrl) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });
  await context.tracing.start({ screenshots: false, snapshots: true });
  const page = await context.newPage();

  try {
    await setupDeterministicRoutes(page);
    const errors = await attachErrorCollectors(page);

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 25_000 });

    const stage = page.locator('[data-testid="virtual-office-stage"]');
    await stage.waitFor({ state: 'visible', timeout: 20_000 });

    // Wait for WebGL 3D mode (must NOT degrade to 2D fallback)
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="virtual-office-stage"]')
          ?.getAttribute('data-render-mode') === 'webgl3d',
      undefined,
      { timeout: 20_000 },
    );

    const canvas = page.locator('[data-testid="office-3d-canvas"] canvas').first();
    await canvas.waitFor({ state: 'visible', timeout: 15_000 });

    // Also bind direct webglcontextlost listener on the live canvas element
    await canvas.evaluate((el) => {
      el.addEventListener('webglcontextlost', () => {
        window.__webglContextLostCount = (window.__webglContextLostCount || 0) + 1;
      });
    });

    const box = await canvas.boundingBox();
    if (!box || box.width < 200 || box.height < 150) {
      throw new Error(
        `3D WebGL canvas has invalid dimensions: ${JSON.stringify(box)}`,
      );
    }

    await waitAnimationFrames(page, 2);

    // Assert zero compact 26x26px role-initials badges over 3D characters
    await assertNoCompactOverheadBadges(page, 'desktop-initial');

    // Assert initial canvas frame is non-blank
    const initialPng = await canvas.screenshot({ type: 'png' });
    assertPngNonBlank(initialPng, 'desktop-initial');

    // Verify character selection via keyboard shortcut opens character detail drawer + expanded overhead tag with zero compact badges
    await page.keyboard.press('1');
    const drawer = page.locator('[data-testid="office-character-drawer"]');
    await drawer.waitFor({ state: 'visible', timeout: 10_000 });
    const expandedTags = page.locator('[data-testid^="office-3d-tag-"][data-expanded="true"]');
    await expandedTags.first().waitFor({ state: 'attached', timeout: 10_000 });
    const expandedTagCount = await expandedTags.count();
    if (expandedTagCount < 1) {
      throw new Error(`Expected >= 1 expanded 3D character tag on selection, found ${expandedTagCount}`);
    }
    const expandedPillCount = await page.locator('.office-3d-pill').count();
    if (expandedPillCount < 1) {
      throw new Error(`Expected >= 1 .office-3d-pill on selection, found ${expandedPillCount}`);
    }
    await assertNoCompactOverheadBadges(page, 'desktop-character-selected');
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'hidden', timeout: 10_000 });

    // 4-step orbit pointer drag across the canvas, verifying no black-frame flicker
    const startX = box.x + box.width * 0.45;
    const startY = box.y + box.height * 0.5;
    const dragSteps = [
      { x: startX + 70, y: startY - 18 },
      { x: startX + 140, y: startY - 8 },
      { x: startX + 80, y: startY + 22 },
      { x: startX - 40, y: startY + 10 },
    ];

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    for (let i = 0; i < dragSteps.length; i += 1) {
      const step = dragSteps[i];
      await page.mouse.move(step.x, step.y, { steps: 2 });
      await waitAnimationFrames(page, 1);
      const mode = await stage.getAttribute('data-render-mode');
      if (mode !== 'webgl3d') {
        throw new Error(`Render mode degraded to "${mode}" during orbit drag step ${i + 1}`);
      }
      const stepPng = await canvas.screenshot({ type: 'png' });
      assertPngNonBlank(stepPng, `orbit-step-${i + 1}`);
    }
    await page.mouse.up();
    await waitAnimationFrames(page, 1);

    // Wheel zoom check
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.mouse.wheel(0, -160);
    await waitAnimationFrames(page, 1);
    await page.mouse.wheel(0, 120);
    await waitAnimationFrames(page, 1);
    const afterZoomPng = await canvas.screenshot({ type: 'png' });
    assertPngNonBlank(afterZoomPng, 'after-wheel-zoom');

    // Camera preset switch + reset button check
    const presetButtons = page.locator(
      '.office-camera-presets button:not([data-testid="office-reset-camera-btn"])',
    );
    const presetCount = await presetButtons.count();
    if (presetCount >= 2) {
      await presetButtons.nth(1).click();
      await waitAnimationFrames(page, 2);
      const presetPng = await canvas.screenshot({ type: 'png' });
      assertPngNonBlank(presetPng, 'after-camera-preset');
    }

    const resetBtn = page.locator('[data-testid="office-reset-camera-btn"]');
    await resetBtn.waitFor({ state: 'visible', timeout: 10_000 });
    await resetBtn.click();
    await waitAnimationFrames(page, 2);

    const modeAfterReset = await stage.getAttribute('data-render-mode');
    if (modeAfterReset !== 'webgl3d') {
      throw new Error(`Expected data-render-mode="webgl3d" after camera reset, got "${modeAfterReset}"`);
    }
    const resetPng = await canvas.screenshot({ type: 'png' });
    assertPngNonBlank(resetPng, 'after-camera-reset');

    // Desktop horizontal overflow check
    const overflow = await assertNoHorizontalOverflow(page, 'desktop (1280x800)');

    // Optional verification screenshot for PR attachment
    if (OPTIONAL_SCREENSHOT_DIR) {
      fs.mkdirSync(OPTIONAL_SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({
        path: path.join(OPTIONAL_SCREENSHOT_DIR, 'webgl-smoke-desktop-1280x800.png'),
        fullPage: false,
      });
    }

    // Error assertions
    const contextLostCount = await errors.getWebGLContextLostCount();
    if (contextLostCount > 0) {
      throw new Error(`Detected ${contextLostCount} webglcontextlost event(s) on desktop`);
    }
    if (errors.consoleErrors.length > 0) {
      throw new Error(`Desktop console.error(s):\n${errors.consoleErrors.join('\n')}`);
    }
    if (errors.pageErrors.length > 0) {
      throw new Error(`Desktop pageerror(s):\n${errors.pageErrors.join('\n')}`);
    }

    console.log(
      `[webgl-smoke] Desktop 1280x800 PASS: canvas=${Math.round(box.width)}x${Math.round(box.height)}, compactBadges=0, expandedTagsOnSelect=${expandedTagCount}, drawerVerified=true, scrollWidth=${overflow.scrollWidth}/${overflow.innerWidth}, 0 errors`,
    );

    await context.tracing.stop();
  } catch (err) {
    await saveFailureArtifacts(context, page, 'desktop');
    throw err;
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }
}

async function runMobileChecks(browser, baseUrl) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  await context.tracing.start({ screenshots: false, snapshots: true });
  const page = await context.newPage();

  try {
    await setupDeterministicRoutes(page);
    const errors = await attachErrorCollectors(page);

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 25_000 });

    const stage = page.locator('[data-testid="virtual-office-stage"]');
    await stage.waitFor({ state: 'visible', timeout: 20_000 });

    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="virtual-office-stage"]')
          ?.getAttribute('data-render-mode') === 'webgl3d',
      undefined,
      { timeout: 20_000 },
    );

    await waitAnimationFrames(page, 6);

    await assertNoCompactOverheadBadges(page, 'mobile (390x844)');

    const overflow = await assertNoHorizontalOverflow(page, 'mobile (390x844)');

    const patrolMetrics = await page.evaluate(() => {
      const liveBar = document.querySelector('.office-live-bar');
      const patrolBar = document.querySelector('[data-testid="clara-patrol-indicator"]');
      const patrolRect = patrolBar ? patrolBar.getBoundingClientRect() : null;
      return {
        innerWidth: window.innerWidth,
        liveBarFound: Boolean(liveBar),
        liveBarScrollWidth: liveBar ? liveBar.scrollWidth : 0,
        liveBarClientWidth: liveBar ? liveBar.clientWidth : 0,
        patrolFound: Boolean(patrolRect),
        patrolLeft: patrolRect ? patrolRect.left : 0,
        patrolRight: patrolRect ? patrolRect.right : 0,
        patrolWidth: patrolRect ? patrolRect.width : 0,
      };
    });

    if (!patrolMetrics.liveBarFound) {
      throw new Error('Mobile .office-live-bar header element not found at 390x844');
    }
    if (patrolMetrics.liveBarScrollWidth > patrolMetrics.liveBarClientWidth + 1) {
      throw new Error(
        `Mobile .office-live-bar horizontal overflow detected: scrollWidth=${patrolMetrics.liveBarScrollWidth} > clientWidth=${patrolMetrics.liveBarClientWidth}`,
      );
    }
    if (!patrolMetrics.patrolFound || patrolMetrics.patrolWidth <= 0) {
      throw new Error('Mobile [data-testid="clara-patrol-indicator"] not visible at 390x844');
    }
    if (
      patrolMetrics.patrolLeft < -1 ||
      patrolMetrics.patrolRight > patrolMetrics.innerWidth + 1
    ) {
      throw new Error(
        `Mobile [data-testid="clara-patrol-indicator"] clipped outside viewport [0, ${patrolMetrics.innerWidth}]: left=${patrolMetrics.patrolLeft.toFixed(1)}, right=${patrolMetrics.patrolRight.toFixed(1)}`,
      );
    }

    if (OPTIONAL_SCREENSHOT_DIR) {
      fs.mkdirSync(OPTIONAL_SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({
        path: path.join(OPTIONAL_SCREENSHOT_DIR, 'webgl-smoke-mobile-390x844.png'),
        fullPage: false,
      });
    }

    const contextLostCount = await errors.getWebGLContextLostCount();
    if (contextLostCount > 0) {
      throw new Error(`Detected ${contextLostCount} webglcontextlost event(s) on mobile`);
    }
    if (errors.consoleErrors.length > 0) {
      throw new Error(`Mobile console.error(s):\n${errors.consoleErrors.join('\n')}`);
    }
    if (errors.pageErrors.length > 0) {
      throw new Error(`Mobile pageerror(s):\n${errors.pageErrors.join('\n')}`);
    }

    console.log(
      `[webgl-smoke] Mobile 390x844 PASS: renderMode=webgl3d, scrollWidth=${overflow.scrollWidth}/${overflow.innerWidth}, 0 errors`,
    );

    await context.tracing.stop();
  } catch (err) {
    await saveFailureArtifacts(context, page, 'mobile');
    throw err;
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }
}

async function main() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    throw new Error(
      `Built dist/index.html not found at ${DIST_DIR}. Run "npm run build" before "npm run test:webgl".`,
    );
  }

  const port = await findFreePort();
  const preview = await startVitePreview(port);
  let browser = null;

  try {
    const executablePath = resolveChromiumExecutable();
    const launchArgs = [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--enable-unsafe-swiftshader',
    ];
    if (process.platform === 'linux') {
      launchArgs.push('--no-sandbox', '--disable-dev-shm-usage');
    }

    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: launchArgs,
    });

    // Run desktop and mobile sequentially so SwiftShader never holds two concurrent WebGL contexts
    await runDesktopChecks(browser, preview.url);
    await runMobileChecks(browser, preview.url);

    console.log('[webgl-smoke] All headless SwiftShader WebGL & layout checks passed.');
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    await preview.stop();
  }
}

main().catch((err) => {
  console.error('[webgl-smoke] FAILED:', err instanceof Error ? err.stack || err.message : err);
  process.exitCode = 1;
});
