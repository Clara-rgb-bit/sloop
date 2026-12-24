import * as THREE from 'three';

export interface WallScreenRoleStatus {
  roleId: string;
  name: string;
  isWorking: boolean;
  stageLabel: string;
  progress: number;
}

export interface WallScreensSnapshot {
  // productWall (左后方产品数据大屏)
  requirementId: string;
  requirementTitle: string;
  overallProgress: number;
  prMergeRate: number;
  openPrCount: number;
  mergedPrCount: number;
  activeWorkingRoles: number;
  totalRoles: number;
  isSynced: boolean;

  // meetingTv (中后方会议室电视大屏)
  roles: WallScreenRoleStatus[];
  stageLabel: string;

  // perfWall (中右侧性能监控大屏)
  ciPassRate: number;
  latestBuildStatus: 'passing' | 'running' | 'failing' | 'idle';
  latestBuildLabel: string;
  efficiencyIndex: number;
  passingCiCount: number;
  totalCiPipelines: number;

  /** When true (idle / tea-break mode), display a restrained New Year festive badge on wall screens. */
  isBreakMode?: boolean;
}

export interface WallScreenRedrawResult {
  productWall: boolean;
  meetingTv: boolean;
  perfWall: boolean;
}

export interface OfficeScreenTextures {
  productWall: THREE.CanvasTexture;
  perfWall: THREE.CanvasTexture;
  a11yMonitor: THREE.CanvasTexture;
  codeMonitor: THREE.CanvasTexture;
  qaMonitor: THREE.CanvasTexture;
  artistMonitor: THREE.CanvasTexture;
  meetingTv: THREE.CanvasTexture;
  whiteboard: THREE.CanvasTexture;
  /**
   * Event-driven redraw for the 3 wall-mounted big screens ONLY (`productWall`, `meetingTv`, `perfWall`).
   * Computes deterministic per-screen snapshot signatures and only redraws + sets `needsUpdate = true`
   * when a screen's signature actually changes. Never called in `requestAnimationFrame`.
   * All desk monitors (`codeMonitor`, `qaMonitor`, `a11yMonitor`, `artistMonitor`) and `whiteboard` remain purely static.
   */
  syncWallScreens: (snapshot: WallScreensSnapshot) => WallScreenRedrawResult;
  dispose: () => void;
}

export const DEFAULT_WALL_SCREENS_SNAPSHOT: WallScreensSnapshot = {
  requirementId: 'SLOOP',
  requirementTitle: '',
  overallProgress: 0,
  prMergeRate: 0,
  openPrCount: 0,
  mergedPrCount: 0,
  activeWorkingRoles: 0,
  totalRoles: 8,
  isSynced: false,
  roles: [
    { roleId: 'clara', name: 'Clara', isWorking: false, stageLabel: '待命', progress: 0 },
    { roleId: 'pm', name: '产品经理', isWorking: false, stageLabel: '待命', progress: 0 },
    { roleId: 'dev-lead', name: '研发主管', isWorking: false, stageLabel: '待命', progress: 0 },
    { roleId: 'qa-lead', name: '测试主管', isWorking: false, stageLabel: '待命', progress: 0 },
    { roleId: 'artist', name: '美工', isWorking: false, stageLabel: '待命', progress: 0 },
    { roleId: 'a11y', name: '无障碍体验官', isWorking: false, stageLabel: '待命', progress: 0 },
    { roleId: 'perf', name: '疯狂性能专家', isWorking: false, stageLabel: '待命', progress: 0 },
    { roleId: 'security', name: '前台', isWorking: false, stageLabel: '待命', progress: 0 },
  ],
  stageLabel: '待机同步中',
  ciPassRate: 100,
  latestBuildStatus: 'idle',
  latestBuildLabel: 'STANDBY',
  efficiencyIndex: 0,
  passingCiCount: 0,
  totalCiPipelines: 0,
};

function clampPct(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
}

