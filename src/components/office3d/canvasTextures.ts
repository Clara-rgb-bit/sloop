import * as THREE from 'three';

function createCanvas(
  width: number,
  height: number,
): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  if (
    typeof navigator !== 'undefined' &&
    /jsdom/i.test(navigator.userAgent)
  ) {
    return [canvas, null];
  }
  const ctx = canvas.getContext('2d');
  return [canvas, ctx];
}

function makeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  if (repeatX > 1 || repeatY > 1) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
  }
  texture.needsUpdate = true;
  return texture;
}

/** Dark walnut-slate wood plank floor texture */
export function createWoodFloorTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 512);
  if (ctx) {
    ctx.fillStyle = '#1b1e26';
    ctx.fillRect(0, 0, 512, 512);

    const plankRows = 8;
    const plankH = 512 / plankRows;
    for (let r = 0; r < plankRows; r++) {
      const y = r * plankH;
      const offset = (r % 2) * 128;
      for (let c = -1; c < 3; c++) {
        const x = c * 256 + offset;
        const shade = 24 + ((r * 7 + c * 13) & 7) * 2;
        ctx.fillStyle = `rgb(${shade + 8}, ${shade + 7}, ${shade + 12})`;
        ctx.fillRect(x + 2, y + 2, 252, plankH - 4);

        // Subtle warm wood grain lines
        ctx.strokeStyle = 'rgba(245, 193, 108, 0.045)';
        ctx.lineWidth = 1;
        for (let g = 0; g < 6; g++) {
          ctx.beginPath();
          ctx.moveTo(x + 4, y + 6 + g * 9);
          ctx.lineTo(x + 250, y + 8 + g * 9);
          ctx.stroke();
        }
      }
      // Plank seam
      ctx.fillStyle = 'rgba(7, 9, 14, 0.72)';
      ctx.fillRect(0, y, 512, 2);
    }
  }
  return makeTexture(canvas, 4, 3);
}

/** Lounge whiteboard texture with colorful sticky notes & workflow diagram */
export function createWhiteboardTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 320);
  if (ctx) {
    ctx.fillStyle = '#d7dce3';
    ctx.fillRect(0, 0, 512, 320);

    // Subtle grid
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.14)';
    ctx.lineWidth = 1;
    for (let x = 24; x < 512; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 320);
      ctx.stroke();
    }
    for (let y = 24; y < 320; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }

    // Header
    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('SPRINT 14 · 7-LOOP ARCHITECTURE', 26, 40);

    // Sticky notes
    const notes = [
      { x: 34, y: 68, w: 72, h: 66, color: '#fde047' },
      { x: 122, y: 74, w: 72, h: 66, color: '#67e8f9' },
      { x: 210, y: 64, w: 72, h: 66, color: '#f9a8d4' },
      { x: 64, y: 162, w: 72, h: 66, color: '#86efac' },
      { x: 164, y: 170, w: 72, h: 66, color: '#fdba74' },
      { x: 312, y: 92, w: 80, h: 70, color: '#c4b5fd' },
    ];
    for (const n of notes) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
      ctx.fillRect(n.x + 3, n.y + 4, n.w, n.h);
      ctx.fillStyle = n.color;
      ctx.fillRect(n.x, n.y, n.w, n.h);
      ctx.fillStyle = 'rgba(30, 41, 59, 0.45)';
      ctx.fillRect(n.x + 10, n.y + 18, n.w - 22, 4);
      ctx.fillRect(n.x + 10, n.y + 30, n.w - 30, 4);
      ctx.fillRect(n.x + 10, n.y + 42, n.w - 26, 4);
    }

    // Connecting arrows
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(286, 98);
    ctx.lineTo(308, 118);
    ctx.moveTo(240, 200);
    ctx.lineTo(310, 152);
    ctx.moveTo(395, 130);
    ctx.lineTo(462, 130);
    ctx.stroke();

    // Mini flow box on right
    ctx.strokeStyle = '#0ea5e9';
    ctx.lineWidth = 2;
    ctx.strokeRect(410, 178, 76, 86);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13px monospace';
    ctx.fillText('PR -> CI', 418, 212);
    ctx.fillText('DEPLOY', 420, 238);
  }
  return makeTexture(canvas);
}

