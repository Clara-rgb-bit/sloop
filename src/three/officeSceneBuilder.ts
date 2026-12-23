import * as THREE from 'three';
import { FURNITURE_AABBS, OFFICE_BOUNDS, type Box2DAABB } from './officeLayout';
import type { OfficeScreenTextures } from './screenTextures';
import {
  buildInstancedGlbBatch,
  computeAnalyticGlbPlacement,
  disposeObject3DResources,
  getGlbTemplateMetadata,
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

function createWoodPlankFloorTexture(): THREE.CanvasTexture {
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

function createClaraNameplateTexture(): THREE.CanvasTexture {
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

function createVisitorCheckinTexture(): THREE.CanvasTexture {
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
    ctx.fillText('SLOOP · ACCESS CONTROL', 22, 34);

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
function createCurvedCounterUShape(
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

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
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
  // ZONE 5B: CENTRAL CLARA L-SHAPED DARK WALNUT EXECUTIVE DESK
  // Main desk AABB: X ∈ [0.85, 2.85], Z ∈ [1.53, 2.37]
  // East return wing AABB: X ∈ [2.86, 3.46], Z ∈ [0.95, 2.37]
  // Preserves open inner leg-well around clara-chair (1.85, 1.18) facing +Z
  // and exact PR #43 seated hand-to-keyboard alignment (kb at z = 1.68).
  // =========================================================================
  const claraDeskGroup = new THREE.Group();
  claraDeskGroup.name = 'clara-secretary-desk';

  // Executive materials: deep dark walnut, brushed champagne-gold/brass, dark leather, warm lamp diffuser
  const darkWalnutMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4a2c1a,
      roughness: 0.38,
      metalness: 0.07,
    }),
  );
  const walnutSlatMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x613a22,
      roughness: 0.44,
      metalness: 0.06,
    }),
  );
  const walnutRecessMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1c120d,
      roughness: 0.72,
      metalness: 0.08,
    }),
  );
  const champagneGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd4af6a,
      roughness: 0.28,
      metalness: 0.82,
    }),
  );
  const leatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x171a21,
      roughness: 0.86,
      metalness: 0.05,
    }),
  );
  const warmLampGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff1d0,
      emissive: 0xffb347,
      emissiveIntensity: 1.75,
      roughness: 0.35,
      metalness: 0.04,
    }),
  );
  const ceramicCreamMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe7dfd5,
      roughness: 0.36,
      metalness: 0.05,
    }),
  );

  // 1. L-Shaped Deep Walnut Main Desktop (X ∈ [0.86, 2.86], Z ∈ [1.54, 2.36]) + East Return Wing (X ∈ [2.86, 3.45], Z ∈ [0.96, 2.36])
  const claraMainTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.0, 0.052, 0.82)),
    darkWalnutMat,
  );
  claraMainTop.position.set(1.86, 0.75, 1.95);
  claraMainTop.castShadow = true;
  claraMainTop.receiveShadow = true;
  claraDeskGroup.add(claraMainTop);

  const claraWingTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.6, 0.052, 1.4)),
    darkWalnutMat,
  );
  claraWingTop.position.set(3.15, 0.75, 1.66);
  claraWingTop.castShadow = true;
  claraWingTop.receiveShadow = true;
  claraDeskGroup.add(claraWingTop);

  // Brushed champagne-gold / brass edge trim wrapping the L-shaped desktop perimeter
  const goldTrimFront = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.6, 0.018, 0.018)),
    champagneGoldMat,
  );
  goldTrimFront.position.set(2.155, 0.752, 2.364);
  claraDeskGroup.add(goldTrimFront);

  const goldTrimWest = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.018, 0.018, 0.836)),
    champagneGoldMat,
  );
  goldTrimWest.position.set(0.856, 0.752, 1.95);
  claraDeskGroup.add(goldTrimWest);

  const goldTrimEast = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.018, 0.018, 1.416)),
    champagneGoldMat,
  );
  goldTrimEast.position.set(3.454, 0.752, 1.66);
  claraDeskGroup.add(goldTrimEast);

  const goldTrimWingNorth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.616, 0.018, 0.018)),
    champagneGoldMat,
  );
  goldTrimWingNorth.position.set(3.15, 0.752, 0.956);
  claraDeskGroup.add(goldTrimWingNorth);

  const goldTrimMainNorth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.0, 0.016, 0.014)),
    champagneGoldMat,
  );
  goldTrimMainNorth.position.set(1.86, 0.752, 1.536);
  claraDeskGroup.add(goldTrimMainNorth);

  // 2. Sculpted West Architectural Pedestal & East Executive Return Credenza Cabinet (open center knee-well X ∈ [1.12, 2.84])
  const westPedestal = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.18, 0.70, 0.72)),
    darkWalnutMat,
  );
  westPedestal.position.set(0.98, 0.37, 1.95);
  westPedestal.castShadow = true;
  westPedestal.receiveShadow = true;
  claraDeskGroup.add(westPedestal);

  const westPedestalPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.20, 0.04, 0.74)),
    champagneGoldMat,
  );
  westPedestalPlinth.position.set(0.98, 0.02, 1.95);
  claraDeskGroup.add(westPedestalPlinth);

  const eastCredenza = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.54, 0.69, 1.32)),
    darkWalnutMat,
  );
  eastCredenza.position.set(3.15, 0.375, 1.66);
  eastCredenza.castShadow = true;
  eastCredenza.receiveShadow = true;
  claraDeskGroup.add(eastCredenza);

  const eastCredenzaPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.56, 0.04, 1.34)),
    champagneGoldMat,
  );
  eastCredenzaPlinth.position.set(3.15, 0.02, 1.66);
  claraDeskGroup.add(eastCredenzaPlinth);

  // Champagne-gold horizontal drawer pull strips on the east credenza inner & north faces
  for (const dy of [0.22, 0.44, 0.62]) {
    const pull = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.016, 0.018, 0.28)),
      champagneGoldMat,
    );
    pull.position.set(2.875, dy, 1.24);
    claraDeskGroup.add(pull);
  }

  // 3. Fluted Wood Slat Modesty Panel on the viewer-facing (+Z) front face
  const claraModestyBack = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.44, 0.64, 0.035)),
    walnutRecessMat,
  );
  claraModestyBack.position.set(2.14, 0.39, 2.31);
  claraModestyBack.castShadow = true;
  claraDeskGroup.add(claraModestyBack);

  const claraFluteGeo = trackGeo(new THREE.BoxGeometry(0.046, 0.60, 0.028));
  const claraFluteCount = 26;
  const claraFlutes = new THREE.InstancedMesh(claraFluteGeo, walnutSlatMat, claraFluteCount);
  for (let i = 0; i < claraFluteCount; i++) {
    const fx = 0.98 + i * (2.34 / (claraFluteCount - 1));
    dummy.position.set(fx, 0.39, 2.338);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    claraFlutes.setMatrixAt(i, dummy.matrix);
  }
  claraFlutes.instanceMatrix.needsUpdate = true;
  claraFlutes.castShadow = true;
  claraDeskGroup.add(claraFlutes);

  // Top & bottom champagne-gold framing rails around fluted modesty panel
  for (const ry of [0.08, 0.70]) {
    const rail = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.46, 0.022, 0.036)),
      champagneGoldMat,
    );
    rail.position.set(2.14, ry, 2.342);
    claraDeskGroup.add(rail);
  }

  // 4. Dark Leather Desk Mat + Calibrated Keyboard & Mouse right beneath Clara's seated hands
  const claraDeskMat = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.88, 0.006, 0.36)),
    leatherMat,
  );
  claraDeskMat.name = 'clara-leather-mat';
  claraDeskMat.position.set(1.85, 0.779, 1.72);
  claraDeskMat.receiveShadow = true;
  claraDeskGroup.add(claraDeskMat);

  // Subtle gold stitching accent along front edge of leather mat
  const matTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.88, 0.005, 0.006)),
    champagneGoldMat,
  );
  matTrim.position.set(1.85, 0.7805, 1.902);
  claraDeskGroup.add(matTrim);

  // Secretary keyboard aligned right at Clara's seated typing reach (z = 1.68, 0.50m from chair root z = 1.18)
  const claraKb = new THREE.Mesh(kbGeo, screenBezelMat);
  claraKb.position.set(1.85, 0.790, 1.68);
  claraDeskGroup.add(claraKb);
  proceduralKeyboards.push({
    mesh: claraKb,
    x: 1.85,
    y: 0.782,
    z: 1.68,
    facingY: Math.PI,
  });

  // Wireless ergonomic mouse resting cleanly on the right side of the leather desk mat
  const claraMouse = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.065, 0.022, 0.105)),
    screenBezelMat,
  );
  claraMouse.position.set(2.15, 0.793, 1.69);
  claraDeskGroup.add(claraMouse);

  // 5. Dual-Monitor Floating Arm Stand (single desk clamp + central pole + twin articulated VESA arms)
  const dualArmGroup = new THREE.Group();
  dualArmGroup.name = 'clara-dual-monitor-arm';

  const armClamp = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.11, 0.03, 0.10)),
    champagneGoldMat,
  );
  armClamp.position.set(1.85, 0.791, 2.26);
  dualArmGroup.add(armClamp);

  const armPole = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.024, 0.026, 0.30, 12)),
    brushedMetalMat,
  );
  armPole.position.set(1.85, 0.94, 2.26);
  dualArmGroup.add(armPole);

  const armHub = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.055, 12)),
    champagneGoldMat,
  );
  armHub.position.set(1.85, 1.04, 2.26);
  dualArmGroup.add(armHub);

  for (const [offset, yaw, mat] of [
    [-0.32, Math.PI + 0.14, codeScreenMat],
    [0.32, Math.PI - 0.14, qaScreenMat],
  ] as const) {
    const sign = offset < 0 ? -1 : 1;
    // Articulated floating arm segment reaching from central hub to monitor VESA mount
    const armLink = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.32, 0.026, 0.026)),
      brushedMetalMat,
    );
    armLink.position.set(1.85 + sign * 0.16, 1.04, 2.22);
    armLink.rotation.y = sign * 0.24;
    dualArmGroup.add(armLink);

    const vesaJoint = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.07, 0.07, 0.028)),
      champagneGoldMat,
    );
    vesaJoint.position.set(1.85 + offset, 1.04, 2.185);
    vesaJoint.rotation.y = yaw;
    dualArmGroup.add(vesaJoint);

    const monGroup = new THREE.Group();
    monGroup.position.set(1.85 + offset, 0, 2.16);
    monGroup.rotation.y = yaw;

    const body = new THREE.Mesh(monBodyGeo, screenBezelMat);
    body.position.set(0, 1.05, 0);
    body.castShadow = true;
    monGroup.add(body);

    const scr = new THREE.Mesh(monScreenGeo, mat);
    scr.position.set(0, 1.05, 0.024);
    monGroup.add(scr);

    dualArmGroup.add(monGroup);
  }
  claraDeskGroup.add(dualArmGroup);

  // 6. Warm-Glow Metallic Desk Lamp on west desk corner (emissive lampshade, zero extra dynamic lights)
  const claraLampGroup = new THREE.Group();
  claraLampGroup.name = 'clara-desk-lamp';
  claraLampGroup.position.set(1.06, 0.776, 2.12);

  const lampFoot = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.085, 0.095, 0.024, 16)),
    champagneGoldMat,
  );
  lampFoot.position.y = 0.012;
  lampFoot.castShadow = true;
  claraLampGroup.add(lampFoot);

  const lampLowerStem = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.012, 0.014, 0.28, 10)),
    champagneGoldMat,
  );
  lampLowerStem.position.set(0, 0.15, 0);
  lampLowerStem.rotation.z = -0.14;
  claraLampGroup.add(lampLowerStem);

  const lampUpperArm = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.01, 0.012, 0.18, 10)),
    champagneGoldMat,
  );
  lampUpperArm.position.set(0.065, 0.31, -0.02);
  lampUpperArm.rotation.z = -0.92;
  claraLampGroup.add(lampUpperArm);

  const lampDome = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.105, 0.09, 18)),
    champagneGoldMat,
  );
  lampDome.position.set(0.135, 0.335, -0.035);
  lampDome.rotation.z = -0.22;
  lampDome.castShadow = true;
  claraLampGroup.add(lampDome);

  const lampDiffuser = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.082, 0.095, 0.022, 16)),
    warmLampGlowMat,
  );
  lampDiffuser.position.set(0.138, 0.292, -0.035);
  lampDiffuser.rotation.z = -0.22;
  claraLampGroup.add(lampDiffuser);
  claraDeskGroup.add(claraLampGroup);

  // 7. CLARA Metallic Nameplate (chamfered champagne-gold wedge facing +Z viewer)
  const claraNameplateTex = createClaraNameplateTexture();
  ownedTextures.push(claraNameplateTex);

  const nameplateGroup = new THREE.Group();
  nameplateGroup.name = 'clara-nameplate';
  nameplateGroup.position.set(1.38, 0.776, 2.26);

  const plateBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.36, 0.018, 0.075)),
    champagneGoldMat,
  );
  plateBase.position.y = 0.009;
  plateBase.castShadow = true;
  nameplateGroup.add(plateBase);

  const plateBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.34, 0.075, 0.022)),
    champagneGoldMat,
  );
  plateBody.position.set(0, 0.048, 0.004);
  plateBody.rotation.x = -0.24;
  plateBody.castShadow = true;
  nameplateGroup.add(plateBody);

  const plateFace = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.32, 0.068)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: claraNameplateTex,
        emissiveMap: claraNameplateTex,
        emissive: new THREE.Color(0xffe6b3),
        emissiveIntensity: 0.28,
        roughness: 0.28,
        metalness: 0.45,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    ),
  );
  plateFace.position.set(0, 0.050, 0.018);
  plateFace.rotation.x = -0.24;
  nameplateGroup.add(plateFace);
  claraDeskGroup.add(nameplateGroup);

  // 8. Side Return Wing Props: Ceramic Coffee Mug, Small Potted Desk Plant, and Laptop
  // Coffee mug at (3.06, 0.776, 1.24)
  const claraMugGroup = new THREE.Group();
  claraMugGroup.name = 'clara-coffee-mug';
  claraMugGroup.position.set(3.06, 0.776, 1.24);

  const mugCup = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.042, 0.038, 0.092, 14)),
    ceramicCreamMat,
  );
  mugCup.position.y = 0.046;
  mugCup.castShadow = true;
  claraMugGroup.add(mugCup);

  const mugCoffee = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.008, 12)),
    walnutRecessMat,
  );
  mugCoffee.position.y = 0.088;
  claraMugGroup.add(mugCoffee);

  const mugHandle = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.024, 0.007, 8, 14, Math.PI)),
    champagneGoldMat,
  );
  mugHandle.position.set(0.04, 0.048, 0);
  mugHandle.rotation.z = -Math.PI / 2;
  claraMugGroup.add(mugHandle);
  claraDeskGroup.add(claraMugGroup);

  // Small potted desk plant at (3.22, 0.776, 2.12)
  const deskPlantGroup = new THREE.Group();
  deskPlantGroup.name = 'clara-desk-plant';
  deskPlantGroup.position.set(3.22, 0.776, 2.12);

  const miniPot = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.075, 0.058, 0.11, 14)),
    ceramicCreamMat,
  );
  miniPot.position.y = 0.055;
  miniPot.castShadow = true;
  deskPlantGroup.add(miniPot);

  const miniPotRim = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.078, 0.078, 0.014, 14)),
    champagneGoldMat,
  );
  miniPotRim.position.y = 0.106;
  deskPlantGroup.add(miniPotRim);

  for (const [lx, ly, lz, ls, light] of [
    [0, 0.165, 0, 0.34, false],
    [0.045, 0.145, 0.03, 0.25, true],
    [-0.042, 0.15, -0.025, 0.26, true],
    [0.01, 0.205, -0.01, 0.22, false],
  ] as const) {
    const leaf = new THREE.Mesh(
      leafBallGeo,
      light ? foliageLightMat : foliageDarkMat,
    );
    leaf.position.set(lx, ly, lz);
    leaf.scale.setScalar(ls);
    leaf.castShadow = true;
    deskPlantGroup.add(leaf);
  }
  claraDeskGroup.add(deskPlantGroup);

  root.add(claraDeskGroup);
  addLaptop(3.12, 0.79, 1.66, -Math.PI * 0.42);
  addOfficeChair(1.85, 1.18, 0);

  // =========================================================================
  // ZONE 5C: ARTIST CREATIVE STUDIO WORKSTATION (X ∈ [4.98, 6.72], Z ∈ [3.78, 4.62])
  // Open front-right creative zone facing +Z with dual studio monitors, drawing pen tablet & stylus,
  // warm articulated desk lamp, and color-swatch props.
  // =========================================================================
  const artistDeskGroup = new THREE.Group();
  artistDeskGroup.name = 'artist-creative-desk';

  const artistDeskTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.7, 0.05, 0.8)),
    darkDeskMat,
  );
  artistDeskTop.position.set(5.85, 0.75, 4.2);
  artistDeskTop.castShadow = true;
  artistDeskTop.receiveShadow = true;
  artistDeskGroup.add(artistDeskTop);

  const artistModesty = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.58, 0.46, 0.045)),
    woodWarmMat,
  );
  artistModesty.position.set(5.85, 0.49, 4.56);
  artistModesty.castShadow = true;
  artistDeskGroup.add(artistModesty);

  const artistRoseLedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf472b6,
      emissive: new THREE.Color(0xec4899),
      emissiveIntensity: 1.15,
      roughness: 0.28,
    }),
  );
  const artistDeskLed = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.58, 0.028, 0.03)),
    artistRoseLedMat,
  );
  artistDeskLed.position.set(5.85, 0.735, 4.605);
  artistDeskGroup.add(artistDeskLed);

  for (const [lx, lz] of [
    [5.08, 3.87],
    [6.62, 3.87],
    [5.08, 4.53],
    [6.62, 4.53],
  ]) {
    const leg = new THREE.Mesh(legGeo, brushedMetalMat);
    leg.position.set(lx, 0.37, lz);
    leg.castShadow = true;
    artistDeskGroup.add(leg);
  }

  const artistScreenMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.artistMonitor,
      emissiveMap: textures.artistMonitor,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.7,
      roughness: 0.3,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  // Dual creative monitors slightly angled inward facing the artist (-Z)
  for (const [offset, yaw] of [
    [-0.34, Math.PI + 0.14],
    [0.34, Math.PI - 0.14],
  ] as const) {
    const monGroup = new THREE.Group();
    monGroup.position.set(5.85 + offset, 0, 4.41);
    monGroup.rotation.y = yaw;

    const stand = new THREE.Mesh(monStandGeo, brushedMetalMat);
    stand.position.set(0, 0.86, 0);
    monGroup.add(stand);

    const body = new THREE.Mesh(monBodyGeo, screenBezelMat);
    body.position.set(0, 1.04, 0);
    body.castShadow = true;
    monGroup.add(body);

    const scr = new THREE.Mesh(monScreenGeo, artistScreenMat);
    scr.position.set(0, 1.04, 0.032);
    monGroup.add(scr);

    artistDeskGroup.add(monGroup);
  }

  // Drawing Pen Tablet & Stylus Pad calibrated right at seated reach (z = 3.93, 0.50m from chair z = 3.43)
  const penTabletBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.42, 0.016, 0.24)),
    screenBezelMat,
  );
  penTabletBody.position.set(5.85, 0.783, 3.93);
  penTabletBody.castShadow = true;
  artistDeskGroup.add(penTabletBody);

  const penTabletSurface = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.32, 0.004, 0.18)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e1633,
        emissive: new THREE.Color(0x4c1d95),
        emissiveIntensity: 0.25,
        roughness: 0.26,
        metalness: 0.18,
      }),
    ),
  );
  penTabletSurface.position.set(5.88, 0.792, 3.93);
  artistDeskGroup.add(penTabletSurface);

  // Express key dial ring on left edge of pen tablet
  const tabletDial = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.024, 0.004, 8, 16)),
    artistRoseLedMat,
  );
  tabletDial.rotation.x = Math.PI / 2;
  tabletDial.position.set(5.68, 0.793, 3.93);
  artistDeskGroup.add(tabletDial);

  // Digital stylus resting diagonally on the pen tablet
  const stylusPen = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.005, 0.007, 0.15, 8)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.3, metalness: 0.55 })),
  );
  stylusPen.rotation.z = Math.PI / 2;
  stylusPen.rotation.y = 0.42;
  stylusPen.position.set(5.96, 0.801, 3.91);
  artistDeskGroup.add(stylusPen);

  // Register pen tablet surface in proceduralKeyboards for consistent seated hand-reach verification
  proceduralKeyboards.push({
    mesh: penTabletBody,
    x: 5.85,
    y: 0.776,
    z: 3.93,
    facingY: Math.PI,
  });

  // Warm articulated studio desk lamp on left corner (x = 5.16, z = 4.04)
  const artistLampBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.065, 0.075, 0.02, 12)),
    brushedMetalMat,
  );
  artistLampBase.position.set(5.16, 0.785, 4.04);
  artistDeskGroup.add(artistLampBase);

  const artistLampStem = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.012, 0.014, 0.32, 8)),
    brushedMetalMat,
  );
  artistLampStem.position.set(5.16, 0.94, 4.04);
  artistLampStem.rotation.z = -0.18;
  artistDeskGroup.add(artistLampStem);

  const artistLampShade = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.075, 0.09, 12)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.45, metalness: 0.25 })),
  );
  artistLampShade.position.set(5.23, 1.07, 4.04);
  artistLampShade.rotation.z = -0.52;
  artistDeskGroup.add(artistLampShade);

  const artistLampBulb = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.028, 8, 8)),
    amberLedMat,
  );
  artistLampBulb.position.set(5.24, 1.045, 4.04);
  artistDeskGroup.add(artistLampBulb);

  // Ceramic stylus/brush cup + colorful swatch cards on right corner (x = 6.5, z = 4.0)
  const brushCup = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.03, 0.09, 12)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.42 })),
  );
  brushCup.position.set(6.5, 0.82, 4.0);
  artistDeskGroup.add(brushCup);

  const swatchColors = [0xf472b6, 0xc084fc, 0x38bdf8];
  swatchColors.forEach((col, idx) => {
    const card = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, 0.008, 0.045)),
      trackMat(new THREE.MeshStandardMaterial({ color: col, roughness: 0.5 })),
    );
    card.position.set(6.46 + idx * 0.025, 0.78 + idx * 0.004, 4.16);
    card.rotation.y = 0.25 + idx * 0.28;
    artistDeskGroup.add(card);
  });

  root.add(artistDeskGroup);
  addOfficeChair(5.85, 3.43, 0);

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

  // Performance workstation desk with open center leg-well below performance wall (top at y = 0.775)
  const perfDeskTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.05, 0.05, 0.66)),
    darkDeskMat,
  );
  perfDeskTop.position.set(6.1, 0.75, -1.3);
  perfDeskTop.castShadow = true;
  perfDeskTop.receiveShadow = true;
  root.add(perfDeskTop);

  // Side drawer pedestals leaving an open 1.25 m central leg-well for knees-together seated posture
  const perfPedestalGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.725, 0.58));
  for (const px of [5.28, 6.92]) {
    const pedestal = new THREE.Mesh(perfPedestalGeo, darkDeskMat);
    pedestal.position.set(px, 0.3625, -1.32);
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    root.add(pedestal);
  }

  // Laptop offset slightly toward back-right and mechanical keyboard aligned directly in front of perf-chair
  addLaptop(6.58, 0.776, -1.36, -0.22);
  const perfKb = new THREE.Mesh(kbGeo, screenBezelMat);
  perfKb.position.set(6.1, 0.785, -1.14);
  root.add(perfKb);
  proceduralKeyboards.push({
    mesh: perfKb,
    x: 6.1,
    y: 0.776,
    z: -1.14,
    facingY: 0,
  });

  addOfficeChair(6.1, -0.62, Math.PI);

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

  // Modern Curved Access-Control Welcome Counter (AABB: X ∈ [8.22, 9.88], Z ∈ [3.38, 4.25])
  // Positioned cleanly south of the entrance doorway (Z ∈ [1.7, 3.3]) with open knee-well underneath
  const receptionGroup = new THREE.Group();
  receptionGroup.name = 'reception-counter';

  const sinteredStoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe8edf4,
      roughness: 0.36,
      metalness: 0.06,
    }),
  );
  const stoneTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.32,
      metalness: 0.16,
    }),
  );
  const rfidGreenLedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa7f3d0,
      emissive: 0x10b981,
      emissiveIntensity: 1.9,
      roughness: 0.35,
      metalness: 0.05,
    }),
  );
  const warmWhiteStripMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0x7dd3fc,
      emissiveIntensity: 1.45,
      roughness: 0.38,
      metalness: 0.05,
    }),
  );

  const recCX = 9.05;
  const recCZ = 3.815;

  // 1. Curved White Sintered-Stone Outer Facade (U-shaped rounded shell leaving south knee-well open)
  const outerShellShape = createCurvedCounterUShape(0.82, 0.43, 0.10, 0.28);
  const outerShellGeo = trackGeo(
    new THREE.ExtrudeGeometry(outerShellShape, {
      depth: 0.88,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.012,
      bevelSegments: 2,
      curveSegments: 14,
    }),
  );
  const outerShell = new THREE.Mesh(outerShellGeo, sinteredStoneMat);
  outerShell.rotation.x = Math.PI / 2;
  outerShell.position.set(recCX, 0.94, recCZ);
  outerShell.castShadow = true;
  outerShell.receiveShadow = true;
  receptionGroup.add(outerShell);

  // Recessed dark obsidian floor plinth / toe-kick
  const toeKickShape = createCurvedCounterUShape(0.77, 0.39, 0.08, 0.24);
  const toeKickGeo = trackGeo(
    new THREE.ExtrudeGeometry(toeKickShape, {
      depth: 0.065,
      bevelEnabled: false,
      curveSegments: 12,
    }),
  );
  const toeKick = new THREE.Mesh(toeKickGeo, brushedMetalMat);
  toeKick.rotation.x = Math.PI / 2;
  toeKick.position.set(recCX, 0.065, recCZ);
  receptionGroup.add(toeKick);

  // Curved White Sintered-Stone Transaction Counter Cap along the top rim
  const counterCapShape = createCurvedCounterUShape(0.83, 0.435, 0.22, 0.29);
  const counterCapGeo = trackGeo(
    new THREE.ExtrudeGeometry(counterCapShape, {
      depth: 0.048,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
      curveSegments: 14,
    }),
  );
  const counterCap = new THREE.Mesh(counterCapGeo, stoneTrimMat);
  counterCap.rotation.x = Math.PI / 2;
  counterCap.position.set(recCX, 1.022, recCZ);
  counterCap.castShadow = true;
  counterCap.receiveShadow = true;
  receptionGroup.add(counterCap);

  // 2. Subtle Glowing Cyan / Warm-White Curved LED Accent Strips (under-ledge & floor toe-kick reveals)
  const upperLedShape = createCurvedCounterUShape(0.825, 0.432, 0.032, 0.285);
  const upperLedGeo = trackGeo(
    new THREE.ExtrudeGeometry(upperLedShape, {
      depth: 0.026,
      bevelEnabled: false,
      curveSegments: 14,
    }),
  );
  const upperLedStrip = new THREE.Mesh(upperLedGeo, cyanLedMat);
  upperLedStrip.rotation.x = Math.PI / 2;
  upperLedStrip.position.set(recCX, 0.968, recCZ);
  receptionGroup.add(upperLedStrip);

  const lowerLedShape = createCurvedCounterUShape(0.79, 0.405, 0.025, 0.255);
  const lowerLedGeo = trackGeo(
    new THREE.ExtrudeGeometry(lowerLedShape, {
      depth: 0.022,
      bevelEnabled: false,
      curveSegments: 12,
    }),
  );
  const lowerLedStrip = new THREE.Mesh(lowerLedGeo, warmWhiteStripMat);
  lowerLedStrip.rotation.x = Math.PI / 2;
  lowerLedStrip.position.set(recCX, 0.052, recCZ);
  receptionGroup.add(lowerLedStrip);

  // 3. Recessed Dark Inner Workstation Desktop (open knee-well underneath so knees never clip)
  const recMainDesk = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.42, 0.05, 0.62)),
    darkDeskMat,
  );
  recMainDesk.position.set(recCX, 0.75, 3.92);
  recMainDesk.castShadow = true;
  recMainDesk.receiveShadow = true;
  receptionGroup.add(recMainDesk);

  // 4. Access-Control RFID Badge Reader Pad with green/cyan status indicator LED on visitor-facing ledge
  const rfidGroup = new THREE.Group();
  rfidGroup.name = 'reception-rfid-reader';
  rfidGroup.position.set(9.48, 1.03, 3.50);

  const rfidBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.18, 0.024, 0.14)),
    screenBezelMat,
  );
  rfidBody.position.y = 0.012;
  rfidBody.rotation.x = 0.12;
  rfidBody.castShadow = true;
  rfidGroup.add(rfidBody);

  const rfidStatusLed = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.14, 0.01, 0.016)),
    rfidGreenLedMat,
  );
  rfidStatusLed.position.set(0, 0.027, -0.045);
  rfidStatusLed.rotation.x = 0.12;
  rfidGroup.add(rfidStatusLed);

  const rfidRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.024, 0.036, 18)),
    cyanLedMat,
  );
  rfidRing.rotation.x = -Math.PI / 2 + 0.12;
  rfidRing.position.set(0, 0.027, 0.012);
  rfidGroup.add(rfidRing);
  receptionGroup.add(rfidGroup);

  // 5. Visitor Check-In Display angled toward entrance (lightweight static CanvasTexture)
  const visitorTex = createVisitorCheckinTexture();
  ownedTextures.push(visitorTex);

  const visitorDisplayGroup = new THREE.Group();
  visitorDisplayGroup.name = 'reception-visitor-display';
  visitorDisplayGroup.position.set(8.56, 1.03, 3.52);
  visitorDisplayGroup.rotation.y = Math.PI + 0.34; // Angled toward entrance (-Z / +X)

  const vdBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.06, 0.07, 0.018, 14)),
    brushedMetalMat,
  );
  vdBase.position.y = 0.009;
  visitorDisplayGroup.add(vdBase);

  const vdStem = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.014, 0.016, 0.12, 10)),
    brushedMetalMat,
  );
  vdStem.position.set(0, 0.075, -0.01);
  visitorDisplayGroup.add(vdStem);

  const vdFrame = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.36, 0.24, 0.022)),
    screenBezelMat,
  );
  vdFrame.position.set(0, 0.185, 0);
  vdFrame.rotation.x = -0.18;
  vdFrame.castShadow = true;
  visitorDisplayGroup.add(vdFrame);

  const vdScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.33, 0.21)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: visitorTex,
        emissiveMap: visitorTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.68,
        roughness: 0.3,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    ),
  );
  vdScreen.position.set(0, 0.185, 0.014);
  vdScreen.rotation.x = -0.18;
  visitorDisplayGroup.add(vdScreen);
  receptionGroup.add(visitorDisplayGroup);

  // 6. Small Desk Calendar & File Organizer on inner workstation away from keyboard & arms
  const organizerGroup = new THREE.Group();
  organizerGroup.name = 'reception-desk-organizer';
  organizerGroup.position.set(9.52, 0.776, 3.92);

  // Desk tent calendar
  const calStand = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.11, 0.11, 0.065)),
    ceramicCreamMat,
  );
  calStand.position.set(-0.08, 0.055, 0.08);
  calStand.rotation.y = -0.22;
  calStand.castShadow = true;
  organizerGroup.add(calStand);

  const calHeader = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.112, 0.028, 0.067)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.45 })),
  );
  calHeader.position.set(-0.08, 0.098, 0.08);
  calHeader.rotation.y = -0.22;
  organizerGroup.add(calHeader);

  // 3-slot vertical file organizer with colored folder tabs
  const fileTray = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.16, 0.018, 0.20)),
    brushedMetalMat,
  );
  fileTray.position.set(0.08, 0.009, -0.02);
  organizerGroup.add(fileTray);

  const folderColors = [0x38bdf8, 0x34d399, 0xf59e0b];
  for (let i = 0; i < 3; i++) {
    const folder = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.032, 0.16 + i * 0.018, 0.18)),
      trackMat(new THREE.MeshStandardMaterial({ color: folderColors[i], roughness: 0.62 })),
    );
    folder.position.set(0.03 + i * 0.048, 0.09 + i * 0.009, -0.02);
    folder.castShadow = true;
    organizerGroup.add(folder);
  }
  receptionGroup.add(organizerGroup);

  // 7. Receptionist Monitor & Calibrated Keyboard (preserving PR #43 hand-to-keyboard alignment)
  const recStand = new THREE.Mesh(monStandGeo, brushedMetalMat);
  recStand.position.set(8.95, 0.86, 3.74);
  receptionGroup.add(recStand);

  const recMonBody = new THREE.Mesh(monBodyGeo, screenBezelMat);
  recMonBody.position.set(8.95, 1.03, 3.74);
  recMonBody.castShadow = true;
  receptionGroup.add(recMonBody);

  const recMonScr = new THREE.Mesh(monScreenGeo, codeScreenMat);
  recMonScr.position.set(8.95, 1.03, 3.772);
  receptionGroup.add(recMonScr);

  const recKb = new THREE.Mesh(kbGeo, screenBezelMat);
  recKb.position.set(9.05, 0.785, 4.08);
  receptionGroup.add(recKb);
  proceduralKeyboards.push({
    mesh: recKb,
    x: 9.05,
    y: 0.776,
    z: 4.08,
    facingY: 0,
  });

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
      //    Uses cached template bounds + analytic placement (1 Box3 traversal total) and marks
      //    cloned meshes as sharedTemplateResource so scene disposal never corrupts glbTemplateCache.
      if (tasks[0].status === 'fulfilled' && sofaAABB) {
        const sofaTemplate = tasks[0].value.scene;
        const sofaMeta = getGlbTemplateMetadata(sofaTemplate);
        const { matrix } = computeAnalyticGlbPlacement(sofaMeta.localBox, sofaAABB, {
          groundY: 0,
          rotationY: Math.PI / 2,
          maxHeight: 0.96,
          padding: 0.04,
        });
        const sofaClone = sofaTemplate.clone(true);
        sofaClone.position.set(0, 0, 0);
        sofaClone.rotation.set(0, 0, 0);
        sofaClone.scale.set(1, 1, 1);
        sofaClone.applyMatrix4(matrix);
        sofaClone.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.castShadow = true;
            child.receiveShadow = true;
            child.userData.sharedTemplateResource = true;
          }
        });
        const wrapper = new THREE.Group();
        wrapper.name = 'glb-lounge-sofa';
        wrapper.add(sofaClone);
        glbUpgradeRoot.add(wrapper);
        proceduralSofaGroup.visible = false;
        upgradedAny = true;
      }

      // 2. Accent / Meeting Chairs (SheenChair) batched via THREE.InstancedMesh (casts & receives shadows)
      if (tasks[1].status === 'fulfilled' && proceduralMeetingChairs.length > 0) {
        const chairTemplate = tasks[1].value.scene;
        const halfSpan = 0.29;
        const chairBatch = buildInstancedGlbBatch(
          chairTemplate,
          proceduralMeetingChairs.map((spot) => ({
            targetAABB: {
              minX: spot.x - halfSpan,
              maxX: spot.x + halfSpan,
              minZ: spot.z - halfSpan,
              maxZ: spot.z + halfSpan,
            },
            groundY: 0,
            rotationY: spot.facingY,
            maxHeight: 0.92,
            padding: 0.01,
          })),
          { name: 'glb-meeting-chairs-instanced', castShadow: true, receiveShadow: true },
        );
        glbUpgradeRoot.add(chairBatch);
        for (const spot of proceduralMeetingChairs) {
          spot.group.visible = false;
        }
        upgradedAny = true;
      }

      // 3. Potted Greenery / Plants batched via THREE.InstancedMesh (casts & receives shadows)
      if (tasks[2].status === 'fulfilled' && proceduralPlants.length > 0) {
        const plantTemplate = tasks[2].value.scene;
        const plantBatch = buildInstancedGlbBatch(
          plantTemplate,
          proceduralPlants.map((spot) => ({
            targetAABB: {
              minX: spot.x - spot.maxRadius,
              maxX: spot.x + spot.maxRadius,
              minZ: spot.z - spot.maxRadius,
              maxZ: spot.z + spot.maxRadius,
            },
            groundY: 0,
            rotationY: (spot.x * 1.7 + spot.z * 2.3) % (Math.PI * 2),
            maxHeight: spot.maxHeight,
            padding: 0.01,
          })),
          { name: 'glb-potted-plants-instanced', castShadow: true, receiveShadow: true },
        );
        glbUpgradeRoot.add(plantBatch);
        for (const spot of proceduralPlants) {
          spot.group.visible = false;
        }
        upgradedAny = true;
      }

      // 4. Coffee Mugs batched via THREE.InstancedMesh (small tabletop prop: castShadow=false, receiveShadow=true)
      if (tasks[3].status === 'fulfilled') {
        const mugTemplate = tasks[3].value.scene;
        const mugSpots: Array<{ x: number; y: number; z: number; rotY: number }> = [
          { x: -7.72, y: 0.446, z: 0.88, rotY: 0.5 }, // Lounge round coffee table
          { x: -4.42, y: 0.776, z: 3.74, rotY: 1.1 }, // Front-left dev workstation
          { x: -2.34, y: 0.776, z: 2.56, rotY: -0.8 }, // Back-right QA workstation
          { x: 2.48, y: 0.776, z: 3.92, rotY: 0.3 }, // A11y workstation
        ];
        const mugBatch = buildInstancedGlbBatch(
          mugTemplate,
          mugSpots.map((spot) => ({
            targetAABB: {
              minX: spot.x - 0.06,
              maxX: spot.x + 0.06,
              minZ: spot.z - 0.06,
              maxZ: spot.z + 0.06,
            },
            groundY: spot.y,
            rotationY: spot.rotY,
            maxHeight: 0.11,
            padding: 0,
          })),
          { name: 'glb-coffee-mugs-instanced', castShadow: false, receiveShadow: true },
        );
        glbUpgradeRoot.add(mugBatch);
        upgradedAny = true;
      }

      // 5. Mechanical Keyboards batched via THREE.InstancedMesh (small tabletop prop: castShadow=false, receiveShadow=true)
      if (tasks[4].status === 'fulfilled' && proceduralKeyboards.length > 0) {
        const kbTemplate = tasks[4].value.scene;
        const kbBatch = buildInstancedGlbBatch(
          kbTemplate,
          proceduralKeyboards.map((spot) => ({
            targetAABB: {
              minX: spot.x - 0.2,
              maxX: spot.x + 0.2,
              minZ: spot.z - 0.08,
              maxZ: spot.z + 0.08,
            },
            groundY: spot.y,
            rotationY: spot.facingY,
            maxHeight: 0.04,
            padding: 0,
          })),
          { name: 'glb-mech-keyboards-instanced', castShadow: false, receiveShadow: true },
        );
        glbUpgradeRoot.add(kbBatch);
        for (const spot of proceduralKeyboards) {
          spot.mesh.visible = false;
        }
        upgradedAny = true;
      }

      return upgradedAny;
    },
    dispose() {
      isDisposed = true;
      disposeObject3DResources(glbUpgradeRoot);
      slatInstanced.dispose();
      canopyInstanced.dispose();
      claraFlutes.dispose();
      serverLeds.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      ownedTextures.forEach((t) => t.dispose());
    },
  };
}
