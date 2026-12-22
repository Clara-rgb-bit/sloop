import * as THREE from 'three';
import type { WorkflowStageId } from '../types/workflow';

export interface ScreenTelemetryInput {
  stage: WorkflowStageId;
  stageLabel: string;
  requirementId: string;
  prNumber: number;
  ciLabel: string;
  ciTone: 'emerald' | 'cyan' | 'amber' | 'red';
  tick: number;
  isBreakMode?: boolean;
  isReleaseBeat?: boolean;
  reducedMotion?: boolean;
}

export interface OfficeScreenTextures {
  productWall: THREE.CanvasTexture;
  perfWall: THREE.CanvasTexture;
  a11yMonitor: THREE.CanvasTexture;
  codeMonitor: THREE.CanvasTexture;
  qaMonitor: THREE.CanvasTexture;
  meetingTv: THREE.CanvasTexture;
  whiteboard: THREE.CanvasTexture;
  updateDynamic: (input: ScreenTelemetryInput) => void;
  dispose: () => void;
}

function createCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  return { canvas, ctx };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawProductWall(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  input: ScreenTelemetryInput,
) {
  // Deep obsidian glass backdrop
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#07111e');
  bg.addColorStop(1, '#0b192c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Top header bar
  ctx.fillStyle = 'rgba(14, 30, 52, 0.9)';
  ctx.fillRect(0, 0, w, 54);
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 54);
  ctx.lineTo(w, 54);
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 20px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('SLOOP · PRODUCT & LOOP COMMAND TELEMETRY', 24, 34);

  ctx.fillStyle = input.isBreakMode || input.isReleaseBeat ? '#34d399' : '#f5c16c';
  ctx.font = 'bold 18px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(
    input.isBreakMode
      ? 'ALL GREEN · BREAK & LOUNGE'
      : input.isReleaseBeat
        ? 'RELEASE LIVE · ALL GREEN ✓'
        : `${input.requirementId} · ${input.stageLabel}`,
    w - 340,
    34,
  );

  // Panel 1 (Top-Left): Area Trend Chart
  drawRoundedRect(ctx, 24, 74, 460, 198, 12);
  ctx.fillStyle = 'rgba(12, 24, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText('SPRINT VELOCITY & THROUGHPUT (ops/min)', 42, 100);

  // Grid lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 4; i++) {
    const gy = 122 + i * 36;
    ctx.beginPath();
    ctx.moveTo(42, gy);
    ctx.lineTo(466, gy);
    ctx.stroke();
  }

  // Animated sine-like area chart
  const pts: [number, number][] = [];
  for (let i = 0; i <= 14; i++) {
    const px = 42 + (i / 14) * 424;
    const wave =
      Math.sin(i * 0.65 + input.tick * 0.4) * 24 +
      Math.cos(i * 0.35) * 18;
    const py = 188 - wave;
    pts.push([px, py]);
  }
  ctx.beginPath();
  ctx.moveTo(pts[0][0], 254);
  for (const [px, py] of pts) ctx.lineTo(px, py);
  ctx.lineTo(pts[pts.length - 1][0], 254);
  ctx.closePath();
  const areaGrad = ctx.createLinearGradient(0, 120, 0, 254);
  areaGrad.addColorStop(0, 'rgba(34, 211, 238, 0.42)');
  areaGrad.addColorStop(1, 'rgba(34, 211, 238, 0.02)');
  ctx.fillStyle = areaGrad;
  ctx.fill();

  ctx.beginPath();
  pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Panel 2 (Top-Right): Global Loop Topology + Donut KPI
  drawRoundedRect(ctx, 504, 74, 496, 198, 12);
  ctx.fillStyle = 'rgba(12, 24, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(139, 92, 246, 0.35)';
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.fillText('7-LOOP ORCHESTRATION HEALTH', 524, 100);

  // Donut Ring
  const cx = 890;
  const cy = 180;
  ctx.lineWidth = 18;
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.9)';
  ctx.beginPath();
  ctx.arc(cx, cy, 56, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#22d3ee';
  ctx.beginPath();
  ctx.arc(cx, cy, 56, -Math.PI / 2, Math.PI * 1.15);
  ctx.stroke();

  ctx.strokeStyle = '#f59e0b';
  ctx.beginPath();
  ctx.arc(cx, cy, 56, Math.PI * 1.15, Math.PI * 1.42);
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 24px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('98.4%', cx, cy + 8);
  ctx.textAlign = 'left';

  // Node topology dots
  const nodes: [number, number, string][] = [
    [560, 165, '#22d3ee'],
    [625, 138, '#8b5cf6'],
    [690, 180, '#34d399'],
    [630, 224, '#f59e0b'],
    [745, 145, '#38bdf8'],
    [760, 215, '#a78bfa'],
  ];
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < nodes.length - 1; i++) {
    ctx.beginPath();
    ctx.moveTo(nodes[i][0], nodes[i][1]);
    ctx.lineTo(nodes[i + 1][0], nodes[i + 1][1]);
    ctx.stroke();
  }
  for (const [nx, ny, col] of nodes) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(nx, ny, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  // Panel 3 (Bottom-Left): Bar Chart
  drawRoundedRect(ctx, 24, 290, 460, 198, 12);
  ctx.fillStyle = 'rgba(12, 24, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.32)';
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText('PR MERGE & CI PASS DISTRIBUTION', 42, 316);

  const bars = [0.62, 0.84, 0.71, 0.92, 0.78, 0.96, 0.88, 0.69, 0.94, 0.85];
  bars.forEach((val, idx) => {
    const bw = 28;
    const bx = 48 + idx * 41;
    const pulse = Math.sin(input.tick * 0.5 + idx) * 0.05;
    const bh = Math.max(24, (val + pulse) * 130);
    const by = 468 - bh;
    const g = ctx.createLinearGradient(0, by, 0, 468);
    g.addColorStop(0, idx % 3 === 0 ? '#34d399' : '#22d3ee');
    g.addColorStop(1, 'rgba(15, 23, 42, 0.4)');
    ctx.fillStyle = g;
    drawRoundedRect(ctx, bx, by, bw, bh, 4);
    ctx.fill();
  });

  // Panel 4 (Bottom-Right): Active PR & CI Status
  drawRoundedRect(ctx, 504, 290, 496, 198, 12);
  ctx.fillStyle = 'rgba(12, 24, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.fillText('LIVE PIPELINE GATEWAY', 524, 316);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 28px ui-monospace, monospace';
  ctx.fillText(`PR #${input.prNumber}`, 524, 368);

  const badgeColor =
    input.ciTone === 'red'
      ? '#f87171'
      : input.ciTone === 'amber'
        ? '#fbbf24'
        : input.ciTone === 'cyan'
          ? '#22d3ee'
          : '#34d399';
  drawRoundedRect(ctx, 720, 336, 160, 42, 8);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
  ctx.fill();
  ctx.strokeStyle = badgeColor;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = badgeColor;
  ctx.font = 'bold 18px ui-monospace, monospace';
  ctx.fillText(input.ciLabel, 748, 363);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '16px ui-monospace, monospace';
  ctx.fillText('WCAG AA: 98.5%   |   LCP: 0.8s   |   SEC: 0 ALERTS', 524, 426);
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('AUTO-MERGE CI GATE: ARMED & READY', 524, 460);
}