/** Top-Left Product Command Screen texture (KPI charts, world map, bar & donut charts) */
export function createCommandScreenTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(1024, 512);
  if (ctx) {
    const bg = ctx.createLinearGradient(0, 0, 1024, 512);
    bg.addColorStop(0, '#091525');
    bg.addColorStop(1, '#0b1e33');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1024, 512);

    // Top HUD bar
    ctx.fillStyle = '#0e223a';
    ctx.fillRect(0, 0, 1024, 42);
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 18px monospace';
    ctx.fillText('SLOOP PRODUCT COMMAND · 7-LOOP ROADMAP & LIVE TELEMETRY', 24, 27);
    ctx.fillStyle = '#34d399';
    ctx.fillText('● LIVE 98.4%', 870, 27);

    // Left sidebar icons
    ctx.fillStyle = 'rgba(14, 34, 58, 0.78)';
    ctx.fillRect(16, 56, 72, 438);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i === 1 ? '#22d3ee' : 'rgba(56, 189, 248, 0.25)';
      ctx.fillRect(30, 78 + i * 62, 44, 28);
    }

    // Panel 1: Area line chart (top-left)
    ctx.fillStyle = 'rgba(15, 36, 60, 0.72)';
    ctx.fillRect(106, 56, 360, 206);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(106, 56, 360, 206);

    ctx.beginPath();
    const pts = [210, 185, 195, 145, 160, 118, 130, 96, 108, 84];
    ctx.moveTo(122, 240);
    pts.forEach((py, idx) => {
      ctx.lineTo(122 + idx * 36, py);
    });
    ctx.lineTo(122 + (pts.length - 1) * 36, 240);
    ctx.closePath();
    const areaGrad = ctx.createLinearGradient(0, 80, 0, 245);
    areaGrad.addColorStop(0, 'rgba(34, 211, 238, 0.45)');
    areaGrad.addColorStop(1, 'rgba(34, 211, 238, 0.02)');
    ctx.fillStyle = areaGrad;
    ctx.fill();

    ctx.beginPath();
    pts.forEach((py, idx) => {
      if (idx === 0) ctx.moveTo(122, py);
      else ctx.lineTo(122 + idx * 36, py);
    });
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Panel 2: Bar chart (bottom-left)
    ctx.fillStyle = 'rgba(15, 36, 60, 0.72)';
    ctx.fillRect(106, 278, 360, 216);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.strokeRect(106, 278, 360, 216);

    const bars = [65, 92, 118, 84, 132, 150, 112, 144, 160, 128];
    bars.forEach((h, i) => {
      const bx = 128 + i * 32;
      ctx.fillStyle = i % 3 === 0 ? '#f59e0b' : '#38bdf8';
      ctx.fillRect(bx, 468 - h, 20, h);
    });

    // Panel 3: World / Cluster Topology Map (top-center)
    ctx.fillStyle = 'rgba(15, 36, 60, 0.72)';
    ctx.fillRect(484, 56, 300, 206);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.strokeRect(484, 56, 300, 206);

    // Stylized glowing cluster nodes
    const nodes = [
      [530, 125],
      [585, 110],
      [645, 140],
      [710, 115],
      [742, 175],
      [620, 202],
      [552, 192],
    ];
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < nodes.length - 1; i++) {
      ctx.beginPath();
      ctx.moveTo(nodes[i][0], nodes[i][1]);
      ctx.lineTo(nodes[i + 1][0], nodes[i + 1][1]);
      ctx.stroke();
    }
    nodes.forEach(([nx, ny], idx) => {
      ctx.fillStyle = idx % 2 === 0 ? '#22d3ee' : '#f5c16c';
      ctx.beginPath();
      ctx.arc(nx, ny, 6, 0, Math.PI * 2);
      ctx.fill();
    });

    // Panel 4: Donut KPI Gauge (right)
    ctx.fillStyle = 'rgba(15, 36, 60, 0.72)';
    ctx.fillRect(802, 56, 204, 206);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.strokeRect(802, 56, 204, 206);

    const cx = 904;
    const cy = 160;
    ctx.lineWidth = 22;
    ctx.strokeStyle = '#0ea5e9';
    ctx.beginPath();
    ctx.arc(cx, cy, 54, -Math.PI * 0.5, Math.PI * 0.85);
    ctx.stroke();
    ctx.strokeStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(cx, cy, 54, Math.PI * 0.85, Math.PI * 1.45);
    ctx.stroke();

    // Panel 5: Bottom-right sprint velocity
    ctx.fillStyle = 'rgba(15, 36, 60, 0.72)';
    ctx.fillRect(484, 278, 522, 216);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.strokeRect(484, 278, 522, 216);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('THROUGHPUT: 1,420 ops/m   |   CLOSURE: 96.4%   |   7/7 ACTIVE', 506, 316);

    ctx.beginPath();
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 3;
    for (let i = 0; i < 16; i++) {
      const px = 508 + i * 31;
      const py = 430 - Math.sin(i * 0.55) * 32 - i * 3.5;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  return makeTexture(canvas);
}

