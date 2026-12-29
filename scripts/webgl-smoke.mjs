/* global window, document, requestAnimationFrame */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const FAILURE_ARTIFACT_DIR = path.join(REPO_ROOT, 'test-results', 'webgl-smoke');
const OPTIONAL_SCREENSHOT_DIR = process.env.WEBGL_SMOKE_SCREENSHOT_DIR?.trim() || '';
const SCREENSHOT_TIMEOUT_MS = 45_000;
const FAILURE_SCREENSHOT_TIMEOUT_MS = 15_000;
const CLEAR_COLOR_RGB = { r: 15, g: 23, b: 42 }; // Three.js #0f172a clearColor

const DETERMINISTIC_NOW_ISO = '2026-06-01T12:00:00.000Z';
// Flagship GLB characters (11/11): clara, dev-lead, dev-eng, pm, qa-lead, qa-eng, ops, artist, a11y, receptionist (roleKey "sec"), perf
const EXPECTED_FLAGSHIP_GLB_RIG_GROUPS = [
  ['clara'],
  ['dev-lead'],
  ['dev-eng'],
  ['pm'],
  ['qa-lead'],
  ['qa-eng'],
  ['ops'],
  ['artist'],
  ['a11y'],
  ['sec', 'receptionist'],
  ['perf'],
];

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
  queuedTasks: [
    {
      id: 'QT-481',
      title: '核验 WebGL 离屏缓冲快速采样与帧差异门禁',
      priority: 'P1',
      role: 'qa-lead',
      status: 'queued',
    },
    {
      id: 'QT-482',
      title: '补齐移动端 HUD 碰撞检测与无障碍焦点回归',
      priority: 'P2',
      role: 'a11y',
      status: 'queued',
    },
  ],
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

export function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decodes an 8-bit PNG buffer using Node's built-in zlib and standard PNG scanline
 * unfiltering (filter types 0=None, 1=Sub, 2=Up, 3=Average, 4=Paeth).
 */
export function decodePng(pngBuffer, label = 'frame') {
  if (!Buffer.isBuffer(pngBuffer) || pngBuffer.length < 33) {
    throw new Error(
      `Canvas screenshot [${label}] is not a valid PNG buffer (${pngBuffer?.length ?? 0} bytes).`,
    );
  }

  const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!pngBuffer.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error(`Canvas screenshot [${label}] is not a valid PNG buffer.`);
  }

  let width = 0;
  let height = 0;
  let bitDepth = 8;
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
      bitDepth = pngBuffer[dataStart + 8];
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
  if (bitDepth !== 8) {
    throw new Error(`Canvas screenshot [${label}] uses unsupported PNG bitDepth=${bitDepth}.`);
  }

  const channels =
    colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1;
  const bpp = channels;
  const scanlineBytes = width * bpp;
  const rawStride = 1 + scanlineBytes;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));

  if (raw.length < height * rawStride) {
    throw new Error(
      `Canvas screenshot [${label}] inflated IDAT length (${raw.length}) is smaller than expected (${height * rawStride}).`,
    );
  }

  const pixels = Buffer.allocUnsafe(height * scanlineBytes);

  for (let y = 0; y < height; y += 1) {
    const rawRowStart = y * rawStride;
    const filterType = raw[rawRowStart];
    const outRowStart = y * scanlineBytes;
    const prevRowStart = (y - 1) * scanlineBytes;

    for (let i = 0; i < scanlineBytes; i += 1) {
      const filt = raw[rawRowStart + 1 + i];
      const left = i >= bpp ? pixels[outRowStart + i - bpp] : 0;
      const up = y > 0 ? pixels[prevRowStart + i] : 0;
      const upLeft = y > 0 && i >= bpp ? pixels[prevRowStart + i - bpp] : 0;

      let recon;
      switch (filterType) {
        case 0: // None
          recon = filt;
          break;
        case 1: // Sub
          recon = (filt + left) & 0xff;
          break;
        case 2: // Up
          recon = (filt + up) & 0xff;
          break;
        case 3: // Average
          recon = (filt + ((left + up) >> 1)) & 0xff;
          break;
        case 4: // Paeth
          recon = (filt + paethPredictor(left, up, upLeft)) & 0xff;
          break;
        default:
          throw new Error(
            `Canvas screenshot [${label}] encountered unsupported PNG filter type ${filterType} at row ${y}.`,
          );
      }
      pixels[outRowStart + i] = recon;
    }
  }

  return { width, height, channels, pixels };
}

/**
 * Computes true pixel statistics from decoded, unfiltered PNG scanlines:
 * - Rec. 709 mean luminance
 * - Non-background pixel ratio (pixels distinct from #0f172a clearColor and near-black RGB 0..6)
 * - Sum of R/G/B sample variances across the sampled grid
 */
export function analyzePngPixels(decoded) {
  const { width, height, channels, pixels } = decoded;
  const scanlineBytes = width * channels;
  const rowStep = Math.max(1, Math.floor(height / 40));
  const colStep = Math.max(1, Math.floor(width / 40));

  let totalSamples = 0;
  let nonZeroRgbSamples = 0;
  let nonBackgroundSamples = 0;
  let sumLum = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumR2 = 0;
  let sumG2 = 0;
  let sumB2 = 0;
  const distinctByteValues = new Set();

  for (let y = 0; y < height; y += rowStep) {
    const rowOffset = y * scanlineBytes;
    for (let x = 0; x < width; x += colStep) {
      const pxOffset = rowOffset + x * channels;
      const r = pixels[pxOffset];
      const g = channels >= 3 ? pixels[pxOffset + 1] : r;
      const b = channels >= 3 ? pixels[pxOffset + 2] : r;

      totalSamples += 1;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      sumLum += lum;
      sumR += r;
      sumG += g;
      sumB += b;
      sumR2 += r * r;
      sumG2 += g * g;
      sumB2 += b * b;

      if (r > 8 || g > 8 || b > 8) {
        nonZeroRgbSamples += 1;
      }

      const isNearBlack = r <= 6 && g <= 6 && b <= 6;
      const clearColorDist =
        Math.abs(r - CLEAR_COLOR_RGB.r) +
        Math.abs(g - CLEAR_COLOR_RGB.g) +
        Math.abs(b - CLEAR_COLOR_RGB.b);
      if (!isNearBlack && clearColorDist > 12) {
        nonBackgroundSamples += 1;
      }

      distinctByteValues.add(r);
      distinctByteValues.add(g);
      distinctByteValues.add(b);
    }
  }

  const denom = Math.max(1, totalSamples);
  const meanLuminance = sumLum / denom;
  const nonBackgroundRatio = nonBackgroundSamples / denom;
  const meanR = sumR / denom;
  const meanG = sumG / denom;
  const meanB = sumB / denom;
  const varR = Math.max(0, sumR2 / denom - meanR * meanR);
  const varG = Math.max(0, sumG2 / denom - meanG * meanG);
  const varB = Math.max(0, sumB2 / denom - meanB * meanB);
  const rgbVariance = varR + varG + varB;

  return {
    totalSamples,
    nonZeroRgbSamples,
    nonBackgroundSamples,
    nonBackgroundRatio,
    meanLuminance,
    rgbVariance,
    distinctColors: distinctByteValues.size,
  };
}

/**
 * Verifies a PNG buffer captured from the WebGL canvas is non-blank (rejecting solid #0f172a
 * clearColor frames, near-black RGB 0..3 frames, and flat single-color frames) using decoded,
 * unfiltered PNG scanlines. Returns pixel statistics for downstream luminance-stability checks.
 */