function truncateText(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 1))}…`;
}

export function computeProductWallSignature(snapshot: WallScreensSnapshot): string {
  return [
    snapshot.isSynced ? '1' : '0',
    snapshot.isBreakMode ? '1' : '0',
    snapshot.requirementId,
    snapshot.requirementTitle,
    clampPct(snapshot.overallProgress),
    clampPct(snapshot.prMergeRate),
    snapshot.openPrCount,
    snapshot.mergedPrCount,
    snapshot.activeWorkingRoles,
    snapshot.totalRoles,
  ].join('|');
}

export function computeMeetingTvSignature(snapshot: WallScreensSnapshot): string {
  const roleParts = snapshot.roles
    .map(
      (r) =>
        `${r.roleId}:${r.name}:${r.isWorking ? '1' : '0'}:${r.stageLabel}:${clampPct(r.progress)}`,
    )
    .join(',');
  return `${snapshot.isSynced ? '1' : '0'}|${snapshot.isBreakMode ? '1' : '0'}|${snapshot.stageLabel}|${roleParts}`;
}

export function computePerfWallSignature(snapshot: WallScreensSnapshot): string {
  const eff = Number.isFinite(snapshot.efficiencyIndex)
    ? snapshot.efficiencyIndex.toFixed(1)
    : '0.0';
  return [
    snapshot.isSynced ? '1' : '0',
    snapshot.isBreakMode ? '1' : '0',
    clampPct(snapshot.ciPassRate),
    snapshot.latestBuildStatus,
    snapshot.latestBuildLabel,
    eff,
    snapshot.passingCiCount,
    snapshot.totalCiPipelines,
  ].join('|');
}

function isJsdomEnvironment(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

function createCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = isJsdomEnvironment() ? null : canvas.getContext('2d');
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

function drawNewYearWallBadge(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  topY: number,
  label: string,
) {
  const badgeW = 216;
  const badgeH = 30;
  const x = centerX - badgeW / 2;

  drawRoundedRect(ctx, x, topY, badgeW, badgeH, 15);
  const grad = ctx.createLinearGradient(x, topY, x + badgeW, topY);
  grad.addColorStop(0, 'rgba(136, 20, 32, 0.90)');
  grad.addColorStop(1, 'rgba(90, 22, 32, 0.90)');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(226, 192, 128, 0.72)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Warm champagne-gold lantern dot
  ctx.fillStyle = '#f5d28b';
  ctx.beginPath();
  ctx.arc(x + 18, topY + badgeH / 2, 4.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fdecc8';
  ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, centerX + 7, topY + 20);
  ctx.textAlign = 'left';
}

function drawProductWall(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  snapshot: WallScreensSnapshot,
) {
  // Deep obsidian glass backdrop
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#07111e');
  bg.addColorStop(1, '#0b192c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Top header bar
  ctx.fillStyle = 'rgba(14, 30, 52, 0.92)';
  ctx.fillRect(0, 0, w, 58);
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.38)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 58);
  ctx.lineTo(w, 58);
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 20px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('SLOOP · PRODUCT & LOOP COMMAND', 24, 36);

  if (snapshot.isBreakMode) {
    drawNewYearWallBadge(ctx, 646, 14, '新春贺岁 · 团队欢聚');
  }

  const syncColor = snapshot.isSynced ? '#34d399' : '#94a3b8';
  const syncLabel = snapshot.isSynced ? '● LIVE SYNC' : '○ STANDBY MODE';
  ctx.fillStyle = syncColor;
  ctx.font = 'bold 18px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(syncLabel, w - 24, 36);
  ctx.textAlign = 'left';

  // Panel 1 (Top Full-Width): Current Main Requirement + Overall Progress Bar
  drawRoundedRect(ctx, 24, 76, w - 48, 184, 14);
  ctx.fillStyle = 'rgba(12, 24, 42, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const hasReq = Boolean(snapshot.requirementTitle.trim());
  const reqIdLabel = snapshot.requirementId ? `[${snapshot.requirementId}]` : '[SLOOP]';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 15px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(`CURRENT REQUIREMENT  ${reqIdLabel}`, 44, 108);

  const pct = clampPct(snapshot.overallProgress);
  ctx.fillStyle = pct >= 85 ? '#34d399' : '#22d3ee';
  ctx.font = 'bold 34px ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`${pct}%`, w - 44, 122);
  ctx.textAlign = 'left';

  const displayTitle = hasReq
    ? truncateText(snapshot.requirementTitle, 38)
    : '等待实时需求同步 · Standby';
  ctx.fillStyle = hasReq ? '#f8fafc' : '#94a3b8';
  ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(displayTitle, 44, 158);

  // Overall Progress Bar
  const barX = 44;
  const barY = 190;
  const barW = w - 88;
  const barH = 30;
  drawRoundedRect(ctx, barX, barY, barW, barH, 10);
  ctx.fillStyle = 'rgba(30, 41, 59, 0.92)';
  ctx.fill();

  const fillW = Math.max(pct > 0 ? 18 : 0, Math.round((barW * pct) / 100));
  if (fillW > 0) {
    drawRoundedRect(ctx, barX, barY, fillW, barH, 10);
    const barGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
    barGrad.addColorStop(0, '#06b6d4');
    barGrad.addColorStop(1, '#34d399');
    ctx.fillStyle = barGrad;
    ctx.fill();
  }

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 14px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('OVERALL DELIVERY PROGRESS', 44, 244);

  // Panel 2 (Bottom-Left): PR Merge Rate KPI + Donut
  drawRoundedRect(ctx, 24, 280, 476, 208, 14);
  ctx.fillStyle = 'rgba(12, 24, 42, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 15px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('PR MERGE RATE', 44, 312);

  const mergeRate = clampPct(snapshot.prMergeRate);
  const hasPrData = snapshot.openPrCount + snapshot.mergedPrCount > 0;
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 46px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(hasPrData ? `${mergeRate}%` : '--', 44, 378);

  ctx.fillStyle = '#38bdf8';
  ctx.font = '600 17px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(
    hasPrData
      ? `${snapshot.mergedPrCount} MERGED  ·  ${snapshot.openPrCount} OPEN`
      : 'NO ACTIVE PR DATA',
    44,
    420,
  );
  ctx.fillStyle = '#64748b';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillText('Auto-Merge CI Gate · Main Branch', 44, 456);

  // Donut Ring for PR Merge Rate
  const cx = 414;
  const cy = 388;
  ctx.lineWidth = 16;
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.92)';
  ctx.beginPath();
  ctx.arc(cx, cy, 56, 0, Math.PI * 2);
  ctx.stroke();

  if (hasPrData && mergeRate > 0) {
    ctx.strokeStyle = '#34d399';
    ctx.beginPath();
    ctx.arc(cx, cy, 56, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * mergeRate) / 100);
    ctx.stroke();
  }
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 20px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(hasPrData ? `${mergeRate}%` : 'IDLE', cx, cy + 7);
  ctx.textAlign = 'left';

  // Panel 3 (Bottom-Right): Active Working Roles Count + Status Dots
  drawRoundedRect(ctx, 524, 280, 476, 208, 14);
  ctx.fillStyle = 'rgba(12, 24, 42, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(139, 92, 246, 0.38)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 15px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('ACTIVE WORKING ROLES', 544, 312);

  const activeCount = Math.max(0, snapshot.activeWorkingRoles);
  const totalRoles = Math.max(1, snapshot.totalRoles);
  ctx.fillStyle = activeCount > 0 ? '#22d3ee' : '#94a3b8';
  ctx.font = 'bold 46px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(`${activeCount}`, 544, 378);
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 28px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(`/ ${totalRoles} LOOPS`, 608, 378);

  // 8-role indicator pills (matches all 8 permanent Loops)
  const dotCount = Math.min(8, totalRoles);
  for (let i = 0; i < dotCount; i++) {
    const dx = 552 + i * 52;
    const dy = 426;
    const isActive = i < activeCount;
    ctx.fillStyle = isActive ? '#22d3ee' : 'rgba(100, 116, 139, 0.35)';
    ctx.beginPath();
    ctx.arc(dx, dy, 10, 0, Math.PI * 2);
    ctx.fill();
    if (isActive) {
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
      ctx.lineWidth = 3.5;
      ctx.stroke();
    }
  }

  ctx.fillStyle = '#94a3b8';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillText(
    activeCount > 0
      ? `${activeCount} 位核心角色正在并行推进任务`
      : '全员待命中 · 随时响应新需求',
    544,
    468,
  );
}

function drawMeetingTv(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  snapshot: WallScreensSnapshot,
) {
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#07111e');
  bg.addColorStop(1, '#0c1c30');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Header
  ctx.fillStyle = 'rgba(15, 29, 50, 0.95)';
  ctx.fillRect(0, 0, w, 62);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 62);
  ctx.lineTo(w, 62);
  ctx.stroke();

  // Render all 8 permanent Loops cleanly in a 2-column × 4-row grid (4 left, 4 right)
  const roles =
    snapshot.roles.length > 0
      ? snapshot.roles.slice(0, 8)
      : DEFAULT_WALL_SCREENS_SNAPSHOT.roles.slice(0, 8);
  const workingCount = roles.filter((r) => r.isWorking).length;

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 21px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('MEETING HUB · 8-LOOP REALTIME STATUS', 24, 39);

  if (snapshot.isBreakMode) {
    drawNewYearWallBadge(ctx, 626, 16, '新年快乐 · 顺遂常安');
  }

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(
    `${truncateText(snapshot.stageLabel || '协同同步中', 14)} · 运行 ${workingCount}/${roles.length}`,
    w - 24,
    39,
  );
  ctx.textAlign = 'left';

  const colW = 472;
  const rowH = 92;
  const gapX = 32;
  const gapY = 14;
  const startX = 24;
  const startY = 82;

  roles.forEach((role, idx) => {
    const col = idx < 4 ? 0 : 1;
    const row = idx < 4 ? idx : idx - 4;
    const x = startX + col * (colW + gapX);
    const y = startY + row * (rowH + gapY);

    drawRoundedRect(ctx, x, y, colW, rowH, 12);
    ctx.fillStyle = role.isWorking ? 'rgba(14, 36, 58, 0.95)' : 'rgba(13, 23, 39, 0.85)';
    ctx.fill();
    ctx.strokeStyle = role.isWorking
      ? 'rgba(34, 211, 238, 0.65)'
      : 'rgba(100, 116, 139, 0.28)';
    ctx.lineWidth = role.isWorking ? 2 : 1.2;
    ctx.stroke();

    // Working vs Idle indicator dot
    ctx.fillStyle = role.isWorking ? '#34d399' : '#64748b';
    ctx.beginPath();
    ctx.arc(x + 24, y + 32, 8, 0, Math.PI * 2);
    ctx.fill();

    // Role Name
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText(truncateText(role.name, 14), x + 44, y + 39);

    // Stage label & %
    const pct = clampPct(role.progress);
    const statusText = role.isWorking
      ? `${truncateText(role.stageLabel || '进行中', 8)} · ${pct}%`
      : role.stageLabel || '待命';
    ctx.fillStyle = role.isWorking ? '#38bdf8' : '#94a3b8';
    ctx.font = 'bold 17px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(statusText, x + colW - 18, y + 39);
    ctx.textAlign = 'left';

    // Mini progress bar
    const pbX = x + 44;
    const pbY = y + 58;
    const pbW = colW - 62;
    const pbH = 14;
    drawRoundedRect(ctx, pbX, pbY, pbW, pbH, 6);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.fill();

    if (role.isWorking && pct > 0) {
      const fw = Math.max(12, Math.round((pbW * pct) / 100));
      drawRoundedRect(ctx, pbX, pbY, fw, pbH, 6);
      ctx.fillStyle = pct >= 90 ? '#34d399' : '#22d3ee';
      ctx.fill();
    }
  });
}

function drawPerfWall(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  snapshot: WallScreensSnapshot,
) {
  ctx.fillStyle = '#08121f';
  ctx.fillRect(0, 0, w, h);

  // Header
  ctx.fillStyle = '#22d3ee';
  ctx.font = 'bold 20px ui-monospace, monospace';
  ctx.fillText('PERFORMANCE & CI TELEMETRY WALL', 24, 38);

  if (snapshot.isBreakMode) {
    drawNewYearWallBadge(ctx, 648, 16, '新春大吉 · 零障护航');
  }

  const buildColor =
    snapshot.latestBuildStatus === 'passing'
      ? '#34d399'
      : snapshot.latestBuildStatus === 'running'
        ? '#38bdf8'
        : snapshot.latestBuildStatus === 'failing'
          ? '#f87171'
          : '#94a3b8';

  ctx.fillStyle = buildColor;
  ctx.textAlign = 'right';
  ctx.fillText(snapshot.latestBuildLabel || 'STANDBY', w - 24, 38);
  ctx.textAlign = 'left';

  // Top telemetry wave panel
  drawRoundedRect(ctx, 24, 58, w - 48, 190, 12);
  ctx.fillStyle = 'rgba(15, 28, 48, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.4)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Dual line chart (cyan & amber)
  const effNorm = Math.max(0.25, Math.min(1, (snapshot.efficiencyIndex || 75) / 100));
  const drawWave = (color: string, phase: number, amp: number, baseY: number) => {
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const px = 44 + (i / 24) * (w - 88);
      const py = baseY - Math.sin(i * 0.5 + phase) * amp * effNorm;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.5;
    ctx.stroke();
  };
  drawWave('#22d3ee', 0, 32, 148);
  drawWave('#f59e0b', 1.7, 22, 180);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 15px ui-monospace, monospace';
  const pipeSummary =
    snapshot.totalCiPipelines > 0
      ? `PIPELINES: ${snapshot.passingCiCount}/${snapshot.totalCiPipelines} PASSING   ·   ${snapshot.isSynced ? 'LIVE GITHUB SYNC' : 'LOCAL TELEMETRY'}`
      : 'PIPELINES: STANDBY · AWAITING CI TELEMETRY';
  ctx.fillText(pipeSummary, 44, 230);

  // Bottom 3 circular gauges: CI PASS RATE, LATEST BUILD, EFFICIENCY INDEX
  const ciPct = clampPct(snapshot.ciPassRate);
  const effScore = Number.isFinite(snapshot.efficiencyIndex)
    ? Math.max(0, Math.min(100, snapshot.efficiencyIndex))
    : 0;

  const buildShort =
    snapshot.latestBuildStatus === 'passing'
      ? 'PASS'
      : snapshot.latestBuildStatus === 'running'
        ? 'RUN'
        : snapshot.latestBuildStatus === 'failing'
          ? 'FAIL'
          : 'IDLE';
  const buildPct =
    snapshot.latestBuildStatus === 'passing'
      ? 1.0
      : snapshot.latestBuildStatus === 'running'
        ? 0.65
        : snapshot.latestBuildStatus === 'failing'
          ? 0.25
          : 0.15;

  const gauges = [
    {
      label: 'CI PASS RATE',
      val: snapshot.totalCiPipelines > 0 || snapshot.isSynced ? `${ciPct}%` : '--',
      pct: snapshot.totalCiPipelines > 0 || snapshot.isSynced ? ciPct / 100 : 0.15,
      col: ciPct >= 85 ? '#34d399' : ciPct >= 60 ? '#f59e0b' : '#f87171',
      x: 180,
    },
    {
      label: 'LATEST BUILD',
      val: buildShort,
      pct: buildPct,
      col: buildColor,
      x: 512,
    },
    {
      label: 'EFFICIENCY',
      val: effScore > 0 ? effScore.toFixed(1) : '--',
      pct: effScore > 0 ? effScore / 100 : 0.15,
      col: '#a78bfa',
      x: 844,
    },
  ];

  for (const g of gauges) {
    drawRoundedRect(ctx, g.x - 135, 272, 270, 216, 12);
    ctx.fillStyle = 'rgba(15, 28, 48, 0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.lineWidth = 1.5;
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
    ctx.font = 'bold 26px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(g.val, g.x, 381);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 14px ui-monospace, monospace';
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
  ctx.fillText('8-Loop Sprint Architecture', 24, 38);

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

function drawArtistMonitor(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  // Deep creative studio canvas background
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#140f1f');
  bg.addColorStop(1, '#1e132b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Top studio toolbar bar
  ctx.fillStyle = '#251a36';
  ctx.fillRect(0, 0, w, 28);
  ctx.fillStyle = '#f472b6';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillText('STUDIO 3D · PBR & PALETTE', 14, 18);

  // Left 3D viewport panel with subtle perspective grid & shaded studio sphere
  ctx.fillStyle = '#0f0b18';
  ctx.fillRect(14, 38, 304, 204);
  ctx.strokeStyle = 'rgba(244, 114, 182, 0.22)';
  ctx.lineWidth = 1;
  for (let gx = 34; gx < 314; gx += 28) {
    ctx.beginPath();
    ctx.moveTo(gx, 42);
    ctx.lineTo(gx, 238);
    ctx.stroke();
  }
  for (let gy = 58; gy < 238; gy += 28) {
    ctx.beginPath();
    ctx.moveTo(18, gy);
    ctx.lineTo(314, gy);
    ctx.stroke();
  }

  // Shaded 3D PBR material sphere in viewport
  const sphereGrad = ctx.createRadialGradient(148, 118, 12, 166, 140, 62);
  sphereGrad.addColorStop(0, '#fbcfe8');
  sphereGrad.addColorStop(0.42, '#ec4899');
  sphereGrad.addColorStop(0.78, '#7e22ce');
  sphereGrad.addColorStop(1, '#1e1b4b');
  ctx.fillStyle = sphereGrad;
  ctx.beginPath();
  ctx.arc(166, 140, 56, 0, Math.PI * 2);
  ctx.fill();

  // Subtle wireframe rings around sphere
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(166, 140, 56, 18, -0.25, 0, Math.PI * 2);
  ctx.stroke();

  // Right inspector: Color swatch cards + shader sliders
  ctx.fillStyle = '#1c152b';
  ctx.fillRect(330, 38, 168, 204);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.fillText('COLOR SWATCHES', 342, 58);

  const swatches = [
    '#f472b6',
    '#fb7185',
    '#c084fc',
    '#38bdf8',
    '#fbbf24',
    '#34d399',
  ];
  swatches.forEach((hex, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    ctx.fillStyle = hex;
    ctx.fillRect(342 + col * 48, 70 + row * 36, 40, 26);
  });

  // Roughness / Metalness bars
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '10px monospace';
  ctx.fillText('ROUGHNESS  0.42', 342, 164);
  ctx.fillStyle = '#33284a';
  ctx.fillRect(342, 172, 140, 8);
  ctx.fillStyle = '#f472b6';
  ctx.fillRect(342, 172, 62, 8);

  ctx.fillStyle = '#cbd5e1';
  ctx.fillText('RIM GLOW   0.78', 342, 202);
  ctx.fillStyle = '#33284a';
  ctx.fillRect(342, 210, 140, 8);
  ctx.fillStyle = '#a78bfa';
  ctx.fillRect(342, 210, 108, 8);
}

/**
 * Creates CanvasTextures for all in-scene 3D displays:
 * - The 3 wall-mounted big screens (`productWall`, `meetingTv`, `perfWall`) support
 *   event-driven live redraw via `syncWallScreens(snapshot)` ONLY when their deterministic
 *   snapshot signature changes (zero per-frame overhead).
 * - All desk monitors (`a11yMonitor`, `codeMonitor`, `qaMonitor`) and `whiteboard` are
 *   baked once at scene creation and never redrawn dynamically.
 */
export function createOfficeScreenTextures(
  initialSnapshot: WallScreensSnapshot = DEFAULT_WALL_SCREENS_SNAPSHOT,
): OfficeScreenTextures {
  const pw = createCanvas(1024, 512);
  const perf = createCanvas(1024, 512);
  const tv = createCanvas(1024, 512);
  const a11y = createCanvas(512, 256);
  const code = createCanvas(512, 256);
  const qa = createCanvas(512, 256);
  const artist = createCanvas(512, 256);
  const wb = createCanvas(512, 320);

  if (pw.ctx) drawProductWall(pw.ctx, 1024, 512, initialSnapshot);
  if (perf.ctx) drawPerfWall(perf.ctx, 1024, 512, initialSnapshot);
  if (tv.ctx) drawMeetingTv(tv.ctx, 1024, 512, initialSnapshot);
  if (a11y.ctx) drawA11yMonitor(a11y.ctx, 512, 256);
  if (code.ctx) drawCodeMonitor(code.ctx, 512, 256);
  if (qa.ctx) drawQaMonitor(qa.ctx, 512, 256);
  if (artist.ctx) drawArtistMonitor(artist.ctx, 512, 256);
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
  const artistMonitor = makeTex(artist.canvas);
  const meetingTv = makeTex(tv.canvas);
  const whiteboard = makeTex(wb.canvas);

  let lastProductSig = computeProductWallSignature(initialSnapshot);
  let lastMeetingSig = computeMeetingTvSignature(initialSnapshot);
  let lastPerfSig = computePerfWallSignature(initialSnapshot);

  return {
    productWall,
    perfWall,
    a11yMonitor,
    codeMonitor,
    qaMonitor,
    artistMonitor,
    meetingTv,
    whiteboard,
    syncWallScreens(snapshot: WallScreensSnapshot): WallScreenRedrawResult {
      const nextProductSig = computeProductWallSignature(snapshot);
      const nextMeetingSig = computeMeetingTvSignature(snapshot);
      const nextPerfSig = computePerfWallSignature(snapshot);

      let productRedrawn = false;
      let meetingRedrawn = false;
      let perfRedrawn = false;

      if (nextProductSig !== lastProductSig) {
        lastProductSig = nextProductSig;
        if (pw.ctx) drawProductWall(pw.ctx, 1024, 512, snapshot);
        productWall.needsUpdate = true;
        productRedrawn = true;
      }

      if (nextMeetingSig !== lastMeetingSig) {
        lastMeetingSig = nextMeetingSig;
        if (tv.ctx) drawMeetingTv(tv.ctx, 1024, 512, snapshot);
        meetingTv.needsUpdate = true;
        meetingRedrawn = true;
      }

      if (nextPerfSig !== lastPerfSig) {
        lastPerfSig = nextPerfSig;
        if (perf.ctx) drawPerfWall(perf.ctx, 1024, 512, snapshot);
        perfWall.needsUpdate = true;
        perfRedrawn = true;
      }

      return {
        productWall: productRedrawn,
        meetingTv: meetingRedrawn,
        perfWall: perfRedrawn,
      };
    },
    dispose() {
      productWall.dispose();
      perfWall.dispose();
      a11yMonitor.dispose();
      codeMonitor.dispose();
      qaMonitor.dispose();
      artistMonitor.dispose();
      meetingTv.dispose();
      whiteboard.dispose();
    },
  };
}