/** Dev/QA Dual Monitor IDE & Test Runner texture */
export function createCodeMonitorTexture(
  variant: 'ide' | 'qa',
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 300);
  if (ctx) {
    ctx.fillStyle = variant === 'ide' ? '#0b1322' : '#0b1a1f';
    ctx.fillRect(0, 0, 512, 300);

    // Title bar
    ctx.fillStyle = '#142033';
    ctx.fillRect(0, 0, 512, 28);
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(16, 14, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(32, 14, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(48, 14, 5, 0, Math.PI * 2);
    ctx.fill();

    // Sidebar
    ctx.fillStyle = '#0f192b';
    ctx.fillRect(0, 28, 92, 272);

    // Code or test lines
    const colors =
      variant === 'ide'
        ? ['#38bdf8', '#a78bfa', '#34d399', '#f59e0b', '#e2e8f0']
        : ['#34d399', '#22d3ee', '#34d399', '#e2e8f0', '#34d399'];

    for (let i = 0; i < 13; i++) {
      const indent = (i % 4) * 18;
      const w = 120 + ((i * 53) % 210);
      ctx.fillStyle = colors[i % colors.length];
      ctx.fillRect(112 + indent, 44 + i * 18, w, 7);
    }

    if (variant === 'qa') {
      ctx.fillStyle = 'rgba(16, 185, 129, 0.2)';
      ctx.fillRect(360, 232, 134, 48);
      ctx.strokeStyle = '#34d399';
      ctx.strokeRect(360, 232, 134, 48);
      ctx.fillStyle = '#34d399';
      ctx.font = 'bold 18px monospace';
      ctx.fillText('CI PASS ✓', 376, 262);
    }
  }
  return makeTexture(canvas);
}

/** Accessibility Audit Station wide monitor texture with prominent ♿ symbol */
export function createA11yMonitorTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 300);
  if (ctx) {
    const bg = ctx.createLinearGradient(0, 0, 512, 300);
    bg.addColorStop(0, '#071b2e');
    bg.addColorStop(1, '#0b2940');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 300);

    // Left ♿ hero badge
    ctx.fillStyle = 'rgba(34, 211, 238, 0.16)';
    ctx.fillRect(26, 36, 186, 224);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.strokeRect(26, 36, 186, 224);

    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 118px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('♿', 119, 182);
    ctx.font = 'bold 18px monospace';
    ctx.fillStyle = '#34d399';
    ctx.fillText('WCAG 2.2 AA', 119, 236);
    ctx.textAlign = 'left';

    // Right checklist cards
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('A11Y AUDIT · 98.5%', 234, 62);

    const checks = [
      '✓ Contrast Ratio >= 4.5:1',
      '✓ Keyboard Focus Ring',
      '✓ ARIA Landmarks & Live',
      '✓ Reduced Motion Safe',
    ];
    checks.forEach((line, idx) => {
      const y = 90 + idx * 42;
      ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
      ctx.fillRect(234, y, 252, 32);
      ctx.fillStyle = '#a7f3d0';
      ctx.font = 'bold 14px monospace';
      ctx.fillText(line, 246, y + 21);
    });
  }
  return makeTexture(canvas);
}