export function assertPngNonBlank(pngBuffer, label = 'frame') {
  const decoded = decodePng(pngBuffer, label);
  const stats = analyzePngPixels(decoded);

  if (
    stats.nonZeroRgbSamples < 10 ||
    stats.meanLuminance < 12 ||
    stats.nonBackgroundRatio < 0.05 ||
    stats.rgbVariance < 25 ||
    stats.distinctColors < 4
  ) {
    throw new Error(
      `Canvas screenshot [${label}] appears blank, solid clearColor, or near-black (meanLuminance=${stats.meanLuminance.toFixed(2)}, nonBgRatio=${stats.nonBackgroundRatio.toFixed(3)}, rgbVariance=${stats.rgbVariance.toFixed(2)}, nonZeroRgbSamples=${stats.nonZeroRgbSamples}, distinctColors=${stats.distinctColors}, bytes=${pngBuffer.length}).`,
    );
  }

  return stats;
}

/**
 * Verifies consecutive interaction frames do not suffer a sudden black/blank-frame luminance drop.
 */
export function assertLuminanceStable(prevStats, nextStats, label) {
  const prevLum = Math.max(1, prevStats.meanLuminance);
  const ratio = nextStats.meanLuminance / prevLum;
  if (nextStats.meanLuminance < 12 || ratio < 0.65) {
    throw new Error(
      `Luminance stability check failed for [${label}]: meanLuminance dropped from ${prevStats.meanLuminance.toFixed(2)} to ${nextStats.meanLuminance.toFixed(2)} (ratio=${ratio.toFixed(2)}).`,
    );
  }
}

/**
 * Verifies two decoded PNG frames visibly differ (used to confirm orbit drags, wheel zoom, and camera preset clicks).
 */
