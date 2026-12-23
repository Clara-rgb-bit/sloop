import * as THREE from 'three';
import { FURNITURE_AABBS, OFFICE_BOUNDS, type Box2DAABB } from './officeLayout';
import type { OfficeScreenTextures } from './screenTextures';
import {
  disposeObject3DResources,
  fitGlbToAABB,
  loadCachedGlb,
} from './glbAssetLoader';

export interface BuiltOfficeScene {
  root: THREE.Group;
  serverLeds: THREE.InstancedMesh;
  serverLedColors: THREE.Color[];
  entranceGlowMat: THREE.MeshStandardMaterial;
  holoRingMesh: THREE.Mesh;
  updateAmbient: (elapsedSec: number, isEntranceActive: boolean, isHoloActive: boolean) => void;
  /** Progressively upgrades core furniture & props with compressed .glb models (instant procedural fallback on failure). */
  upgradeFurnitureWithGlbs: () => Promise<boolean>;
  dispose: () => void;
}

function isJsdomEnvironment(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

function createDarkWalnutTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = isJsdomEnvironment() ? null : canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#3b2416';
    ctx.fillRect(0, 0, 512, 512);
    // Rich dark walnut fine wood-grain striations
    for (let y = 0; y < 512; y += 4) {
      const wave = Math.sin(y * 0.045) * 6 + Math.cos(y * 0.13) * 3;
      const r = Math.round(58 + wave);
      const g = Math.round(35 + wave * 0.65);
      const b = Math.round(21 + wave * 0.42);
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(0, y, 512, 4);
    }
    // Subtle satin walnut pore streaks
    ctx.fillStyle = 'rgba(20, 10, 5, 0.22)';
    for (let i = 0; i < 64; i++) {
      const py = (i * 37) % 512;
      const px = (i * 89) % 420;
      ctx.fillRect(px, py, 96 + (i % 5) * 24, 2);
    }
    ctx.fillStyle = 'rgba(168, 118, 72, 0.08)';
    for (let i = 0; i < 36; i++) {
      const py = (i * 53 + 11) % 512;
      ctx.fillRect(0, py, 512, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1.5);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createClaraNameplateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 144;
  const ctx = isJsdomEnvironment() ? null : canvas.getContext('2d');
  if (ctx) {
    // Deep obsidian-bronze brushed plaque background
    const bgGrad = ctx.createLinearGradient(0, 0, 512, 144);
    bgGrad.addColorStop(0, '#161310');
    bgGrad.addColorStop(0.5, '#221c16');
    bgGrad.addColorStop(1, '#14110e');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 512, 144);

    // Champagne-brass hairline border frame
    ctx.strokeStyle = '#e5c17b';
    ctx.lineWidth = 5;
    ctx.strokeRect(10, 10, 492, 124);
    ctx.strokeStyle = 'rgba(229, 193, 123, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(18, 18, 476, 108);

    // Crisp metallic gold "CLARA" headline
    const textGrad = ctx.createLinearGradient(0, 26, 0, 96);
    textGrad.addColorStop(0, '#fff2cc');
    textGrad.addColorStop(0.5, '#e8c47a');
    textGrad.addColorStop(1, '#b88c42');
    ctx.fillStyle = textGrad;
    ctx.font = '700 62px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('C L A R A', 256, 62);

    // Subtle executive subtitle
    ctx.fillStyle = '#d6b472';
    ctx.font = '600 18px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('CHIEF  COORDINATOR', 256, 108);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWhiteSinteredStoneTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = isJsdomEnvironment() ? null : canvas.getContext('2d');
  if (ctx) {
    // Warm architectural matte white sintered stone base
    const baseGrad = ctx.createLinearGradient(0, 0, 512, 512);
    baseGrad.addColorStop(0, '#f4f2ee');
    baseGrad.addColorStop(0.5, '#eae7e1');
    baseGrad.addColorStop(1, '#f1efe9');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle organic sintered-stone mineral veining
    ctx.lineCap = 'round';
    for (let i = 0; i < 14; i++) {
      ctx.beginPath();
      const startY = (i * 41 + 18) % 512;
      ctx.moveTo(0, startY);
      for (let x = 32; x <= 512; x += 32) {
        const dy = Math.sin(x * 0.015 + i * 1.3) * 14 + Math.cos(x * 0.032 - i) * 6;
        ctx.lineTo(x, startY + dy);
      }
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(168, 162, 154, 0.22)' : 'rgba(196, 191, 184, 0.16)';
      ctx.lineWidth = i % 4 === 0 ? 2.6 : 1.3;
      ctx.stroke();
    }

    // Fine satin stone grain speckle
    ctx.fillStyle = 'rgba(130, 126, 120, 0.06)';
    for (let i = 0; i < 240; i++) {
      const px = (i * 73) % 512;
      const py = (i * 137) % 512;
      ctx.fillRect(px, py, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 1.2);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createVisitorCheckInTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 340;
  const ctx = isJsdomEnvironment() ? null : canvas.getContext('2d');
  if (ctx) {
    // Deep cyber-obsidian welcome kiosk screen
    const bg = ctx.createLinearGradient(0, 0, 512, 340);
    bg.addColorStop(0, '#0b1220');
    bg.addColorStop(1, '#111d30');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 340);

    // Subtle cyan top accent bar
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(0, 0, 512, 6);

    // Header
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 18px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('SLOOP STUDIO  ·  ACCESS GATE', 28, 42);

    // Status pill
    ctx.fillStyle = 'rgba(16, 185, 129, 0.18)';
    ctx.fillRect(318, 22, 166, 28);
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(318, 22, 166, 28);
    ctx.fillStyle = '#6ee7b7';
    ctx.font = '700 14px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('● GATE ONLINE', 342, 41);

    // Main title
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 34px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('VISITOR CHECK-IN', 28, 108);
    ctx.fillStyle = '#67e8f9';
    ctx.font = '600 22px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('访客登记 · 请刷门禁卡', 28, 144);

    // Left action card
    ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
    ctx.fillRect(28, 174, 288, 130);
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(28, 174, 288, 130);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 18px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('1. Tap RFID Badge on Pad', 46, 212);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 15px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('2. Confirm Host: Clara / Studio', 46, 244);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '600 15px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('TAP BADGE  →', 46, 280);

    // Right QR badge graphic
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(344, 174, 130, 130);
    ctx.fillStyle = '#0f172a';
    const cells = [
      [0, 0], [1, 0], [2, 0], [0, 1], [2, 1], [0, 2], [1, 2], [2, 2],
      [4, 0], [5, 0], [6, 0], [4, 1], [6, 1], [4, 2], [5, 2], [6, 2],
      [0, 4], [1, 4], [2, 4], [0, 5], [2, 5], [0, 6], [1, 6], [2, 6],
      [4, 4], [5, 5], [6, 4], [4, 6], [6, 6], [3, 3], [5, 3], [3, 5],
    ];
    for (const [cx, cy] of cells) {
      ctx.fillRect(356 + cx * 15, 186 + cy * 15, 12, 12);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRfidReaderTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 320;
  const ctx = isJsdomEnvironment() ? null : canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, 256, 320);

    // Subtle glass border
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 4;
    ctx.strokeRect(12, 12, 232, 296);

    // Contactless RFID wave emblem
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    for (const r of [24, 44, 64]) {
      ctx.beginPath();
      ctx.arc(128, 136, r, -Math.PI * 0.78, -Math.PI * 0.22);
      ctx.stroke();
    }
    // Badge icon outline
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 4;
    ctx.strokeRect(92, 152, 72, 46);
    ctx.fillStyle = '#34d399';
    ctx.fillRect(104, 166, 18, 14);

    // Crisp label
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 22px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('RFID ACCESS', 128, 242);
    ctx.fillStyle = '#6ee7b7';
    ctx.font = '600 18px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('刷卡感应区', 128, 274);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMiniCalendarTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 200;
  const ctx = isJsdomEnvironment() ? null : canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 256, 200);
    // Header band
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 256, 48);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 22px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('DEC 2026', 128, 32);

    // Calendar date grid
    ctx.fillStyle = '#334155';
    ctx.font = '600 14px "Inter", "Segoe UI", system-ui, sans-serif';
    let day = 1;
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 7; col++) {
        if (day > 31) break;
        const dx = 24 + col * 34;
        const dy = 74 + row * 26;
        if (day === 22) {
          ctx.fillStyle = '#0284c7';
          ctx.beginPath();
          ctx.arc(dx, dy - 4, 11, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.fillText(String(day), dx, dy);
          ctx.fillStyle = '#334155';
        } else {
          ctx.fillText(String(day), dx, dy);
        }
        day++;
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWoodPlankFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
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

export function buildOfficeScene(textures: OfficeScreenTextures): BuiltOfficeScene {
  const root = new THREE.Group();
  root.name = 'virtual-office-3d-root';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const ownedTextures: THREE.Texture[] = [];
  const glbUpgradeRoot = new THREE.Group();
  glbUpgradeRoot.name = 'glb-furniture-upgrades';
  root.add(glbUpgradeRoot);
  let isDisposed = false;

  // Track procedural placeholders so GLB upgrades can swap them cleanly with zero overlap/Z-fighting
  const proceduralPlants: { group: THREE.Group; x: number; z: number; scale: number; maxRadius: number; maxHeight: number }[] = [];
  const proceduralMeetingChairs: { group: THREE.Group; x: number; z: number; facingY: number }[] = [];
  const proceduralKeyboards: { mesh: THREE.Mesh; x: number; y: number; z: number; facingY: number }[] = [];
  let proceduralClaraMugGroup: THREE.Group | null = null;

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    ownedTextures.push(t);
    return t;
  };

  // Shared PBR Materials
  const floorTex = createWoodPlankFloorTexture();
  ownedTextures.push(floorTex);

  const floorMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.48,
      metalness: 0.12,
    }),
  );
  const plinthMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x05070c,
      roughness: 0.84,
      metalness: 0.28,
    }),
  );
  const wallDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0b0f18,
      roughness: 0.68,
      metalness: 0.18,
    }),
  );
  const woodWarmMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa46838,
      roughness: 0.5,
      metalness: 0.06,
    }),
  );
  const woodLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc9925c,
      roughness: 0.46,
      metalness: 0.05,
    }),
  );
  const brushedMetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x161d29,
      roughness: 0.36,
      metalness: 0.78,
    }),
  );
  const darkDeskMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x121822,
      roughness: 0.46,
      metalness: 0.18,
    }),
  );
  const chairFabricMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x202736,
      roughness: 0.84,
      metalness: 0.04,
    }),
  );
  const sofaTealMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x255268,
      roughness: 0.84,
      metalness: 0.04,
    }),
  );
  const rugMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1b2433,
      roughness: 0.94,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x7dd8f5,
      transparent: true,
      opacity: 0.22,
      roughness: 0.16,
      metalness: 0.08,
      reflectivity: 0.35,
      depthWrite: false,
    }),
  );
  const amberLedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffe4b5,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.85,
      roughness: 0.42,
      metalness: 0.05,
    }),
  );
  const cyanLedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x99f6ff,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.8,
      roughness: 0.42,
      metalness: 0.05,
    }),
  );
  const entranceGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.5,
      roughness: 0.4,
      metalness: 0.05,
    }),
  );
  const foliageDarkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2f6b3e,
      roughness: 0.78,
      metalness: 0.02,
    }),
  );
  const foliageLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x458b4e,
      roughness: 0.74,
      metalness: 0.02,
    }),
  );
  const planterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.65,
      metalness: 0.05,
    }),
  );
  const screenBezelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x11161f,
      roughness: 0.35,
      metalness: 0.6,
    }),
  );

  // Helper to create a potted plant cleanly grounded at y = 0
  const potGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.18, 0.38, 12));
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.035, 0.05, 0.55, 8));
  const leafBallGeo = trackGeo(new THREE.DodecahedronGeometry(0.28, 1));

  function addPottedPlant(x: number, z: number, scale = 1.0, maxRadius = 0.28) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const pot = new THREE.Mesh(potGeo, planterMat);
    pot.position.y = 0.19 * scale;
    pot.scale.setScalar(scale);
    pot.castShadow = true;
    pot.receiveShadow = true;
    g.add(pot);

    const trunk = new THREE.Mesh(trunkGeo, woodWarmMat);
    trunk.position.y = 0.52 * scale;
    trunk.scale.setScalar(scale);
    g.add(trunk);

    const offsets: [number, number, number, number][] = [
      [0, 0.92, 0, 1.0],
      [0.14, 0.82, 0.1, 0.78],
      [-0.14, 0.84, -0.08, 0.82],
      [0.05, 1.08, -0.05, 0.72],
    ];
    offsets.forEach(([ox, oy, oz, s], idx) => {
      const foliage = new THREE.Mesh(
        leafBallGeo,
        idx % 2 === 0 ? foliageDarkMat : foliageLightMat,
      );
      foliage.position.set(ox * scale, oy * scale, oz * scale);
      foliage.scale.setScalar(s * scale);
      foliage.castShadow = true;
      g.add(foliage);
    });
    root.add(g);
    proceduralPlants.push({
      group: g,
      x,
      z,
      scale,
      maxRadius,
      maxHeight: Math.min(1.42, 1.12 * scale),
    });
  }

  // Helper to build an ergonomic office chair grounded at y = 0
  const seatGeo = trackGeo(new THREE.BoxGeometry(0.48, 0.06, 0.46));
  const backGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.46, 0.06));
  const stemGeo = trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 8));
  const baseGeo = trackGeo(new THREE.CylinderGeometry(0.26, 0.28, 0.05, 10));

  function addOfficeChair(x: number, z: number, facingY: number, isMeetingAccent = false) {
    const chair = new THREE.Group();
    chair.position.set(x, 0, z);
    chair.rotation.y = facingY;

    const base = new THREE.Mesh(baseGeo, brushedMetalMat);
    base.position.y = 0.025;
    base.castShadow = true;
    chair.add(base);

    const stem = new THREE.Mesh(stemGeo, brushedMetalMat);
    stem.position.y = 0.24;
    chair.add(stem);

    const seat = new THREE.Mesh(seatGeo, chairFabricMat);
    seat.position.y = 0.45;
    seat.castShadow = true;
    seat.receiveShadow = true;
    chair.add(seat);

    // Backrest sits at -Z in local space (behind seated person who faces +Z)
    const back = new THREE.Mesh(backGeo, chairFabricMat);
    back.position.set(0, 0.72, -0.22);
    back.castShadow = true;
    chair.add(back);

    root.add(chair);
    if (isMeetingAccent) {
      proceduralMeetingChairs.push({ group: chair, x, z, facingY });
    }
  }

  // =========================================================================
  // FLOOR, ARCHITECTURAL PLINTH & PERIMETER WALLS
  // =========================================================================
  // Plinth top sits cleanly at y = -0.04 (0.04 units below floor top y = 0.0) so it never Z-fights with floor
  const plinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(OFFICE_BOUNDS.width + 0.6, 0.34, OFFICE_BOUNDS.depth + 0.6)),
    plinthMat,
  );
  plinth.position.set(0, -0.21, 0);
  plinth.receiveShadow = true;
  root.add(plinth);

  const floor = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(OFFICE_BOUNDS.width, 0.04, OFFICE_BOUNDS.depth)),
    floorMat,
  );
  floor.position.set(0, -0.02, 0);
  floor.receiveShadow = true;
  root.add(floor);

  // Subtle perimeter floor rim accent (butted outside floor edge at Z = +halfD)
  const frontRim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(OFFICE_BOUNDS.width + 0.2, 0.04, 0.06)),
    brushedMetalMat,
  );
  frontRim.position.set(0, 0.0, OFFICE_BOUNDS.halfD + 0.035);
  root.add(frontRim);

  // Back wall (Z = -6.5) & Left wall (X = -11) & Right partial wall (X = 11), cleanly butted with zero corner overlap
  const backWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(OFFICE_BOUNDS.width + 0.52, OFFICE_BOUNDS.wallHeight, 0.26)),
    wallDarkMat,
  );
  backWall.position.set(0, OFFICE_BOUNDS.wallHeight / 2, -OFFICE_BOUNDS.halfD - 0.13);
  backWall.receiveShadow = true;
  root.add(backWall);

  const leftWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.26, OFFICE_BOUNDS.wallHeight, OFFICE_BOUNDS.depth)),
    wallDarkMat,
  );
  leftWall.position.set(-OFFICE_BOUNDS.halfW - 0.13, OFFICE_BOUNDS.wallHeight / 2, 0);
  leftWall.receiveShadow = true;
  root.add(leftWall);

  // Right wall with doorway opening at Z ∈ [1.7, 3.3]
  const rightWallBack = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.26, OFFICE_BOUNDS.wallHeight, 8.2)),
    wallDarkMat,
  );
  rightWallBack.position.set(OFFICE_BOUNDS.halfW + 0.13, OFFICE_BOUNDS.wallHeight / 2, -2.4);
  rightWallBack.receiveShadow = true;
  root.add(rightWallBack);

  const rightWallFront = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.26, OFFICE_BOUNDS.wallHeight, 3.2)),
    wallDarkMat,
  );
  rightWallFront.position.set(OFFICE_BOUNDS.halfW + 0.13, OFFICE_BOUNDS.wallHeight / 2, 4.9);
  rightWallFront.receiveShadow = true;
  root.add(rightWallFront);

  const rightWallHeader = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.256, 1.3, 1.596)),
    wallDarkMat,
  );
  rightWallHeader.position.set(OFFICE_BOUNDS.halfW + 0.13, 3.15, 2.5);
  root.add(rightWallHeader);

  // =========================================================================
  // ZONE 1: LEFT LOUNGE & WHITEBOARD AREA
  // =========================================================================
  // Wood slats behind whiteboard & product wall (InstancedMesh for efficiency)
  const slatGeo = trackGeo(new THREE.BoxGeometry(0.08, 3.4, 0.06));
  const slatCount = 34;
  const slatInstanced = new THREE.InstancedMesh(slatGeo, woodWarmMat, slatCount);
  const dummy = new THREE.Object3D();
  let slatIdx = 0;
  // Left wall slats behind whiteboard
  for (let i = 0; i < 14; i++) {
    dummy.position.set(-10.94, 1.8, -1.4 + i * 0.28);
    dummy.rotation.set(0, Math.PI / 2, 0);
    dummy.updateMatrix();
    slatInstanced.setMatrixAt(slatIdx++, dummy.matrix);
  }
  // Back wall slats flanking product data wall
  for (let i = 0; i < 20; i++) {
    const xPos = i < 10 ? -10.6 + i * 0.12 : -3.2 + (i - 10) * 0.14;
    dummy.position.set(xPos, 1.8, -6.44);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    slatInstanced.setMatrixAt(slatIdx++, dummy.matrix);
  }
  slatInstanced.instanceMatrix.needsUpdate = true;
  root.add(slatInstanced);

  // Whiteboard mounted on left wall
  const wbFrame = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.08, 1.35, 2.15)),
    brushedMetalMat,
  );
  wbFrame.position.set(-10.86, 1.85, 0.7);
  root.add(wbFrame);

  const wbMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.whiteboard,
      roughness: 0.36,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const wbFace = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.05, 1.25)), wbMat);
  wbFace.position.set(-10.795, 1.85, 0.7);
  wbFace.rotation.y = Math.PI / 2;
  root.add(wbFace);

  // Curved / L-style modern teal sofa (AABB: X ∈ [-10.4, -8.8], Z ∈ [-0.5, 2.5]) — grouped for progressive GLB swap
  const proceduralSofaGroup = new THREE.Group();
  proceduralSofaGroup.name = 'procedural-lounge-sofa';
  const sofaBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.78, 0.42, 2.32)), sofaTealMat);
  sofaBase.position.set(-9.57, 0.21, 1.0);
  sofaBase.castShadow = true;
  sofaBase.receiveShadow = true;
  proceduralSofaGroup.add(sofaBase);

  const sofaBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.92, 2.32)), sofaTealMat);
  sofaBack.position.set(-10.085, 0.46, 1.0);
  sofaBack.castShadow = true;
  proceduralSofaGroup.add(sofaBack);

  const sofaArmTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.98, 0.56, 0.22)), sofaTealMat);
  sofaArmTop.position.set(-9.68, 0.28, -0.28);
  proceduralSofaGroup.add(sofaArmTop);

  const sofaArmBot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.98, 0.56, 0.22)), sofaTealMat);
  sofaArmBot.position.set(-9.68, 0.28, 2.28);
  proceduralSofaGroup.add(sofaArmBot);

  // Warm accent pillow on sofa
  const pillow = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.18, 0.34, 0.34)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xd9a05b, roughness: 0.9 })),
  );
  pillow.position.set(-9.8, 0.54, 1.75);
  pillow.rotation.z = -0.2;
  proceduralSofaGroup.add(pillow);
  root.add(proceduralSofaGroup);

  // Round coffee table (AABB: X ∈ [-8.35, -7.35], Z ∈ [0.5, 1.5])
  const coffeeTop = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.48, 0.48, 0.05, 20)),
    woodLightMat,
  );
  coffeeTop.position.set(-7.85, 0.42, 1.0);
  coffeeTop.castShadow = true;
  coffeeTop.receiveShadow = true;
  root.add(coffeeTop);
  const coffeeLeg = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.06, 0.16, 0.4, 12)),
    brushedMetalMat,
  );
  coffeeLeg.position.set(-7.85, 0.2, 1.0);
  root.add(coffeeLeg);

  // Warm 2700K architectural floor reading lamp tucked behind the lounge sofa (matches reference render)
  const lampBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.18, 0.2, 0.04, 14)),
    brushedMetalMat,
  );
  lampBase.position.set(-10.1, 0.02, -0.45);
  root.add(lampBase);
  const lampPole = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.02, 0.024, 1.85, 8)),
    brushedMetalMat,
  );
  lampPole.position.set(-10.1, 0.94, -0.45);
  root.add(lampPole);
  const lampShade = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.22, 0.2, 14, 1, true)),
    brushedMetalMat,
  );
  lampShade.position.set(-9.75, 1.86, -0.2);
  lampShade.rotation.z = -0.35;
  root.add(lampShade);
  const lampBulb = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.075, 10, 8)),
    amberLedMat,
  );
  lampBulb.position.set(-9.75, 1.79, -0.2);
  root.add(lampBulb);

  // Rectangular planter divider between lounge & desk island
  const planterBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.65, 0.42, 1.5)), planterMat);
  planterBox.position.set(-6.82, 0.21, 2.8);
  planterBox.castShadow = true;
  planterBox.receiveShadow = true;
  root.add(planterBox);
  addPottedPlant(-6.82, 2.45, 0.9);
  addPottedPlant(-6.82, 3.15, 1.15);
  addPottedPlant(-9.75, 3.85, 1.25);

  // =========================================================================
  // ZONE 2: UPPER-LEFT PRODUCT DATA WALL
  // =========================================================================
  const pwFrame = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(5.6, 2.35, 0.14)),
    screenBezelMat,
  );
  pwFrame.position.set(-6.6, 2.1, -6.36);
  pwFrame.castShadow = true;
  root.add(pwFrame);

  const pwScreenMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.productWall,
      emissiveMap: textures.productWall,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.72,
      roughness: 0.32,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const pwScreen = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(5.38, 2.15)), pwScreenMat);
  pwScreen.position.set(-6.6, 2.1, -6.265);
  root.add(pwScreen);

  // Warm amber cove LED along top of left wood-slat wall
  const leftWallCoveLed = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.06, 0.055, 5.2)),
    amberLedMat,
  );
  leftWallCoveLed.position.set(-10.92, 3.55, 0.6);
  root.add(leftWallCoveLed);

  // Warm amber top cove LED bar along entire back wood-slat wall + dais amber ledge + cyan base LED
  const pwTopLed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.8, 0.06, 0.08)), amberLedMat);
  pwTopLed.position.set(-6.4, 3.55, -6.34);
  root.add(pwTopLed);

  const pwCredenza = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(6.2, 0.52, 0.68)),
    woodWarmMat,
  );
  pwCredenza.position.set(-6.6, 0.26, -5.75);
  pwCredenza.castShadow = true;
  pwCredenza.receiveShadow = true;
  root.add(pwCredenza);

  const pwDaisAmberLed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.15, 0.04, 0.05)), amberLedMat);
  pwDaisAmberLed.position.set(-6.6, 0.53, -5.4);
  root.add(pwDaisAmberLed);

  const pwBottomLed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.15, 0.045, 0.05)), cyanLedMat);
  pwBottomLed.position.set(-6.6, 0.04, -5.39);
  root.add(pwBottomLed);

  // =========================================================================
  // ZONE 3: MID-LEFT 4-SEAT DUAL-MONITOR R&D / QA WORKSTATION ISLAND
  // =========================================================================
  const islandRug = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.2, 0.012, 4.4)), rugMat);
  islandRug.position.set(-3.7, 0.008, 3.15);
  islandRug.receiveShadow = true;
  root.add(islandRug);

  // Back-to-back 2x2 desk core (AABB: X ∈ [-5.75, -1.65], Z ∈ [2.25, 4.05])
  const deskTopGeo = trackGeo(new THREE.BoxGeometry(4.0, 0.05, 1.72));
  const deskIslandTop = new THREE.Mesh(deskTopGeo, darkDeskMat);
  deskIslandTop.position.set(-3.7, 0.75, 3.15);
  deskIslandTop.castShadow = true;
  deskIslandTop.receiveShadow = true;
  root.add(deskIslandTop);

  // Desk legs (4 corner legs + center modesty panel)
  const legGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.74, 0.08));
  const legCoords: [number, number][] = [
    [-5.6, 2.38],
    [-1.8, 2.38],
    [-5.6, 3.92],
    [-1.8, 3.92],
  ];
  for (const [lx, lz] of legCoords) {
    const leg = new THREE.Mesh(legGeo, brushedMetalMat);
    leg.position.set(lx, 0.37, lz);
    leg.castShadow = true;
    root.add(leg);
  }
  const modestyPanel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.85, 0.56, 0.06)),
    brushedMetalMat,
  );
  modestyPanel.position.set(-3.7, 0.45, 3.15);
  root.add(modestyPanel);

  // Dual monitors + keyboards for all 4 workstations
  const monBodyGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.34, 0.03));
  const monStandGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.18, 0.05));
  const monScreenGeo = trackGeo(new THREE.PlaneGeometry(0.52, 0.3));
  const kbGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.018, 0.14));

  const codeScreenMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.codeMonitor,
      emissiveMap: textures.codeMonitor,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.65,
      roughness: 0.32,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const qaScreenMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.qaMonitor,
      emissiveMap: textures.qaMonitor,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.65,
      roughness: 0.32,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  const seatsConfig = [
    { x: -4.8, deskZ: 3.42, kbZ: 3.88, chairZ: 4.38, facingY: Math.PI, isQa: false },
    { x: -2.7, deskZ: 3.42, kbZ: 3.88, chairZ: 4.38, facingY: Math.PI, isQa: false },
    { x: -4.8, deskZ: 2.88, kbZ: 2.42, chairZ: 1.92, facingY: 0, isQa: true },
    { x: -2.7, deskZ: 2.88, kbZ: 2.42, chairZ: 1.92, facingY: 0, isQa: true },
  ];

  for (const s of seatsConfig) {
    const faceSign = s.facingY === Math.PI ? 1 : -1;
    // Left & Right dual monitors
    for (const offset of [-0.31, 0.31]) {
      const stand = new THREE.Mesh(monStandGeo, brushedMetalMat);
      stand.position.set(s.x + offset, 0.86, s.deskZ);
      root.add(stand);

      const body = new THREE.Mesh(monBodyGeo, screenBezelMat);
      body.position.set(s.x + offset, 1.04, s.deskZ);
      body.rotation.y = s.facingY === Math.PI ? 0 : Math.PI;
      body.castShadow = true;
      root.add(body);

      const scr = new THREE.Mesh(monScreenGeo, s.isQa ? qaScreenMat : codeScreenMat);
      scr.position.set(s.x + offset, 1.04, s.deskZ + faceSign * 0.032);
      scr.rotation.y = s.facingY === Math.PI ? 0 : Math.PI;
      root.add(scr);
    }

    // Keyboard
    const kb = new THREE.Mesh(kbGeo, screenBezelMat);
    kb.position.set(s.x, 0.785, s.kbZ);
    root.add(kb);
    proceduralKeyboards.push({
      mesh: kb,
      x: s.x,
      y: 0.776,
      z: s.kbZ,
      facingY: s.facingY === Math.PI ? 0 : Math.PI,
    });

    // Ergonomic chair facing desk
    addOfficeChair(s.x, s.chairZ, s.facingY);
  }

  // =========================================================================
  // ZONE 4: CENTER GLASS-AND-WOOD-SLAT PARTITIONED MEETING ROOM
  // =========================================================================
  const mrMinX = -1.55;
  const mrMaxX = 4.35;
  const mrMinZ = -5.8;
  const mrMaxZ = -0.6;
  const mrH = 3.1;
  const mrW = mrMaxX - mrMinX;
  const mrD = mrMaxZ - mrMinZ;
  const mrCX = (mrMinX + mrMaxX) / 2;
  const mrCZ = (mrMinZ + mrMaxZ) / 2;

  // Dark anodized aluminum frame posts (stopping cleanly beneath the top header beams)
  const postHeight = mrH - 0.07;
  const postGeo = trackGeo(new THREE.BoxGeometry(0.12, postHeight, 0.12));
  const postCoords: [number, number][] = [
    [mrMinX, mrMinZ],
    [mrMaxX, mrMinZ],
    [mrMinX, mrMaxZ],
    [mrMaxX, mrMaxZ],
    [0.2, mrMaxZ], // Doorway jamb
  ];
  for (const [px, pz] of postCoords) {
    const post = new THREE.Mesh(postGeo, brushedMetalMat);
    post.position.set(px, postHeight / 2, pz);
    post.castShadow = true;
    root.add(post);
  }

  // Top perimeter steel header beams (side beams butt cleanly inside front/back beams with zero corner Z-fighting)
  const beamFront = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(mrW + 0.14, 0.14, 0.14)), brushedMetalMat);
  beamFront.position.set(mrCX, mrH, mrMaxZ);
  root.add(beamFront);
  const beamBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(mrW + 0.14, 0.14, 0.14)), brushedMetalMat);
  beamBack.position.set(mrCX, mrH, mrMinZ);
  root.add(beamBack);
  const beamLeft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.14, mrD - 0.14)), brushedMetalMat);
  beamLeft.position.set(mrMinX, mrH, mrCZ);
  root.add(beamLeft);
  const beamRight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.14, mrD - 0.14)), brushedMetalMat);
  beamRight.position.set(mrMaxX, mrH, mrCZ);
  root.add(beamRight);

  // Semi-transparent glass wall panels (open doorway on front-left X ∈ [-1.55, 0.2])
  const glassLeft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.05, postHeight - 0.04, mrD - 0.14)), glassMat);
  glassLeft.position.set(mrMinX, postHeight / 2, mrCZ);
  root.add(glassLeft);

  const glassRight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.05, postHeight - 0.04, mrD - 0.14)), glassMat);
  glassRight.position.set(mrMaxX, postHeight / 2, mrCZ);
  root.add(glassRight);

  const glassFrontRight = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(mrMaxX - 0.2 - 0.14, postHeight - 0.04, 0.05)),
    glassMat,
  );
  glassFrontRight.position.set((0.2 + mrMaxX) / 2, postHeight / 2, mrMaxZ);
  root.add(glassFrontRight);

  // Cyan floor-edge & vertical corner LED strips along glass meeting room frame
  const mrFloorLed = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(mrMaxX - 0.2, 0.045, 0.05)),
    cyanLedMat,
  );
  mrFloorLed.position.set((0.2 + mrMaxX) / 2, 0.025, mrMaxZ + 0.06);
  root.add(mrFloorLed);

  const mrLeftFloorLed = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.05, 0.045, mrD)),
    cyanLedMat,
  );
  mrLeftFloorLed.position.set(mrMinX - 0.06, 0.025, mrCZ);
  root.add(mrLeftFloorLed);

  const mrCornerVertLed = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.045, mrH - 0.14, 0.045)),
    cyanLedMat,
  );
  mrCornerVertLed.position.set(mrMinX - 0.05, mrH / 2, mrMaxZ + 0.05);
  root.add(mrCornerVertLed);

  const mrTopFrontLed = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(mrW, 0.04, 0.045)),
    cyanLedMat,
  );
  mrTopFrontLed.position.set(mrCX, mrH + 0.08, mrMaxZ + 0.06);
  root.add(mrTopFrontLed);

  // Warm wood-slat roof canopy overhead (resting cleanly atop header beams at y = mrH + 0.11)
  const canopySlatGeo = trackGeo(new THREE.BoxGeometry(4.4, 0.07, 0.18));
  const canopyCount = 12;
  const canopyInstanced = new THREE.InstancedMesh(canopySlatGeo, woodWarmMat, canopyCount);
  for (let i = 0; i < canopyCount; i++) {
    dummy.position.set(mrCX, mrH + 0.11, mrMinZ + 0.45 + i * 0.39);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    canopyInstanced.setMatrixAt(i, dummy.matrix);
  }
  canopyInstanced.instanceMatrix.needsUpdate = true;
  root.add(canopyInstanced);

  // Conference table (AABB: X ∈ [0.1, 2.9], Z ∈ [-3.7, -2.3])
  const confTableTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.75, 0.06, 1.32)),
    woodLightMat,
  );
  confTableTop.position.set(1.5, 0.75, -3.0);
  confTableTop.castShadow = true;
  confTableTop.receiveShadow = true;
  root.add(confTableTop);

  for (const lx of [0.65, 2.35]) {
    const tLeg = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.14, 0.72, 12)), brushedMetalMat);
    tLeg.position.set(lx, 0.36, -3.0);
    tLeg.castShadow = true;
    root.add(tLeg);
  }

  // Holographic sync ring hovering subtly above conference table
  const holoRingMesh = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.32, 0.42, 32)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    ),
  );
  holoRingMesh.rotation.x = -Math.PI / 2;
  holoRingMesh.position.set(1.5, 0.805, -3.0);
  holoRingMesh.renderOrder = 2;
  root.add(holoRingMesh);

  // Laptops & centerpiece mini-planter on conference table
  const laptopBaseGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.018, 0.22));
  const laptopLidGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.2, 0.015));
  const addLaptop = (lx: number, ly: number, lz: number, rotY: number) => {
    const lap = new THREE.Group();
    lap.position.set(lx, ly, lz);
    lap.rotation.y = rotY;
    const base = new THREE.Mesh(laptopBaseGeo, brushedMetalMat);
    lap.add(base);
    const lid = new THREE.Mesh(laptopLidGeo, screenBezelMat);
    lid.position.set(0, 0.1, -0.11);
    lid.rotation.x = -0.25;
    lap.add(lid);
    root.add(lap);
  };
  addLaptop(0.75, 0.79, -2.62, Math.PI);
  addLaptop(2.25, 0.79, -3.38, 0);

  const centerBowl = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.18, 0.14, 0.1, 12)),
    planterMat,
  );
  centerBowl.position.set(1.5, 0.83, -3.0);
  root.add(centerBowl);
  const centerLeaf = new THREE.Mesh(
    trackGeo(new THREE.DodecahedronGeometry(0.16, 1)),
    foliageLightMat,
  );
  centerLeaf.position.set(1.5, 0.96, -3.0);
  root.add(centerLeaf);

  // 6 Conference chairs neatly tucked around the table (eligible for SheenChair GLB upgrade)
  for (const cx of [0.7, 1.5, 2.3]) {
    addOfficeChair(cx, -4.05, 0, true);
    addOfficeChair(cx, -1.95, Math.PI, true);
  }

  // Wall-mounted Meeting Room TV
  const tvFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.05, 1.15, 0.08)), screenBezelMat);
  tvFrame.position.set(1.5, 1.95, -6.34);
  root.add(tvFrame);
  const tvScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(1.94, 1.04)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.meetingTv,
        emissiveMap: textures.meetingTv,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.65,
        roughness: 0.32,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    ),
  );
  tvScreen.position.set(1.5, 1.95, -6.275);
  root.add(tvScreen);

  // Hanging linear warm pendant light over conference table
  const pendantBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.1, 0.06, 0.09)), amberLedMat);
  pendantBar.position.set(1.5, 2.58, -3.0);
  root.add(pendantBar);

  // Corner plant inside meeting room
  addPottedPlant(3.7, -5.1, 0.95);

  // =========================================================================
  // ZONE 5: FRONT-CENTER WEB ACCESSIBILITY TESTING WORKSTATION
  // =========================================================================
  const a11yDeskTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.75, 0.05, 0.84)),
    darkDeskMat,
  );
  a11yDeskTop.position.set(1.95, 0.75, 3.8);
  a11yDeskTop.castShadow = true;
  a11yDeskTop.receiveShadow = true;
  root.add(a11yDeskTop);

  for (const [lx, lz] of [
    [1.18, 3.45],
    [2.72, 3.45],
    [1.18, 4.15],
    [2.72, 4.15],
  ]) {
    const leg = new THREE.Mesh(legGeo, brushedMetalMat);
    leg.position.set(lx, 0.37, lz);
    root.add(leg);
  }

  // Wide Accessibility Audit Monitor
  const a11yMonFrame = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.96, 0.52, 0.04)),
    screenBezelMat,
  );
  a11yMonFrame.position.set(1.95, 1.12, 3.55);
  a11yMonFrame.castShadow = true;
  root.add(a11yMonFrame);

  const a11yMonScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.9, 0.46)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.a11yMonitor,
        emissiveMap: textures.a11yMonitor,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.7,
        roughness: 0.32,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    ),
  );
  a11yMonScreen.position.set(1.95, 1.12, 3.59);
  root.add(a11yMonScreen);

  const a11yStand = new THREE.Mesh(monStandGeo, brushedMetalMat);
  a11yStand.position.set(1.95, 0.86, 3.55);
  root.add(a11yStand);

  const a11yKb = new THREE.Mesh(kbGeo, screenBezelMat);
  a11yKb.position.set(1.95, 0.785, 4.09);
  root.add(a11yKb);
  proceduralKeyboards.push({
    mesh: a11yKb,
    x: 1.95,
    y: 0.776,
    z: 4.09,
    facingY: 0,
  });

  addOfficeChair(1.95, 4.58, Math.PI);
  addPottedPlant(3.4, 3.9, 0.88);

  // =========================================================================
  // ZONE 5B: CENTRAL CLARA L-SHAPED DARK WALNUT EXECUTIVE DESK (L 型胡桃木高管大班台)
  // Main desk AABB:   X ∈ [0.83, 3.17], Z ∈ [1.53, 2.45] (center x = 2.00, z = 1.99)
  // Return wing AABB: X ∈ [2.52, 3.17], Z ∈ [0.92, 1.53] (east return credenza)
  // Chair AABB:       X ∈ [1.55, 2.15], Z ∈ [0.90, 1.46] (open inner leg-well)
  // =========================================================================
  const claraDeskGroup = new THREE.Group();
  claraDeskGroup.name = 'clara-secretary-desk';

  const darkWalnutTex = createDarkWalnutTexture();
  ownedTextures.push(darkWalnutTex);
  const darkWalnutMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: darkWalnutTex,
      color: 0xffffff,
      roughness: 0.38,
      metalness: 0.08,
    }),
  );
  const walnutSlatMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c3924,
      roughness: 0.46,
      metalness: 0.06,
    }),
  );
  const walnutRecessMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e130c,
      roughness: 0.65,
      metalness: 0.05,
    }),
  );
  const champagneBrassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd9b56c,
      roughness: 0.28,
      metalness: 0.84,
    }),
  );
  const leatherDeskMatMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x161920,
      roughness: 0.78,
      metalness: 0.06,
    }),
  );
  const lampGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff3d4,
      emissive: 0xffb347,
      emissiveIntensity: 2.1,
      roughness: 0.3,
      metalness: 0.05,
    }),
  );
  const ceramicMugMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf1ece4,
      roughness: 0.28,
      metalness: 0.06,
    }),
  );
  const espressoLiquidMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a160c,
      roughness: 0.2,
      metalness: 0.08,
    }),
  );

  // 1. Main deep walnut executive desktop (X ∈ [0.85, 3.15], Z ∈ [1.55, 2.43], top at y = 0.775)
  const claraMainTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.3, 0.055, 0.88)),
    darkWalnutMat,
  );
  claraMainTop.name = 'clara-desk-main-top';
  claraMainTop.position.set(2.0, 0.7475, 1.99);
  claraMainTop.castShadow = true;
  claraMainTop.receiveShadow = true;
  claraDeskGroup.add(claraMainTop);

  // 2. Side return credenza wing (X ∈ [2.54, 3.15], Z ∈ [0.94, 1.55], seamlessly flush with main top)
  const claraReturnGroup = new THREE.Group();
  claraReturnGroup.name = 'clara-desk-return-wing';

  const claraReturnTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.61, 0.055, 0.61)),
    darkWalnutMat,
  );
  claraReturnTop.position.set(2.845, 0.7475, 1.245);
  claraReturnTop.castShadow = true;
  claraReturnTop.receiveShadow = true;
  claraReturnGroup.add(claraReturnTop);

  // Executive return credenza cabinet body (resting atop a recessed champagne-brass plinth)
  const returnCabinet = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.55, 0.66, 0.57)),
    darkWalnutMat,
  );
  returnCabinet.position.set(2.845, 0.39, 1.25);
  returnCabinet.castShadow = true;
  returnCabinet.receiveShadow = true;
  claraReturnGroup.add(returnCabinet);

  const returnPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.57, 0.06, 0.59)),
    champagneBrassMat,
  );
  returnPlinth.position.set(2.845, 0.03, 1.25);
  returnPlinth.castShadow = true;
  claraReturnGroup.add(returnPlinth);

  // Three credenza drawer fronts & brushed brass bar handles facing Clara (-X)
  const drawerFaceGeo = trackGeo(new THREE.BoxGeometry(0.018, 0.175, 0.49));
  const drawerHandleGeo = trackGeo(new THREE.BoxGeometry(0.016, 0.016, 0.16));
  for (const dy of [0.18, 0.39, 0.6]) {
    const face = new THREE.Mesh(drawerFaceGeo, walnutSlatMat);
    face.position.set(2.565, dy, 1.25);
    claraReturnGroup.add(face);

    const handle = new THREE.Mesh(drawerHandleGeo, champagneBrassMat);
    handle.position.set(2.55, dy + 0.025, 1.25);
    claraReturnGroup.add(handle);
  }
  claraDeskGroup.add(claraReturnGroup);

  // 3. West executive slab pedestal leg & recessed champagne-brass base plinth (leaving open leg-well X ∈ [1.14, 2.52])
  const westPedestal = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.24, 0.66, 0.76)),
    darkWalnutMat,
  );
  westPedestal.position.set(0.99, 0.39, 1.99);
  westPedestal.castShadow = true;
  westPedestal.receiveShadow = true;
  claraDeskGroup.add(westPedestal);

  const westPedestalPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.26, 0.06, 0.78)),
    champagneBrassMat,
  );
  westPedestalPlinth.position.set(0.99, 0.03, 1.99);
  westPedestalPlinth.castShadow = true;
  claraDeskGroup.add(westPedestalPlinth);

  // East corner support column under main-to-return junction
  const eastPedestal = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.55, 0.66, 0.76)),
    darkWalnutMat,
  );
  eastPedestal.position.set(2.845, 0.39, 1.99);
  eastPedestal.castShadow = true;
  eastPedestal.receiveShadow = true;
  claraDeskGroup.add(eastPedestal);

  const eastPedestalPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.57, 0.06, 0.78)),
    champagneBrassMat,
  );
  eastPedestalPlinth.position.set(2.845, 0.03, 1.99);
  eastPedestalPlinth.castShadow = true;
  claraDeskGroup.add(eastPedestalPlinth);

  // 4. Brushed champagne-gold / brass perimeter edge trim along main desktop & return wing
  const brassTrimGroup = new THREE.Group();
  brassTrimGroup.name = 'clara-desk-brass-trim';
  const trimT = 0.014;
  const trimH = 0.058;
  const brassEdges: Array<[number, number, number, number, number]> = [
    // [width, depth, x, y, z]
    [2.328, trimT, 2.0, 0.7475, 2.437], // South front edge
    [trimT, 0.894, 0.843, 0.7475, 1.99], // West outer edge
    [1.69, trimT, 1.695, 0.7475, 1.543], // North user-facing edge (west of return)
    [trimT, 1.504, 3.157, 0.7475, 1.685], // East continuous outer edge (main + return)
    [0.624, trimT, 2.845, 0.7475, 0.933], // North edge of return wing
    [trimT, 0.61, 2.533, 0.7475, 1.245], // Inner west edge of return wing
  ];
  for (const [bw, bd, bx, by, bz] of brassEdges) {
    const strip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(bw, trimH, bd)), champagneBrassMat);
    strip.position.set(bx, by, bz);
    brassTrimGroup.add(strip);
  }
  claraDeskGroup.add(brassTrimGroup);

  // 5. Fluted wood slat modesty panel (格栅木饰面挡板) on the south viewer-facing face + east flank
  const flutedGroup = new THREE.Group();
  flutedGroup.name = 'clara-desk-fluted-modesty';

  const modestyBack = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.14, 0.6, 0.035)),
    walnutRecessMat,
  );
  modestyBack.position.set(2.0, 0.39, 2.365);
  modestyBack.castShadow = true;
  flutedGroup.add(modestyBack);

  // Top & bottom champagne-brass framing rails around the fluted front panel
  const frontRailGeo = trackGeo(new THREE.BoxGeometry(2.18, 0.024, 0.052));
  for (const ry of [0.695, 0.085]) {
    const rail = new THREE.Mesh(frontRailGeo, champagneBrassMat);
    rail.position.set(2.0, ry, 2.385);
    flutedGroup.add(rail);
  }

  // Instanced vertical walnut fluted slats across south front face (28 slats) & east outer flank (16 slats)
  const frontSlatCount = 28;
  const eastSlatCount = 16;
  const deskSlatGeo = trackGeo(new THREE.BoxGeometry(0.038, 0.585, 0.028));
  const deskFlutedSlats = new THREE.InstancedMesh(
    deskSlatGeo,
    walnutSlatMat,
    frontSlatCount + eastSlatCount,
  );
  deskFlutedSlats.castShadow = true;
  let deskSlatIdx = 0;
  for (let i = 0; i < frontSlatCount; i++) {
    const sx = 0.96 + i * (2.08 / (frontSlatCount - 1));
    dummy.position.set(sx, 0.39, 2.392);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    deskFlutedSlats.setMatrixAt(deskSlatIdx++, dummy.matrix);
  }
  for (let i = 0; i < eastSlatCount; i++) {
    const sz = 1.02 + i * (1.32 / (eastSlatCount - 1));
    dummy.position.set(3.132, 0.39, sz);
    dummy.rotation.set(0, Math.PI / 2, 0);
    dummy.updateMatrix();
    deskFlutedSlats.setMatrixAt(deskSlatIdx++, dummy.matrix);
  }
  deskFlutedSlats.instanceMatrix.needsUpdate = true;
  flutedGroup.add(deskFlutedSlats);
  claraDeskGroup.add(flutedGroup);

  // 6. Dark leather executive desk mat (深色皮质大桌垫) near seated north edge + keyboard & mouse on top
  const deskMatGroup = new THREE.Group();
  deskMatGroup.name = 'clara-desk-leather-mat';

  const leatherMatMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.88, 0.006, 0.36)),
    leatherDeskMatMaterial,
  );
  leatherMatMesh.position.set(1.85, 0.778, 1.74);
  leatherMatMesh.receiveShadow = true;
  deskMatGroup.add(leatherMatMesh);

  // Subtle brass edge accent along leather mat perimeter
  const matBorderFront = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.884, 0.004, 0.006)),
    champagneBrassMat,
  );
  matBorderFront.position.set(1.85, 0.779, 1.56);
  deskMatGroup.add(matBorderFront);
  const matBorderBack = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.884, 0.004, 0.006)),
    champagneBrassMat,
  );
  matBorderBack.position.set(1.85, 0.779, 1.92);
  deskMatGroup.add(matBorderBack);

  // Sculpted ergonomic wireless mouse on Clara's right-hand side of the leather mat (-X since facing +Z)
  const claraMouse = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.062, 0.022, 0.105)),
    screenBezelMat,
  );
  claraMouse.position.set(1.54, 0.792, 1.69);
  claraMouse.castShadow = true;
  deskMatGroup.add(claraMouse);

  const mouseWheel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.012, 0.008, 0.022)),
    champagneBrassMat,
  );
  mouseWheel.position.set(1.54, 0.804, 1.715);
  deskMatGroup.add(mouseWheel);
  claraDeskGroup.add(deskMatGroup);

  // Secretary keyboard resting flush atop the leather desk mat at Clara's exact typing reach (z = 1.68)
  const claraKb = new THREE.Mesh(kbGeo, screenBezelMat);
  claraKb.position.set(1.85, 0.79, 1.68);
  claraDeskGroup.add(claraKb);
  proceduralKeyboards.push({
    mesh: claraKb,
    x: 1.85,
    y: 0.781,
    z: 1.68,
    facingY: Math.PI,
  });

  // 7. Dual-monitor floating arm stand (双屏悬浮支架) replacing individual post stands
  const dualArmGroup = new THREE.Group();
  dualArmGroup.name = 'clara-desk-dual-arm-stand';

  // Desk-edge clamp & central brushed-metal riser column with brass collar
  const armClamp = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.11, 0.036, 0.1)),
    brushedMetalMat,
  );
  armClamp.position.set(1.85, 0.793, 2.34);
  dualArmGroup.add(armClamp);

  const armColumn = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.022, 0.024, 0.36, 12)),
    brushedMetalMat,
  );
  armColumn.position.set(1.85, 0.97, 2.34);
  armColumn.castShadow = true;
  dualArmGroup.add(armColumn);

  const armHubCollar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.048, 12)),
    champagneBrassMat,
  );
  armHubCollar.position.set(1.85, 1.07, 2.34);
  dualArmGroup.add(armHubCollar);

  // Articulated floating arms sweeping from central hub to both inward-angled monitors
  const armSegmentGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.026, 0.03));
  const armJointGeo = trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.042, 10));
  const vesaPlateGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.11, 0.018));

  for (const [sideSign, offset, yaw, mat] of [
    [-1, -0.33, Math.PI + 0.14, codeScreenMat],
    [1, 0.33, Math.PI - 0.14, qaScreenMat],
  ] as const) {
    // Swept floating strut from (1.85, 1.07, 2.34) toward back of monitor (1.85 + offset, 1.07, 2.20)
    const armStrut = new THREE.Mesh(armSegmentGeo, brushedMetalMat);
    armStrut.position.set(1.85 + sideSign * 0.165, 1.07, 2.275);
    armStrut.rotation.y = sideSign * 0.38;
    armStrut.castShadow = true;
    dualArmGroup.add(armStrut);

    const elbowJoint = new THREE.Mesh(armJointGeo, champagneBrassMat);
    elbowJoint.position.set(1.85 + sideSign * 0.24, 1.07, 2.25);
    dualArmGroup.add(elbowJoint);

    const monGroup = new THREE.Group();
    monGroup.position.set(1.85 + offset, 0, 2.18);
    monGroup.rotation.y = yaw;

    const vesa = new THREE.Mesh(vesaPlateGeo, brushedMetalMat);
    vesa.position.set(0, 1.07, -0.022);
    monGroup.add(vesa);

    const body = new THREE.Mesh(monBodyGeo, screenBezelMat);
    body.position.set(0, 1.07, 0);
    body.castShadow = true;
    monGroup.add(body);

    const scr = new THREE.Mesh(monScreenGeo, mat);
    scr.position.set(0, 1.07, 0.032);
    monGroup.add(scr);

    dualArmGroup.add(monGroup);
  }
  claraDeskGroup.add(dualArmGroup);

  // 8. Warm-glow metallic desk lamp (暖光金属小台灯) on west desk corner (purely emissive, zero extra WebGL lights)
  const deskLampGroup = new THREE.Group();
  deskLampGroup.name = 'clara-desk-warm-lamp';
  deskLampGroup.position.set(1.06, 0.775, 2.08);

  const lampFoot = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.085, 0.095, 0.022, 16)),
    champagneBrassMat,
  );
  lampFoot.position.y = 0.011;
  lampFoot.castShadow = true;
  deskLampGroup.add(lampFoot);

  const lampStemLower = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.01, 0.012, 0.28, 10)),
    champagneBrassMat,
  );
  lampStemLower.position.set(-0.02, 0.145, 0);
  lampStemLower.rotation.z = 0.14;
  deskLampGroup.add(lampStemLower);

  const lampStemUpper = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.009, 0.01, 0.2, 10)),
    champagneBrassMat,
  );
  lampStemUpper.position.set(0.02, 0.34, 0);
  lampStemUpper.rotation.z = -0.58;
  deskLampGroup.add(lampStemUpper);

  const lampDomeOuter = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.115, 0.105, 18, 1, true)),
    champagneBrassMat,
  );
  lampDomeOuter.position.set(0.095, 0.365, 0);
  lampDomeOuter.rotation.z = -0.25;
  lampDomeOuter.castShadow = true;
  deskLampGroup.add(lampDomeOuter);

  const lampDomeCap = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.034, 12, 8)),
    champagneBrassMat,
  );
  lampDomeCap.position.set(0.082, 0.415, 0);
  deskLampGroup.add(lampDomeCap);

  const lampInnerGlow = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.068, 14, 10)),
    lampGlowMat,
  );
  lampInnerGlow.position.set(0.102, 0.335, 0);
  lampInnerGlow.scale.set(1.0, 0.65, 1.0);
  deskLampGroup.add(lampInnerGlow);

  // Subtle warm emissive desk light pool (transparent, depthWrite: false)
  const lampPool = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.24, 20)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffc978,
        transparent: true,
        opacity: 0.13,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    ),
  );
  lampPool.rotation.x = -Math.PI / 2;
  lampPool.position.set(0.11, 0.003, 0);
  deskLampGroup.add(lampPool);
  claraDeskGroup.add(deskLampGroup);

  // 9. Chamfered "CLARA" metallic nameplate (CLARA 金属铭牌) clearly visible on south viewer-facing front edge
  const nameplateGroup = new THREE.Group();
  nameplateGroup.name = 'clara-desk-nameplate';
  nameplateGroup.position.set(1.42, 0.775, 2.34);

  const nameplateTex = createClaraNameplateTexture();
  ownedTextures.push(nameplateTex);

  const nameplateBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.38, 0.018, 0.085)),
    champagneBrassMat,
  );
  nameplateBase.position.set(0, 0.009, 0);
  nameplateBase.castShadow = true;
  nameplateGroup.add(nameplateBase);

  const nameplateWedge = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.36, 0.095, 0.022)),
    champagneBrassMat,
  );
  nameplateWedge.position.set(0, 0.056, 0);
  nameplateWedge.rotation.x = -0.34;
  nameplateWedge.castShadow = true;
  nameplateGroup.add(nameplateWedge);

  const nameplateFace = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.34, 0.082)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: nameplateTex,
        emissiveMap: nameplateTex,
        emissive: new THREE.Color(0xffe6b3),
        emissiveIntensity: 0.24,
        roughness: 0.3,
        metalness: 0.55,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    ),
  );
  nameplateFace.position.set(0, 0.059, 0.0125);
  nameplateFace.rotation.x = -0.34;
  nameplateGroup.add(nameplateFace);
  claraDeskGroup.add(nameplateGroup);

  // 10. Small potted desk plant on outer north-east corner of side return wing (clear of keyboard & arms)
  const deskPlantGroup = new THREE.Group();
  deskPlantGroup.name = 'clara-desk-plant';
  deskPlantGroup.position.set(2.94, 0.775, 1.07);

  const miniPot = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.068, 0.054, 0.095, 14)),
    ceramicMugMat,
  );
  miniPot.position.y = 0.0475;
  miniPot.castShadow = true;
  deskPlantGroup.add(miniPot);

  const miniPotRim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.066, 0.006, 8, 16)),
    champagneBrassMat,
  );
  miniPotRim.rotation.x = Math.PI / 2;
  miniPotRim.position.y = 0.092;
  deskPlantGroup.add(miniPotRim);

  const miniLeafGeo = trackGeo(new THREE.DodecahedronGeometry(0.048, 1));
  const miniLeafOffsets: Array<[number, number, number, number]> = [
    [0, 0.145, 0, 1.0],
    [0.042, 0.128, 0.025, 0.78],
    [-0.04, 0.132, 0.022, 0.82],
    [0.015, 0.135, -0.04, 0.76],
    [-0.025, 0.17, -0.01, 0.68],
  ];
  miniLeafOffsets.forEach(([lx, ly, lz, ls], idx) => {
    const lf = new THREE.Mesh(miniLeafGeo, idx % 2 === 0 ? foliageDarkMat : foliageLightMat);
    lf.position.set(lx, ly, lz);
    lf.scale.setScalar(ls);
    lf.castShadow = true;
    deskPlantGroup.add(lf);
  });
  claraDeskGroup.add(deskPlantGroup);

  // 11. Procedural executive coffee mug + brass coaster on side return wing (swapped cleanly if GLB mug loads)
  const claraMugCoaster = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.058, 0.058, 0.005, 16)),
    champagneBrassMat,
  );
  claraMugCoaster.position.set(2.74, 0.7775, 1.28);
  claraDeskGroup.add(claraMugCoaster);

  const claraMugGroup = new THREE.Group();
  claraMugGroup.name = 'clara-desk-coffee-mug';
  claraMugGroup.position.set(2.74, 0.78, 1.28);

  const mugBody = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.038, 0.034, 0.088, 14)),
    ceramicMugMat,
  );
  mugBody.position.y = 0.044;
  mugBody.castShadow = true;
  claraMugGroup.add(mugBody);

  const mugCoffee = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.033, 14)),
    espressoLiquidMat,
  );
  mugCoffee.rotation.x = -Math.PI / 2;
  mugCoffee.position.y = 0.082;
  claraMugGroup.add(mugCoffee);

  const mugHandle = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.022, 0.006, 8, 12, Math.PI)),
    ceramicMugMat,
  );
  mugHandle.position.set(0.036, 0.046, 0);
  mugHandle.rotation.z = -Math.PI / 2;
  claraMugGroup.add(mugHandle);

  claraDeskGroup.add(claraMugGroup);
  proceduralClaraMugGroup = claraMugGroup;

  root.add(claraDeskGroup);
  // Secondary executive laptop angled cleanly on the east main-to-return corner
  addLaptop(2.68, 0.785, 1.82, -Math.PI * 0.25);
  addOfficeChair(1.85, 1.18, 0);

  // =========================================================================
  // ZONE 6: MID-RIGHT PERFORMANCE MONITORING WALL
  // =========================================================================
  const perfPartition = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.35, 3.0, 0.32)),
    wallDarkMat,
  );
  perfPartition.position.set(6.1, 1.5, -1.95);
  perfPartition.castShadow = true;
  perfPartition.receiveShadow = true;
  root.add(perfPartition);

  const perfFrame = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.05, 1.25, 0.08)),
    screenBezelMat,
  );
  perfFrame.position.set(6.1, 1.85, -1.76);
  root.add(perfFrame);

  const perfScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(1.95, 1.15)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.perfWall,
        emissiveMap: textures.perfWall,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.74,
        roughness: 0.32,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    ),
  );
  perfScreen.position.set(6.1, 1.85, -1.695);
  root.add(perfScreen);

  // Linear picture light over performance wall
  const perfLightBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.4, 0.04, 0.08)),
    amberLedMat,
  );
  perfLightBar.position.set(6.1, 2.62, -1.68);
  root.add(perfLightBar);

  // Credenza desk with laptop below performance wall
  const perfCredenza = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.05, 0.74, 0.64)),
    darkDeskMat,
  );
  perfCredenza.position.set(6.1, 0.37, -1.3);
  perfCredenza.castShadow = true;
  perfCredenza.receiveShadow = true;
  root.add(perfCredenza);
  addLaptop(6.1, 0.75, -1.25, 0);

  // =========================================================================
  // ZONE 7: RIGHT SERVER ROOM (3 RACKS + INSTANCED GLOWING STATUS LEDS)
  // =========================================================================
  const rackGeo = trackGeo(new THREE.BoxGeometry(0.76, 2.45, 0.82));
  const rackXs = [8.15, 9.05, 9.95];
  for (const rx of rackXs) {
    const rack = new THREE.Mesh(rackGeo, screenBezelMat);
    rack.position.set(rx, 1.225, -5.2);
    rack.castShadow = true;
    rack.receiveShadow = true;
    root.add(rack);
  }

  // Overhead cyan strip light in server room
  const serverTopLed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.8, 0.05, 0.06)), cyanLedMat);
  serverTopLed.position.set(9.05, 2.85, -4.75);
  root.add(serverTopLed);

  // InstancedMesh for glowing server LEDs (3 racks × 12 rows × 3 LEDs = 108 LEDs)
  const ledGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.032, 0.02));
  const ledMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
    }),
  );
  const totalLeds = rackXs.length * 12 * 3;
  const serverLeds = new THREE.InstancedMesh(ledGeo, ledMat, totalLeds);
  const serverLedColors: THREE.Color[] = [];
  const palette = [
    new THREE.Color(0x22d3ee),
    new THREE.Color(0x34d399),
    new THREE.Color(0xf59e0b),
  ];

  let ledIdx = 0;
  for (const rx of rackXs) {
    for (let row = 0; row < 12; row++) {
      for (let col = 0; col < 3; col++) {
        dummy.position.set(
          rx - 0.2 + col * 0.2,
          0.36 + row * 0.17,
          -4.765,
        );
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        serverLeds.setMatrixAt(ledIdx, dummy.matrix);
        const colChoice = palette[(row + col + ledIdx) % palette.length].clone();
        serverLedColors.push(colChoice);
        serverLeds.setColorAt(ledIdx, colChoice);
        ledIdx++;
      }
    }
  }
  serverLeds.instanceMatrix.needsUpdate = true;
  if (serverLeds.instanceColor) serverLeds.instanceColor.needsUpdate = true;
  root.add(serverLeds);

  // =========================================================================
  // ZONE 8: ENTRANCE SECURITY CHECKPOINT
  // =========================================================================
  // Glass entrance door frame on right wall at Z ∈ [1.7, 3.3]
  const doorGlass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 2.5, 1.56)), glassMat);
  doorGlass.position.set(10.95, 1.25, 2.5);
  root.add(doorGlass);

  // Vertical cyan LED frame strips on entrance doorway + top cyan header strip (non-overlapping)
  for (const dz of [1.72, 3.28]) {
    const strip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.07, 2.51, 0.05)), entranceGlowMat);
    strip.position.set(10.88, 1.255, dz);
    root.add(strip);
  }
  const doorTopStrip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.07, 0.05, 1.6)), entranceGlowMat);
  doorTopStrip.position.set(10.88, 2.54, 2.5);
  root.add(doorTopStrip);

  // Warm 2700K architectural wall sconce beside security entrance door (reference warm/cool contrast)
  const sconceHousing = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.08, 0.28, 0.14)),
    brushedMetalMat,
  );
  sconceHousing.position.set(10.86, 1.85, 3.85);
  root.add(sconceHousing);
  const sconceGlow = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.06, 0.22, 0.1)),
    amberLedMat,
  );
  sconceGlow.position.set(10.82, 1.85, 3.85);
  root.add(sconceGlow);

  // Welcome mat at entrance (cleanly separated from floor)
  const matMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 0.012, 1.45)), rugMat);
  matMesh.position.set(10.3, 0.008, 2.5);
  matMesh.receiveShadow = true;
  root.add(matMesh);

  // Modern Curved Access-Control Welcome Counter (AABB: X ∈ [8.25, 9.85], Z ∈ [3.38, 4.25])
  // Positioned cleanly south of the glass entrance doorway (Z ∈ [1.7, 3.3]) so entrance & corridor stay unobstructed
  const receptionGroup = new THREE.Group();
  receptionGroup.name = 'reception-counter';

  // Materials for Option 2: Curved White Sintered-Stone Facade + Recessed Dark Inner Desk + Emissive LED Accents
  const whiteStoneTex = trackTex(createWhiteSinteredStoneTexture());
  const whiteSinteredStoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf7f5f0,
      map: whiteStoneTex,
      roughness: 0.34,
      metalness: 0.06,
    }),
  );
  const obsidianPlinthMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0f141d,
      roughness: 0.42,
      metalness: 0.35,
    }),
  );
  const warmWhiteLedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff8eb,
      emissive: 0xffe4b5,
      emissiveIntensity: 1.55,
      roughness: 0.35,
      metalness: 0.05,
    }),
  );
  const badgeStatusLedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6ee7b7,
      emissive: 0x10b981,
      emissiveIntensity: 1.9,
      roughness: 0.3,
      metalness: 0.05,
    }),
  );

  // Helper to build a U-shaped curved architectural plan profile in local (u, v) where worldX = 9.05 + u, worldZ = 3.85 - v
  const createCurvedCounterShellShape = (
    halfW: number,
    frontApexV: number,
    shoulderV: number,
    backV: number,
    cornerR: number,
    wallThick: number,
    innerBackV = backV,
  ): THREE.Shape => {
    const s = new THREE.Shape();
    // Outer contour clockwise from south-west tail -> west flank -> curved front -> east flank -> south-east tail
    s.moveTo(-halfW, backV);
    s.lineTo(-halfW, shoulderV);
    s.quadraticCurveTo(-halfW, frontApexV - 0.04, -halfW + cornerR, frontApexV - 0.04);
    s.quadraticCurveTo(0, frontApexV + 0.035, halfW - cornerR, frontApexV - 0.04);
    s.quadraticCurveTo(halfW, frontApexV - 0.04, halfW, shoulderV);
    s.lineTo(halfW, backV);

    // Inner return wall (hollow leg-well & recessed inner desk pocket)
    const inHalfW = halfW - wallThick;
    const inFrontV = frontApexV - wallThick;
    const inShoulderV = shoulderV - wallThick * 0.45;
    const inCornerR = Math.max(0.08, cornerR - wallThick * 0.55);

    s.lineTo(inHalfW, innerBackV);
    s.lineTo(inHalfW, inShoulderV);
    s.quadraticCurveTo(inHalfW, inFrontV - 0.02, inHalfW - inCornerR, inFrontV - 0.02);
    s.quadraticCurveTo(0, inFrontV + 0.025, -inHalfW + inCornerR, inFrontV - 0.02);
    s.quadraticCurveTo(-inHalfW, inFrontV - 0.02, -inHalfW, inShoulderV);
    s.lineTo(-inHalfW, innerBackV);
    s.closePath();
    return s;
  };

  // 1. Curved / Chamfered White Sintered-Stone Outer Facade & Floating Plinth
  const stoneFacadeGroup = new THREE.Group();
  stoneFacadeGroup.name = 'reception-stone-facade';
  stoneFacadeGroup.position.set(9.05, 0, 3.85);

  // Recessed dark obsidian toe-kick plinth (y ∈ [0, 0.08]) so the white stone facade floats cleanly above floor
  const plinthShape = createCurvedCounterShellShape(0.73, 0.4, 0.16, -0.35, 0.21, 0.12);
  const plinthGeo = trackGeo(
    new THREE.ExtrudeGeometry(plinthShape, {
      depth: 0.08,
      bevelEnabled: false,
      curveSegments: 20,
    }),
  );
  const plinthMesh = new THREE.Mesh(plinthGeo, obsidianPlinthMat);
  plinthMesh.rotation.x = -Math.PI / 2;
  plinthMesh.position.y = 0.0;
  plinthMesh.castShadow = true;
  plinthMesh.receiveShadow = true;
  stoneFacadeGroup.add(plinthMesh);

  // Main curved/chamfered white sintered-stone outer shell (y ∈ [0.08, 0.935])
  const mainShellShape = createCurvedCounterShellShape(0.78, 0.45, 0.17, -0.37, 0.24, 0.15);
  const mainShellGeo = trackGeo(
    new THREE.ExtrudeGeometry(mainShellShape, {
      depth: 0.84,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 3,
      curveSegments: 24,
    }),
  );
  const mainShellMesh = new THREE.Mesh(mainShellGeo, whiteSinteredStoneMat);
  mainShellMesh.rotation.x = -Math.PI / 2;
  mainShellMesh.position.y = 0.092;
  mainShellMesh.castShadow = true;
  mainShellMesh.receiveShadow = true;
  stoneFacadeGroup.add(mainShellMesh);

  // Dark recessed shadow-gap collar right beneath the transaction cap (y ∈ [0.935, 0.96])
  const shadowGapShape = createCurvedCounterShellShape(0.745, 0.42, 0.16, -0.06, 0.22, 0.14);
  const shadowGapGeo = trackGeo(
    new THREE.ExtrudeGeometry(shadowGapShape, {
      depth: 0.032,
      bevelEnabled: false,
      curveSegments: 20,
    }),
  );
  const shadowGapMesh = new THREE.Mesh(shadowGapGeo, obsidianPlinthMat);
  shadowGapMesh.rotation.x = -Math.PI / 2;
  shadowGapMesh.position.y = 0.932;
  stoneFacadeGroup.add(shadowGapMesh);

  // Chamfered curved white sintered-stone visitor transaction top cap (y ∈ [0.962, 1.012])
  const topCapShape = createCurvedCounterShellShape(0.785, 0.455, 0.17, -0.06, 0.245, 0.24);
  const topCapGeo = trackGeo(
    new THREE.ExtrudeGeometry(topCapShape, {
      depth: 0.036,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 3,
      curveSegments: 24,
    }),
  );
  const topCapMesh = new THREE.Mesh(topCapGeo, whiteSinteredStoneMat);
  topCapMesh.rotation.x = -Math.PI / 2;
  topCapMesh.position.y = 0.968;
  topCapMesh.castShadow = true;
  topCapMesh.receiveShadow = true;
  stoneFacadeGroup.add(topCapMesh);

  receptionGroup.add(stoneFacadeGroup);

  // 2. Curved Emissive LED Accent Strips (under-counter cyan toe-kick + warm-white top reveal, zero extra dynamic lights)
  const ledStripGroup = new THREE.Group();
  ledStripGroup.name = 'reception-led-strips';
  ledStripGroup.position.set(9.05, 0, 3.85);

  const buildOuterContourCurve = (y: number, scaleX: number, scaleZ: number, tailZ: number) =>
    new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-0.77 * scaleX, y, tailZ),
        new THREE.Vector3(-0.77 * scaleX, y, -0.17 * scaleZ),
        new THREE.Vector3(-0.69 * scaleX, y, -0.34 * scaleZ),
        new THREE.Vector3(-0.50 * scaleX, y, -0.425 * scaleZ),
        new THREE.Vector3(0, y, -0.455 * scaleZ),
        new THREE.Vector3(0.50 * scaleX, y, -0.425 * scaleZ),
        new THREE.Vector3(0.69 * scaleX, y, -0.34 * scaleZ),
        new THREE.Vector3(0.77 * scaleX, y, -0.17 * scaleZ),
        new THREE.Vector3(0.77 * scaleX, y, tailZ),
      ],
      false,
      'catmullrom',
      0.35,
    );

  // Under-counter cyan LED toe-kick guide strip (flows cleanly around the outer curved base)
  const toeKickLedCurve = buildOuterContourCurve(0.068, 1.005, 1.005, 0.35);
  const toeKickLedMesh = new THREE.Mesh(
    trackGeo(new THREE.TubeGeometry(toeKickLedCurve, 40, 0.015, 8, false)),
    cyanLedMat,
  );
  ledStripGroup.add(toeKickLedMesh);

  // Top reveal warm-white LED strip seated along the outer shadow-gap beneath the curved transaction cap
  const topRevealLedCurve = buildOuterContourCurve(0.95, 1.022, 1.022, 0.06);
  const topRevealLedMesh = new THREE.Mesh(
    trackGeo(new THREE.TubeGeometry(topRevealLedCurve, 40, 0.014, 8, false)),
    warmWhiteLedMat,
  );
  ledStripGroup.add(topRevealLedMesh);

  receptionGroup.add(ledStripGroup);

  // 3. Recessed Dark Inner Workstation Desktop (open knee-well underneath, exact keyboard alignment for receptionist)
  const innerDeskGroup = new THREE.Group();
  innerDeskGroup.name = 'reception-inner-desk';

  const recMainDesk = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.25, 0.05, 0.61)),
    darkDeskMat,
  );
  recMainDesk.position.set(9.05, 0.75, 3.905);
  recMainDesk.castShadow = true;
  recMainDesk.receiveShadow = true;
  innerDeskGroup.add(recMainDesk);

  // Sleek dark desk pad flush on the recessed inner desktop under keyboard & mouse
  const recDeskPad = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.68, 0.006, 0.28)),
    obsidianPlinthMat,
  );
  recDeskPad.position.set(9.08, 0.778, 4.06);
  recDeskPad.receiveShadow = true;
  innerDeskGroup.add(recDeskPad);

  // Receptionist monitor tucked neatly on the inner dark desktop facing +Z toward receptionist (static texture)
  const recStand = new THREE.Mesh(monStandGeo, brushedMetalMat);
  recStand.position.set(8.92, 0.86, 3.76);
  innerDeskGroup.add(recStand);

  const recMonBody = new THREE.Mesh(monBodyGeo, screenBezelMat);
  recMonBody.position.set(8.92, 1.03, 3.76);
  recMonBody.castShadow = true;
  innerDeskGroup.add(recMonBody);

  const recMonScr = new THREE.Mesh(monScreenGeo, codeScreenMat);
  recMonScr.position.set(8.92, 1.03, 3.792);
  innerDeskGroup.add(recMonScr);

  // Receptionist keyboard (kept at exact (9.05, 0.785, 4.08) so seated hands align directly over keys)
  const recKb = new THREE.Mesh(kbGeo, screenBezelMat);
  recKb.position.set(9.05, 0.785, 4.08);
  innerDeskGroup.add(recKb);
  proceduralKeyboards.push({
    mesh: recKb,
    x: 9.05,
    y: 0.776,
    z: 4.08,
    facingY: 0,
  });

  // Compact wireless mouse beside keyboard
  const recMouse = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.058, 0.022, 0.095)),
    screenBezelMat,
  );
  recMouse.position.set(9.31, 0.788, 4.08);
  innerDeskGroup.add(recMouse);

  receptionGroup.add(innerDeskGroup);

  // 4. Access-Control RFID Badge Reader Pad (门禁刷卡感应区) on entrance-facing counter top
  const badgeReaderGroup = new THREE.Group();
  badgeReaderGroup.name = 'reception-badge-reader';
  badgeReaderGroup.position.set(9.48, 1.012, 3.53);
  badgeReaderGroup.rotation.y = 0.2;

  const badgeBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.15, 0.022, 0.185)),
    obsidianPlinthMat,
  );
  badgeBase.position.set(0, 0.011, 0);
  badgeBase.castShadow = true;
  badgeReaderGroup.add(badgeBase);

  // Subtle brushed aluminum bezel rim
  const badgeRim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.156, 0.01, 0.191)),
    brushedMetalMat,
  );
  badgeRim.position.set(0, 0.006, 0);
  badgeReaderGroup.add(badgeRim);

  // Top contactless RFID sensor glass face with static CanvasTexture
  const rfidTex = trackTex(createRfidReaderTexture());
  const rfidFaceMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: rfidTex,
      roughness: 0.24,
      metalness: 0.12,
    }),
  );
  const rfidFace = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.132, 0.165)), rfidFaceMat);
  rfidFace.rotation.x = -Math.PI / 2;
  rfidFace.rotation.z = Math.PI;
  rfidFace.position.set(0, 0.023, 0);
  badgeReaderGroup.add(rfidFace);

  // Subtle glowing emerald-cyan status indicator LED bar along visitor-facing lip
  const badgeStatusLed = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.11, 0.008, 0.012)),
    badgeStatusLedMat,
  );
  badgeStatusLed.position.set(0, 0.016, -0.092);
  badgeReaderGroup.add(badgeStatusLed);

  receptionGroup.add(badgeReaderGroup);

  // 5. Visitor Check-In Display (访客屏幕) angled cleanly toward the entrance doorway (static CanvasTexture)
  const visitorDisplayGroup = new THREE.Group();
  visitorDisplayGroup.name = 'reception-visitor-display';
  visitorDisplayGroup.position.set(8.62, 1.012, 3.55);
  // Orient normal toward north-east (+X, -Z) facing visitors entering through right-side glass entrance door
  visitorDisplayGroup.rotation.y = Math.PI - 0.36;

  const kioskFoot = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.058, 0.068, 0.016, 16)),
    brushedMetalMat,
  );
  kioskFoot.position.set(0, 0.008, 0);
  kioskFoot.castShadow = true;
  visitorDisplayGroup.add(kioskFoot);

  const kioskStem = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.014, 0.018, 0.115, 10)),
    brushedMetalMat,
  );
  kioskStem.position.set(0, 0.068, -0.015);
  kioskStem.rotation.x = -0.18;
  visitorDisplayGroup.add(kioskStem);

  const kioskHead = new THREE.Group();
  kioskHead.position.set(0, 0.145, 0);
  kioskHead.rotation.x = -0.34;

  const kioskBezel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.28, 0.19, 0.016)),
    screenBezelMat,
  );
  kioskBezel.castShadow = true;
  kioskHead.add(kioskBezel);

  const visitorScreenTex = trackTex(createVisitorCheckInTexture());
  const visitorScreenMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: visitorScreenTex,
      emissive: 0x0e2a3a,
      emissiveIntensity: 0.45,
      roughness: 0.22,
      metalness: 0.08,
    }),
  );
  const kioskScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.26, 0.17)),
    visitorScreenMat,
  );
  kioskScreen.position.set(0, 0, 0.009);
  kioskHead.add(kioskScreen);
  visitorDisplayGroup.add(kioskHead);

  receptionGroup.add(visitorDisplayGroup);

  // 6. Small Desk Calendar & File Organizer (小型台历 / 文件架) on inner desk clear of keyboard & receptionist arms
  const deskOrganizerGroup = new THREE.Group();
  deskOrganizerGroup.name = 'reception-desk-organizer';
  deskOrganizerGroup.position.set(9.48, 0.775, 3.86);

  // Mini A-frame tent desk calendar
  const calGroup = new THREE.Group();
  calGroup.position.set(-0.04, 0, 0.08);
  calGroup.rotation.y = -0.22;

  const calStand = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.008, 0.062, 0.11, 3)),
    obsidianPlinthMat,
  );
  calStand.scale.set(1.35, 1, 0.75);
  calStand.position.set(0, 0.055, 0);
  calStand.castShadow = true;
  calGroup.add(calStand);

  const calTex = trackTex(createMiniCalendarTexture());
  const calPageMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: calTex,
      roughness: 0.65,
      metalness: 0.02,
    }),
  );
  const calPage = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.115, 0.09)), calPageMat);
  calPage.position.set(0, 0.058, 0.024);
  calPage.rotation.x = -0.32;
  calGroup.add(calPage);

  // Metallic spiral spine bar at top of desk calendar
  const calSpine = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.006, 0.006, 0.115, 8)),
    brushedMetalMat,
  );
  calSpine.rotation.z = Math.PI / 2;
  calSpine.position.set(0, 0.106, 0.006);
  calGroup.add(calSpine);
  deskOrganizerGroup.add(calGroup);

  // Compact 2-slot vertical file organizer with neatly stacked colored folders
  const organizerRack = new THREE.Group();
  organizerRack.position.set(0.065, 0, -0.05);

  const rackBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.13, 0.012, 0.16)),
    obsidianPlinthMat,
  );
  rackBase.position.set(0, 0.006, 0);
  organizerRack.add(rackBase);

  const dividerGeo = trackGeo(new THREE.BoxGeometry(0.008, 0.145, 0.155));
  for (const dx of [-0.06, 0, 0.06]) {
    const divider = new THREE.Mesh(dividerGeo, brushedMetalMat);
    divider.position.set(dx, 0.078, 0);
    divider.castShadow = true;
    organizerRack.add(divider);
  }
  const rackBack = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.128, 0.12, 0.008)),
    obsidianPlinthMat,
  );
  rackBack.position.set(0, 0.066, -0.076);
  organizerRack.add(rackBack);

  const folderSpecs: Array<{ x: number; h: number; color: number }> = [
    { x: -0.032, h: 0.155, color: 0x38bdf8 },
    { x: -0.018, h: 0.142, color: 0xe2e8f0 },
    { x: 0.028, h: 0.162, color: 0x334155 },
  ];
  for (const f of folderSpecs) {
    const folderMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: f.color,
        roughness: 0.62,
        metalness: 0.04,
      }),
    );
    const folderMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.014, f.h, 0.132)),
      folderMat,
    );
    folderMesh.position.set(f.x, 0.012 + f.h / 2, 0.004);
    organizerRack.add(folderMesh);
  }
  deskOrganizerGroup.add(organizerRack);
  receptionGroup.add(deskOrganizerGroup);

  root.add(receptionGroup);
  addOfficeChair(9.05, 4.58, Math.PI);

  // =========================================================================
  // OFFICE LIFE PROPS (Perimeter Walls & Break Nooks — Zero Corridor Obstruction)
  // =========================================================================
  // 1. Water Cooler / 饮水机 tucked flush against east wall (X ∈ [10.25, 10.85], Z ∈ [-0.85, -0.25])
  const coolerGroup = new THREE.Group();
  coolerGroup.name = 'office-water-cooler';
  coolerGroup.position.set(10.55, 0, -0.55);

  const coolerBodyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      roughness: 0.42,
      metalness: 0.14,
    }),
  );
  const waterBottleMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.56,
      roughness: 0.14,
      metalness: 0.04,
      depthWrite: false,
    }),
  );

  const coolerBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.42, 0.94, 0.42)),
    coolerBodyMat,
  );
  coolerBase.position.y = 0.47;
  coolerBase.castShadow = true;
  coolerBase.receiveShadow = true;
  coolerGroup.add(coolerBase);

  const coolerRecess = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.06, 0.24, 0.28)),
    screenBezelMat,
  );
  coolerRecess.position.set(-0.2, 0.68, 0);
  coolerGroup.add(coolerRecess);

  const hotTap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.05, 0.035, 0.035)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 })),
  );
  hotTap.position.set(-0.22, 0.76, -0.06);
  coolerGroup.add(hotTap);

  const coldTap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.05, 0.035, 0.035)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.4 })),
  );
  coldTap.position.set(-0.22, 0.76, 0.06);
  coolerGroup.add(coldTap);

  const waterJug = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.42, 12)),
    waterBottleMat,
  );
  waterJug.position.y = 1.16;
  coolerGroup.add(waterJug);
  root.add(coolerGroup);

  // 2. Snack Shelf / 零食架 tucked cleanly against back wall (X ∈ [-3.05, -2.05], Z ∈ [-6.25, -5.55])
  const snackGroup = new THREE.Group();
  snackGroup.name = 'office-snack-shelf';
  snackGroup.position.set(-2.55, 0, -5.9);

  const snackFrameGeo = trackGeo(new THREE.BoxGeometry(0.05, 1.56, 0.05));
  for (const [fx, fz] of [
    [-0.44, -0.26],
    [0.44, -0.26],
    [-0.44, 0.26],
    [0.44, 0.26],
  ]) {
    const post = new THREE.Mesh(snackFrameGeo, brushedMetalMat);
    post.position.set(fx, 0.78, fz);
    post.castShadow = true;
    snackGroup.add(post);
  }

  const shelfBoardGeo = trackGeo(new THREE.BoxGeometry(0.92, 0.04, 0.56));
  const snackColors = [0xf59e0b, 0x38bdf8, 0x34d399, 0xf472b6, 0xa78bfa];
  const snackBoxGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.18, 0.14));
  const snackJarGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 10));
  const snackMats = snackColors.map((hex) =>
    trackMat(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.58, metalness: 0.08 })),
  );

  for (const [tierIdx, sy] of [0.34, 0.82, 1.3].entries()) {
    const board = new THREE.Mesh(shelfBoardGeo, woodWarmMat);
    board.position.set(0, sy, 0);
    board.castShadow = true;
    board.receiveShadow = true;
    snackGroup.add(board);

    // Colorful snack boxes & tea/coffee jars per shelf tier
    for (let itemIdx = 0; itemIdx < 3; itemIdx++) {
      const mat = snackMats[(tierIdx * 2 + itemIdx) % snackMats.length];
      const isJar = (tierIdx + itemIdx) % 2 === 1;
      const item = new THREE.Mesh(isJar ? snackJarGeo : snackBoxGeo, mat);
      item.position.set(-0.26 + itemIdx * 0.26, sy + 0.11, 0.02);
      item.castShadow = true;
      snackGroup.add(item);
    }
  }
  root.add(snackGroup);

  // 3. Extra Potted Greenery / 绿植 along perimeter wall nooks
  addPottedPlant(10.55, -2.25, 0.92);
  addPottedPlant(-10.35, 5.75, 1.05);

  const tempColor = new THREE.Color();
  const LED_UPDATE_INTERVAL_SEC = 1 / 12; // Throttled to ~12 Hz to keep RAF loop lean
  let lastLedUpdateSec = -1;

  return {
    root,
    serverLeds,
    serverLedColors,
    entranceGlowMat,
    holoRingMesh,
    updateAmbient(elapsedSec: number, isEntranceActive: boolean, isHoloActive: boolean) {
      // Gentle, flicker-free status breathing on server rack LEDs (throttled to ~12 Hz)
      if (
        lastLedUpdateSec < 0 ||
        elapsedSec === 0 ||
        Math.abs(elapsedSec - lastLedUpdateSec) >= LED_UPDATE_INTERVAL_SEC
      ) {
        lastLedUpdateSec = elapsedSec;
        for (let i = 0; i < totalLeds; i++) {
          const blink = 0.72 + 0.28 * Math.sin(elapsedSec * 1.8 + i * 1.37);
          tempColor.copy(serverLedColors[i]).multiplyScalar(blink);
          serverLeds.setColorAt(i, tempColor);
        }
        if (serverLeds.instanceColor) serverLeds.instanceColor.needsUpdate = true;
      }

      entranceGlowMat.emissiveIntensity = isEntranceActive
        ? 1.65 + Math.sin(elapsedSec * 2.0) * 0.2
        : 1.05;

      holoRingMesh.visible = isHoloActive;
      if (isHoloActive) {
        const s = 1 + Math.sin(elapsedSec * 2.5) * 0.08;
        holoRingMesh.scale.set(s, s, 1);
      }
    },
    async upgradeFurnitureWithGlbs(): Promise<boolean> {
      const sofaAABB: Box2DAABB | undefined = FURNITURE_AABBS.find((b) => b.id === 'lounge-sofa');
      const tasks = await Promise.allSettled([
        loadCachedGlb('models/furniture/glam-velvet-sofa.glb'),
        loadCachedGlb('models/furniture/sheen-chair.glb'),
        loadCachedGlb('models/furniture/potted-plant.glb'),
        loadCachedGlb('models/furniture/coffee-mug.glb'),
        loadCachedGlb('models/furniture/mech-keyboard.glb'),
      ]);

      if (isDisposed) return false;
      let upgradedAny = false;

      // 1. Lounge Velvet Sofa (GlamVelvetSofa) fitted strictly into lounge-sofa AABB
      if (tasks[0].status === 'fulfilled' && sofaAABB) {
        const sofaClone = tasks[0].value.scene.clone(true);
        const { wrapper } = fitGlbToAABB(sofaClone, sofaAABB, {
          groundY: 0,
          rotationY: Math.PI / 2,
          maxHeight: 0.96,
          padding: 0.04,
        });
        wrapper.name = 'glb-lounge-sofa';
        glbUpgradeRoot.add(wrapper);
        proceduralSofaGroup.visible = false;
        upgradedAny = true;
      }

      // 2. Accent / Meeting Chairs (SheenChair) cloned cleanly across meeting room spots
      if (tasks[1].status === 'fulfilled') {
        const chairTemplate = tasks[1].value.scene;
        for (const spot of proceduralMeetingChairs) {
          const chairClone = chairTemplate.clone(true);
          const halfSpan = 0.29;
          const { wrapper } = fitGlbToAABB(
            chairClone,
            {
              minX: spot.x - halfSpan,
              maxX: spot.x + halfSpan,
              minZ: spot.z - halfSpan,
              maxZ: spot.z + halfSpan,
            },
            {
              groundY: 0,
              rotationY: spot.facingY,
              maxHeight: 0.92,
              padding: 0.01,
            },
          );
          wrapper.name = `glb-meeting-chair-${spot.x.toFixed(1)}-${spot.z.toFixed(1)}`;
          glbUpgradeRoot.add(wrapper);
          spot.group.visible = false;
        }
        upgradedAny = true;
      }

      // 3. Potted Greenery / Plants cloned across all office planters
      if (tasks[2].status === 'fulfilled') {
        const plantTemplate = tasks[2].value.scene;
        for (const spot of proceduralPlants) {
          const plantClone = plantTemplate.clone(true);
          const r = spot.maxRadius;
          const { wrapper } = fitGlbToAABB(
            plantClone,
            {
              minX: spot.x - r,
              maxX: spot.x + r,
              minZ: spot.z - r,
              maxZ: spot.z + r,
            },
            {
              groundY: 0,
              rotationY: (spot.x * 1.7 + spot.z * 2.3) % (Math.PI * 2),
              maxHeight: spot.maxHeight,
              padding: 0.01,
            },
          );
          wrapper.name = `glb-potted-plant-${spot.x.toFixed(1)}-${spot.z.toFixed(1)}`;
          glbUpgradeRoot.add(wrapper);
          spot.group.visible = false;
        }
        upgradedAny = true;
      }

      // 4. Coffee Mugs placed cleanly on lounge coffee table + workstations
      if (tasks[3].status === 'fulfilled') {
        const mugTemplate = tasks[3].value.scene;
        const mugSpots: Array<{ x: number; y: number; z: number; rotY: number; isClara?: boolean }> = [
          { x: -7.72, y: 0.446, z: 0.88, rotY: 0.5 }, // Lounge round coffee table
          { x: -4.42, y: 0.776, z: 3.74, rotY: 1.1 }, // Front-left dev workstation
          { x: -2.34, y: 0.776, z: 2.56, rotY: -0.8 }, // Back-right QA workstation
          { x: 2.48, y: 0.776, z: 3.92, rotY: 0.3 }, // A11y workstation
          { x: 2.74, y: 0.78, z: 1.28, rotY: 0.9, isClara: true }, // Clara L-desk side return wing
        ];
        for (const spot of mugSpots) {
          const mugClone = mugTemplate.clone(true);
          const { wrapper } = fitGlbToAABB(
            mugClone,
            {
              minX: spot.x - 0.06,
              maxX: spot.x + 0.06,
              minZ: spot.z - 0.06,
              maxZ: spot.z + 0.06,
            },
            {
              groundY: spot.y,
              rotationY: spot.rotY,
              maxHeight: 0.11,
              padding: 0,
            },
          );
          wrapper.name = `glb-coffee-mug-${spot.x.toFixed(1)}-${spot.z.toFixed(1)}`;
          glbUpgradeRoot.add(wrapper);
          if (spot.isClara && proceduralClaraMugGroup) {
            proceduralClaraMugGroup.visible = false;
          }
        }
        upgradedAny = true;
      }

      // 5. Mechanical Keyboards replacing procedural keyboards on desks
      if (tasks[4].status === 'fulfilled') {
        const kbTemplate = tasks[4].value.scene;
        for (const spot of proceduralKeyboards) {
          const kbClone = kbTemplate.clone(true);
          const { wrapper } = fitGlbToAABB(
            kbClone,
            {
              minX: spot.x - 0.2,
              maxX: spot.x + 0.2,
              minZ: spot.z - 0.08,
              maxZ: spot.z + 0.08,
            },
            {
              groundY: spot.y,
              rotationY: spot.facingY,
              maxHeight: 0.04,
              padding: 0,
            },
          );
          wrapper.name = `glb-mech-keyboard-${spot.x.toFixed(1)}-${spot.z.toFixed(1)}`;
          glbUpgradeRoot.add(wrapper);
          spot.mesh.visible = false;
        }
        upgradedAny = true;
      }

      return upgradedAny;
    },
    dispose() {
      isDisposed = true;
      disposeObject3DResources(glbUpgradeRoot);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      ownedTextures.forEach((t) => t.dispose());
    },
  };
}