/** Mid-Right Performance Monitoring Wall texture (FPS/LCP/latency gauges & waveforms) */
export function createPerformanceWallTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(768, 512);
  if (ctx) {
    ctx.fillStyle = '#081424';
    ctx.fillRect(0, 0, 768, 512);

    ctx.fillStyle = '#0e2238';
    ctx.fillRect(0, 0, 768, 44);
    ctx.fillStyle = '#22d3ee';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('PERFORMANCE TELEMETRY · LCP 0.8s · 60 FPS', 22, 29);

    // Top two line charts
    for (let panel = 0; panel < 2; panel++) {
      const px = 22 + panel * 372;
      ctx.fillStyle = 'rgba(14, 34, 58, 0.78)';
      ctx.fillRect(px, 60, 352, 186);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
      ctx.lineWidth = 2;
      ctx.strokeRect(px, 60, 352, 186);

      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const x = px + 18 + i * 29;
        const y =
          212 -
          (Math.sin(i * 0.75 + panel * 2) * 36 +
            Math.cos(i * 0.4) * 24 +
            66);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = panel === 0 ? '#22d3ee' : '#34d399';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Bottom gauges
    const gauges = [
      { label: 'LCP', value: '0.8s', color: '#22d3ee', pct: 0.88 },
      { label: 'INP', value: '14ms', color: '#34d399', pct: 0.94 },
      { label: 'FPS', value: '60', color: '#f59e0b', pct: 0.96 },
    ];
    gauges.forEach((g, idx) => {
      const gx = 104 + idx * 145;
      const gy = 382;
      ctx.lineWidth = 14;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.beginPath();
      ctx.arc(gx, gy, 46, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = g.color;
      ctx.beginPath();
      ctx.arc(gx, gy, 46, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * g.pct);
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 18px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(g.value, gx, gy + 5);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '13px monospace';
      ctx.fillText(g.label, gx, gy + 70);
      ctx.textAlign = 'left';
    });

    // Bottom-right latency bars
    ctx.fillStyle = 'rgba(14, 34, 58, 0.78)';
    ctx.fillRect(486, 268, 260, 218);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
    ctx.strokeRect(486, 268, 260, 218);
    for (let i = 0; i < 8; i++) {
      const h = 48 + ((i * 29) % 120);
      ctx.fillStyle = i % 2 === 0 ? '#38bdf8' : '#34d399';
      ctx.fillRect(506 + i * 28, 464 - h, 18, h);
    }
  }
  return makeTexture(canvas);
}

/** Server rack front face texture with dynamic LED redraw helper */
export function createServerRackTexture(): {
  texture: THREE.CanvasTexture;
  updateBlink: (tick: number) => void;
} {
  const [canvas, ctx] = createCanvas(256, 512);
  const texture = makeTexture(canvas);

  const draw = (tick: number) => {
    if (!ctx) return;
    ctx.fillStyle = '#0c1018';
    ctx.fillRect(0, 0, 256, 512);

    // 14 rack units
    for (let u = 0; u < 14; u++) {
      const y = 14 + u * 35;
      ctx.fillStyle = '#161c28';
      ctx.fillRect(14, y, 228, 28);
      ctx.strokeStyle = '#243044';
      ctx.lineWidth = 1;
      ctx.strokeRect(14, y, 228, 28);

      // Vent slots
      ctx.fillStyle = '#090d14';
      for (let v = 0; v < 8; v++) {
        ctx.fillRect(24 + v * 16, y + 8, 10, 12);
      }

      // Blinking status LEDs
      for (let l = 0; l < 4; l++) {
        const phase = (u * 3 + l * 5 + tick) % 7;
        const lit = phase !== 0;
        const color =
          l === 0
            ? '#34d399'
            : l === 1
              ? '#22d3ee'
              : phase === 2
                ? '#f59e0b'
                : '#10b981';
        ctx.fillStyle = lit ? color : '#1e293b';
        ctx.fillRect(166 + l * 16, y + 10, 8, 8);
      }
    }
    texture.needsUpdate = true;
  };

  draw(0);
  return { texture, updateBlink: draw };
}
