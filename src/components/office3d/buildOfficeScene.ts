import * as THREE from 'three';
import {
  createA11yMonitorTexture,
  createCodeMonitorTexture,
  createCommandScreenTexture,
  createPerformanceWallTexture,
  createServerRackTexture,
  createWhiteboardTexture,
  createWoodFloorTexture,
} from './canvasTextures';
import {
  STUDIO_DEPTH,
  STUDIO_WALL_HEIGHT,
  STUDIO_WIDTH,
  type Vec3,
} from './officeLayout';

export interface BuiltOfficeScene {
  root: THREE.Group;
  holoRing: THREE.Mesh;
  handoffLine: THREE.Line;
  claraTetherLine: THREE.Line;
  updateDynamicElements: (elapsedSec: number, blinkTick: number) => void;
  setHandoffArc: (from: Vec3 | null, to: Vec3 | null, color?: number) => void;
  setClaraTether: (from: Vec3 | null, to: Vec3 | null) => void;
  setConferenceActive: (active: boolean) => void;
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  castShadow = true,
  receiveShadow = true,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

function createPottedPlant(
  scale = 1,
  tall = false,
): THREE.Group {
  const group = new THREE.Group();
  const potMat = new THREE.MeshStandardMaterial({
    color: 0x262c38,
    roughness: 0.72,
    metalness: 0.15,
  });
  const soilMat = new THREE.MeshStandardMaterial({
    color: 0x2a1f18,
    roughness: 0.95,
  });
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x4f3622,
    roughness: 0.85,
  });
  const leafMat1 = new THREE.MeshStandardMaterial({
    color: 0x2f6b3c,
    roughness: 0.65,
  });
  const leafMat2 = new THREE.MeshStandardMaterial({
    color: 0x3e8549,
    roughness: 0.6,
  });

  const potH = (tall ? 0.56 : 0.36) * scale;
  const potR = (tall ? 0.28 : 0.2) * scale;
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(potR, potR * 0.78, potH, 14),
    potMat,
  );
  pot.position.y = potH * 0.5;
  pot.castShadow = true;
  pot.receiveShadow = true;
  group.add(pot);

  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(potR * 0.9, potR * 0.9, 0.04, 12),
    soilMat,
  );
  soil.position.y = potH - 0.01;
  group.add(soil);

  if (tall) {
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035 * scale, 0.055 * scale, 0.95 * scale, 8),
      trunkMat,
    );
    trunk.position.y = potH + 0.44 * scale;
    trunk.castShadow = true;
    group.add(trunk);

    const canopyOffsets: [number, number, number, number][] = [
      [0, potH + 1.05 * scale, 0, 0.42 * scale],
      [-0.24 * scale, potH + 0.86 * scale, 0.14 * scale, 0.3 * scale],
      [0.24 * scale, potH + 0.92 * scale, -0.14 * scale, 0.32 * scale],
      [0.08 * scale, potH + 1.24 * scale, 0.16 * scale, 0.28 * scale],
      [-0.14 * scale, potH + 1.18 * scale, -0.18 * scale, 0.26 * scale],
    ];
    canopyOffsets.forEach(([lx, ly, lz, r], idx) => {
      const foliage = new THREE.Mesh(
        new THREE.DodecahedronGeometry(r, 1),
        idx % 2 === 0 ? leafMat1 : leafMat2,
      );
      foliage.position.set(lx, ly, lz);
      foliage.castShadow = true;
      group.add(foliage);
    });
  } else {
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2;
      const leaf = new THREE.Mesh(
        new THREE.SphereGeometry(0.17 * scale, 10, 8),
        i % 2 === 0 ? leafMat1 : leafMat2,
      );
      leaf.scale.set(1.2, 0.75, 0.9);
      leaf.position.set(
        Math.cos(angle) * 0.13 * scale,
        potH + 0.18 * scale + (i % 2) * 0.08 * scale,
        Math.sin(angle) * 0.13 * scale,
      );
      leaf.castShadow = true;
      group.add(leaf);
    }
  }

  return group;
}