export function assertPngFramesDiffer(beforePng, afterPng, label = 'frame-diff') {
  const before = decodePng(beforePng, `${label}:before`);
  const after = decodePng(afterPng, `${label}:after`);

  if (before.width !== after.width || before.height !== after.height) {
    throw new Error(
      `Frame dimension mismatch for [${label}]: before=${before.width}x${before.height}, after=${after.width}x${after.height}.`,
    );
  }

  const rowStep = Math.max(1, Math.floor(before.height / 40));
  const colStep = Math.max(1, Math.floor(before.width / 40));
  const beforeStride = before.width * before.channels;
  const afterStride = after.width * after.channels;

  let totalSamples = 0;
  let changedSamples = 0;
  let cumulativeDelta = 0;

  for (let y = 0; y < before.height; y += rowStep) {
    for (let x = 0; x < before.width; x += colStep) {
      const bOff = y * beforeStride + x * before.channels;
      const aOff = y * afterStride + x * after.channels;
      const br = before.pixels[bOff];
      const bg = before.channels >= 3 ? before.pixels[bOff + 1] : br;
      const bb = before.channels >= 3 ? before.pixels[bOff + 2] : br;
      const ar = after.pixels[aOff];
      const ag = after.channels >= 3 ? after.pixels[aOff + 1] : ar;
      const ab = after.channels >= 3 ? after.pixels[aOff + 2] : ar;
      const delta = Math.abs(ar - br) + Math.abs(ag - bg) + Math.abs(ab - bb);
      totalSamples += 1;
      cumulativeDelta += delta;
      if (delta > 12) {
        changedSamples += 1;
      }
    }
  }

  const meanDelta = totalSamples > 0 ? cumulativeDelta / totalSamples : 0;
  if (changedSamples < 20 || meanDelta < 1.5) {
    throw new Error(
      `Expected rendered canvas pixels to change for [${label}], but frames were nearly identical (changedSamples=${changedSamples}/${totalSamples}, meanDelta=${meanDelta.toFixed(2)}).`,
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

  await page.route('**/workflow-state.json**', async (route) => {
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
  const consoleWarnings = [];
  const pageErrors = [];
  const failedRequests = [];
  const httpErrors = [];

  await page.addInitScript(() => {
    window.__webglContextLostCount = 0;
    window.__expectedWebglContextLostCount = 0;
    // Single capture-phase listener on window avoids double-counting bubbling/target listeners
    window.addEventListener(
      'webglcontextlost',
      () => {
        window.__webglContextLostCount += 1;
      },
      true,
    );
  });

  const errorsState = {
    consoleErrors,
    consoleWarnings,
    pageErrors,
    failedRequests,
    httpErrors,
    isExpectedContextRestoreWindow: false,
    async getWebGLContextLostCount() {
      return page.evaluate(() => Number(window.__webglContextLostCount || 0));
    },
    async getUnexpectedWebGLContextLostCount() {
      return page.evaluate(() => {
        const actual = Number(window.__webglContextLostCount || 0);
        const expected = Number(window.__expectedWebglContextLostCount || 0);
        return Math.max(0, actual - expected);
      });
    },
  };

  const EXPECTED_CONTEXT_RESTORE_DELETE_WARN_RE =
    /^WebGL: INVALID_OPERATION: delete\w*: object does not belong to this context$/;

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    } else if (msg.type() === 'warning') {
      const text = msg.text();
      if (
        errorsState.isExpectedContextRestoreWindow &&
        EXPECTED_CONTEXT_RESTORE_DELETE_WARN_RE.test(text)
      ) {
        return;
      }
      consoleWarnings.push(text);
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err?.message || String(err));
  });
  page.on('requestfailed', (request) => {
    const reason = request.failure()?.errorText || 'unknown network failure';
    failedRequests.push(`${request.method()} ${request.url()} (${reason})`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      httpErrors.push(`HTTP ${response.status()} ${response.request().method()} ${response.url()}`);
    }
  });

  return errorsState;
}

async function assertNoCollectedErrors(errors, label) {
  const unexpectedContextLostCount = await errors.getUnexpectedWebGLContextLostCount();
  if (unexpectedContextLostCount > 0) {
    throw new Error(
      `Detected ${unexpectedContextLostCount} unexpected webglcontextlost event(s) on ${label}`,
    );
  }
  if (errors.failedRequests.length > 0) {
    throw new Error(`${label} failed network request(s):\n${errors.failedRequests.join('\n')}`);
  }
  if (errors.httpErrors.length > 0) {
    throw new Error(`${label} HTTP 4xx/5xx response(s):\n${errors.httpErrors.join('\n')}`);
  }
  if (errors.consoleErrors.length > 0) {
    throw new Error(`${label} console.error(s):\n${errors.consoleErrors.join('\n')}`);
  }
  if (errors.consoleWarnings.length > 0) {
    throw new Error(`${label} unexpected console.warn(s):\n${errors.consoleWarnings.join('\n')}`);
  }
  if (errors.pageErrors.length > 0) {
    throw new Error(`${label} pageerror(s):\n${errors.pageErrors.join('\n')}`);
  }
}

async function logCollectedErrorsOnFailure(errors, label) {
  if (!errors) return;
  let contextLostCount = null;
  try {
    contextLostCount = await errors.getWebGLContextLostCount();
  } catch {
    // Page may already be closed or unresponsive
  }
  const sections = [];
  if (contextLostCount && contextLostCount > 0) {
    sections.push(`webglcontextlost (${contextLostCount})`);
  }
  if (errors.consoleErrors.length > 0) {
    sections.push(`console.error (${errors.consoleErrors.length}):\n  ${errors.consoleErrors.join('\n  ')}`);
  }
  if (errors.consoleWarnings.length > 0) {
    sections.push(`console.warn (${errors.consoleWarnings.length}):\n  ${errors.consoleWarnings.join('\n  ')}`);
  }
  if (errors.pageErrors.length > 0) {
    sections.push(`pageerror (${errors.pageErrors.length}):\n  ${errors.pageErrors.join('\n  ')}`);
  }
  if (errors.failedRequests.length > 0) {
    sections.push(`requestfailed (${errors.failedRequests.length}):\n  ${errors.failedRequests.join('\n  ')}`);
  }
  if (errors.httpErrors.length > 0) {
    sections.push(`HTTP 4xx/5xx (${errors.httpErrors.length}):\n  ${errors.httpErrors.join('\n  ')}`);
  }
  if (sections.length > 0) {
    console.error(`[webgl-smoke] Collected ${label} runtime diagnostics before failure:\n${sections.join('\n')}`);
  } else {
    console.error(`[webgl-smoke] Collected ${label} runtime diagnostics before failure: 0 console.error, 0 console.warn, 0 pageerror, 0 requestfailed, 0 HTTP 4xx/5xx.`);
  }
}

async function waitAnimationFrames(page, frames = 4, timeoutMs = 25_000) {
  let timer = null;
  try {
    await Promise.race([
      page.evaluate(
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
      ),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Timed out after ${timeoutMs}ms waiting for ${frames} animation frame(s).`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

async function waitForStageAttribute(page, attribute, expectedValue, actionLabel, timeoutMs = 10_000) {
  try {
    await page.waitForFunction(
      ({ attr, expected }) =>
        document
          .querySelector('[data-testid="virtual-office-stage"]')
          ?.getAttribute(attr) === expected,
      { attr: attribute, expected: expectedValue },
      { polling: 50, timeout: timeoutMs },
    );
  } catch {
    const actual = await page
      .locator('[data-testid="virtual-office-stage"]')
      .getAttribute(attribute)
      .catch(() => null);
    throw new Error(
      `Expected ${attribute}="${expectedValue}" ${actionLabel} (got "${actual}") within ${timeoutMs}ms`,
    );
  }
}

async function waitForStageClass(page, className, actionLabel, timeoutMs = 10_000) {
  try {
    await page.waitForFunction(
      (cls) =>
        document
          .querySelector('[data-testid="virtual-office-stage"]')
          ?.classList.contains(cls) === true,
      className,
      { polling: 50, timeout: timeoutMs },
    );
  } catch {
    const actual = await page
      .evaluate(() => {
        const el = document.querySelector('[data-testid="virtual-office-stage"]');
        return {
          className: el?.className ?? '<missing>',
          phase: el?.getAttribute('data-lifecycle-phase') ?? '<missing>',
        };
      })
      .catch(() => ({ className: '<error>', phase: '<error>' }));
    throw new Error(
      `Expected [data-testid="virtual-office-stage"] to have class .${className} ${actionLabel} (className="${actual.className}", data-lifecycle-phase="${actual.phase}") within ${timeoutMs}ms`,
    );
  }
}

async function assertGlbAssetsLoaded(page, label, timeoutMs = 60_000) {
  try {
    await page.waitForFunction(
      (expectedRigGroups) => {
        const el = document.querySelector('[data-testid="office-3d-canvas"]');
        if (!el) return false;
        const furniture = el.getAttribute('data-glb-furniture');
        const rigs = (el.getAttribute('data-glb-rigs') || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        return (
          furniture === 'loaded' &&
          expectedRigGroups.every((group) => group.some((rig) => rigs.includes(rig)))
        );
      },
      EXPECTED_FLAGSHIP_GLB_RIG_GROUPS,
      { timeout: timeoutMs },
    );
  } catch {
    const actual = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="office-3d-canvas"]');
      return {
        rigs: el?.getAttribute('data-glb-rigs') ?? '<missing>',
        furniture: el?.getAttribute('data-glb-furniture') ?? '<missing>',
        furnitureFailed: el?.getAttribute('data-glb-furniture-failed') ?? '',
      };
    });
    const expectedDisplay = EXPECTED_FLAGSHIP_GLB_RIG_GROUPS.map((g) => g.join('|')).join(', ');
    const failedDetail = actual.furnitureFailed
      ? `, data-glb-furniture-failed="${actual.furnitureFailed}"`
      : '';
    throw new Error(
      `GLB asset readiness check failed on ${label}: expected data-glb-rigs to include [${expectedDisplay}] and data-glb-furniture="loaded", got data-glb-rigs="${actual.rigs}", data-glb-furniture="${actual.furniture}"${failedDetail}.`,
    );
  }
}

/**
 * Fast PNG capture from a preserveDrawingBuffer-enabled WebGL canvas.
 * Avoids slow SwiftShader compositor screenshot stalls while returning a full PNG Buffer
 * verified through decodePng / assertPngNonBlank / assertPngFramesDiffer.
 */
async function captureCanvasPngFast(canvas, label) {
  const dataUrl = await canvas.evaluate((el) => {
    try {
      return el.toDataURL('image/png');
    } catch {
      return null;
    }
  });
  if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/png;base64,')) {
    return Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64');
  }
  throw new Error(
    `Failed to capture PNG via preserved WebGL drawing buffer for [${label}]`,
  );
}

/**
 * Lightweight in-page pixel & luminance sampler for intermediate steps (avoids expensive
 * SwiftShader full-frame PNG encoding while preserving blank-frame & luminance-drop checks).
 */
async function sampleCanvasStatsFast(canvas, label, options = {}) {
  const { requireFastBuffer = true } = options;
  const sampleOnce = () =>
    canvas.evaluate((el) => {
      const sampleW = 128;
      const sampleH = 80;
      const off = document.createElement('canvas');
      off.width = sampleW;
      off.height = sampleH;
      const ctx = off.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        return null;
      }
      ctx.drawImage(el, 0, 0, sampleW, sampleH);
      const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
      let totalSamples = 0;
      let nonZeroRgbSamples = 0;
      let nonBackgroundSamples = 0;
      let lumSum = 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumR2 = 0;
      let sumG2 = 0;
      let sumB2 = 0;
      const distinct = new Set();

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        totalSamples += 1;
        if (r > 8 || g > 8 || b > 8) nonZeroRgbSamples += 1;
        const isNearBlack = r <= 6 && g <= 6 && b <= 6;
        const bgDiff = Math.abs(r - 15) + Math.abs(g - 23) + Math.abs(b - 42);
        if (!isNearBlack && bgDiff > 12) nonBackgroundSamples += 1;
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        lumSum += lum;
        sumR += r;
        sumG += g;
        sumB += b;
        sumR2 += r * r;
        sumG2 += g * g;
        sumB2 += b * b;
        if (distinct.size < 32) {
          distinct.add(r);
          distinct.add(g);
          distinct.add(b);
        }
      }
      const denom = Math.max(1, totalSamples);
      const meanLuminance = lumSum / denom;
      const meanR = sumR / denom;
      const meanG = sumG / denom;
      const meanB = sumB / denom;
      const varR = Math.max(0, sumR2 / denom - meanR * meanR);
      const varG = Math.max(0, sumG2 / denom - meanG * meanG);
      const varB = Math.max(0, sumB2 / denom - meanB * meanB);
      const rgbVariance = varR + varG + varB;
      const nonBackgroundRatio = nonBackgroundSamples / denom;
      return {
        totalSamples,
        nonZeroRgbSamples,
        nonBackgroundSamples,
        nonBackgroundRatio,
        meanLuminance,
        rgbVariance,
        distinctColors: distinct.size,
        usedFastPath: true,
      };
    });

  const stats = await sampleOnce();
  if (!stats || stats.nonZeroRgbSamples < 10) {
    if (requireFastBuffer) {
      throw new Error(
        `Fast canvas sample [${label}] failed to read non-zero pixels via ctx.drawImage with ?webglPreserveBuffer=1 active (stats=${JSON.stringify(stats)}).`,
      );
    }
    const png = await canvas.screenshot({
      type: 'png',
      animations: 'disabled',
      timeout: SCREENSHOT_TIMEOUT_MS,
    });
    return assertPngNonBlank(png, label);
  }

  if (
    stats.nonZeroRgbSamples < 10 ||
    stats.meanLuminance < 12 ||
    stats.nonBackgroundRatio < 0.05 ||
    stats.rgbVariance < 25 ||
    stats.distinctColors < 4
  ) {
    throw new Error(
      `Fast canvas sample [${label}] appears blank, solid clearColor, or near-black (meanLuminance=${stats.meanLuminance.toFixed(2)}, nonBgRatio=${stats.nonBackgroundRatio.toFixed(3)}, rgbVariance=${stats.rgbVariance.toFixed(2)}, nonZeroRgbSamples=${stats.nonZeroRgbSamples}, distinctColors=${stats.distinctColors}).`,
    );
  }
  return stats;
}

async function assertElevenCharactersPresent(page, label) {
  const result = await page.evaluate((expectedRigGroups) => {
    const shell = document.querySelector('[data-testid="office-3d-canvas"]');
    const rigs = (shell?.getAttribute('data-glb-rigs') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const missingGroups = expectedRigGroups.filter(
      (group) => !group.some((rig) => rigs.includes(rig)),
    );
    const activeCharacterCount =
      window.__sloopWebglTestHooks?.getActiveCharacterCount?.() ?? 0;
    return { rigCount: rigs.length, missingGroups, activeCharacterCount };
  }, EXPECTED_FLAGSHIP_GLB_RIG_GROUPS);

  if (
    result.missingGroups.length > 0 ||
    result.activeCharacterCount < EXPECTED_FLAGSHIP_GLB_RIG_GROUPS.length
  ) {
    throw new Error(
      `11-character presence check failed on [${label}]: rigCount=${result.rigCount}, activeCharacterCount=${result.activeCharacterCount}, missingGroups=${JSON.stringify(result.missingGroups)}`,
    );
  }
}

async function assertGitHubUiNeutrality(page, label) {
  const findings = await page.evaluate(() => {
    const isVisible = (el) => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const visibleGitHubLinks = Array.from(document.querySelectorAll('a[href*="github.com"]'))
      .filter((el) => isVisible(el))
      .map((el) => el.getAttribute('href'));
    const bodyText = document.body?.innerText || '';
    const hasRepoSlug = /Clara-rgb-bit\/sloop/i.test(bodyText);
    const hasBotBadge = /\[bot\]/i.test(bodyText);
    return { visibleGitHubLinks, hasRepoSlug, hasBotBadge };
  });

  if (
    findings.visibleGitHubLinks.length > 0 ||
    findings.hasRepoSlug ||
    findings.hasBotBadge
  ) {
    throw new Error(
      `SHOW_GITHUB_UI=false neutrality violation on [${label}]: ${JSON.stringify(findings)}`,
    );
  }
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
      animations: 'disabled',
      timeout: FAILURE_SCREENSHOT_TIMEOUT_MS,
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

async function fastClickVisible(locator, timeout = 10_000) {
  await locator.waitFor({ state: 'visible', timeout });
  await locator.click({ force: true, timeout });
}

async function runDesktopChecks(browser, baseUrl) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });
  await context.tracing.start({ screenshots: false, snapshots: true });
  const page = await context.newPage();
  let errors = null;

  try {
    await setupDeterministicRoutes(page);
    errors = await attachErrorCollectors(page);

    const smokeUrl = `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}webglPreserveBuffer=1`;
    await page.goto(smokeUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });

    const stage = page.locator('[data-testid="virtual-office-stage"]');
    await stage.waitFor({ state: 'visible', timeout: 45_000 });

    // Wait for WebGL 3D mode (must NOT degrade to 2D fallback)
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="virtual-office-stage"]')
          ?.getAttribute('data-render-mode') === 'webgl3d',
      undefined,
      { timeout: 45_000 },
    );

    const canvas = page.locator('[data-testid="office-3d-canvas"] canvas').first();
    await canvas.waitFor({ state: 'visible', timeout: 45_000 });

    const box = await canvas.boundingBox();
    if (!box || box.width < 200 || box.height < 150) {
      throw new Error(
        `3D WebGL canvas has invalid dimensions: ${JSON.stringify(box)}`,
      );
    }

    // Verify all 5 flagship character GLBs and furniture GLB loaded without silent fallback
    await assertGlbAssetsLoaded(page, 'desktop (1280x800)');

    await waitAnimationFrames(page, 1);

    // Assert zero compact 26x26px role-initials badges over 3D characters
    await assertNoCompactOverheadBadges(page, 'desktop-initial');

    // Assert initial canvas frame is non-blank (with unfiltered PNG scanlines)
    const initialPng = await captureCanvasPngFast(canvas, 'desktop-initial');
    const initialStats = assertPngNonBlank(initialPng, 'desktop-initial');

    // Verify SHOW_GITHUB_UI = false neutrality in the live desktop DOM
    await assertGitHubUiNeutrality(page, 'desktop-initial');

    // Verify clickable 3D easter egg prop interaction -> memo popover -> reroll -> Escape close
    const propPoint = await page.evaluate(() =>
      window.__sloopWebglTestHooks?.getInteractivePropScreenPoint?.() ?? null,
    );
    if (!propPoint) {
      throw new Error('Could not resolve any clickable 3D easter egg prop screen coordinate in overview camera.');
    }
    await page.mouse.click(propPoint.x, propPoint.y);
    const propPopover = page.locator('[data-testid="office-prop-memo-popover"]');
    await propPopover.waitFor({ state: 'visible', timeout: 10_000 });
    const propRerollBtn = page.locator('[data-testid="office-prop-memo-reroll"]');
    await propRerollBtn.waitFor({ state: 'visible', timeout: 5_000 });
    await propRerollBtn.click();
    await page.keyboard.press('Escape');
    await propPopover.waitFor({ state: 'hidden', timeout: 10_000 });

    // Verify character selection via keyboard shortcut opens Clara drawer + BYOK tabs + queued tasks + expanded overhead tag
    await page.keyboard.press('1');
    const drawer = page.locator('[data-testid="office-character-drawer"]');
    await drawer.waitFor({ state: 'visible', timeout: 10_000 });
    const claraChatTab = page.locator('[data-testid="clara-drawer-tab-chat"]');
    const claraDetailsTab = page.locator('[data-testid="clara-drawer-tab-details"]');
    await claraChatTab.waitFor({ state: 'visible', timeout: 10_000 });
    await claraDetailsTab.waitFor({ state: 'visible', timeout: 10_000 });
    await fastClickVisible(claraDetailsTab);
    await page.locator('[data-testid="clara-queued-tasks-section"]').waitFor({ state: 'visible', timeout: 10_000 });
    const queuedTaskCount = await page.locator('[data-testid="clara-queued-task-item"]').count();
    if (queuedTaskCount < 2) {
      throw new Error(`Expected >= 2 Clara queued task items in details tab, found ${queuedTaskCount}`);
    }
    await page.locator('[data-testid="clara-details-configure-btn"]').waitFor({ state: 'visible', timeout: 10_000 });
    await fastClickVisible(claraChatTab);
    const chatSelected = await claraChatTab.getAttribute('aria-selected');
    if (chatSelected !== 'true') {
      throw new Error(`Expected clara-drawer-tab-chat aria-selected="true" after switching back, got "${chatSelected}"`);
    }
    // Switch back to details tab so default non-chat drawer height is preserved for subsequent mobile HUD checks
    await fastClickVisible(claraDetailsTab);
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

    // Gate 2: 4-step orbit pointer drag across the canvas, verifying no black-frame flicker & actual frame change
    const startX = box.x + box.width * 0.45;
    const startY = box.y + box.height * 0.5;
    const dragSteps = [
      { x: startX + 70, y: startY - 18 },
      { x: startX + 140, y: startY - 8 },
      { x: startX + 80, y: startY + 22 },
      { x: startX - 40, y: startY + 10 },
    ];

    let lastOrbitPng = initialPng;
    let lastStats = initialStats;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    for (let i = 0; i < dragSteps.length; i += 1) {
      const step = dragSteps[i];
      await page.mouse.move(step.x, step.y, { steps: 1 });
      await waitAnimationFrames(page, 1);
      const mode = await stage.getAttribute('data-render-mode');
      if (mode !== 'webgl3d') {
        throw new Error(`Render mode degraded to "${mode}" during orbit drag step ${i + 1}`);
      }
      if (i === dragSteps.length - 1) {
        const stepPng = await captureCanvasPngFast(canvas, `orbit-step-${i + 1}`);
        const stepStats = assertPngNonBlank(stepPng, `orbit-step-${i + 1}`);
        assertLuminanceStable(lastStats, stepStats, `orbit-step-${i + 1}`);
        lastOrbitPng = stepPng;
        lastStats = stepStats;
      } else {
        const stepStats = await sampleCanvasStatsFast(canvas, `orbit-step-${i + 1}`);
        assertLuminanceStable(lastStats, stepStats, `orbit-step-${i + 1}`);
        lastStats = stepStats;
      }
    }
    await page.mouse.up();
    assertPngFramesDiffer(initialPng, lastOrbitPng, 'orbit-drag');

    // Wheel zoom check with frame-diff & luminance stability
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.mouse.wheel(0, -240);
    await waitAnimationFrames(page, 1);
    const afterZoomInPng = await captureCanvasPngFast(canvas, 'after-wheel-zoom-in');
    const afterZoomInStats = assertPngNonBlank(afterZoomInPng, 'after-wheel-zoom-in');
    assertLuminanceStable(lastStats, afterZoomInStats, 'wheel-zoom-in');
    assertPngFramesDiffer(lastOrbitPng, afterZoomInPng, 'wheel-zoom-in');
    await page.mouse.wheel(0, 180);
    await waitAnimationFrames(page, 1);
    const afterZoomStats = await sampleCanvasStatsFast(canvas, 'after-wheel-zoom');
    assertLuminanceStable(afterZoomInStats, afterZoomStats, 'wheel-zoom-out');

    // Camera preset switch + reset button check with frame-difference & luminance stability verification
    const presetButtons = page.locator(
      '.office-camera-presets button:not([data-testid="office-reset-camera-btn"])',
    );
    const presetCount = await presetButtons.count();
    if (presetCount < 2) {
      throw new Error(
        `Expected >= 2 camera preset buttons in .office-camera-presets, found ${presetCount}.`,
      );
    }
    await fastClickVisible(presetButtons.nth(1));
    await waitAnimationFrames(page, 1);
    const presetPng = await captureCanvasPngFast(canvas, 'after-camera-preset');
    const presetStats = assertPngNonBlank(presetPng, 'after-camera-preset');
    assertLuminanceStable(afterZoomStats, presetStats, 'camera-preset-switch');
    assertPngFramesDiffer(afterZoomInPng, presetPng, 'camera-preset-switch');

    const resetBtn = page.locator('[data-testid="office-reset-camera-btn"]');
    await fastClickVisible(resetBtn);
    await waitAnimationFrames(page, 1);

    const modeAfterReset = await stage.getAttribute('data-render-mode');
    if (modeAfterReset !== 'webgl3d') {
      throw new Error(`Expected data-render-mode="webgl3d" after camera reset, got "${modeAfterReset}"`);
    }
    const resetPng = await captureCanvasPngFast(canvas, 'after-camera-reset');
    const resetStats = assertPngNonBlank(resetPng, 'after-camera-reset');
    assertLuminanceStable(presetStats, resetStats, 'camera-reset');
    assertPngFramesDiffer(presetPng, resetPng, 'camera-reset');

    // Gate 1: Verify all 5 lifecycle phases, sub-step popover (pm_analysis, qa_ci, gate_audit), luminance stability, 11-character presence, and Break Mode (.is-break-mode)
    const substepTrigger = page.locator('[data-testid="workflow-substep-trigger"]');
    const substepPopover = page.locator('[data-testid="workflow-substep-popover"]');
    let phasePrevStats = resetStats;

    // Phase 1: intake + pm_analysis sub-step
    const intakeBtn = page.locator('[data-testid="lifecycle-phase-intake"]');
    await fastClickVisible(intakeBtn);
    await waitForStageAttribute(page, 'data-lifecycle-phase', 'intake', 'after clicking intake phase button');
    await waitAnimationFrames(page, 1);
    const intakeStats = await sampleCanvasStatsFast(canvas, 'lifecycle-phase-intake');
    assertLuminanceStable(phasePrevStats, intakeStats, 'lifecycle-phase-intake');
    phasePrevStats = intakeStats;
    await assertElevenCharactersPresent(page, 'lifecycle-phase-intake');
    await fastClickVisible(substepTrigger);
    await substepPopover.waitFor({ state: 'visible', timeout: 5_000 });
    await fastClickVisible(page.locator('[data-testid="workflow-stage-pm_analysis"]'), 5_000);
    await substepPopover.waitFor({ state: 'hidden', timeout: 5_000 });
    await waitForStageAttribute(page, 'data-stage', 'pm_analysis', 'after selecting pm_analysis sub-step');

    // Phase 2: dispatch
    await fastClickVisible(page.locator('[data-testid="lifecycle-phase-dispatch"]'));
    await waitForStageAttribute(page, 'data-lifecycle-phase', 'dispatch', 'after clicking dispatch phase button');
    await waitAnimationFrames(page, 1);
    const dispatchStats = await sampleCanvasStatsFast(canvas, 'lifecycle-phase-dispatch');
    assertLuminanceStable(phasePrevStats, dispatchStats, 'lifecycle-phase-dispatch');
    phasePrevStats = dispatchStats;
    await assertElevenCharactersPresent(page, 'lifecycle-phase-dispatch');

    // Phase 3: working + qa_ci and gate_audit sub-steps + Escape closing popover
    await fastClickVisible(page.locator('[data-testid="lifecycle-phase-working"]'));
    await waitForStageAttribute(page, 'data-lifecycle-phase', 'working', 'after clicking working phase button');
    await waitAnimationFrames(page, 1);
    const workingStats = await sampleCanvasStatsFast(canvas, 'lifecycle-phase-working');
    assertLuminanceStable(phasePrevStats, workingStats, 'lifecycle-phase-working');
    phasePrevStats = workingStats;
    await assertElevenCharactersPresent(page, 'lifecycle-phase-working');
    await fastClickVisible(substepTrigger);
    await substepPopover.waitFor({ state: 'visible', timeout: 5_000 });
    await fastClickVisible(page.locator('[data-testid="workflow-stage-qa_ci"]'), 5_000);
    await substepPopover.waitFor({ state: 'hidden', timeout: 5_000 });
    await waitForStageAttribute(page, 'data-stage', 'qa_ci', 'after selecting qa_ci sub-step');

    await fastClickVisible(substepTrigger);
    await substepPopover.waitFor({ state: 'visible', timeout: 5_000 });
    await fastClickVisible(page.locator('[data-testid="workflow-stage-gate_audit"]'), 5_000);
    await substepPopover.waitFor({ state: 'hidden', timeout: 5_000 });
    await waitForStageAttribute(page, 'data-stage', 'gate_audit', 'after selecting gate_audit sub-step');

    // Verify Escape closes open sub-step popover cleanly
    await fastClickVisible(substepTrigger);
    await substepPopover.waitFor({ state: 'visible', timeout: 5_000 });
    await page.keyboard.press('Escape');
    await substepPopover.waitFor({ state: 'hidden', timeout: 5_000 });

    // Phase 4: release (assert before rAFs so slow SwiftShader frames cannot outrun the 4.2s RELEASE_WRAPUP_DURATION_MS auto-transition to idle)
    await fastClickVisible(page.locator('[data-testid="lifecycle-phase-release"]'));
    await waitForStageAttribute(page, 'data-lifecycle-phase', 'release', 'after clicking release phase button');
    await waitAnimationFrames(page, 1);
    const releaseStats = await sampleCanvasStatsFast(canvas, 'lifecycle-phase-release');
    assertLuminanceStable(phasePrevStats, releaseStats, 'lifecycle-phase-release');
    phasePrevStats = releaseStats;
    await assertElevenCharactersPresent(page, 'lifecycle-phase-release');

    // Phase 5: idle -> confirm .is-break-mode is applied
    await fastClickVisible(page.locator('[data-testid="lifecycle-phase-idle"]'));
    await waitForStageAttribute(page, 'data-lifecycle-phase', 'idle', 'after clicking idle phase button');
    await waitForStageClass(page, 'is-break-mode', 'in idle phase');
    await waitAnimationFrames(page, 1);
    const idleStats = await sampleCanvasStatsFast(canvas, 'lifecycle-phase-idle');
    assertLuminanceStable(phasePrevStats, idleStats, 'lifecycle-phase-idle');
    await assertElevenCharactersPresent(page, 'lifecycle-phase-idle');

    // Return to working phase for clean screenshot state
    await fastClickVisible(page.locator('[data-testid="lifecycle-phase-working"]'));
    await waitForStageAttribute(page, 'data-lifecycle-phase', 'working', 'after returning to working phase');
    if (OPTIONAL_SCREENSHOT_DIR) {
      await waitAnimationFrames(page, 1);
    }

    // Gate 3: Expanded keyboard navigation checks (Tab focus movement, modal Escape focus restoration)
    const activeBeforeTab = await page.evaluate(() => {
      const el = document.activeElement;
      return el ? `${el.tagName}:${el.getAttribute('data-testid') || el.className || ''}` : 'null';
    });
    await page.keyboard.press('Tab');
    const activeAfterTab1 = await page.evaluate(() => {
      const el = document.activeElement;
      return el ? `${el.tagName}:${el.getAttribute('data-testid') || el.className || ''}` : 'null';
    });
    await page.keyboard.press('Tab');
    const activeAfterTab2 = await page.evaluate(() => {
      const el = document.activeElement;
      return el ? `${el.tagName}:${el.getAttribute('data-testid') || el.className || ''}` : 'null';
    });
    if (activeBeforeTab === activeAfterTab1 && activeAfterTab1 === activeAfterTab2) {
      throw new Error(
        `Keyboard Tab did not move focus (activeElement remained "${activeBeforeTab}").`,
      );
    }

    // Verify modal focus restoration after Escape on CreateTaskModal
    const newTaskBtn = page.locator('button.glow-cta-btn').first();
    await newTaskBtn.waitFor({ state: 'visible', timeout: 10_000 });
    await newTaskBtn.focus();
    await newTaskBtn.click({ force: true, timeout: 10_000 });
    const createModal = page.locator('[role="dialog"][aria-labelledby="create-task-modal-title"]');
    await createModal.waitFor({ state: 'visible', timeout: 10_000 });
    await page.keyboard.press('Escape');
    await createModal.waitFor({ state: 'hidden', timeout: 10_000 });
    const focusedAfterModalEscape = await page.evaluate(
      () => document.activeElement?.classList.contains('glow-cta-btn') ?? false,
    );
    if (!focusedAfterModalEscape) {
      throw new Error(
        'Expected focus to restore to button.glow-cta-btn after closing CreateTaskModal with Escape.',
      );
    }

    // Gate 4: Desktop horizontal overflow check
    const overflow = await assertNoHorizontalOverflow(page, 'desktop (1280x800)');

    // Optional verification screenshot for PR attachment
    if (OPTIONAL_SCREENSHOT_DIR) {
      fs.mkdirSync(OPTIONAL_SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({
        path: path.join(OPTIONAL_SCREENSHOT_DIR, 'webgl-smoke-desktop-1280x800.png'),
        fullPage: false,
        animations: 'disabled',
        timeout: SCREENSHOT_TIMEOUT_MS,
      });
    }

    // Verify 0 unexpected errors BEFORE active context-loss test
    await assertNoCollectedErrors(errors, 'Desktop (pre-context-loss)');

    // Active GPU context-loss & restoration check via real WEBGL_lose_context extension
    errors.isExpectedContextRestoreWindow = true;
    try {
      const contextRecoveryResult = await canvas.evaluate(
        (el) =>
          new Promise((resolve) => {
            const gl = el.getContext('webgl2') || el.getContext('webgl');
            if (!gl) {
              resolve({ ok: false, reason: 'Could not obtain live WebGL context from canvas' });
              return;
            }
            const ext = gl.getExtension('WEBGL_lose_context');
            if (!ext) {
              resolve({ ok: false, reason: 'WEBGL_lose_context extension unavailable' });
              return;
            }

            let lostFired = false;
            let restoredFired = false;
            const onLost = () => {
              lostFired = true;
            };
            const onRestored = () => {
              restoredFired = true;
              cleanup();
              resolve({ ok: true, lostFired, restoredFired });
            };
            const timer = setTimeout(() => {
              cleanup();
              resolve({
                ok: false,
                reason: `Timed out waiting for webglcontextrestored (lostFired=${lostFired}, restoredFired=${restoredFired})`,
              });
            }, 12_000);

            const cleanup = () => {
              clearTimeout(timer);
              el.removeEventListener('webglcontextlost', onLost);
              el.removeEventListener('webglcontextrestored', onRestored);
            };

            el.addEventListener('webglcontextlost', onLost, { once: true });
            el.addEventListener('webglcontextrestored', onRestored, { once: true });
            window.__expectedWebglContextLostCount = (window.__expectedWebglContextLostCount || 0) + 1;
            ext.loseContext();
            setTimeout(() => {
              ext.restoreContext();
            }, 150);
          }),
      );

      if (!contextRecoveryResult?.ok) {
        throw new Error(
          `Active WEBGL_lose_context recovery check failed: ${contextRecoveryResult?.reason ?? 'unknown error'}`,
        );
      }

      await waitAnimationFrames(page, 1);
      const modeAfterRestore = await stage.getAttribute('data-render-mode');
      if (modeAfterRestore !== 'webgl3d') {
        throw new Error(
          `Expected data-render-mode="webgl3d" after WEBGL_lose_context restore, got "${modeAfterRestore}"`,
        );
      }
      const restoredPng = await captureCanvasPngFast(canvas, 'after-webgl-context-restore');
      assertPngNonBlank(restoredPng, 'after-webgl-context-restore');
    } finally {
      errors.isExpectedContextRestoreWindow = false;
    }

    // Error assertions (unexpected webglcontextlost, requestfailed, HTTP 4xx/5xx, console, pageerror)
    await assertNoCollectedErrors(errors, 'Desktop');

    console.log(
      `[webgl-smoke] Desktop 1280x800 PASS: canvas=${Math.round(box.width)}x${Math.round(box.height)}, glbRigs=${EXPECTED_FLAGSHIP_GLB_RIG_GROUPS.length}/${EXPECTED_FLAGSHIP_GLB_RIG_GROUPS.length}, glbFurniture=loaded, lifecyclePhases=5/5, substeps=3/3, breakMode=true, keyboardNav=true, contextLossRecovery=true, compactBadges=0, expandedTagsOnSelect=${expandedTagCount}, scrollWidth=${overflow.scrollWidth}/${overflow.innerWidth}, 0 errors`,
    );

    // Run Mobile 390x844 checks by resizing the live single-context page (eliminating redundant cold 11-GLB reload)
    await runMobileChecksOnLivePage(page, errors);

    await context.tracing.stop();
  } catch (err) {
    await logCollectedErrorsOnFailure(errors, 'Desktop/Mobile');
    await saveFailureArtifacts(context, page, 'desktop');
    throw err;
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }
}

async function runMobileChecksOnLivePage(page, errors) {
  await page.setViewportSize({ width: 390, height: 844 });
  await waitAnimationFrames(page, 1);

  const stage = page.locator('[data-testid="virtual-office-stage"]');
  await stage.waitFor({ state: 'visible', timeout: 45_000 });

  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="virtual-office-stage"]')
        ?.getAttribute('data-render-mode') === 'webgl3d',
    undefined,
    { timeout: 45_000 },
  );

  const mobileCanvas = page.locator('[data-testid="office-3d-canvas"] canvas').first();
  await mobileCanvas.waitFor({ state: 'visible', timeout: 45_000 });

  const mobileBox = await mobileCanvas.boundingBox();
  if (!mobileBox || mobileBox.width < 200 || mobileBox.height < 150) {
    throw new Error(
      `Mobile 3D WebGL canvas has invalid dimensions at 390x844: ${JSON.stringify(mobileBox)}`,
    );
  }

  await assertGlbAssetsLoaded(page, 'mobile (390x844)');

  // Verify mobile canvas renders non-blank pixels (unfiltered PNG scanlines)
  const mobileCanvasPng = await captureCanvasPngFast(mobileCanvas, 'mobile-390x844');
  assertPngNonBlank(mobileCanvasPng, 'mobile-390x844');

  await assertNoCompactOverheadBadges(page, 'mobile (390x844)');

  // Verify mobile 3D HUD badges and single-row camera toolbar do not overlap at 390x844
  // First require lifecycle-phase-intake button to be visible and switch to intake phase,
  // then select a character so .office-3d-detail-drawer opens above .office-camera-presets.
  const mobileIntakeBtn = page.locator('[data-testid="lifecycle-phase-intake"]');
  await fastClickVisible(mobileIntakeBtn);
  await waitForStageAttribute(page, 'data-lifecycle-phase', 'intake', 'mobile HUD overlap check');

  // Blur any focused input/button and select character #1 to open .office-3d-detail-drawer
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active && typeof active.blur === 'function') {
      active.blur();
    }
  });
  await page.keyboard.press('1');
  const mobileDrawer = page.locator('.office-3d-detail-drawer');
  await mobileDrawer.waitFor({ state: 'visible', timeout: 10_000 });

  const hudLayoutCheck = await page.evaluate(() => {
    const getVisibleRect = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return null;
      }
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return null;
      return {
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
    };

    const rectsIntersect = (a, b) => {
      if (!a || !b) return false;
      const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      return overlapX > 0.5 && overlapY > 0.5;
    };

    const ciHud = getVisibleRect('.virtual-office-stage.is-webgl-3d .room-ci-hud');
    const handoff = getVisibleRect('.virtual-office-stage.is-webgl-3d .room-handoff-artifact');
    const prBeacon = getVisibleRect('.virtual-office-stage.is-webgl-3d .room-pr-cube-beacon.is-webgl-docked');
    const drawer = getVisibleRect('.office-3d-detail-drawer');
    const cameraPresets = getVisibleRect('.office-camera-presets');

    return {
      ciHud,
      handoff,
      prBeacon,
      drawer,
      cameraPresets,
      ciAndHandoffOverlap: rectsIntersect(ciHud, handoff),
      ciAndPrBeaconOverlap: rectsIntersect(ciHud, prBeacon),
      drawerAndCameraOverlap: rectsIntersect(drawer, cameraPresets),
    };
  });

  if (!hudLayoutCheck.ciHud) {
    throw new Error('Mobile .room-ci-hud badge not visible at 390x844');
  }
  if (!hudLayoutCheck.prBeacon) {
    throw new Error('Mobile .room-pr-cube-beacon.is-webgl-docked badge not visible at 390x844');
  }
  if (!hudLayoutCheck.drawer) {
    throw new Error('Mobile .office-3d-detail-drawer not visible after character selection at 390x844');
  }
  if (!hudLayoutCheck.cameraPresets) {
    throw new Error('Mobile .office-camera-presets toolbar not visible at 390x844');
  }
  if (hudLayoutCheck.cameraPresets.height > 46) {
    throw new Error(
      `Mobile .office-camera-presets wrapped to multiple rows (height=${hudLayoutCheck.cameraPresets.height.toFixed(1)}px > 46px)`,
    );
  }
  if (hudLayoutCheck.ciAndHandoffOverlap) {
    throw new Error(
      `Mobile HUD overlap detected between .room-ci-hud (${JSON.stringify(hudLayoutCheck.ciHud)}) and .room-handoff-artifact (${JSON.stringify(hudLayoutCheck.handoff)})`,
    );
  }
  if (hudLayoutCheck.ciAndPrBeaconOverlap) {
    throw new Error(
      `Mobile HUD overlap detected between .room-ci-hud (${JSON.stringify(hudLayoutCheck.ciHud)}) and .room-pr-cube-beacon.is-webgl-docked (${JSON.stringify(hudLayoutCheck.prBeacon)})`,
    );
  }
  if (hudLayoutCheck.drawerAndCameraOverlap) {
    throw new Error(
      `Mobile HUD overlap detected between .office-3d-detail-drawer (${JSON.stringify(hudLayoutCheck.drawer)}) and .office-camera-presets (${JSON.stringify(hudLayoutCheck.cameraPresets)})`,
    );
  }

  const overflow = await assertNoHorizontalOverflow(page, 'mobile (390x844)');

  if (OPTIONAL_SCREENSHOT_DIR) {
    fs.mkdirSync(OPTIONAL_SCREENSHOT_DIR, { recursive: true });
    await page.screenshot({
      path: path.join(OPTIONAL_SCREENSHOT_DIR, 'webgl-smoke-mobile-390x844-drawer.png'),
      fullPage: false,
      animations: 'disabled',
      timeout: SCREENSHOT_TIMEOUT_MS,
    });
  }

  await page.keyboard.press('Escape');
  await mobileDrawer.waitFor({ state: 'hidden', timeout: 10_000 });

  // Scroll back to top of viewport after clicking lower phase buttons so first-fold vertical budget is measured accurately
  await page.evaluate(() => window.scrollTo(0, 0));

  // Verify default collapsed 390x844 mobile vertical budget & single top HUD row
  const mobileVerticalBudget = await page.evaluate(() => {
    const stageEl = document.querySelector('[data-testid="virtual-office-stage"]');
    const stageRect = stageEl ? stageEl.getBoundingClientRect() : null;
    const prBeacon = document.querySelector('.virtual-office-stage.is-webgl-3d .room-pr-cube-beacon.is-webgl-docked');
    const ciHud = document.querySelector('.virtual-office-stage.is-webgl-3d .room-ci-hud');
    const handoffEl = document.querySelector('.virtual-office-stage.is-webgl-3d .room-handoff-artifact');
    const cameraBar = document.querySelector('.office-camera-bar');
    const handoffStyle = handoffEl ? window.getComputedStyle(handoffEl) : null;
    const handoffVisible = Boolean(
      handoffEl &&
        handoffStyle &&
        handoffStyle.display !== 'none' &&
        handoffStyle.visibility !== 'hidden' &&
        handoffEl.getBoundingClientRect().height > 0,
    );
    const prRect = prBeacon ? prBeacon.getBoundingClientRect() : null;
    const ciRect = ciHud ? ciHud.getBoundingClientRect() : null;
    const camRect = cameraBar ? cameraBar.getBoundingClientRect() : null;
    const topHudBottom = Math.max(
      prRect ? prRect.bottom : stageRect ? stageRect.top : 0,
      ciRect ? ciRect.bottom : stageRect ? stageRect.top : 0,
    );
    const bottomBarTop = camRect ? camRect.top : stageRect ? stageRect.bottom : 0;
    return {
      stageTop: stageRect ? stageRect.top : -1,
      stageHeight: stageRect ? stageRect.height : 0,
      unobstructedCanvasHeight: bottomBarTop - topHudBottom,
      handoffVisible,
    };
  });

  if (mobileVerticalBudget.stageTop < 0 || mobileVerticalBudget.stageTop > 145) {
    throw new Error(
      `Mobile 390x844 .virtual-office-stage top offset ${mobileVerticalBudget.stageTop.toFixed(1)}px exceeds 145px budget`,
    );
  }
  if (mobileVerticalBudget.stageHeight < 524) {
    throw new Error(
      `Mobile 390x844 .virtual-office-stage height ${mobileVerticalBudget.stageHeight.toFixed(1)}px is below 524px budget`,
    );
  }
  if (mobileVerticalBudget.unobstructedCanvasHeight < 420) {
    throw new Error(
      `Mobile 390x844 unobstructed 3D canvas height ${mobileVerticalBudget.unobstructedCanvasHeight.toFixed(1)}px is below 420px budget`,
    );
  }
  if (mobileVerticalBudget.handoffVisible) {
    throw new Error(
      'Mobile 390x844 .room-handoff-artifact should be moved out of the second in-stage HUD row into the telemetry drawer',
    );
  }

  if (OPTIONAL_SCREENSHOT_DIR) {
    fs.mkdirSync(OPTIONAL_SCREENSHOT_DIR, { recursive: true });
    await page.screenshot({
      path: path.join(OPTIONAL_SCREENSHOT_DIR, 'webgl-smoke-mobile-390x844.png'),
      fullPage: false,
      animations: 'disabled',
      timeout: SCREENSHOT_TIMEOUT_MS,
    });
  }

  // Open the collapsible mobile telemetry drawer and verify live-bar + patrol indicator layout
  const telemetryToggle = page.locator('[data-testid="mobile-telemetry-toggle"]');
  await fastClickVisible(telemetryToggle);
  const telemetryDrawer = page.locator('[data-testid="mobile-telemetry-drawer"]');
  await telemetryDrawer.waitFor({ state: 'visible', timeout: 10_000 });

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
    throw new Error('Mobile [data-testid="clara-patrol-indicator"] not visible inside open telemetry drawer at 390x844');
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
      path: path.join(OPTIONAL_SCREENSHOT_DIR, 'webgl-smoke-mobile-390x844-telemetry-open.png'),
      fullPage: false,
      animations: 'disabled',
      timeout: SCREENSHOT_TIMEOUT_MS,
    });
  }

  // Close telemetry drawer via Escape and confirm it hides cleanly
  await page.keyboard.press('Escape');
  await telemetryDrawer.waitFor({ state: 'hidden', timeout: 10_000 });

  await assertGitHubUiNeutrality(page, 'mobile (390x844)');
  await assertNoCollectedErrors(errors, 'Mobile');

  console.log(
    `[webgl-smoke] Mobile 390x844 PASS: renderMode=webgl3d, stageTop=${Math.round(mobileVerticalBudget.stageTop)}px, stageHeight=${Math.round(mobileVerticalBudget.stageHeight)}px, unobstructedCanvas=${Math.round(mobileVerticalBudget.unobstructedCanvasHeight)}px, canvas=${Math.round(mobileBox.width)}x${Math.round(mobileBox.height)}, glbRigs=${EXPECTED_FLAGSHIP_GLB_RIG_GROUPS.length}/${EXPECTED_FLAGSHIP_GLB_RIG_GROUPS.length}, glbFurniture=loaded, nonBlank=true, scrollWidth=${overflow.scrollWidth}/${overflow.innerWidth}, 0 errors`,
  );
}

async function runFurnitureFallbackCheck(browser, baseUrl) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err?.message || String(err)));

  try {
    await setupDeterministicRoutes(page);
    // Abort character GLBs in this targeted fallback check to avoid a redundant 11-GLB SwiftShader decode
    await page.route('**/models/characters/*.glb*', async (route) => {
      await route.abort();
    });
    // Simulate a single furniture GLB 404 (matching content-hashed filenames like coffee-mug-<hash>.glb)
    await page.route('**/models/furniture/coffee-mug*.glb*', async (route) => {
      await route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
    });

    await page.goto(`${baseUrl}?webglPreserveBuffer=1`, {
      waitUntil: 'domcontentloaded',
      timeout: 45_000,
    });

    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="office-3d-canvas"]');
        if (!el) return false;
        const status = el.getAttribute('data-glb-furniture');
        const failed = el.getAttribute('data-glb-furniture-failed') || '';
        return status === 'partial' && failed.includes('coffee-mug');
      },
      undefined,
      { timeout: 60_000 },
    );

    const fallbackState = await page.evaluate(() => {
      const stageEl = document.querySelector('[data-testid="virtual-office-stage"]');
      const canvasEl = document.querySelector('[data-testid="office-3d-canvas"]');
      return {
        renderMode: stageEl?.getAttribute('data-render-mode') ?? '',
        furniture: canvasEl?.getAttribute('data-glb-furniture') ?? '',
        furnitureFailed: canvasEl?.getAttribute('data-glb-furniture-failed') ?? '',
      };
    });

    if (fallbackState.renderMode !== 'webgl3d') {
      throw new Error(
        `Furniture 404 fallback degraded renderMode to "${fallbackState.renderMode}" instead of staying in webgl3d`,
      );
    }
    if (pageErrors.length > 0) {
      throw new Error(`Furniture 404 fallback produced uncaught pageerror(s):\n${pageErrors.join('\n')}`);
    }

    console.log(
      `[webgl-smoke] Furniture 404 Fallback PASS: renderMode=${fallbackState.renderMode}, data-glb-furniture=${fallbackState.furniture}, data-glb-furniture-failed="${fallbackState.furnitureFailed}"`,
    );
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

    // Run desktop and mobile sequentially on a single SwiftShader WebGL context (no redundant cold 11-GLB reload)
    await runDesktopChecks(browser, preview.url);

    // Lightweight furniture GLB 404 fallback verification
    await runFurnitureFallbackCheck(browser, preview.url);

    console.log('[webgl-smoke] All headless SwiftShader WebGL & layout checks passed.');
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    await preview.stop();
  }
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  main().catch((err) => {
    console.error('[webgl-smoke] FAILED:', err instanceof Error ? err.stack || err.message : err);
    process.exitCode = 1;
  });
}