function drawPerfWall(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  input: ScreenTelemetryInput,
) {
  ctx.fillStyle = '#08121f';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#22d3ee';
  ctx.font = 'bold 20px ui-monospace, monospace';
  ctx.fillText('PERFORMANCE TELEMETRY WALL', 24, 38);
  ctx.fillStyle = '#34d399';
  ctx.fillText('LCP 0.8s · INP 18ms', w - 250, 38);

  // Top wave panel
  drawRoundedRect(ctx, 24, 58, w - 48, 190, 12);
  ctx.fillStyle = 'rgba(15, 28, 48, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.4)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Dual line chart (cyan & amber)
  const drawWave = (color: string, phase: number, amp: number, baseY: number) => {
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const px = 44 + (i / 24) * (w - 88);
      const py = baseY - Math.sin(i * 0.5 + input.tick * 0.6 + phase) * amp;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.5;
    ctx.stroke();
  };
  drawWave('#22d3ee', 0, 32, 148);
  drawWave('#f59e0b', 1.7, 22, 180);

  // Bottom 3 circular gauges
  const gauges = [
    { label: 'FPS', val: '60', pct: 0.96, col: '#34d399', x: 180 },
    { label: 'LATENCY', val: '14ms', pct: 0.84, col: '#22d3ee', x: 512 },
    { label: 'HEAP', val: '42%', pct: 0.42, col: '#a78bfa', x: 844 },
  ];
  for (const g of gauges) {
    drawRoundedRect(ctx, g.x - 135, 272, 270, 216, 12);
    ctx.fillStyle = 'rgba(15, 28, 48, 0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.stroke();

    ctx.lineWidth = 14;
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.beginPath();
    ctx.arc(g.x, 372, 54, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = g.col;
    ctx.beginPath();
    ctx.arc(g.x, 372, 54, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * g.pct);
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 24px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(g.val, g.x, 380);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 15px ui-monospace, monospace';
    ctx.fillText(g.label, g.x, 464);
    ctx.textAlign = 'left';
  }
}

function drawA11yMonitor(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = '#091624';
  ctx.fillRect(0, 0, w, h);

  // Left Accessibility Badge Circle
  ctx.fillStyle = 'rgba(52, 211, 153, 0.16)';
  ctx.beginPath();
  ctx.arc(118, h / 2, 72, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = '#34d399';
  ctx.font = 'bold 52px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('A11Y', 118, h / 2 + 18);
  ctx.textAlign = 'left';

  // Right metrics
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 22px ui-monospace, monospace';
  ctx.fillText('WCAG 2.2 AA', 222, 68);
  ctx.fillStyle = '#34d399';
  ctx.font = 'bold 34px ui-monospace, monospace';
  ctx.fillText('98.5% PASS', 222, 114);

  const checks = [
    '✓ Contrast Ratio ≥ 4.5:1',
    '✓ Keyboard Focus Ring',
    '✓ ARIA Landmarks OK',
  ];
  ctx.fillStyle = '#94a3b8';
  ctx.font = '16px ui-monospace, monospace';
  checks.forEach((line, idx) => {
    ctx.fillText(line, 222, 158 + idx * 30);
  });
}

function drawCodeMonitor(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = '#0a0f1a';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#141e30';
  ctx.fillRect(0, 0, w, 28);
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 13px ui-monospace, monospace';
  ctx.fillText('officeSceneBuilder.ts — Sloop 3D', 14, 19);

  const lines: [string, string][] = [
    ['export function', ' buildOfficeScene() {'],
    ['  const', ' renderer = new WebGLRenderer();'],
    ['  const', ' rig = createHumanRig("clara");'],
    ['  rig.', 'syncStrideToVelocity(speed, dt);'],
    ['  return', ' { scene, zones: 8, clip: 0 };'],
    ['}', ' // CI: PASS ✓'],
  ];
  ctx.font = '15px ui-monospace, monospace';
  lines.forEach(([kw, rest], idx) => {
    const y = 62 + idx * 30;
    ctx.fillStyle = '#475569';
    ctx.fillText(String(idx + 1).padStart(2, ' '), 12, y);
    ctx.fillStyle = '#a78bfa';
    ctx.fillText(kw, 44, y);
    ctx.fillStyle = idx === 5 ? '#34d399' : '#e2e8f0';
    ctx.fillText(rest, 44 + kw.length * 9.5, y);
  });
}

function drawQaMonitor(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = '#09131d';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#102436';
  ctx.fillRect(0, 0, w, 30);
  ctx.fillStyle = '#34d399';
  ctx.font = 'bold 14px ui-monospace, monospace';
  ctx.fillText('VITEST REGRESSION MATRIX · ALL GREEN', 14, 20);

  const suites = [
    '✓ VirtualOffice.test.tsx (10/10)',
    '✓ Office3DLayout.test.ts (0 clip)',
    '✓ GitHubIntegration.test.tsx',
    '✓ App.test.tsx (WCAG & ⌘K)',
  ];
  ctx.font = '16px ui-monospace, monospace';
  suites.forEach((s, idx) => {
    ctx.fillStyle = '#34d399';
    ctx.fillText(s, 20, 68 + idx * 40);
  });
}

function drawMeetingTv(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  input: ScreenTelemetryInput,
) {
  ctx.fillStyle = '#091423';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 20px ui-monospace, monospace';
  ctx.fillText(`SYNC HUB · ${input.requirementId}`, 24, 42);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText(input.stageLabel, 24, 96);

  // 7-stage progress nodes
  for (let i = 0; i < 7; i++) {
    const nx = 46 + i * 68;
    const ny = 172;
    ctx.fillStyle = i < 4 ? '#22d3ee' : 'rgba(148, 163, 184, 0.3)';
    ctx.beginPath();
    ctx.arc(nx, ny, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#091423';
    ctx.font = 'bold 14px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), nx, ny + 5);
  }
  ctx.textAlign = 'left';
}

function drawWhiteboard(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = '#e8edf2';
  ctx.fillRect(0, 0, w, h);

  // Subtle grid
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.14)';
  ctx.lineWidth = 1;
  for (let x = 32; x < w; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Title
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('7-Loop Sprint Architecture', 24, 38);

  // Colorful sticky notes
  const stickies = [
    { x: 28, y: 66, w: 92, h: 72, col: '#fef08a', txt: 'Intake' },
    { x: 142, y: 74, w: 92, h: 72, col: '#bae6fd', txt: 'Spec' },
    { x: 256, y: 62, w: 92, h: 72, col: '#bbf7d0', txt: '3D Rig' },
    { x: 370, y: 78, w: 92, h: 72, col: '#ddd6fe', txt: 'CI Gate' },
    { x: 86, y: 176, w: 108, h: 76, col: '#fed7aa', txt: 'Zero Clip' },
    { x: 238, y: 184, w: 112, h: 76, col: '#a7f3d0', txt: 'Deploy ✓' },
  ];
  for (const s of stickies) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
    ctx.fillRect(s.x + 4, s.y + 5, s.w, s.h);
    ctx.fillStyle = s.col;
    ctx.fillRect(s.x, s.y, s.w, s.h);
    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText(s.txt, s.x + 12, s.y + 42);
  }
}

export function createOfficeScreenTextures(
  initial: ScreenTelemetryInput,
): OfficeScreenTextures {
  const pw = createCanvas(1024, 512);
  const perf = createCanvas(1024, 512);
  const a11y = createCanvas(512, 256);
  const code = createCanvas(512, 256);
  const qa = createCanvas(512, 256);
  const tv = createCanvas(512, 256);
  const wb = createCanvas(512, 320);

  if (pw.ctx) drawProductWall(pw.ctx, 1024, 512, initial);
  if (perf.ctx) drawPerfWall(perf.ctx, 1024, 512, initial);
  if (a11y.ctx) drawA11yMonitor(a11y.ctx, 512, 256);
  if (code.ctx) drawCodeMonitor(code.ctx, 512, 256);
  if (qa.ctx) drawQaMonitor(qa.ctx, 512, 256);
  if (tv.ctx) drawMeetingTv(tv.ctx, 512, 256, initial);
  if (wb.ctx) drawWhiteboard(wb.ctx, 512, 320);

  const makeTex = (canvas: HTMLCanvasElement) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  };

  const productWall = makeTex(pw.canvas);
  const perfWall = makeTex(perf.canvas);
  const a11yMonitor = makeTex(a11y.canvas);
  const codeMonitor = makeTex(code.canvas);
  const qaMonitor = makeTex(qa.canvas);
  const meetingTv = makeTex(tv.canvas);
  const whiteboard = makeTex(wb.canvas);

  const makeSignature = (inp: ScreenTelemetryInput) =>
    `${inp.stage}|${inp.stageLabel}|${inp.requirementId}|${inp.prNumber}|${inp.ciLabel}|${inp.ciTone}|${inp.isBreakMode ? '1' : '0'}|${inp.isReleaseBeat ? '1' : '0'}`;

  let lastDataSig = makeSignature(initial);
  let lastWaveTick = initial.tick;

  return {
    productWall,
    perfWall,
    a11yMonitor,
    codeMonitor,
    qaMonitor,
    meetingTv,
    whiteboard,
    updateDynamic(input: ScreenTelemetryInput) {
      const nextSig = makeSignature(input);
      const dataChanged = nextSig !== lastDataSig;
      const tickChanged = !input.reducedMotion && input.tick !== lastWaveTick;

      if (!dataChanged && !tickChanged) {
        return;
      }

      if (dataChanged || tickChanged) {
        if (pw.ctx) {
          drawProductWall(pw.ctx, 1024, 512, input);
          productWall.needsUpdate = true;
        }
        if (perf.ctx) {
          drawPerfWall(perf.ctx, 1024, 512, input);
          perfWall.needsUpdate = true;
        }
        lastWaveTick = input.tick;
      }

      // Meeting TV only redraws when underlying workflow/mode data actually changes
      if (dataChanged && tv.ctx) {
        drawMeetingTv(tv.ctx, 512, 256, input);
        meetingTv.needsUpdate = true;
      }

      lastDataSig = nextSig;
    },
    dispose() {
      productWall.dispose();
      perfWall.dispose();
      a11yMonitor.dispose();
      codeMonitor.dispose();
      qaMonitor.dispose();
      meetingTv.dispose();
      whiteboard.dispose();
    },
  };
}