function createErgonomicChair(
  metalMat: THREE.Material,
  fabricMat: THREE.Material,
  yaw = 0,
): THREE.Group {
  const chair = new THREE.Group();
  chair.rotation.y = yaw;

  // 5-star caster base
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    const leg = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.035, 0.28),
      metalMat,
    );
    leg.position.set(
      Math.sin(angle) * 0.14,
      0.05,
      Math.cos(angle) * 0.14,
    );
    leg.rotation.y = angle;
    chair.add(leg);
  }

  // Hydraulic stem
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.04, 0.36, 10),
    metalMat,
  );
  stem.position.y = 0.24;
  chair.add(stem);

  // Seat cushion (top at y = 0.48)
  addBox(chair, 0.48, 0.08, 0.46, fabricMat, 0, 0.44, 0);

  // Backrest support & curved backrest (at -Z relative to chair facing +Z)
  addBox(chair, 0.07, 0.44, 0.05, metalMat, 0, 0.68, -0.22);
  addBox(chair, 0.46, 0.5, 0.07, fabricMat, 0, 0.78, -0.22);

  // Armrests
  addBox(chair, 0.05, 0.18, 0.05, metalMat, -0.24, 0.56, -0.02);
  addBox(chair, 0.05, 0.18, 0.05, metalMat, 0.24, 0.56, -0.02);
  addBox(chair, 0.06, 0.04, 0.3, fabricMat, -0.24, 0.65, 0.02);
  addBox(chair, 0.06, 0.04, 0.3, fabricMat, 0.24, 0.65, 0.02);

  return chair;
}

function createMonitor(
  screenMat: THREE.Material,
  frameMat: THREE.Material,
  width = 0.72,
  height = 0.42,
): THREE.Group {
  const mon = new THREE.Group();
  // Stand base & neck
  addBox(mon, 0.22, 0.025, 0.16, frameMat, 0, 0.012, 0);
  addBox(mon, 0.05, 0.24, 0.04, frameMat, 0, 0.14, -0.03);
  // Bezel
  addBox(mon, width + 0.05, height + 0.05, 0.04, frameMat, 0, 0.36, 0);
  // Glowing screen facing +Z
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    screenMat,
  );
  screen.position.set(0, 0.36, 0.022);
  mon.add(screen);
  return mon;
}

function createLaptop(
  frameMat: THREE.Material,
  screenMat: THREE.Material,
): THREE.Group {
  const laptop = new THREE.Group();
  addBox(laptop, 0.38, 0.02, 0.26, frameMat, 0, 0.01, 0);
  const lid = new THREE.Group();
  lid.position.set(0, 0.02, -0.12);
  lid.rotation.x = -0.25;
  addBox(lid, 0.38, 0.25, 0.018, frameMat, 0, 0.125, 0);
  const display = new THREE.Mesh(
    new THREE.PlaneGeometry(0.34, 0.21),
    screenMat,
  );
  display.position.set(0, 0.125, 0.011);
  lid.add(display);
  laptop.add(lid);
  return laptop;
}

function createArcGeometry(from: Vec3, to: Vec3): THREE.BufferGeometry {
  const mid = new THREE.Vector3(
    (from.x + to.x) * 0.5,
    Math.max(from.y, to.y) + 1.45,
    (from.z + to.z) * 0.5,
  );
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(from.x, from.y, from.z),
    mid,
    new THREE.Vector3(to.x, to.y, to.z),
  );
  return new THREE.BufferGeometry().setFromPoints(curve.getPoints(28));
}

