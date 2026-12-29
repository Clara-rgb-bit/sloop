import * as THREE from 'three';

export function isJsdomEnvironment(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

export function createWoodPlankFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = isJsdomEnvironment() ? null : canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, 512, 512);
    const plankH = 32;
    for (let y = 0; y < 512; y += plankH) {
      const idx = y / plankH;
      const shade = 11 + (idx % 3) * 2.5 + ((idx * 5) % 4);
      ctx.fillStyle = `rgb(${Math.round(shade)}, ${Math.round(shade + 3)}, ${Math.round(shade + 8)})`;
      ctx.fillRect(0, y, 512, plankH - 1);
      // Subtle horizontal wood grain streak for dark obsidian-walnut depth
      ctx.fillStyle = 'rgba(255, 255, 255, 0.016)';
      ctx.fillRect(0, y + 6 + (idx % 3) * 4, 512, 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.44)';
      ctx.fillRect(0, y + plankH - 2, 512, 2);
      // Subtle vertical plank seam
      const seamX = ((y * 7) % 380) + 64;
      ctx.fillRect(seamX, y, 2, plankH);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 4);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWovenRugTexture(
  baseHex = '#1a2333',
  threadHex = 'rgba(148, 163, 184, 0.08)',
  accentHex = 'rgba(245, 193, 108, 0.18)',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = isJsdomEnvironment() ? null : canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle orthogonal woven textile cross-hatch
    ctx.fillStyle = threadHex;
    for (let y = 0; y < 256; y += 8) {
      ctx.fillRect(0, y, 256, 2);
    }
    for (let x = 0; x < 256; x += 8) {
      ctx.fillRect(x, 0, 2, 256);
    }

    // Soft alternating micro-weave flecks for matte tactile contrast
    ctx.fillStyle = 'rgba(255, 255, 255, 0.028)';
    for (let y = 4; y < 256; y += 16) {
      for (let x = (y % 32 === 4 ? 4 : 12); x < 256; x += 16) {
        ctx.fillRect(x, y, 5, 3);
      }
    }

    // Tasteful inset hairline border framing the rug perimeter
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, 236, 236);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createClaraNameplateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = isJsdomEnvironment() ? null : canvas.getContext('2d');
  if (ctx) {
    // Deep brushed obsidian plate with champagne-gold hairline border
    const grad = ctx.createLinearGradient(0, 0, 512, 128);
    grad.addColorStop(0, '#14110f');
    grad.addColorStop(0.5, '#1d1814');
    grad.addColorStop(1, '#120f0d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 128);

    ctx.strokeStyle = '#d4af6a';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 496, 112);

    ctx.strokeStyle = 'rgba(212, 175, 106, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(16, 16, 480, 96);

    // Crisp engraved champagne-gold CLARA wordmark
    ctx.fillStyle = '#f3d79b';
    ctx.font = 'bold 54px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('C L A R A', 256, 54);

    ctx.fillStyle = '#c8a45e';
    ctx.font = '600 17px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText('EXECUTIVE COORDINATOR', 256, 94);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createVisitorCheckinTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const ctx = isJsdomEnvironment() ? null : canvas.getContext('2d');
  if (ctx) {
    const bg = ctx.createLinearGradient(0, 0, 512, 320);
    bg.addColorStop(0, '#071320');
    bg.addColorStop(1, '#0d2236');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 320);

    // Top bar
    ctx.fillStyle = 'rgba(14, 34, 56, 0.95)';
    ctx.fillRect(0, 0, 512, 54);
    ctx.fillStyle = '#22d3ee';
    ctx.font = 'bold 20px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText('AI OFFICE · ACCESS CONTROL', 22, 34);

    // Online green dot
    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.arc(478, 28, 8, 0, Math.PI * 2);
    ctx.fill();

    // Welcome heading
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
    ctx.fillText('WELCOME · 访客登记', 24, 112);

    // Tap badge CTA card
    ctx.fillStyle = 'rgba(6, 182, 212, 0.16)';
    ctx.fillRect(24, 140, 464, 96);
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.72)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(24, 140, 464, 96);

    ctx.fillStyle = '#67e8f9';
    ctx.font = 'bold 24px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText('◉  TAP RFID BADGE TO ENTER', 46, 186);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillText('请轻触右侧门禁感应区完成签到', 46, 218);

    // Footer status
    ctx.fillStyle = '#34d399';
    ctx.font = 'bold 17px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText('GATE STATUS: ARMED · 0 ALERTS', 24, 286);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a U-shaped curved counter extrusion shape in 2D (x = world dx, y = world dz)
 * with smooth rounded front corners facing -Z (negative y in 2D shape space).
 */
export function createCurvedCounterUShape(
  halfW: number,
  halfD: number,
  wallThick: number,
  outerRadius: number,
): THREE.Shape {
  const r = Math.min(outerRadius, halfW * 0.45, halfD * 0.85);
  const ir = Math.max(0.04, r - wallThick);
  const shape = new THREE.Shape();

  // Outer perimeter (clockwise from back-right -> front-right -> front-left -> back-left)
  shape.moveTo(halfW, halfD);
  shape.lineTo(halfW, -halfD + r);
  shape.quadraticCurveTo(halfW, -halfD, halfW - r, -halfD);
  shape.lineTo(-halfW + r, -halfD);
  shape.quadraticCurveTo(-halfW, -halfD, -halfW, -halfD + r);
  shape.lineTo(-halfW, halfD);

  // Inner cutout perimeter (back-left -> front-left -> front-right -> back-right)
  shape.lineTo(-halfW + wallThick, halfD);
  shape.lineTo(-halfW + wallThick, -halfD + wallThick + ir);
  shape.quadraticCurveTo(
    -halfW + wallThick,
    -halfD + wallThick,
    -halfW + wallThick + ir,
    -halfD + wallThick,
  );
  shape.lineTo(halfW - wallThick - ir, -halfD + wallThick);
  shape.quadraticCurveTo(
    halfW - wallThick,
    -halfD + wallThick,
    halfW - wallThick,
    -halfD + wallThick + ir,
  );
  shape.lineTo(halfW - wallThick, halfD);
  shape.closePath();

  return shape;
}