export function buildOfficeScene(): BuiltOfficeScene {
  const root = new THREE.Group();
  root.name = 'virtual-office-studio';

  // Shared PBR Materials
  const floorTex = createWoodFloorTexture();
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.42,
    metalness: 0.12,
  });
  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x0c1018,
    roughness: 0.65,
    metalness: 0.28,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x161c26,
    roughness: 0.78,
    metalness: 0.14,
  });
  const warmWoodMat = new THREE.MeshStandardMaterial({
    color: 0x7c5334,
    roughness: 0.56,
    metalness: 0.08,
  });
  const lightWoodMat = new THREE.MeshStandardMaterial({
    color: 0xb68655,
    roughness: 0.48,
    metalness: 0.06,
  });
  const darkDeskMat = new THREE.MeshStandardMaterial({
    color: 0x1f2530,
    roughness: 0.44,
    metalness: 0.22,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x11151d,
    roughness: 0.35,
    metalness: 0.65,
  });
  const chairFabricMat = new THREE.MeshStandardMaterial({
    color: 0x252b36,
    roughness: 0.82,
    metalness: 0.05,
  });
  const sofaFabricMat = new THREE.MeshStandardMaterial({
    color: 0x4b6478,
    roughness: 0.88,
    metalness: 0.04,
  });
  const rugMat = new THREE.MeshStandardMaterial({
    color: 0x262e3b,
    roughness: 0.94,
    metalness: 0.02,
  });
  const amberLedMat = new THREE.MeshStandardMaterial({
    color: 0xf5c16c,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.9,
    roughness: 0.2,
  });
  const cyanLedMat = new THREE.MeshStandardMaterial({
    color: 0x67e8f9,
    emissive: 0x22d3ee,
    emissiveIntensity: 2.1,
    roughness: 0.2,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.19,
    roughness: 0.08,
    metalness: 0.12,
    reflectivity: 0.88,
    depthWrite: false,
  });

  // =========================================================================
  // 1. FLOOR, L-SHAPED BACK WALLS, WOOD SLATS & LAYERED STUDIO LIGHTING
  // =========================================================================
  const floorGroup = new THREE.Group();
  floorGroup.name = 'zone-floor-and-walls';
  root.add(floorGroup);

  // Main wood plank floor & beveled studio plinth
  addBox(floorGroup, STUDIO_WIDTH + 0.6, 0.32, STUDIO_DEPTH + 0.6, plinthMat, 0, -0.22, 0, false, true);
  addBox(floorGroup, STUDIO_WIDTH, 0.12, STUDIO_DEPTH, floorMat, 0, -0.06, 0, false, true);

  // Outer perimeter floor trim strip
  addBox(floorGroup, STUDIO_WIDTH + 0.4, 0.05, 0.12, steelMat, 0, 0.01, STUDIO_DEPTH / 2 + 0.15, false, true);
  addBox(floorGroup, 0.12, 0.05, STUDIO_DEPTH + 0.4, steelMat, -STUDIO_WIDTH / 2 - 0.15, 0.01, 0, false, true);

  // L-shaped studio back walls (z = -7 and x = +11)
  addBox(
    floorGroup,
    STUDIO_WIDTH + 0.3,
    STUDIO_WALL_HEIGHT,
    0.3,
    wallMat,
    0.15,
    STUDIO_WALL_HEIGHT / 2,
    -STUDIO_DEPTH / 2 - 0.15,
    false,
    true,
  );
  addBox(
    floorGroup,
    0.3,
    STUDIO_WALL_HEIGHT,
    STUDIO_DEPTH + 0.3,
    wallMat,
    STUDIO_WIDTH / 2 + 0.15,
    STUDIO_WALL_HEIGHT / 2,
    0,
    false,
    true,
  );

  // Top amber cove LED strip along the back wall
  addBox(floorGroup, 11.4, 0.07, 0.09, amberLedMat, -5.2, STUDIO_WALL_HEIGHT - 0.22, -6.92, false, false);
  // Vertical warm wood slat panels along back-left wall
  for (let i = 0; i < 14; i++) {
    addBox(floorGroup, 0.09, 4.4, 0.08, warmWoodMat, -10.8 + i * 0.2, 2.25, -6.92, false, true);
  }
  for (let i = 0; i < 7; i++) {
    addBox(floorGroup, 0.09, 4.4, 0.08, warmWoodMat, -1.6 + i * 0.18, 2.25, -6.92, false, true);
  }

  // Back-center shelving niche with books & small desk
  for (let s = 0; s < 2; s++) {
    addBox(floorGroup, 1.9, 0.08, 0.38, lightWoodMat, -0.35, 2.25 + s * 0.72, -6.78);
  }
  addBox(floorGroup, 1.5, 0.74, 0.72, darkDeskMat, -0.35, 0.37, -6.42);
  addBox(floorGroup, 0.22, 0.28, 0.16, new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.7 }), -0.75, 2.43, -6.76);
  addBox(floorGroup, 0.18, 0.24, 0.16, new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.7 }), -0.5, 2.41, -6.76);

  // Potted indoor plants around the studio
  const plantSpecs: [number, number, number, boolean][] = [
    [-8.6, -1.7, 1.15, true],
    [-0.9, -4.6, 0.95, true],
    [5.1, -4.8, 0.9, true],
    [4.4, 2.1, 0.95, true],
    [3.1, 5.2, 0.85, false],
    [10.2, 5.8, 0.85, false],
    [-7.8, 0.2, 0.65, false],
  ];
  plantSpecs.forEach(([px, pz, scale, tall]) => {
    const plant = createPottedPlant(scale, tall);
    plant.position.set(px, 0, pz);
    floorGroup.add(plant);
  });

  // =========================================================================
  // 2. LEFT LOUNGE & WHITEBOARD AREA
  // =========================================================================
  const loungeGroup = new THREE.Group();
  loungeGroup.name = 'zone-lounge';
  root.add(loungeGroup);

  // Whiteboard on back-left wall
  const wbTex = createWhiteboardTexture();
  addBox(loungeGroup, 2.46, 1.52, 0.08, steelMat, -9.4, 2.35, -6.84);
  const wbMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.34, 1.4),
    new THREE.MeshStandardMaterial({ map: wbTex, roughness: 0.45 }),
  );
  wbMesh.position.set(-9.4, 2.35, -6.79);
  loungeGroup.add(wbMesh);

  // Curved blue-grey fabric sofa (3 angled modular segments)
  const sofaSegments: [number, number, number][] = [
    [-9.9, -4.9, 0.45],
    [-9.5, -3.7, 0.95],
    [-8.6, -2.9, 1.45],
  ];
  sofaSegments.forEach(([sx, sz, rotY]) => {
    const seg = new THREE.Group();
    seg.position.set(sx, 0, sz);
    seg.rotation.y = rotY;
    addBox(seg, 1.15, 0.36, 0.82, sofaFabricMat, 0, 0.22, 0);
    addBox(seg, 1.15, 0.56, 0.2, sofaFabricMat, 0, 0.54, -0.32);
    loungeGroup.add(seg);
  });
  // Warm accent throw pillow
  addBox(
    loungeGroup,
    0.34,
    0.34,
    0.16,
    new THREE.MeshStandardMaterial({ color: 0xe6b566, roughness: 0.85 }),
    -9.75,
    0.55,
    -4.7,
  );

  // Low round coffee tables
  const coffeeTable1 = new THREE.Mesh(
    new THREE.CylinderGeometry(0.56, 0.56, 0.07, 20),
    warmWoodMat,
  );
  coffeeTable1.position.set(-8.5, 0.36, -3.9);
  coffeeTable1.castShadow = true;
  coffeeTable1.receiveShadow = true;
  loungeGroup.add(coffeeTable1);
  const tableStem1 = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.24, 0.34, 12),
    steelMat,
  );
  tableStem1.position.set(-8.5, 0.17, -3.9);
  loungeGroup.add(tableStem1);

  // Arched floor lamp casting warm glow over lounge
  const lampStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.04, 2.35, 10),
    steelMat,
  );
  lampStem.position.set(-10.35, 1.18, -5.65);
  loungeGroup.add(lampStem);
  const lampArm = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 1.25, 8),
    steelMat,
  );
  lampArm.position.set(-9.9, 2.38, -5.2);
  lampArm.rotation.z = -0.9;
  lampArm.rotation.y = -0.5;
  loungeGroup.add(lampArm);
  const lampShade = new THREE.Mesh(
    new THREE.ConeGeometry(0.28, 0.26, 14),
    amberLedMat,
  );
  lampShade.position.set(-9.4, 2.22, -4.8);
  loungeGroup.add(lampShade);

  // =========================================================================
  // 3. TOP-LEFT PRODUCT COMMAND SCREEN ON RAISED WOOD DAIS
  // =========================================================================
  const commandGroup = new THREE.Group();
  commandGroup.name = 'zone-command-wall';
  root.add(commandGroup);

  // Raised wood dais with amber & cyan LED under-glow strips
  addBox(commandGroup, 6.2, 0.44, 1.35, warmWoodMat, -4.8, 0.22, -6.15);
  addBox(commandGroup, 6.24, 0.06, 0.08, amberLedMat, -4.8, 0.44, -5.47, false, false);
  addBox(commandGroup, 6.1, 0.05, 0.08, cyanLedMat, -4.8, 0.04, -5.44, false, false);

  // Framed Product Command Screen
  const commandTex = createCommandScreenTexture();
  addBox(commandGroup, 5.95, 3.08, 0.16, steelMat, -4.8, 2.68, -6.82);
  const commandScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(5.72, 2.86),
    new THREE.MeshStandardMaterial({
      map: commandTex,
      emissiveMap: commandTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.75,
      roughness: 0.24,
    }),
  );
  commandScreen.position.set(-4.8, 2.68, -6.73);
  commandGroup.add(commandScreen);

  // =========================================================================
  // 4. MID-LEFT 4-SEAT DUAL-MONITOR DEV/QA WORKSTATION ISLAND
  // =========================================================================
  const islandGroup = new THREE.Group();
  islandGroup.name = 'zone-dev-qa-island';
  root.add(islandGroup);

  // Dark grey area rug
  addBox(islandGroup, 7.2, 0.025, 5.0, rugMat, -5.3, 0.012, 1.25, false, true);

  const ideTex = createCodeMonitorTexture('ide');
  const qaTex = createCodeMonitorTexture('qa');
  const ideScreenMat = new THREE.MeshStandardMaterial({
    map: ideTex,
    emissiveMap: ideTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.82,
    roughness: 0.2,
  });
  const qaScreenMat = new THREE.MeshStandardMaterial({
    map: qaTex,
    emissiveMap: qaTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.82,
    roughness: 0.2,
  });

  // Two long back-to-back solid desks (4 seats total: x = -6.8 and x = -3.8)
  const deskRows = [
    { z: 0.55, seatZ: -0.32, seatYaw: 0, monZ: 0.92, monYaw: Math.PI, isQa: true },
    { z: 1.95, seatZ: 2.72, seatYaw: Math.PI, monZ: 1.58, monYaw: 0, isQa: false },
  ];

  // Center acoustic privacy divider & cable tray
  addBox(islandGroup, 6.0, 0.34, 0.08, steelMat, -5.3, 0.93, 1.25);

  deskRows.forEach((row) => {
    // Tabletop
    addBox(islandGroup, 6.1, 0.08, 1.15, darkDeskMat, -5.3, 0.74, row.z);
    // Steel legs
    [-8.1, -5.3, -2.5].forEach((lx) => {
      addBox(islandGroup, 0.09, 0.72, 1.0, steelMat, lx, 0.36, row.z);
    });
    // Cable tray beneath desk
    addBox(islandGroup, 5.6, 0.12, 0.16, steelMat, -5.3, 0.56, row.z);

    // 2 seats per row
    [-6.8, -3.8].forEach((sx, idx) => {
      const chair = createErgonomicChair(steelMat, chairFabricMat, row.seatYaw);
      chair.position.set(sx, 0, row.seatZ);
      islandGroup.add(chair);

      // Dual monitors angled subtly toward user
      const screenMat = row.isQa && idx === 1 ? qaScreenMat : ideScreenMat;
      const monLeft = createMonitor(screenMat, steelMat, 0.64, 0.38);
      monLeft.position.set(sx - 0.38, 0.78, row.monZ);
      monLeft.rotation.y = row.monYaw + 0.14;
      islandGroup.add(monLeft);

      const monRight = createMonitor(
        row.isQa ? qaScreenMat : ideScreenMat,
        steelMat,
        0.64,
        0.38,
      );
      monRight.position.set(sx + 0.38, 0.78, row.monZ);
      monRight.rotation.y = row.monYaw - 0.14;
      islandGroup.add(monRight);

      // Keyboard & mouse
      const kbZ = row.z + (row.seatYaw === Math.PI ? 0.25 : -0.25);
      addBox(islandGroup, 0.44, 0.025, 0.16, steelMat, sx - 0.06, 0.79, kbZ);
      addBox(islandGroup, 0.08, 0.025, 0.11, steelMat, sx + 0.28, 0.79, kbZ);
    });
  });

  // =========================================================================
  // 5. CENTER GLASS-WALLED CONFERENCE ROOM
  // =========================================================================
  const confGroup = new THREE.Group();
  confGroup.name = 'zone-glass-conference';
  root.add(confGroup);

  const confX = 3.2;
  const confZ = -3.0;
  const confW = 5.4;
  const confD = 5.0;
  const confH = 3.85;

  // Black steel corner & mid-span framing posts
  const postCoords: [number, number][] = [
    [confX - confW / 2, confZ - confD / 2],
    [confX + confW / 2, confZ - confD / 2],
    [confX - confW / 2, confZ + confD / 2],
    [confX + confW / 2, confZ + confD / 2],
    [confX, confZ + confD / 2],
    [confX - confW / 2, confZ],
  ];
  postCoords.forEach(([px, pz]) => {
    addBox(confGroup, 0.12, confH, 0.12, steelMat, px, confH / 2, pz);
  });

  // Top frame perimeter beams
  addBox(confGroup, confW + 0.12, 0.14, 0.14, steelMat, confX, confH, confZ - confD / 2);
  addBox(confGroup, confW + 0.12, 0.14, 0.14, steelMat, confX, confH, confZ + confD / 2);
  addBox(confGroup, 0.14, 0.14, confD + 0.12, steelMat, confX - confW / 2, confH, confZ);
  addBox(confGroup, 0.14, 0.14, confD + 0.12, steelMat, confX + confW / 2, confH, confZ);

  // Cyan LED perimeter accents (vertical corners + floor edge)
  addBox(confGroup, 0.045, confH - 0.1, 0.045, cyanLedMat, confX - confW / 2 - 0.06, confH / 2, confZ + confD / 2 + 0.06, false, false);
  addBox(confGroup, 0.045, confH - 0.1, 0.045, cyanLedMat, confX + confW / 2 + 0.06, confH / 2, confZ + confD / 2 + 0.06, false, false);
  addBox(confGroup, confW, 0.045, 0.045, cyanLedMat, confX, 0.03, confZ + confD / 2 + 0.07, false, false);

  // Transparent glass partitions (left wall & front-right panel, leaving open doorway on front-left)
  const leftGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(confD - 0.2, confH - 0.2),
    glassMat,
  );
  leftGlass.position.set(confX - confW / 2, confH / 2, confZ);
  leftGlass.rotation.y = Math.PI / 2;
  confGroup.add(leftGlass);

  const frontRightGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(confW * 0.5 - 0.15, confH - 0.2),
    glassMat,
  );
  frontRightGlass.position.set(confX + confW * 0.25, confH / 2, confZ + confD / 2);
  confGroup.add(frontRightGlass);

  // Solid dark right partition wall separating conference room from server room
  addBox(confGroup, 0.18, confH, confD, wallMat, confX + confW / 2, confH / 2, confZ);

  // Warm slatted wood ceiling pergola
  for (let i = 0; i < 11; i++) {
    addBox(
      confGroup,
      confW - 0.4,
      0.08,
      0.16,
      warmWoodMat,
      confX,
      confH - 0.05,
      confZ - confD / 2 + 0.45 + i * 0.41,
      true,
      false,
    );
  }

  // Hanging linear warm pendant light over conference table
  addBox(confGroup, 1.9, 0.07, 0.1, amberLedMat, confX, 2.75, confZ, false, false);
  addBox(confGroup, 0.025, 1.05, 0.025, steelMat, confX - 0.75, 3.3, confZ, false, false);
  addBox(confGroup, 0.025, 1.05, 0.025, steelMat, confX + 0.75, 3.3, confZ, false, false);

  // Oval wooden conference table
  const tableTop = new THREE.Mesh(
    new THREE.CylinderGeometry(1.05, 1.05, 0.09, 28),
    lightWoodMat,
  );
  tableTop.scale.set(1.55, 1, 0.85);
  tableTop.position.set(confX, 0.76, confZ);
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  confGroup.add(tableTop);
  addBox(confGroup, 0.18, 0.72, 0.55, steelMat, confX - 0.75, 0.36, confZ);
  addBox(confGroup, 0.18, 0.72, 0.55, steelMat, confX + 0.75, 0.36, confZ);

  // Glowing holographic sync ring on conference table
  const holoRing = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.54, 32),
    new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    }),
  );
  holoRing.rotation.x = -Math.PI / 2;
  holoRing.position.set(confX, 0.82, confZ);
  confGroup.add(holoRing);

  // Laptops & miniature centerpiece plant on conference table
  const confLaptop1 = createLaptop(steelMat, ideScreenMat);
  confLaptop1.position.set(confX - 0.9, 0.81, confZ + 0.25);
  confLaptop1.rotation.y = 0.4;
  confGroup.add(confLaptop1);

  const confLaptop2 = createLaptop(steelMat, qaScreenMat);
  confLaptop2.position.set(confX + 0.85, 0.81, confZ - 0.22);
  confLaptop2.rotation.y = -2.4;
  confGroup.add(confLaptop2);

  const tablePlant = createPottedPlant(0.42, false);
  tablePlant.position.set(confX, 0.81, confZ);
  confGroup.add(tablePlant);

  // 6 Conference chairs around the oval table
  const confChairCoords: [number, number, number][] = [
    [confX - 0.85, confZ - 1.15, 0],
    [confX + 0.85, confZ - 1.15, 0],
    [confX - 0.85, confZ + 1.15, Math.PI],
    [confX + 0.85, confZ + 1.15, Math.PI],
    [confX - 1.85, confZ, Math.PI / 2],
    [confX + 1.85, confZ, -Math.PI / 2],
  ];
  confChairCoords.forEach(([cx, cz, cyaw]) => {
    const c = createErgonomicChair(steelMat, chairFabricMat, cyaw);
    c.position.set(cx, 0, cz);
    confGroup.add(c);
  });

  // Interior presentation screen on conference back wall
  addBox(confGroup, 2.75, 1.48, 0.1, steelMat, confX, 2.15, -5.42);
  const confScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 1.34),
    new THREE.MeshStandardMaterial({
      map: commandTex,
      emissiveMap: commandTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.72,
      roughness: 0.25,
    }),
  );
  confScreen.position.set(confX, 2.15, -5.36);
  confGroup.add(confScreen);

  // =========================================================================
  // 6. FRONT-CENTER ACCESSIBILITY AUDIT STATION (♿)
  // =========================================================================
  const a11yGroup = new THREE.Group();
  a11yGroup.name = 'zone-accessibility-station';
  a11yGroup.position.set(1.5, 0, 4.9);
  a11yGroup.rotation.y = -0.35;
  root.add(a11yGroup);

  addBox(a11yGroup, 2.15, 0.08, 1.0, darkDeskMat, 0, 0.74, -0.2);
  addBox(a11yGroup, 0.08, 0.72, 0.88, steelMat, -0.96, 0.36, -0.2);
  addBox(a11yGroup, 0.08, 0.72, 0.88, steelMat, 0.96, 0.36, -0.2);

  const a11yChair = createErgonomicChair(steelMat, chairFabricMat, Math.PI);
  a11yChair.position.set(0, 0, 0.65);
  a11yGroup.add(a11yChair);

  const a11yTex = createA11yMonitorTexture();
  const a11yScreenMat = new THREE.MeshStandardMaterial({
    map: a11yTex,
    emissiveMap: a11yTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.95,
    roughness: 0.2,
  });
  const a11yMon = createMonitor(a11yScreenMat, steelMat, 1.15, 0.6);
  a11yMon.position.set(0, 0.78, -0.4);
  a11yGroup.add(a11yMon);

  // Keyboard & mouse on Accessibility desk
  addBox(a11yGroup, 0.46, 0.025, 0.16, steelMat, -0.05, 0.79, 0.02);
  addBox(a11yGroup, 0.08, 0.025, 0.11, steelMat, 0.3, 0.79, 0.02);

  // =========================================================================
  // 7. MID-RIGHT PERFORMANCE MONITORING WALL & WORKSTATION
  // =========================================================================
  const perfGroup = new THREE.Group();
  perfGroup.name = 'zone-performance-wall';
  root.add(perfGroup);

  const perfX = 6.2;
  const perfWallZ = 0.05;
  // Architectural monolith backing wall facing +Z
  addBox(perfGroup, 2.9, 3.85, 0.22, wallMat, perfX, 1.925, perfWallZ - 0.12);
  // Overhead linear light bar
  addBox(perfGroup, 1.8, 0.07, 0.14, amberLedMat, perfX, 3.35, perfWallZ + 0.12, false, false);

  const perfTex = createPerformanceWallTexture();
  addBox(perfGroup, 2.52, 1.66, 0.1, steelMat, perfX, 2.25, perfWallZ + 0.04);
  const perfScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(2.38, 1.52),
    new THREE.MeshStandardMaterial({
      map: perfTex,
      emissiveMap: perfTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.85,
      roughness: 0.22,
    }),
  );
  perfScreen.position.set(perfX, 2.25, perfWallZ + 0.1);
  perfGroup.add(perfScreen);

  // Performance workstation desk & laptop beneath telemetry wall
  addBox(perfGroup, 2.25, 0.08, 0.92, darkDeskMat, perfX, 0.74, perfWallZ + 0.95);
  addBox(perfGroup, 0.08, 0.72, 0.8, steelMat, perfX - 1.0, 0.36, perfWallZ + 0.95);
  addBox(perfGroup, 0.08, 0.72, 0.8, steelMat, perfX + 1.0, 0.36, perfWallZ + 0.95);
  const perfLaptop = createLaptop(steelMat, ideScreenMat);
  perfLaptop.position.set(perfX - 0.25, 0.78, perfWallZ + 0.95);
  perfGroup.add(perfLaptop);
  const perfSideMon = createMonitor(qaScreenMat, steelMat, 0.56, 0.34);
  perfSideMon.position.set(perfX + 0.55, 0.78, perfWallZ + 0.78);
  perfSideMon.rotation.y = -0.22;
  perfGroup.add(perfSideMon);

  // =========================================================================
  // 8. RIGHT SERVER ROOM (3 BLINKING RACKS) & GLASS ENTRY SECURITY STATION
  // =========================================================================
  const serverGroup = new THREE.Group();
  serverGroup.name = 'zone-server-and-security';
  root.add(serverGroup);

  // Overhead cyan cove strip in server alcove
  addBox(serverGroup, 0.08, 0.07, 4.8, cyanLedMat, 10.65, 3.85, -3.1, false, false);

  const rackVisual = createServerRackTexture();
  const rackFaceMat = new THREE.MeshStandardMaterial({
    map: rackVisual.texture,
    emissiveMap: rackVisual.texture,
    emissive: 0xffffff,
    emissiveIntensity: 0.95,
    roughness: 0.32,
  });

  // 3 tall server racks along right back wall (x = 10.15) facing -X
  [-4.6, -3.1, -1.6].forEach((rz) => {
    addBox(serverGroup, 1.05, 3.15, 1.25, steelMat, 10.22, 1.575, rz);
    const frontPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(1.12, 2.95),
      rackFaceMat,
    );
    frontPanel.position.set(9.68, 1.58, rz);
    frontPanel.rotation.y = -Math.PI / 2;
    serverGroup.add(frontPanel);
  });

  // Glass Entry Security Doorway & Access-Control Gate (at z = 1.65, x = 8.4..10.8)
  addBox(serverGroup, 2.4, 3.85, 0.16, wallMat, 9.6, 1.925, 0.35);
  // Glass door frame with glowing vertical cyan LED strips
  addBox(serverGroup, 0.12, 3.15, 0.14, steelMat, 8.55, 1.575, 1.85);
  addBox(serverGroup, 0.12, 3.15, 0.14, steelMat, 10.45, 1.575, 1.85);
  addBox(serverGroup, 2.02, 0.12, 0.14, steelMat, 9.5, 3.15, 1.85);
  addBox(serverGroup, 0.05, 3.08, 0.05, cyanLedMat, 8.48, 1.54, 1.91, false, false);
  addBox(serverGroup, 0.05, 3.08, 0.05, cyanLedMat, 10.52, 1.54, 1.91, false, false);

  const entryDoorGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(1.76, 2.98),
    glassMat,
  );
  entryDoorGlass.position.set(9.5, 1.54, 1.85);
  serverGroup.add(entryDoorGlass);

  // Entrance mat & warm exterior wall sconce
  addBox(serverGroup, 1.85, 0.03, 1.25, rugMat, 9.5, 0.015, 3.35, false, true);
  addBox(serverGroup, 0.12, 0.28, 0.16, amberLedMat, 10.88, 2.2, 3.3, false, false);

  // =========================================================================
  // DYNAMIC WORKFLOW ARC & CLARA COORDINATION TETHER (3D SPACE)
  // =========================================================================
  const handoffMat = new THREE.LineBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.85,
  });
  const handoffLine = new THREE.Line(new THREE.BufferGeometry(), handoffMat);
  handoffLine.visible = false;
  root.add(handoffLine);

  const tetherMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.9,
  });
  const claraTetherLine = new THREE.Line(new THREE.BufferGeometry(), tetherMat);
  claraTetherLine.visible = false;
  root.add(claraTetherLine);

  // =========================================================================
  // LAYERED STUDIO LIGHTING
  // =========================================================================
  const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1b2130, 0.92);
  root.add(hemiLight);

  // Warm key directional light casting soft studio shadows
  const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.65);
  keyLight.position.set(-10, 18, 12);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 48;
  keyLight.shadow.camera.left = -16;
  keyLight.shadow.camera.right = 16;
  keyLight.shadow.camera.top = 14;
  keyLight.shadow.camera.bottom = -14;
  keyLight.shadow.bias = -0.0005;
  root.add(keyLight);

  // Cool cyan rim/fill directional light from right-back
  const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.62);
  rimLight.position.set(14, 10, -8);
  root.add(rimLight);

  // Zone accent point lights
  const loungeLampLight = new THREE.PointLight(0xf5b962, 3.2, 8.5, 1.5);
  loungeLampLight.position.set(-9.2, 2.0, -4.6);
  root.add(loungeLampLight);

  const confLight = new THREE.PointLight(0xf7c97e, 3.6, 9.5, 1.5);
  confLight.position.set(confX, 2.55, confZ);
  root.add(confLight);

  const commandLight = new THREE.PointLight(0x38bdf8, 2.8, 9.0, 1.6);
  commandLight.position.set(-4.8, 2.4, -5.2);
  root.add(commandLight);

  const serverLight = new THREE.PointLight(0x22d3ee, 2.4, 8.0, 1.6);
  serverLight.position.set(8.8, 2.4, -2.8);
  root.add(serverLight);

  let conferenceActive = false;
  let lastBlinkTick = -1;

  return {
    root,
    holoRing,
    handoffLine,
    claraTetherLine,
    updateDynamicElements(elapsedSec: number, blinkTick: number) {
      if (blinkTick !== lastBlinkTick) {
        lastBlinkTick = blinkTick;
        rackVisual.updateBlink(blinkTick);
      }

      const pulse = 0.55 + Math.sin(elapsedSec * 2.8) * 0.22;
      const ringMat = holoRing.material as THREE.MeshBasicMaterial;
      ringMat.opacity = conferenceActive ? 0.55 + pulse * 0.45 : 0.25 + pulse * 0.2;
      const ringScale = conferenceActive ? 1.0 + Math.sin(elapsedSec * 2.8) * 0.08 : 0.92;
      holoRing.scale.set(ringScale, ringScale, 1);
    },
    setHandoffArc(from: Vec3 | null, to: Vec3 | null, color = 0x22d3ee) {
      if (!from || !to) {
        handoffLine.visible = false;
        return;
      }
      handoffLine.geometry.dispose();
      handoffLine.geometry = createArcGeometry(from, to);
      (handoffLine.material as THREE.LineBasicMaterial).color.setHex(color);
      handoffLine.visible = true;
    },
    setClaraTether(from: Vec3 | null, to: Vec3 | null) {
      if (!from || !to) {
        claraTetherLine.visible = false;
        return;
      }
      claraTetherLine.geometry.dispose();
      claraTetherLine.geometry = createArcGeometry(from, to);
      claraTetherLine.visible = true;
    },
    setConferenceActive(active: boolean) {
      conferenceActive = active;
    },
  };
}
