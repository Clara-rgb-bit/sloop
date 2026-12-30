import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { OFFICE_BOUNDS } from './officeLayout';
import type { OfficeScreenTextures } from './screenTextures';
import {
  classifyPbrSurfaceBucket,
  disposeObject3DResources,
  freezeStaticMatrices,
} from './glbAssetLoader';
import {
  createClaraNameplateTexture,
  createCurvedCounterUShape,
  createVisitorCheckinTexture,
  createWoodPlankFloorTexture,
  createWovenRugTexture,
} from './scene/sceneTextures';
import {
  upgradeFurnitureWithGlbs,
  type FurnitureGlbUpgradeResult,
  type ProceduralKeyboardSpot,
  type ProceduralMeetingChairSpot,
  type ProceduralPlantSpot,
} from './scene/furnitureUpgrades';
import {
  createEnvironmentalLife,
  type EnvironmentalLifeRig,
} from './environmentalLife';

export interface BuiltOfficeScene {
  root: THREE.Group;
  serverLeds: THREE.InstancedMesh;
  serverLedColors: THREE.Color[];
  entranceGlowMat: THREE.MeshStandardMaterial;
  holoRingMesh: THREE.Mesh;
  environmentalLife: EnvironmentalLifeRig;
  proceduralPlants: readonly ProceduralPlantSpot[];
  proceduralKeyboards: readonly ProceduralKeyboardSpot[];
  /** Existing office prop meshes tagged with `userData.officePropId` for zero-draw-call raycasting. */
  interactivePropMeshes: readonly THREE.Object3D[];
  updateAmbient: (
    elapsedSec: number,
    isEntranceActive: boolean,
    isHoloActive: boolean,
    reducedMotion?: boolean,
  ) => void;
  /** Progressively upgrades core furniture & props with compressed .glb models (instant procedural fallback on failure). */
  upgradeFurnitureWithGlbs: (signal?: AbortSignal) => Promise<FurnitureGlbUpgradeResult>;
  dispose: () => void;
}

export function buildOfficeScene(textures: OfficeScreenTextures): BuiltOfficeScene {
  const root = new THREE.Group();
  root.name = 'virtual-office-3d-root';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const interactivePropMeshes: THREE.Object3D[] = [];
  const ownedTextures: THREE.Texture[] = [];
  const ownedInstancedMeshes: THREE.InstancedMesh[] = [];
  const glbUpgradeRoot = new THREE.Group();
  glbUpgradeRoot.name = 'glb-furniture-upgrades';
  root.add(glbUpgradeRoot);
  let isDisposed = false;

  // Track procedural placeholders so GLB upgrades can swap them cleanly with zero overlap/Z-fighting
  const proceduralFloorPlantsGroup = new THREE.Group();
  proceduralFloorPlantsGroup.name = 'procedural-floor-plants';
  root.add(proceduralFloorPlantsGroup);
  const proceduralDividerPlantsGroup = new THREE.Group();
  proceduralDividerPlantsGroup.name = 'procedural-divider-plants';
  proceduralDividerPlantsGroup.position.y = 0.42;
  root.add(proceduralDividerPlantsGroup);
  const proceduralMeetingChairsGroup = new THREE.Group();
  proceduralMeetingChairsGroup.name = 'procedural-meeting-chairs';
  root.add(proceduralMeetingChairsGroup);
  const proceduralPlants: ProceduralPlantSpot[] = [];
  const proceduralMeetingChairs: ProceduralMeetingChairSpot[] = [];
  const proceduralKeyboards: ProceduralKeyboardSpot[] = [];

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
  // Subtle woven & architectural floor zone inlays (clean Y elevation >= 0.006m + polygonOffset)
  const loungeRugTex = createWovenRugTexture(
    '#1b2537',
    'rgba(148, 163, 184, 0.09)',
    'rgba(245, 193, 108, 0.24)',
  );
  ownedTextures.push(loungeRugTex);
  const loungeRugMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: loungeRugTex,
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const artistInlayTex = createWovenRugTexture(
    '#1a2134',
    'rgba(167, 139, 250, 0.08)',
    'rgba(244, 114, 182, 0.24)',
  );
  ownedTextures.push(artistInlayTex);
  const artistInlayMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: artistInlayTex,
      roughness: 0.88,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const receptionInlayTex = createWovenRugTexture(
    '#172335',
    'rgba(103, 232, 249, 0.07)',
    'rgba(34, 211, 238, 0.24)',
  );
  ownedTextures.push(receptionInlayTex);
  const receptionInlayMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: receptionInlayTex,
      roughness: 0.84,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const a11yInlayTex = createWovenRugTexture(
    '#162432',
    'rgba(45, 212, 191, 0.08)',
    'rgba(34, 211, 238, 0.24)',
  );
  ownedTextures.push(a11yInlayTex);
  const a11yInlayMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: a11yInlayTex,
      roughness: 0.88,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const meetingRugTex = createWovenRugTexture(
    '#162030',
    'rgba(148, 163, 184, 0.07)',
    'rgba(148, 163, 184, 0.2)',
  );
  ownedTextures.push(meetingRugTex);
  const meetingRugMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: meetingRugTex,
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const glassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7dd8f5,
      transparent: true,
      opacity: 0.22,
      roughness: 0.16,
      metalness: 0.08,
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

  function addPottedPlant(
    x: number,
    z: number,
    scale = 1.0,
    maxRadius = 0.28,
    groundY = 0,
  ) {
    const isDividerPlant = groundY >= 0.42;
    const targetPlantsGroup = isDividerPlant
      ? proceduralDividerPlantsGroup
      : proceduralFloorPlantsGroup;
    const g = new THREE.Group();
    g.position.set(x, isDividerPlant ? groundY - 0.42 : groundY, z);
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
    targetPlantsGroup.add(g);
    proceduralPlants.push({
      group: targetPlantsGroup,
      x,
      z,
      scale,
      maxRadius,
      maxHeight: Math.min(1.42, 1.12 * scale),
      groundY,
    });
  }

  // Helper to build an ergonomic office chair grounded at y = 0.
  // Meeting/lounge accent chairs stay as individual groups in `proceduralMeetingChairs` so
  // `sheen-chair.glb` swaps them cleanly; active desk ergonomic chairs are batched into 2 InstancedMeshes.
  const seatGeo = trackGeo(new THREE.BoxGeometry(0.48, 0.06, 0.46));
  const backGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.46, 0.06));
  const stemGeo = trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 8));
  const baseGeo = trackGeo(new THREE.CylinderGeometry(0.26, 0.28, 0.05, 10));

  const activeErgonomicChairs: Array<{ x: number; z: number; facingY: number }> = [];

  function addOfficeChair(x: number, z: number, facingY: number, isMeetingAccent = false) {
    if (!isMeetingAccent) {
      activeErgonomicChairs.push({ x, z, facingY });
      return;
    }

    const chair = new THREE.Group();
    chair.position.set(x, 0, z);
    chair.rotation.y = facingY;

    const base = new THREE.Mesh(baseGeo, brushedMetalMat);
    base.position.y = 0.025;
    base.castShadow = true;
    chair.add(base);

    const stem = new THREE.Mesh(stemGeo, brushedMetalMat);
    stem.position.y = 0.24;
    stem.castShadow = true;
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
    back.receiveShadow = true;
    chair.add(back);

    proceduralMeetingChairsGroup.add(chair);
    proceduralMeetingChairs.push({ group: proceduralMeetingChairsGroup, x, z, facingY });
  }

  // =========================================================================
  // FLOOR, ARCHITECTURAL PLINTH & PERIMETER WALLS
  // =========================================================================
  // Plinth top sits cleanly at y = -0.04 (0.04 units below floor top y = 0.0) so it never Z-fights with floor
  const plinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(OFFICE_BOUNDS.width + 0.6, 0.34, OFFICE_BOUNDS.depth + 0.6)),
    plinthMat,
  );
  plinth.name = 'office-floor-plinth';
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
  wbFace.name = 'office-whiteboard-face';
  wbFace.userData.officePropId = 'whiteboard';
  wbFace.position.set(-10.795, 1.85, 0.7);
  wbFace.rotation.y = Math.PI / 2;
  interactivePropMeshes.push(wbFace);
  root.add(wbFace);

  // Low-contrast woven lounge area rug grounding sofa + coffee table + lounge chair (X ∈ [-10.45, -6.38], Z ∈ [-0.70, 2.80])
  const loungeAreaRug = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(4.07, 0.01, 3.5)),
    loungeRugMat,
  );
  loungeAreaRug.name = 'lounge-area-rug';
  loungeAreaRug.position.set(-8.415, 0.006, 1.05);
  loungeAreaRug.receiveShadow = true;
  root.add(loungeAreaRug);

  // Curved / L-style modern teal sofa (AABB: X ∈ [-10.4, -8.8], Z ∈ [-0.5, 2.5]) — grouped for progressive GLB swap
  const proceduralSofaGroup = new THREE.Group();
  proceduralSofaGroup.name = 'procedural-lounge-sofa';
  const sofaBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.78, 0.46, 2.32)), sofaTealMat);
  sofaBase.position.set(-9.57, 0.23, 1.0);
  sofaBase.castShadow = true;
  sofaBase.receiveShadow = true;
  proceduralSofaGroup.add(sofaBase);

  const sofaBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.92, 2.32)), sofaTealMat);
  sofaBack.position.set(-10.085, 0.46, 1.0);
  sofaBack.castShadow = true;
  sofaBack.receiveShadow = true;
  proceduralSofaGroup.add(sofaBack);

  const sofaArmGeo = trackGeo(new THREE.BoxGeometry(0.98, 0.56, 0.22));
  const sofaArmTop = new THREE.Mesh(sofaArmGeo, sofaTealMat);
  sofaArmTop.position.set(-9.68, 0.28, -0.28);
  sofaArmTop.castShadow = true;
  sofaArmTop.receiveShadow = true;
  proceduralSofaGroup.add(sofaArmTop);

  const sofaArmBot = new THREE.Mesh(sofaArmGeo, sofaTealMat);
  sofaArmBot.position.set(-9.68, 0.28, 2.28);
  sofaArmBot.castShadow = true;
  sofaArmBot.receiveShadow = true;
  proceduralSofaGroup.add(sofaArmBot);

  // Warm accent pillow on sofa
  const pillow = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.18, 0.34, 0.34)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xd9a05b, roughness: 0.9 })),
  );
  pillow.position.set(-9.8, 0.58, 1.75);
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

  // Lounge accent chair across the coffee table facing -X toward the velvet sofa (auto-upgraded to instanced SheenChair GLB)
  addOfficeChair(-6.75, 1.0, -Math.PI / 2, true);

  // Warm 2700K architectural floor reading lamp tucked cleanly behind the lounge sofa
  // Base & pole placed at z = -0.74 so the 0.20 m base clears lounge-sofa (minZ = -0.50)
  // and procedural-lounge-sofa armrest, with a cantilevered curved arm reaching the shade apex.
  const loungeLampGroup = new THREE.Group();
  loungeLampGroup.name = 'lounge-reading-lamp';

  const lampBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.18, 0.2, 0.04, 14)),
    brushedMetalMat,
  );
  lampBase.name = 'lounge-lamp-base';
  lampBase.position.set(-10.1, 0.02, -0.74);
  loungeLampGroup.add(lampBase);

  const lampPole = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.02, 0.024, 1.85, 8)),
    brushedMetalMat,
  );
  lampPole.name = 'lounge-lamp-pole';
  lampPole.position.set(-10.1, 0.94, -0.74);
  loungeLampGroup.add(lampPole);

  const lampArmCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-10.1, 1.84, -0.74),
    new THREE.Vector3(-9.94, 2.02, -0.47),
    new THREE.Vector3(-9.722, 1.938, -0.2),
  );
  const lampArm = new THREE.Mesh(
    trackGeo(new THREE.TubeGeometry(lampArmCurve, 12, 0.016, 8, false)),
    brushedMetalMat,
  );
  lampArm.name = 'lounge-lamp-arm';
  loungeLampGroup.add(lampArm);

  const lampShade = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.22, 0.2, 14, 1, true)),
    brushedMetalMat,
  );
  lampShade.name = 'lounge-lamp-shade';
  lampShade.position.set(-9.75, 1.86, -0.2);
  lampShade.rotation.z = -0.35;
  loungeLampGroup.add(lampShade);

  const lampBulb = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.075, 10, 8)),
    amberLedMat,
  );
  lampBulb.name = 'lounge-lamp-bulb';
  lampBulb.position.set(-9.75, 1.79, -0.2);
  loungeLampGroup.add(lampBulb);

  root.add(loungeLampGroup);

  // Rectangular planter divider between lounge & desk island
  const planterBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.65, 0.42, 1.5)), planterMat);
  planterBox.name = 'lounge-planter-box';
  planterBox.position.set(-6.82, 0.21, 2.8);
  planterBox.castShadow = true;
  planterBox.receiveShadow = true;
  root.add(planterBox);
  addPottedPlant(-6.82, 2.45, 0.9, 0.28, 0.42);
  addPottedPlant(-6.82, 3.15, 1.15, 0.28, 0.42);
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

  // Dual monitors + keyboards for all 4 workstations (batched via InstancedMesh by shared material)
  const monBodyGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.34, 0.03));
  const monStandGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.18, 0.05));
  const monScreenGeo = trackGeo(new THREE.PlaneGeometry(0.52, 0.3));
  const kbGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.018, 0.14));

  const monitorStandMatrices: THREE.Matrix4[] = [];
  const monitorBodyMatrices: THREE.Matrix4[] = [];
  const monitorScreensByMat = new Map<THREE.MeshStandardMaterial, THREE.Matrix4[]>();

  function queueMonitorTransform(
    target: THREE.Matrix4[],
    x: number,
    y: number,
    z: number,
    rotY = 0,
  ) {
    const m = new THREE.Matrix4();
    if (rotY !== 0) {
      m.makeRotationY(rotY);
    }
    m.setPosition(x, y, z);
    target.push(m);
  }

  function queueMonitorScreen(
    mat: THREE.MeshStandardMaterial,
    x: number,
    y: number,
    z: number,
    rotY = 0,
  ) {
    let list = monitorScreensByMat.get(mat);
    if (!list) {
      list = [];
      monitorScreensByMat.set(mat, list);
    }
    queueMonitorTransform(list, x, y, z, rotY);
  }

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
    const monRotY = s.facingY === Math.PI ? 0 : Math.PI;
    // Left & Right dual monitors
    for (const offset of [-0.31, 0.31]) {
      queueMonitorTransform(monitorStandMatrices, s.x + offset, 0.86, s.deskZ, 0);
      queueMonitorTransform(monitorBodyMatrices, s.x + offset, 1.04, s.deskZ, monRotY);
      queueMonitorScreen(
        s.isQa ? qaScreenMat : codeScreenMat,
        s.x + offset,
        1.04,
        s.deskZ + faceSign * 0.032,
        monRotY,
      );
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
  const mrHeaderXGeo = trackGeo(new THREE.BoxGeometry(mrW + 0.14, 0.14, 0.14));
  const beamFront = new THREE.Mesh(mrHeaderXGeo, brushedMetalMat);
  beamFront.name = 'meeting-beam-front';
  beamFront.position.set(mrCX, mrH, mrMaxZ);
  root.add(beamFront);
  const beamBack = new THREE.Mesh(mrHeaderXGeo, brushedMetalMat);
  beamBack.position.set(mrCX, mrH, mrMinZ);
  root.add(beamBack);
  const mrHeaderZGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.14, mrD - 0.14));
  const beamLeft = new THREE.Mesh(mrHeaderZGeo, brushedMetalMat);
  beamLeft.position.set(mrMinX, mrH, mrCZ);
  root.add(beamLeft);
  const beamRight = new THREE.Mesh(mrHeaderZGeo, brushedMetalMat);
  beamRight.position.set(mrMaxX, mrH, mrCZ);
  root.add(beamRight);

  // Semi-transparent glass wall panels (open doorway on front-left X ∈ [-1.55, 0.2])
  const mrSideGlassGeo = trackGeo(new THREE.BoxGeometry(0.05, postHeight - 0.04, mrD - 0.14));
  const glassLeft = new THREE.Mesh(mrSideGlassGeo, glassMat);
  glassLeft.position.set(mrMinX, postHeight / 2, mrCZ);
  root.add(glassLeft);

  const glassRight = new THREE.Mesh(mrSideGlassGeo, glassMat);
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

  // Subtle woven floor rug inside the glass meeting room (X ∈ [-0.45, 3.45], Z ∈ [-4.40, -1.60])
  const meetingRoomRug = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.9, 0.01, 2.8)),
    meetingRugMat,
  );
  meetingRoomRug.name = 'meeting-room-rug';
  meetingRoomRug.position.set(1.5, 0.006, -3.0);
  meetingRoomRug.receiveShadow = true;
  root.add(meetingRoomRug);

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
  // Subtle architectural floor inlay grounding a11y desk & chair (X ∈ [0.825, 3.075], Z ∈ [3.00, 5.10], aligned with artist-zone-inlay)
  const a11yZoneInlay = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.25, 0.01, 2.1)),
    a11yInlayMat,
  );
  a11yZoneInlay.name = 'a11y-zone-inlay';
  a11yZoneInlay.position.set(1.95, 0.006, 4.05);
  a11yZoneInlay.castShadow = false;
  a11yZoneInlay.receiveShadow = true;
  root.add(a11yZoneInlay);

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

  queueMonitorTransform(monitorStandMatrices, 1.95, 0.86, 3.55, 0);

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
  // ZONE 5B: CENTRAL CLARA L-SHAPED OBSIDIAN SMOKED-OAK EXECUTIVE DESK (SCHEME A)
  // Rugless architectural anchor (continuous dark floor — zero outer carpet/rug).
  // Main desk AABB: X ∈ [0.85, 2.85], Z ∈ [1.53, 2.37]
  // East return wing AABB: X ∈ [2.86, 3.46], Z ∈ [0.95, 2.37]
  // Preserves open inner leg-well around clara-chair (1.85, 1.18) facing +Z
  // and exact PR #43 seated hand-to-keyboard alignment (kb at z = 1.68).
  // =========================================================================
  const claraDeskGroup = new THREE.Group();
  claraDeskGroup.name = 'clara-secretary-desk';

  // Helper to merge multiple positioned BoxGeometries into a single draw call
  const buildMergedBoxes = (
    parts: ReadonlyArray<{
      w: number;
      h: number;
      d: number;
      x: number;
      y: number;
      z: number;
    }>,
  ): THREE.BufferGeometry => {
    const geos = parts.map((p) => {
      const g = new THREE.BoxGeometry(p.w, p.h, p.d);
      g.translate(p.x, p.y, p.z);
      return g;
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    return trackGeo(merged ?? new THREE.BoxGeometry(0.01, 0.01, 0.01));
  };

  // Helper to build a subtly curved 1500R monitor panel facing local +Z (crisp outward UVs)
  const createCurvedMonitorPanelGeo = (
    width: number,
    height: number,
    curveDepth: number,
    segments = 8,
  ): THREE.BufferGeometry => {
    const geo = new THREE.PlaneGeometry(width, height, segments, 1);
    const pos = geo.attributes.position;
    const halfW = width / 2;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const u = halfW > 0 ? px / halfW : 0; // [-1, 1]
      // Concave curve bending forward at outer edges (+Z) toward the seated user
      const zCurve = curveDepth * (u * u);
      pos.setZ(i, zCurve);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return trackGeo(geo);
  };

  // Scheme A Executive Materials: matte smoked black oak, brushed titanium-gold, dark leather, warm champagne glow
  const smokedOakMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x201d1a,
      roughness: 0.48,
      metalness: 0.08,
    }),
  );
  const smokedOakSlatMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a2622,
      roughness: 0.52,
      metalness: 0.07,
    }),
  );
  const smokedOakRecessMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x11100f,
      roughness: 0.74,
      metalness: 0.1,
    }),
  );
  const titaniumGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd6b779,
      roughness: 0.25,
      metalness: 0.86,
    }),
  );
  const leatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x151820,
      roughness: 0.86,
      metalness: 0.05,
    }),
  );
  const warmLampGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff3d6,
      emissive: 0xffc46b,
      emissiveIntensity: 1.7,
      roughness: 0.34,
      metalness: 0.04,
    }),
  );
  const underDeskGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf7e3bc,
      emissive: 0xf0be6c,
      emissiveIntensity: 1.15,
      roughness: 0.38,
      metalness: 0.05,
    }),
  );
  const floorArchTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc9ab6d,
      roughness: 0.3,
      metalness: 0.84,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const ceramicCreamMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe7dfd5,
      roughness: 0.36,
      metalness: 0.05,
    }),
  );

  // 0. Rugless Architectural Floor Anchor: ultra-thin brushed titanium-gold floor-level perimeter trim
  //    (NO outer carpet/rug — keeps main dark floor continuous around and inside Clara's hub)
  const floorArchTrim = new THREE.Mesh(
    buildMergedBoxes([
      { w: 2.74, h: 0.005, d: 0.018, x: 2.16, y: 0.004, z: 2.43 }, // South architectural line
      { w: 2.74, h: 0.005, d: 0.018, x: 2.16, y: 0.004, z: 0.86 }, // North architectural line
      { w: 0.018, h: 0.005, d: 1.59, x: 0.79, y: 0.004, z: 1.645 }, // West architectural line
      { w: 0.018, h: 0.005, d: 1.59, x: 3.53, y: 0.004, z: 1.645 }, // East architectural line
    ]),
    floorArchTrimMat,
  );
  floorArchTrim.name = 'clara-floor-arch-trim';
  floorArchTrim.castShadow = false;
  floorArchTrim.receiveShadow = true;
  claraDeskGroup.add(floorArchTrim);

  // 1. L-Shaped Matte Smoked Black Oak Desktop (Main: X ∈ [0.86, 2.86], Z ∈ [1.54, 2.36] + East Wing: X ∈ [2.86, 3.45], Z ∈ [0.96, 2.36])
  const claraMainTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.0, 0.052, 0.82)),
    smokedOakMat,
  );
  claraMainTop.name = 'clara-main-top';
  claraMainTop.position.set(1.86, 0.75, 1.95);
  claraMainTop.castShadow = true;
  claraMainTop.receiveShadow = true;
  claraDeskGroup.add(claraMainTop);

  const claraWingTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.59, 0.052, 1.4)),
    smokedOakMat,
  );
  claraWingTop.name = 'clara-wing-top';
  claraWingTop.position.set(3.155, 0.75, 1.66);
  claraWingTop.castShadow = true;
  claraWingTop.receiveShadow = true;
  claraDeskGroup.add(claraWingTop);

  // Thin brushed titanium-gold beveled edge trim wrapping the L-shaped desktop perimeter (merged into 1 draw call)
  const claraEdgeTrim = new THREE.Mesh(
    buildMergedBoxes([
      { w: 2.6, h: 0.014, d: 0.014, x: 2.155, y: 0.754, z: 2.364 }, // South bevel
      { w: 0.014, h: 0.014, d: 0.834, x: 0.856, y: 0.754, z: 1.95 }, // West bevel
      { w: 0.014, h: 0.014, d: 1.414, x: 3.454, y: 0.754, z: 1.66 }, // East bevel
      { w: 0.614, h: 0.014, d: 0.014, x: 3.15, y: 0.754, z: 0.956 }, // Wing north bevel
      { w: 2.0, h: 0.014, d: 0.012, x: 1.86, y: 0.754, z: 1.536 }, // Main north bevel
      { w: 0.012, h: 0.014, d: 0.58, x: 2.854, y: 0.754, z: 1.246 }, // Inner L-corner bevel
    ]),
    titaniumGoldMat,
  );
  claraEdgeTrim.name = 'clara-titanium-edge-trim';
  claraEdgeTrim.castShadow = false;
  claraDeskGroup.add(claraEdgeTrim);

  // 2. Sculpted West Architectural Pedestal & Sleek Floating Cantilevered East Side Cabinet
  //    Preserves open center knee-well X ∈ [1.12, 2.84] and stays strictly within clara-desk-wing AABB
  const westPedestal = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.18, 0.70, 0.72)),
    smokedOakMat,
  );
  westPedestal.position.set(0.98, 0.37, 1.95);
  westPedestal.castShadow = true;
  westPedestal.receiveShadow = true;
  claraDeskGroup.add(westPedestal);

  const westPedestalPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.19, 0.032, 0.73)),
    titaniumGoldMat,
  );
  westPedestalPlinth.position.set(0.98, 0.016, 1.95);
  claraDeskGroup.add(westPedestalPlinth);

  // Floating cantilevered side cabinet (suspended cleanly at y ∈ [0.18, 0.72] above recessed smoked-metal support)
  const cantileverCabinetGroup = new THREE.Group();
  cantileverCabinetGroup.name = 'clara-cantilever-cabinet';

  const cantileverBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.54, 0.52, 1.30)),
    smokedOakMat,
  );
  cantileverBody.name = 'clara-cantilever-body';
  cantileverBody.position.set(3.15, 0.45, 1.66);
  cantileverBody.castShadow = true;
  cantileverBody.receiveShadow = true;
  cantileverCabinetGroup.add(cantileverBody);

  // Slim recessed structural support column under cabinet center so floating cantilever silhouette reads cleanly
  const cantileverSupport = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.22, 0.19, 0.58)),
    brushedMetalMat,
  );
  cantileverSupport.name = 'clara-cantilever-support';
  cantileverSupport.position.set(3.16, 0.095, 1.72);
  cantileverSupport.castShadow = true;
  cantileverCabinetGroup.add(cantileverSupport);

  // Brushed titanium-gold cantilevered drawer reveals & top/bottom accent rails (merged into 1 mesh)
  const cantileverTrim = new THREE.Mesh(
    buildMergedBoxes([
      { w: 0.014, h: 0.014, d: 0.32, x: 2.876, y: 0.32, z: 1.24 }, // Lower drawer pull
      { w: 0.014, h: 0.014, d: 0.32, x: 2.876, y: 0.54, z: 1.24 }, // Upper drawer pull
      { w: 0.548, h: 0.012, d: 1.308, x: 3.15, y: 0.194, z: 1.66 }, // Floating underside titanium-gold reveal rim
    ]),
    titaniumGoldMat,
  );
  cantileverTrim.castShadow = false;
  cantileverCabinetGroup.add(cantileverTrim);
  claraDeskGroup.add(cantileverCabinetGroup);

  // 2B. Recessed (2.5 cm inset) Subtle Warm-White / Champagne-Gold Under-Desk Glow Strip (merged into 1 mesh, zero lights)
  const underDeskGlow = new THREE.Mesh(
    buildMergedBoxes([
      { w: 2.42, h: 0.014, d: 0.018, x: 2.14, y: 0.022, z: 2.295 }, // Recessed 2.5cm inside south modesty toe-kick
      { w: 0.018, h: 0.014, d: 0.66, x: 0.905, y: 0.022, z: 1.95 }, // Recessed 2.5cm along west pedestal underside
      // Recessed perimeter strips under floating cantilevered cabinet (strictly clear of cantileverSupport & below Y = 0.190)
      { w: 0.024, h: 0.01, d: 1.22, x: 2.932, y: 0.181, z: 1.66 }, // West cabinet glow strip
      { w: 0.024, h: 0.01, d: 1.22, x: 3.368, y: 0.181, z: 1.66 }, // East cabinet glow strip
      { w: 0.412, h: 0.01, d: 0.024, x: 3.15, y: 0.181, z: 1.062 }, // North cabinet glow strip
      { w: 0.412, h: 0.01, d: 0.024, x: 3.15, y: 0.181, z: 2.258 }, // South cabinet glow strip
    ]),
    underDeskGlowMat,
  );
  underDeskGlow.name = 'clara-underdesk-glow';
  underDeskGlow.castShadow = false;
  claraDeskGroup.add(underDeskGlow);

  // 3. Fluted Smoked-Oak Slat Modesty Panel on the viewer-facing (+Z) front face
  const claraModestyBack = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.44, 0.638, 0.009)),
    smokedOakRecessMat,
  );
  claraModestyBack.name = 'clara-modesty-back';
  claraModestyBack.position.set(2.14, 0.389, 2.3195);
  claraModestyBack.castShadow = true;
  claraDeskGroup.add(claraModestyBack);

  const claraFluteGeo = trackGeo(new THREE.BoxGeometry(0.046, 0.60, 0.028));
  const claraFluteCount = 26;
  const claraFlutes = new THREE.InstancedMesh(claraFluteGeo, smokedOakSlatMat, claraFluteCount);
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

  // Top & bottom brushed titanium-gold framing rails around fluted modesty panel (merged into 1 mesh)
  const modestyRails = new THREE.Mesh(
    buildMergedBoxes([
      { w: 2.46, h: 0.018, d: 0.032, x: 2.14, y: 0.08, z: 2.342 },
      { w: 2.46, h: 0.018, d: 0.032, x: 2.14, y: 0.70, z: 2.342 },
    ]),
    titaniumGoldMat,
  );
  modestyRails.castShadow = false;
  claraDeskGroup.add(modestyRails);

  // 4. Dark Leather Desk Mat + Calibrated Keyboard & Mouse right beneath Clara's seated hands
  const claraDeskMat = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.88, 0.006, 0.36)),
    leatherMat,
  );
  claraDeskMat.name = 'clara-leather-mat';
  claraDeskMat.position.set(1.85, 0.779, 1.72);
  claraDeskMat.receiveShadow = true;
  claraDeskGroup.add(claraDeskMat);

  // Subtle titanium-gold stitching accent along front edge of leather mat
  const matTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.88, 0.005, 0.006)),
    titaniumGoldMat,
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

  // 5. Dual-Monitor Floating Arm Stand + Curved Dual Monitors (1500R panoramic silhouette)
  const dualArmGroup = new THREE.Group();
  dualArmGroup.name = 'clara-dual-monitor-arm';

  // Batch titanium-gold arm fittings (clamp + central hub + 2 VESA joints) into 1 mesh
  const armGoldParts: THREE.BufferGeometry[] = [];
  const clampGeo = new THREE.BoxGeometry(0.11, 0.03, 0.10);
  clampGeo.translate(1.85, 0.791, 2.26);
  armGoldParts.push(clampGeo);
  const hubGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.055, 12);
  hubGeo.translate(1.85, 1.04, 2.26);
  armGoldParts.push(hubGeo);

  // Batch brushed-metal arm pole + 2 articulated links into 1 mesh
  const armMetalParts: THREE.BufferGeometry[] = [];
  const poleGeo = new THREE.CylinderGeometry(0.024, 0.026, 0.30, 12);
  poleGeo.translate(1.85, 0.94, 2.26);
  armMetalParts.push(poleGeo);

  const curvedMonitorsGroup = new THREE.Group();
  curvedMonitorsGroup.name = 'clara-curved-monitors';

  const curvedBackGeo = createCurvedMonitorPanelGeo(0.62, 0.36, 0.036, 8);
  const curvedScreenGeo = createCurvedMonitorPanelGeo(0.58, 0.32, 0.034, 8);
  const curvedBezelBackMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x11161f,
      roughness: 0.34,
      metalness: 0.64,
      side: THREE.DoubleSide,
    }),
  );

  for (const [offset, yaw, mat] of [
    [-0.33, Math.PI + 0.19, codeScreenMat],
    [0.33, Math.PI - 0.19, qaScreenMat],
  ] as const) {
    const sign = offset < 0 ? -1 : 1;
    const linkGeo = new THREE.BoxGeometry(0.33, 0.024, 0.024);
    linkGeo.rotateY(sign * 0.26);
    linkGeo.translate(1.85 + sign * 0.165, 1.04, 2.22);
    armMetalParts.push(linkGeo);

    const vesaGeo = new THREE.BoxGeometry(0.07, 0.07, 0.026);
    vesaGeo.rotateY(yaw);
    vesaGeo.translate(1.85 + offset, 1.04, 2.185);
    armGoldParts.push(vesaGeo);

    const mx = 1.85 + offset;
    const mz = 2.16;

    const curvedBack = new THREE.Mesh(curvedBackGeo, curvedBezelBackMat);
    curvedBack.position.set(mx, 1.05, mz);
    curvedBack.rotation.y = yaw;
    curvedBack.castShadow = true;
    curvedMonitorsGroup.add(curvedBack);

    const curvedScreen = new THREE.Mesh(curvedScreenGeo, mat);
    curvedScreen.position.set(
      mx + Math.sin(yaw) * 0.008,
      1.05,
      mz + Math.cos(yaw) * 0.008,
    );
    curvedScreen.rotation.y = yaw;
    curvedMonitorsGroup.add(curvedScreen);
  }
  const mergedArmGold = mergeGeometries(armGoldParts, false);
  armGoldParts.forEach((g) => g.dispose());
  if (mergedArmGold) {
    dualArmGroup.add(new THREE.Mesh(trackGeo(mergedArmGold), titaniumGoldMat));
  }
  const mergedArmMetal = mergeGeometries(armMetalParts, false);
  armMetalParts.forEach((g) => g.dispose());
  if (mergedArmMetal) {
    dualArmGroup.add(new THREE.Mesh(trackGeo(mergedArmMetal), brushedMetalMat));
  }
  dualArmGroup.add(curvedMonitorsGroup);
  claraDeskGroup.add(dualArmGroup);

  // 6. Minimalist Ring Desk Lamp on west desk corner (emissive accent only — zero extra lights)
  const claraLampGroup = new THREE.Group();
  claraLampGroup.name = 'clara-desk-lamp';
  claraLampGroup.position.set(1.06, 0.776, 2.12);

  const lampFootGeo = new THREE.CylinderGeometry(0.078, 0.088, 0.018, 16);
  lampFootGeo.translate(0, 0.009, 0);
  const lampStemGeo = new THREE.CylinderGeometry(0.01, 0.012, 0.14, 10);
  lampStemGeo.translate(0, 0.085, 0);
  const lampOuterRingGeo = new THREE.TorusGeometry(0.115, 0.012, 10, 28);
  lampOuterRingGeo.rotateY(0.42);
  lampOuterRingGeo.translate(0, 0.265, 0);
  const mergedLampMetal = mergeGeometries(
    [lampFootGeo, lampStemGeo, lampOuterRingGeo],
    false,
  );
  lampFootGeo.dispose();
  lampStemGeo.dispose();
  lampOuterRingGeo.dispose();
  if (mergedLampMetal) {
    const lampMetalMesh = new THREE.Mesh(trackGeo(mergedLampMetal), titaniumGoldMat);
    lampMetalMesh.castShadow = false;
    claraLampGroup.add(lampMetalMesh);
  }

  const lampGlowRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.104, 0.007, 8, 28)),
    warmLampGlowMat,
  );
  lampGlowRing.position.set(0, 0.265, 0);
  lampGlowRing.rotation.y = 0.42;
  lampGlowRing.castShadow = false;
  claraLampGroup.add(lampGlowRing);
  claraDeskGroup.add(claraLampGroup);

  // 7. CLARA Metallic Nameplate (chamfered brushed titanium-gold wedge facing +Z viewer)
  const claraNameplateTex = createClaraNameplateTexture();
  ownedTextures.push(claraNameplateTex);

  const nameplateGroup = new THREE.Group();
  nameplateGroup.name = 'clara-nameplate';
  nameplateGroup.position.set(1.38, 0.776, 2.26);

  const plateBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.36, 0.018, 0.075)),
    titaniumGoldMat,
  );
  plateBase.position.y = 0.009;
  plateBase.castShadow = false;
  nameplateGroup.add(plateBase);

  const plateBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.34, 0.075, 0.022)),
    titaniumGoldMat,
  );
  plateBody.position.set(0, 0.048, 0.004);
  plateBody.rotation.x = -0.24;
  plateBody.castShadow = false;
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
  mugCup.castShadow = false;
  claraMugGroup.add(mugCup);

  const mugCoffee = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.008, 12)),
    smokedOakRecessMat,
  );
  mugCoffee.position.y = 0.088;
  claraMugGroup.add(mugCoffee);

  const mugHandle = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.024, 0.007, 8, 14, Math.PI)),
    titaniumGoldMat,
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
  miniPot.castShadow = false;
  deskPlantGroup.add(miniPot);

  const miniPotRim = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.078, 0.078, 0.014, 14)),
    titaniumGoldMat,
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
    leaf.castShadow = false;
    deskPlantGroup.add(leaf);
  }
  claraDeskGroup.add(deskPlantGroup);

  root.add(claraDeskGroup);
  addLaptop(3.12, 0.79, 1.66, -Math.PI * 0.42);
  addOfficeChair(1.85, 1.18, 0);

  // =========================================================================
  // ZONE 5C: ARTIST CREATIVE STUDIO WORKSTATION (X ∈ [4.98, 6.72], Z ∈ [3.35, 4.25])
  // Front-row creative zone aligned with a11y & reception facing -Z with dual studio monitors,
  // drawing pen tablet & stylus, warm articulated desk lamp, and color-swatch props.
  // =========================================================================
  const artistDeskGroup = new THREE.Group();
  artistDeskGroup.name = 'artist-creative-desk';

  // Subtle creative studio floor mat grounding artist desk & chair (X ∈ [4.675, 7.025], Z ∈ [3.00, 5.10])
  const artistZoneInlay = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.35, 0.01, 2.1)),
    artistInlayMat,
  );
  artistZoneInlay.name = 'artist-zone-inlay';
  artistZoneInlay.position.set(5.85, 0.006, 4.05);
  artistZoneInlay.receiveShadow = true;
  artistDeskGroup.add(artistZoneInlay);

  const artistDeskTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.7, 0.05, 0.8)),
    darkDeskMat,
  );
  artistDeskTop.position.set(5.85, 0.75, 3.8);
  artistDeskTop.castShadow = true;
  artistDeskTop.receiveShadow = true;
  artistDeskGroup.add(artistDeskTop);

  const artistModesty = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.58, 0.46, 0.045)),
    woodWarmMat,
  );
  artistModesty.position.set(5.85, 0.49, 3.44);
  artistModesty.castShadow = true;
  artistModesty.receiveShadow = true;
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
  artistDeskLed.position.set(5.85, 0.735, 3.395);
  artistDeskGroup.add(artistDeskLed);

  for (const [lx, lz] of [
    [5.08, 3.47],
    [6.62, 3.47],
    [5.08, 4.13],
    [6.62, 4.13],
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

  // Dual creative monitors on north edge angled slightly inward facing the artist (+Z)
  for (const [offset, yaw] of [
    [-0.34, 0.14],
    [0.34, -0.14],
  ] as const) {
    const mx = 5.85 + offset;
    const mz = 3.59;
    queueMonitorTransform(monitorStandMatrices, mx, 0.86, mz, yaw);
    queueMonitorTransform(monitorBodyMatrices, mx, 1.04, mz, yaw);
    queueMonitorScreen(
      artistScreenMat,
      mx + Math.sin(yaw) * 0.032,
      1.04,
      mz + Math.cos(yaw) * 0.032,
      yaw,
    );
  }

  // Drawing Pen Tablet & Stylus Pad calibrated right at seated reach (z = 4.07, 0.51m from chair z = 4.58)
  const penTabletBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.42, 0.016, 0.24)),
    screenBezelMat,
  );
  penTabletBody.name = 'artist-pen-tablet-body';
  penTabletBody.position.set(5.85, 0.783, 4.07);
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
  penTabletSurface.position.set(5.88, 0.792, 4.07);
  artistDeskGroup.add(penTabletSurface);

  // Express key dial ring on left edge of pen tablet
  const tabletDial = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.024, 0.004, 8, 16)),
    artistRoseLedMat,
  );
  tabletDial.rotation.x = Math.PI / 2;
  tabletDial.position.set(5.68, 0.793, 4.07);
  artistDeskGroup.add(tabletDial);

  // Digital stylus resting diagonally on the pen tablet
  const stylusPen = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.005, 0.007, 0.15, 8)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.3, metalness: 0.55 })),
  );
  stylusPen.rotation.z = Math.PI / 2;
  stylusPen.rotation.y = 0.42;
  stylusPen.position.set(5.96, 0.801, 4.09);
  artistDeskGroup.add(stylusPen);

  // Warm articulated studio desk lamp on left corner (x = 5.16, z = 3.96)
  const artistLampBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.065, 0.075, 0.02, 12)),
    brushedMetalMat,
  );
  artistLampBase.position.set(5.16, 0.785, 3.96);
  artistDeskGroup.add(artistLampBase);

  const artistLampStem = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.012, 0.014, 0.32, 8)),
    brushedMetalMat,
  );
  artistLampStem.position.set(5.16, 0.94, 3.96);
  artistLampStem.rotation.z = -0.18;
  artistDeskGroup.add(artistLampStem);

  const artistLampShade = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.075, 0.09, 12)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.45, metalness: 0.25 })),
  );
  artistLampShade.position.set(5.23, 1.07, 3.96);
  artistLampShade.rotation.z = -0.52;
  artistDeskGroup.add(artistLampShade);

  const artistLampBulb = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.028, 8, 8)),
    amberLedMat,
  );
  artistLampBulb.position.set(5.24, 1.045, 3.96);
  artistDeskGroup.add(artistLampBulb);

  // Ceramic stylus/brush cup + colorful swatch cards on right corner (x = 6.5, z = 4.0)
  const brushCup = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.03, 0.09, 12)),
    ceramicCreamMat,
  );
  brushCup.position.set(6.5, 0.82, 4.0);
  artistDeskGroup.add(brushCup);

  const swatchCardGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.008, 0.045));
  const swatchCardMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }));
  const swatchColors = [0xf472b6, 0xc084fc, 0x38bdf8];
  const swatchInstanced = new THREE.InstancedMesh(
    swatchCardGeo,
    swatchCardMat,
    swatchColors.length,
  );
  const swatchColorTmp = new THREE.Color();
  swatchColors.forEach((col, idx) => {
    dummy.position.set(6.46 + idx * 0.025, 0.78 + idx * 0.004, 3.84);
    dummy.rotation.set(0, 0.25 + idx * 0.28, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    swatchInstanced.setMatrixAt(idx, dummy.matrix);
    swatchInstanced.setColorAt(idx, swatchColorTmp.setHex(col));
  });
  swatchInstanced.instanceMatrix.needsUpdate = true;
  if (swatchInstanced.instanceColor) swatchInstanced.instanceColor.needsUpdate = true;
  swatchInstanced.computeBoundingSphere();
  ownedInstancedMeshes.push(swatchInstanced);
  artistDeskGroup.add(swatchInstanced);

  root.add(artistDeskGroup);
  addOfficeChair(5.85, 4.58, Math.PI);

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

  // Top-mounted cyan strip light grounded cleanly along the front top edge of the 3 server racks (X ∈ [7.77, 10.33], Y top = 2.45)
  const serverTopLed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.56, 0.05, 0.06)), cyanLedMat);
  serverTopLed.name = 'server-top-led';
  serverTopLed.position.set(9.05, 2.476, -4.82);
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
  doorGlass.name = 'entrance-door-glass';
  doorGlass.position.set(10.95, 1.25, 2.5);
  root.add(doorGlass);

  // Vertical cyan LED frame strips on entrance doorway + top cyan header strip (non-overlapping)
  for (const dz of [1.72, 3.28]) {
    const strip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.07, 2.51, 0.05)), entranceGlowMat);
    strip.position.set(10.88, 1.255, dz);
    root.add(strip);
  }
  const doorTopStrip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.07, 0.05, 1.6)), entranceGlowMat);
  doorTopStrip.name = 'entrance-door-top-strip';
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

  // Subtle architectural floor inlay grounding reception counter & chair (X ∈ [7.925, 10.175], Z ∈ [3.28, 5.16], clear of entrance mat)
  const receptionZoneInlay = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.25, 0.01, 1.88)),
    receptionInlayMat,
  );
  receptionZoneInlay.name = 'reception-zone-inlay';
  receptionZoneInlay.position.set(9.05, 0.006, 4.22);
  receptionZoneInlay.receiveShadow = true;
  receptionGroup.add(receptionZoneInlay);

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
  rfidBody.castShadow = false;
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
  vdFrame.receiveShadow = true;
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
  calStand.castShadow = false;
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
  const folderGeo = trackGeo(new THREE.BoxGeometry(0.032, 0.16, 0.18));
  const folderMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62 }));
  const foldersInstanced = new THREE.InstancedMesh(folderGeo, folderMat, folderColors.length);
  foldersInstanced.castShadow = false;
  const folderColorTmp = new THREE.Color();
  for (let i = 0; i < folderColors.length; i++) {
    dummy.position.set(0.03 + i * 0.048, 0.09 + i * 0.009, -0.02);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, (0.16 + i * 0.018) / 0.16, 1);
    dummy.updateMatrix();
    foldersInstanced.setMatrixAt(i, dummy.matrix);
    foldersInstanced.setColorAt(i, folderColorTmp.setHex(folderColors[i]));
  }
  foldersInstanced.instanceMatrix.needsUpdate = true;
  if (foldersInstanced.instanceColor) foldersInstanced.instanceColor.needsUpdate = true;
  foldersInstanced.computeBoundingSphere();
  ownedInstancedMeshes.push(foldersInstanced);
  organizerGroup.add(foldersInstanced);
  receptionGroup.add(organizerGroup);

  // 7. Receptionist Monitor & Calibrated Keyboard (preserving PR #43 hand-to-keyboard alignment)
  queueMonitorTransform(monitorStandMatrices, 8.95, 0.86, 3.74, 0);
  queueMonitorTransform(monitorBodyMatrices, 8.95, 1.03, 3.74, 0);
  queueMonitorScreen(codeScreenMat, 8.95, 1.03, 3.772, 0);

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
    new THREE.MeshStandardMaterial({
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
  coolerBase.name = 'water-cooler-body';
  coolerBase.userData.officePropId = 'pantry_cooler';
  coolerBase.position.y = 0.47;
  coolerBase.castShadow = true;
  coolerBase.receiveShadow = true;
  interactivePropMeshes.push(coolerBase);
  coolerGroup.add(coolerBase);

  const coolerRecess = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.06, 0.24, 0.28)),
    screenBezelMat,
  );
  coolerRecess.position.set(-0.2, 0.68, 0);
  coolerGroup.add(coolerRecess);

  const coolerTapGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.035, 0.035));
  const coolerTapMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }));
  const coolerTapsInstanced = new THREE.InstancedMesh(coolerTapGeo, coolerTapMat, 2);
  const coolerTapColorTmp = new THREE.Color();
  for (const [idx, [tz, hex]] of (
    [
      [-0.06, 0xef4444],
      [0.06, 0x06b6d4],
    ] as const
  ).entries()) {
    dummy.position.set(-0.22, 0.76, tz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    coolerTapsInstanced.setMatrixAt(idx, dummy.matrix);
    coolerTapsInstanced.setColorAt(idx, coolerTapColorTmp.setHex(hex));
  }
  coolerTapsInstanced.instanceMatrix.needsUpdate = true;
  if (coolerTapsInstanced.instanceColor) coolerTapsInstanced.instanceColor.needsUpdate = true;
  coolerTapsInstanced.computeBoundingSphere();
  ownedInstancedMeshes.push(coolerTapsInstanced);
  coolerGroup.add(coolerTapsInstanced);

  const waterJug = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.42, 12)),
    waterBottleMat,
  );
  waterJug.name = 'water-cooler-jug';
  waterJug.userData.officePropId = 'pantry_cooler';
  waterJug.position.y = 1.16;
  interactivePropMeshes.push(waterJug);
  coolerGroup.add(waterJug);
  root.add(coolerGroup);

  // 2. Snack Shelf / 零食架 tucked cleanly against back wall (X ∈ [-3.05, -2.05], Z ∈ [-6.25, -5.55])
  //    Batched into 4 InstancedMeshes (posts, boards, boxes, jars) with castShadow disabled on small snacks.
  const snackGroup = new THREE.Group();
  snackGroup.name = 'office-snack-shelf';
  snackGroup.position.set(-2.55, 0, -5.9);

  const snackFrameGeo = trackGeo(new THREE.BoxGeometry(0.05, 1.56, 0.05));
  const postPositions: ReadonlyArray<readonly [number, number]> = [
    [-0.44, -0.26],
    [0.44, -0.26],
    [-0.44, 0.26],
    [0.44, 0.26],
  ];
  const snackPostsInstanced = new THREE.InstancedMesh(
    snackFrameGeo,
    brushedMetalMat,
    postPositions.length,
  );
  snackPostsInstanced.name = 'snack-shelf-posts-instanced';
  snackPostsInstanced.castShadow = true;
  const snackTmpMat = new THREE.Matrix4();
  for (let i = 0; i < postPositions.length; i++) {
    const [fx, fz] = postPositions[i];
    snackTmpMat.makeTranslation(fx, 0.78, fz);
    snackPostsInstanced.setMatrixAt(i, snackTmpMat);
  }
  snackPostsInstanced.instanceMatrix.needsUpdate = true;
  snackPostsInstanced.computeBoundingSphere();
  ownedInstancedMeshes.push(snackPostsInstanced);
  snackGroup.add(snackPostsInstanced);

  const shelfBoardGeo = trackGeo(new THREE.BoxGeometry(0.92, 0.04, 0.56));
  const snackTiers = [0.34, 0.82, 1.3];
  const snackBoardsInstanced = new THREE.InstancedMesh(
    shelfBoardGeo,
    woodWarmMat,
    snackTiers.length,
  );
  snackBoardsInstanced.name = 'snack-shelf-boards-instanced';
  snackBoardsInstanced.userData.officePropId = 'snack_shelf';
  snackBoardsInstanced.castShadow = true;
  snackBoardsInstanced.receiveShadow = true;
  for (let i = 0; i < snackTiers.length; i++) {
    snackTmpMat.makeTranslation(0, snackTiers[i], 0);
    snackBoardsInstanced.setMatrixAt(i, snackTmpMat);
  }
  snackBoardsInstanced.instanceMatrix.needsUpdate = true;
  snackBoardsInstanced.computeBoundingSphere();
  ownedInstancedMeshes.push(snackBoardsInstanced);
  interactivePropMeshes.push(snackBoardsInstanced);
  snackGroup.add(snackBoardsInstanced);

  const snackColors = [0xf59e0b, 0x38bdf8, 0x34d399, 0xf472b6, 0xa78bfa];
  const snackBoxGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.18, 0.14));
  const snackJarGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 10));
  const snackItemMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58, metalness: 0.08 }),
  );

  const boxEntries: Array<{ x: number; y: number; z: number; hex: number }> = [];
  const jarEntries: Array<{ x: number; y: number; z: number; hex: number }> = [];
  for (const [tierIdx, sy] of snackTiers.entries()) {
    for (let itemIdx = 0; itemIdx < 3; itemIdx++) {
      // Reserve top-center slot on top shelf board (y = 1.32) for newyear-pantry-decor candy tin
      if (tierIdx === 2 && itemIdx === 1) continue;
      const hex = snackColors[(tierIdx * 2 + itemIdx) % snackColors.length];
      const isJar = (tierIdx + itemIdx) % 2 === 1;
      const entry = { x: -0.26 + itemIdx * 0.26, y: sy + 0.11, z: 0.02, hex };
      if (isJar) jarEntries.push(entry);
      else boxEntries.push(entry);
    }
  }

  const snackColorTmp = new THREE.Color();
  if (boxEntries.length > 0) {
    const boxesInstanced = new THREE.InstancedMesh(snackBoxGeo, snackItemMat, boxEntries.length);
    boxesInstanced.name = 'snack-shelf-boxes-instanced';
    boxesInstanced.userData.officePropId = 'snack_shelf';
    boxesInstanced.castShadow = false;
    for (let i = 0; i < boxEntries.length; i++) {
      const e = boxEntries[i];
      snackTmpMat.makeTranslation(e.x, e.y, e.z);
      boxesInstanced.setMatrixAt(i, snackTmpMat);
      boxesInstanced.setColorAt(i, snackColorTmp.setHex(e.hex));
    }
    boxesInstanced.instanceMatrix.needsUpdate = true;
    if (boxesInstanced.instanceColor) boxesInstanced.instanceColor.needsUpdate = true;
    boxesInstanced.computeBoundingSphere();
    ownedInstancedMeshes.push(boxesInstanced);
    interactivePropMeshes.push(boxesInstanced);
    snackGroup.add(boxesInstanced);
  }
  if (jarEntries.length > 0) {
    const jarsInstanced = new THREE.InstancedMesh(snackJarGeo, snackItemMat, jarEntries.length);
    jarsInstanced.name = 'snack-shelf-jars-instanced';
    jarsInstanced.userData.officePropId = 'snack_shelf';
    jarsInstanced.castShadow = false;
    for (let i = 0; i < jarEntries.length; i++) {
      const e = jarEntries[i];
      snackTmpMat.makeTranslation(e.x, e.y, e.z);
      jarsInstanced.setMatrixAt(i, snackTmpMat);
      jarsInstanced.setColorAt(i, snackColorTmp.setHex(e.hex));
    }
    jarsInstanced.instanceMatrix.needsUpdate = true;
    if (jarsInstanced.instanceColor) jarsInstanced.instanceColor.needsUpdate = true;
    jarsInstanced.computeBoundingSphere();
    ownedInstancedMeshes.push(jarsInstanced);
    interactivePropMeshes.push(jarsInstanced);
    snackGroup.add(jarsInstanced);
  }
  root.add(snackGroup);

  // Finalize batched active ergonomic chairs (9 desk chairs -> 2 InstancedMeshes by material)
  if (activeErgonomicChairs.length > 0) {
    const basePart = baseGeo.clone();
    basePart.translate(0, 0.025, 0);
    const stemPart = stemGeo.clone();
    stemPart.translate(0, 0.24, 0);
    const mergedChairMetal = mergeGeometries([basePart, stemPart], false);
    basePart.dispose();
    stemPart.dispose();

    const seatPart = seatGeo.clone();
    seatPart.translate(0, 0.45, 0);
    const backPart = backGeo.clone();
    backPart.translate(0, 0.72, -0.22);
    const mergedChairFabric = mergeGeometries([seatPart, backPart], false);
    seatPart.dispose();
    backPart.dispose();

    if (mergedChairMetal && mergedChairFabric) {
      trackGeo(mergedChairMetal);
      trackGeo(mergedChairFabric);

      const chairMetalBatch = new THREE.InstancedMesh(
        mergedChairMetal,
        brushedMetalMat,
        activeErgonomicChairs.length,
      );
      chairMetalBatch.name = 'ergonomic-chairs-metal-instanced';
      chairMetalBatch.castShadow = true;

      const chairFabricBatch = new THREE.InstancedMesh(
        mergedChairFabric,
        chairFabricMat,
        activeErgonomicChairs.length,
      );
      chairFabricBatch.name = 'ergonomic-chairs-fabric-instanced';
      chairFabricBatch.castShadow = true;
      chairFabricBatch.receiveShadow = true;

      const chairMatrix = new THREE.Matrix4();
      for (let i = 0; i < activeErgonomicChairs.length; i++) {
        const c = activeErgonomicChairs[i];
        chairMatrix.makeRotationY(c.facingY);
        chairMatrix.setPosition(c.x, 0, c.z);
        chairMetalBatch.setMatrixAt(i, chairMatrix);
        chairFabricBatch.setMatrixAt(i, chairMatrix);
      }
      chairMetalBatch.instanceMatrix.needsUpdate = true;
      chairFabricBatch.instanceMatrix.needsUpdate = true;
      chairMetalBatch.computeBoundingSphere();
      chairFabricBatch.computeBoundingSphere();
      ownedInstancedMeshes.push(chairMetalBatch, chairFabricBatch);
      root.add(chairMetalBatch, chairFabricBatch);
    }
  }

  // Finalize batched workstation monitors (stands, bezels, and screens grouped by shared material)
  if (monitorStandMatrices.length > 0) {
    const standsBatch = new THREE.InstancedMesh(
      monStandGeo,
      brushedMetalMat,
      monitorStandMatrices.length,
    );
    standsBatch.name = 'workstation-monitor-stands-instanced';
    for (let i = 0; i < monitorStandMatrices.length; i++) {
      standsBatch.setMatrixAt(i, monitorStandMatrices[i]);
    }
    standsBatch.instanceMatrix.needsUpdate = true;
    standsBatch.computeBoundingSphere();
    ownedInstancedMeshes.push(standsBatch);
    root.add(standsBatch);
  }
  if (monitorBodyMatrices.length > 0) {
    const bodiesBatch = new THREE.InstancedMesh(
      monBodyGeo,
      screenBezelMat,
      monitorBodyMatrices.length,
    );
    bodiesBatch.name = 'workstation-monitor-bodies-instanced';
    bodiesBatch.castShadow = true;
    for (let i = 0; i < monitorBodyMatrices.length; i++) {
      bodiesBatch.setMatrixAt(i, monitorBodyMatrices[i]);
    }
    bodiesBatch.instanceMatrix.needsUpdate = true;
    bodiesBatch.computeBoundingSphere();
    ownedInstancedMeshes.push(bodiesBatch);
    root.add(bodiesBatch);
  }
  let screenBatchIdx = 0;
  for (const [screenMat, matrices] of monitorScreensByMat.entries()) {
    if (matrices.length === 0) continue;
    const batchGeo = screenBatchIdx === 0 ? monScreenGeo : trackGeo(monScreenGeo.clone());
    const screensBatch = new THREE.InstancedMesh(batchGeo, screenMat, matrices.length);
    screensBatch.name = `workstation-monitor-screens-instanced-${screenBatchIdx++}`;
    for (let i = 0; i < matrices.length; i++) {
      screensBatch.setMatrixAt(i, matrices[i]);
    }
    screensBatch.instanceMatrix.needsUpdate = true;
    screensBatch.computeBoundingSphere();
    ownedInstancedMeshes.push(screensBatch);
    root.add(screensBatch);
  }

  // 3. Extra Potted Greenery / 绿植 along perimeter wall nooks
  addPottedPlant(10.55, -2.25, 0.92);
  addPottedPlant(-10.35, 5.75, 1.05);

  // =========================================================================
  // 4. LIGHTWEIGHT NEW YEAR FESTIVE DECOR (Obsidian-Gold & Warm-Red Accents)
  //    Strictly static scene decor: 0 extra GLBs, 0 shadow-casting/real-time lights,
  //    0 handheld props, instanced/merged for minimal draw calls.
  // =========================================================================
  const newYearGroup = new THREE.Group();
  newYearGroup.name = 'newyear-festive-decor';

  const festiveCrimsonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      emissive: 0xdc2626,
      emissiveIntensity: 0.78,
      roughness: 0.42,
      metalness: 0.12,
    }),
  );
  const festiveCrimsonMatteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      roughness: 0.5,
      metalness: 0.18,
    }),
  );
  const festiveKumquatMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.22,
      roughness: 0.36,
      metalness: 0.08,
    }),
  );
  const fairyBulbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff3c4,
      emissive: 0xfbbf24,
      emissiveIntensity: 1.55,
      roughness: 0.25,
      metalness: 0.05,
    }),
  );

  // 4A. Hanging Warm-Red & Gold Lanterns along meeting room colonnade beam & entrance header (6 instances, 2 draw calls)
  const lanternPositions: ReadonlyArray<readonly [number, number, number]> = [
    [-0.95, 2.86, -0.44],
    [0.65, 2.86, -0.44],
    [2.35, 2.86, -0.44],
    [3.85, 2.86, -0.44],
    [10.76, 2.38, 1.88],
    [10.76, 2.38, 3.12],
  ];
  const lanternBodyGeo = trackGeo(new THREE.SphereGeometry(0.11, 12, 10));
  lanternBodyGeo.scale(1.0, 0.86, 1.0);
  const lanternBodiesInstanced = new THREE.InstancedMesh(
    lanternBodyGeo,
    festiveCrimsonMat,
    lanternPositions.length,
  );
  lanternBodiesInstanced.name = 'newyear-lanterns-instanced';
  lanternBodiesInstanced.castShadow = false;

  const lanternCapPartTop = new THREE.CylinderGeometry(0.048, 0.056, 0.024, 10);
  lanternCapPartTop.translate(0, 0.1, 0);
  const lanternCapPartBot = new THREE.CylinderGeometry(0.054, 0.044, 0.024, 10);
  lanternCapPartBot.translate(0, -0.1, 0);
  const lanternTasselPart = new THREE.CylinderGeometry(0.008, 0.014, 0.11, 6);
  lanternTasselPart.translate(0, -0.165, 0);
  const lanternCordPart = new THREE.CylinderGeometry(0.004, 0.004, 0.07, 6);
  lanternCordPart.translate(0, 0.145, 0);
  const lanternTrimMerged = mergeGeometries(
    [lanternCapPartTop, lanternCapPartBot, lanternTasselPart, lanternCordPart],
    false,
  );
  lanternCapPartTop.dispose();
  lanternCapPartBot.dispose();
  lanternTasselPart.dispose();
  lanternCordPart.dispose();
  const lanternTrimGeo = trackGeo(
    lanternTrimMerged ?? new THREE.CylinderGeometry(0.04, 0.04, 0.04, 8),
  );
  const lanternTrimInstanced = new THREE.InstancedMesh(
    lanternTrimGeo,
    titaniumGoldMat,
    lanternPositions.length,
  );
  lanternTrimInstanced.name = 'newyear-lantern-trims-instanced';
  lanternTrimInstanced.castShadow = false;

  for (let i = 0; i < lanternPositions.length; i++) {
    const [lx, ly, lz] = lanternPositions[i];
    dummy.position.set(lx, ly, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lanternBodiesInstanced.setMatrixAt(i, dummy.matrix);
    lanternTrimInstanced.setMatrixAt(i, dummy.matrix);
  }
  lanternBodiesInstanced.instanceMatrix.needsUpdate = true;
  lanternTrimInstanced.instanceMatrix.needsUpdate = true;
  lanternBodiesInstanced.computeBoundingSphere();
  lanternTrimInstanced.computeBoundingSphere();
  ownedInstancedMeshes.push(lanternBodiesInstanced, lanternTrimInstanced);
  newYearGroup.add(lanternBodiesInstanced, lanternTrimInstanced);

  // Horizontal titanium-gold mounting brackets anchoring each lantern cord top cleanly into
  // beamFront (colonnade lanterns 0..3) and doorTopStrip (entrance lanterns 4..5) while keeping
  // the 0.11 m lantern bodies clear of glassFrontRight and doorGlass (0 extra draw calls after static batching).
  const colonnadeBracketGeo = trackGeo(new THREE.BoxGeometry(0.024, 0.016, 0.13));
  for (let i = 0; i < 4; i++) {
    const [lx] = lanternPositions[i];
    const bracket = new THREE.Mesh(colonnadeBracketGeo, titaniumGoldMat);
    bracket.name = `lantern-bracket-colonnade-${i}`;
    bracket.position.set(lx, 3.045, -0.495);
    bracket.castShadow = false;
    newYearGroup.add(bracket);
  }
  const entranceBracketGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.016, 0.024));
  for (let i = 4; i < 6; i++) {
    const [, , lz] = lanternPositions[i];
    const bracket = new THREE.Mesh(entranceBracketGeo, titaniumGoldMat);
    bracket.name = `lantern-bracket-entrance-${i - 4}`;
    bracket.position.set(10.82, 2.548, lz);
    bracket.castShadow = false;
    newYearGroup.add(bracket);
  }

  // 4B. Delicate Warm Fairy-Light String along upper back cove & lounge/reception walls (18 bulbs, 1 InstancedMesh)
  const fairyCoords: Array<readonly [number, number, number]> = [];
  // 10 gently draped bulbs along back wood-slat cove (X ∈ [-9.6, -2.4], Z = -6.28)
  for (let i = 0; i < 10; i++) {
    const t = i / 9;
    const fx = -9.6 + t * 7.2;
    const sag = Math.sin(t * Math.PI * 2) * 0.06;
    fairyCoords.push([fx, 3.42 - Math.abs(sag), -6.28]);
  }
  // 8 gently draped bulbs along left lounge wood-slat cove (X = -10.86, Z ∈ [-1.2, 2.3])
  for (let i = 0; i < 8; i++) {
    const t = i / 7;
    const fz = -1.2 + t * 3.5;
    const sag = Math.sin(t * Math.PI * 2) * 0.05;
    fairyCoords.push([-10.86, 3.42 - Math.abs(sag), fz]);
  }
  const fairyBulbGeo = trackGeo(new THREE.SphereGeometry(0.024, 8, 6));
  const fairyLightsInstanced = new THREE.InstancedMesh(
    fairyBulbGeo,
    fairyBulbMat,
    fairyCoords.length,
  );
  fairyLightsInstanced.name = 'newyear-fairy-lights-instanced';
  fairyLightsInstanced.castShadow = false;
  for (let i = 0; i < fairyCoords.length; i++) {
    const [fx, fy, fz] = fairyCoords[i];
    dummy.position.set(fx, fy, fz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    fairyLightsInstanced.setMatrixAt(i, dummy.matrix);
  }
  fairyLightsInstanced.instanceMatrix.needsUpdate = true;
  fairyLightsInstanced.computeBoundingSphere();
  ownedInstancedMeshes.push(fairyLightsInstanced);
  newYearGroup.add(fairyLightsInstanced);

  // 4C. Tabletop Static New Year Decor (Reception red-envelope fan & candy box, Lounge kumquat pot, Pantry candy tin)
  // Reception counter ledge (center X = 9.05, Z = 3.48, top Y = 1.03, clear of RFID & visitor display)
  const receptionFestiveGroup = new THREE.Group();
  receptionFestiveGroup.name = 'newyear-reception-decor';
  receptionFestiveGroup.position.set(9.04, 1.03, 3.47);

  // Batch crimson candy box + 3 red envelopes into 1 mesh
  const recCrimsonParts: THREE.BufferGeometry[] = [];
  const candyBoxPart = new THREE.CylinderGeometry(0.072, 0.068, 0.044, 8);
  candyBoxPart.translate(0, 0.022, 0);
  recCrimsonParts.push(candyBoxPart);
  for (const [ex, ez, rz] of [
    [-0.11, 0.01, 0.22],
    [-0.095, 0.016, 0.04],
    [-0.08, 0.022, -0.14],
  ] as const) {
    const envPart = new THREE.BoxGeometry(0.052, 0.076, 0.006);
    envPart.rotateZ(rz);
    envPart.translate(ex, 0.038, ez);
    recCrimsonParts.push(envPart);
  }
  const mergedRecCrimson = mergeGeometries(recCrimsonParts, false);
  recCrimsonParts.forEach((g) => g.dispose());
  if (mergedRecCrimson) {
    const recCrimsonMesh = new THREE.Mesh(trackGeo(mergedRecCrimson), festiveCrimsonMatteMat);
    recCrimsonMesh.castShadow = false;
    receptionFestiveGroup.add(recCrimsonMesh);
  }

  const candyBoxRim = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.074, 0.074, 0.008, 8)),
    titaniumGoldMat,
  );
  candyBoxRim.position.set(0, 0.044, 0);
  candyBoxRim.castShadow = false;
  receptionFestiveGroup.add(candyBoxRim);
  newYearGroup.add(receptionFestiveGroup);

  // Lounge coffee table miniature potted New Year kumquat (table top y = 0.445, center -7.85, 1.0; offset clear of coffee mug)
  const loungeKumquatGroup = new THREE.Group();
  loungeKumquatGroup.name = 'newyear-lounge-kumquat';
  loungeKumquatGroup.position.set(-7.96, 0.445, 1.14);

  const kPot = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.068, 0.052, 0.095, 12)),
    festiveCrimsonMatteMat,
  );
  kPot.position.y = 0.048;
  kPot.castShadow = false;
  loungeKumquatGroup.add(kPot);

  const kPotGoldBand = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.07, 0.07, 0.012, 12)),
    titaniumGoldMat,
  );
  kPotGoldBand.position.y = 0.088;
  kPotGoldBand.castShadow = false;
  loungeKumquatGroup.add(kPotGoldBand);

  const kFoliage = new THREE.Mesh(
    trackGeo(new THREE.DodecahedronGeometry(0.095, 1)),
    foliageDarkMat,
  );
  kFoliage.position.y = 0.165;
  kFoliage.castShadow = false;
  loungeKumquatGroup.add(kFoliage);

  // 5 miniature kumquats batched in 1 InstancedMesh
  const kumquatOffsets: ReadonlyArray<readonly [number, number, number]> = [
    [0.068, 0.175, 0.042],
    [-0.064, 0.16, 0.052],
    [0.024, 0.228, -0.045],
    [-0.042, 0.198, -0.058],
    [0.052, 0.142, -0.054],
  ];
  const kumquatFruitGeo = trackGeo(new THREE.SphereGeometry(0.019, 8, 6));
  const kumquatsInstanced = new THREE.InstancedMesh(
    kumquatFruitGeo,
    festiveKumquatMat,
    kumquatOffsets.length,
  );
  kumquatsInstanced.name = 'newyear-kumquat-fruits-instanced';
  kumquatsInstanced.castShadow = false;
  for (let i = 0; i < kumquatOffsets.length; i++) {
    const [kx, ky, kz] = kumquatOffsets[i];
    dummy.position.set(kx, ky, kz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    kumquatsInstanced.setMatrixAt(i, dummy.matrix);
  }
  kumquatsInstanced.instanceMatrix.needsUpdate = true;
  kumquatsInstanced.computeBoundingSphere();
  ownedInstancedMeshes.push(kumquatsInstanced);
  loungeKumquatGroup.add(kumquatsInstanced);
  newYearGroup.add(loungeKumquatGroup);

  // Pantry snack shelf New Year crimson-gold candy tin (top of snack shelf at (-2.55, 1.32, -5.9))
  const pantryFestiveGroup = new THREE.Group();
  pantryFestiveGroup.name = 'newyear-pantry-decor';
  pantryFestiveGroup.position.set(-2.55, 1.32, -5.9);

  const pantryTin = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.09, 12)),
    festiveCrimsonMatteMat,
  );
  pantryTin.name = 'newyear-pantry-tin';
  pantryTin.position.y = 0.045;
  pantryTin.castShadow = false;
  pantryFestiveGroup.add(pantryTin);

  const pantryTinLid = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.114, 0.114, 0.016, 12)),
    titaniumGoldMat,
  );
  pantryTinLid.name = 'newyear-pantry-tin-lid';
  pantryTinLid.position.y = 0.092;
  pantryTinLid.castShadow = false;
  pantryFestiveGroup.add(pantryTinLid);
  newYearGroup.add(pantryFestiveGroup);

  root.add(newYearGroup);

  // 5. Zero-Alloc Environmental Life (coffee steam wisps, sunlit dust motes, real-time wall clock)
  const environmentalLife = createEnvironmentalLife();
  root.add(environmentalLife.root);

  // 6. Static Geometry Draw-Call Batching by (material / compatible PBR bucket, castShadow, receiveShadow, renderOrder)
  //    Strictly excludes dynamic objects, InstancedMesh, named bounds proxies, emissive-animated materials, and GLB-swappable placeholders.
  const animatedMaterials = new Set<THREE.Material>([
    entranceGlowMat,
    amberLedMat,
    fairyBulbMat,
    festiveCrimsonMat,
  ]);

  const isVertexColorBatchableStandardMaterial = (
    mat: THREE.Material,
  ): mat is THREE.MeshStandardMaterial => {
    if (!(mat instanceof THREE.MeshStandardMaterial) || mat instanceof THREE.MeshPhysicalMaterial) {
      return false;
    }
    if (animatedMaterials.has(mat)) return false;
    if (
      mat.map ||
      mat.normalMap ||
      mat.roughnessMap ||
      mat.metalnessMap ||
      mat.aoMap ||
      mat.emissiveMap ||
      mat.alphaMap ||
      mat.bumpMap ||
      mat.displacementMap ||
      mat.lightMap ||
      mat.envMap
    ) {
      return false;
    }
    return (
      !mat.transparent &&
      mat.opacity === 1 &&
      mat.alphaTest === 0 &&
      mat.depthWrite &&
      mat.depthTest &&
      mat.blending === THREE.NormalBlending &&
      !mat.wireframe &&
      !mat.flatShading &&
      !mat.vertexColors
    );
  };

  const getPbrSurfaceClass = (mat: THREE.MeshStandardMaterial): string => {
    return classifyPbrSurfaceBucket(mat.roughness, mat.metalness);
  };

  const isStaticEmissiveLedMaterial = (mat: THREE.MeshStandardMaterial): boolean => {
    return (
      mat.emissive.getHex() !== 0 &&
      mat.emissiveIntensity >= 1.0 &&
      mat.side === THREE.FrontSide &&
      !mat.polygonOffset
    );
  };

  const getVertexColorPbrBucketKey = (
    mat: THREE.MeshStandardMaterial,
    castShadow: boolean,
    receiveShadow: boolean,
    renderOrder: number,
  ): string => {
    const hasEmissive = mat.emissive.getHex() !== 0 && mat.emissiveIntensity > 0;
    if (hasEmissive && !castShadow && !receiveShadow && isStaticEmissiveLedMaterial(mat)) {
      return `vc-led|ro${renderOrder}|f${mat.fog ? 1 : 0}|t${mat.toneMapped ? 1 : 0}`;
    }
    const pbrClass = getPbrSurfaceClass(mat);
    const emissiveKey = hasEmissive
      ? `${mat.emissive.getHex().toString(16)}:${mat.emissiveIntensity.toFixed(2)}`
      : '0';
    const polyKey = mat.polygonOffset
      ? `${mat.polygonOffsetFactor}:${mat.polygonOffsetUnits}`
      : '0';
    const envKey = mat.envMapIntensity.toFixed(2);
    return `vc|c${pbrClass}|e${emissiveKey}|s${mat.side}|p${polyKey}|env${envKey}|f${mat.fog ? 1 : 0}|t${mat.toneMapped ? 1 : 0}|d${mat.dithering ? 1 : 0}|cs${castShadow ? 1 : 0}|rs${receiveShadow ? 1 : 0}|ro${renderOrder}`;
  };

  const normalizeForStaticMerge = (
    sourceGeo: THREE.BufferGeometry,
    localMatrix: THREE.Matrix4,
    includeUv: boolean,
    vertexColor: THREE.Color | null = null,
  ): THREE.BufferGeometry => {
    const geo = sourceGeo.index ? sourceGeo.toNonIndexed() : sourceGeo.clone();
    geo.applyMatrix4(localMatrix);
    if (!geo.getAttribute('normal')) {
      geo.computeVertexNormals();
    }
    const posAttr = geo.getAttribute('position');
    if (includeUv) {
      if (!geo.getAttribute('uv') && posAttr) {
        geo.setAttribute(
          'uv',
          new THREE.BufferAttribute(new Float32Array(posAttr.count * 2), 2),
        );
      }
    } else if (geo.getAttribute('uv')) {
      geo.deleteAttribute('uv');
    }
    if (vertexColor && posAttr) {
      const colorArray = new Float32Array(posAttr.count * 3);
      const r = vertexColor.r;
      const g = vertexColor.g;
      const b = vertexColor.b;
      for (let i = 0; i < posAttr.count; i += 1) {
        const o = i * 3;
        colorArray[o] = r;
        colorArray[o + 1] = g;
        colorArray[o + 2] = b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colorArray, 3));
    }
    for (const attrName of Object.keys(geo.attributes)) {
      if (
        attrName !== 'position' &&
        attrName !== 'normal' &&
        !(includeUv && attrName === 'uv') &&
        !(vertexColor && attrName === 'color')
      ) {
        geo.deleteAttribute(attrName);
      }
    }
    geo.clearGroups();
    return geo;
  };

  // Batch all procedural keyboards into a single toggleable fallback mesh so GLB swap still hides them in 1 call
  let proceduralKeyboardsMesh: THREE.Mesh | null = null;
  if (proceduralKeyboards.length >= 2) {
    root.updateMatrixWorld(true);
    const rootInv = root.matrixWorld.clone().invert();
    const kbLocalMat = new THREE.Matrix4();
    const kbGeos: THREE.BufferGeometry[] = [];
    const firstKb = proceduralKeyboards[0].mesh;
    const kbMat = Array.isArray(firstKb.material) ? firstKb.material[0] : firstKb.material;
    const includeUv = proceduralKeyboards.some((k) => Boolean(k.mesh.geometry.getAttribute('uv')));
    for (const spot of proceduralKeyboards) {
      kbLocalMat.multiplyMatrices(rootInv, spot.mesh.matrixWorld);
      kbGeos.push(normalizeForStaticMerge(spot.mesh.geometry, kbLocalMat, includeUv));
    }
    const mergedKbGeo = mergeGeometries(kbGeos, false);
    kbGeos.forEach((g) => g.dispose());
    if (mergedKbGeo && kbMat) {
      for (const spot of proceduralKeyboards) {
        spot.mesh.parent?.remove(spot.mesh);
      }
      proceduralKeyboardsMesh = new THREE.Mesh(trackGeo(mergedKbGeo), kbMat);
      proceduralKeyboardsMesh.name = 'procedural-keyboards-batched';
      proceduralKeyboardsMesh.castShadow = firstKb.castShadow;
      proceduralKeyboardsMesh.receiveShadow = firstKb.receiveShadow;
      root.add(proceduralKeyboardsMesh);
      for (const spot of proceduralKeyboards) {
        spot.mesh = proceduralKeyboardsMesh;
      }
    }
  }

  const excludedFromStaticMerge = new Set<THREE.Object3D>([
    glbUpgradeRoot,
    proceduralSofaGroup,
    proceduralFloorPlantsGroup,
    proceduralDividerPlantsGroup,
    proceduralMeetingChairsGroup,
    holoRingMesh,
    serverLeds,
    environmentalLife.root,
    snackGroup,
    ...interactivePropMeshes,
    ...(proceduralKeyboardsMesh
      ? [proceduralKeyboardsMesh]
      : proceduralKeyboards.map((k) => k.mesh)),
  ]);

  const mergeStaticMeshesByMaterial = (
    container: THREE.Group,
    excluded: ReadonlySet<THREE.Object3D> = excludedFromStaticMerge,
  ): void => {
    container.updateMatrixWorld(true);
    const containerInvMatrix = container.matrixWorld.clone().invert();
    const localMat = new THREE.Matrix4();

    type MergeEntry = { mesh: THREE.Mesh; parent: THREE.Object3D };
    const bucketsByMat = new Map<THREE.Material, Map<string, MergeEntry[]>>();
    const vertexColorBuckets = new Map<string, MergeEntry[]>();
    const visitedUnnamedGroups: THREE.Group[] = [];
    const instanceLocalMat = new THREE.Matrix4();
    const instanceWorldMat = new THREE.Matrix4();
    const instanceColorScratch = new THREE.Color();
    const emissiveColorScratch = new THREE.Color();

    const collectEligible = (node: THREE.Object3D): void => {
      for (const child of node.children) {
        if (excluded.has(child)) continue;
        if (
          child.userData?.sharedTemplateResource ||
          child.userData?.isHitProxy ||
          child.userData?.hitProxy ||
          child.userData?.isBoundsProxy
        ) {
          continue;
        }
        if (child instanceof THREE.InstancedMesh) {
          // Flatten unnamed static flat-color InstancedMeshes into vertex-color static batches
          // (named InstancedMeshes like ergonomic-chairs-* and workstation-monitor-* stay intact).
          if (child.name || Array.isArray(child.material) || !child.material) continue;
          const instMat = child.material;
          if (!isVertexColorBatchableStandardMaterial(instMat)) continue;
          const vcKey = getVertexColorPbrBucketKey(
            instMat,
            child.castShadow,
            child.receiveShadow,
            child.renderOrder,
          );
          let vcList = vertexColorBuckets.get(vcKey);
          if (!vcList) {
            vcList = [];
            vertexColorBuckets.set(vcKey, vcList);
          }
          vcList.push({ mesh: child, parent: node });
          continue;
        }
        if (child instanceof THREE.Mesh) {
          if (Array.isArray(child.material) || !child.material) {
            continue;
          }
          const mat = child.material;
          if (isVertexColorBatchableStandardMaterial(mat)) {
            const vcKey = getVertexColorPbrBucketKey(
              mat,
              child.castShadow,
              child.receiveShadow,
              child.renderOrder,
            );
            let vcList = vertexColorBuckets.get(vcKey);
            if (!vcList) {
              vcList = [];
              vertexColorBuckets.set(vcKey, vcList);
            }
            vcList.push({ mesh: child, parent: node });
            continue;
          }
          const stateKey = `${child.castShadow ? 1 : 0}|${child.receiveShadow ? 1 : 0}|${child.renderOrder}`;
          let byState = bucketsByMat.get(mat);
          if (!byState) {
            byState = new Map<string, MergeEntry[]>();
            bucketsByMat.set(mat, byState);
          }
          let list = byState.get(stateKey);
          if (!list) {
            list = [];
            byState.set(stateKey, list);
          }
          list.push({ mesh: child, parent: node });
        } else if (child instanceof THREE.Group) {
          if (!child.name) {
            visitedUnnamedGroups.push(child);
          }
          collectEligible(child);
        }
      }
    };

    collectEligible(container);

    const finalizeMergedBucket = (
      entries: MergeEntry[],
      targetMaterial: THREE.Material,
      includeUv: boolean,
      useVertexColors: boolean,
      bakeEmissiveLed = false,
    ): void => {
      if (entries.length < 2) return;
      const firstMesh = entries[0].mesh;
      const bucketCastShadow = firstMesh.castShadow;
      const bucketReceiveShadow = firstMesh.receiveShadow;
      const bucketRenderOrder = firstMesh.renderOrder;
      const prepared: THREE.BufferGeometry[] = [];
      for (const { mesh } of entries) {
        const stdMat = mesh.material as THREE.MeshStandardMaterial;
        if (mesh instanceof THREE.InstancedMesh) {
          for (let idx = 0; idx < mesh.count; idx += 1) {
            mesh.getMatrixAt(idx, instanceLocalMat);
            instanceWorldMat.multiplyMatrices(mesh.matrixWorld, instanceLocalMat);
            localMat.multiplyMatrices(containerInvMatrix, instanceWorldMat);
            let bakedColor: THREE.Color | null = null;
            if (useVertexColors) {
              if (bakeEmissiveLed) {
                emissiveColorScratch.copy(stdMat.emissive).multiplyScalar(stdMat.emissiveIntensity);
                bakedColor = emissiveColorScratch;
              } else {
                instanceColorScratch.copy(stdMat.color);
                if (mesh.instanceColor) {
                  mesh.getColorAt(idx, emissiveColorScratch);
                  instanceColorScratch.multiply(emissiveColorScratch);
                }
                bakedColor = instanceColorScratch;
              }
            }
            prepared.push(normalizeForStaticMerge(mesh.geometry, localMat, includeUv, bakedColor));
          }
          continue;
        }
        localMat.multiplyMatrices(containerInvMatrix, mesh.matrixWorld);
        let meshColor: THREE.Color | null = null;
        if (useVertexColors) {
          if (bakeEmissiveLed) {
            emissiveColorScratch.copy(stdMat.emissive).multiplyScalar(stdMat.emissiveIntensity);
            meshColor = emissiveColorScratch;
          } else {
            meshColor = stdMat.color;
          }
        }
        prepared.push(normalizeForStaticMerge(mesh.geometry, localMat, includeUv, meshColor));
      }
      const merged = mergeGeometries(prepared, false);
      prepared.forEach((g) => g.dispose());
      if (!merged) return;

      for (const { mesh, parent } of entries) {
        if (mesh.name) {
          // Preserve non-rendering bounding proxy so named layout & geometry checks remain intact
          // while WebGLRenderer skips visible=false meshes completely (0 draw calls, 0 shadow passes).
          mesh.visible = false;
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          mesh.userData.isBoundsProxy = true;
        } else {
          parent.remove(mesh);
        }
      }
      const mergedMesh = new THREE.Mesh(trackGeo(merged), targetMaterial);
      mergedMesh.castShadow = bucketCastShadow;
      mergedMesh.receiveShadow = bucketReceiveShadow;
      mergedMesh.renderOrder = bucketRenderOrder;
      container.add(mergedMesh);
    };

    // 6a. Merge compatible untextured opaque MeshStandardMaterial buckets via baked vertex colors
    for (const [vcKey, entries] of vertexColorBuckets.entries()) {
      if (entries.length < 2) continue;
      const firstMat = entries[0].mesh.material as THREE.MeshStandardMaterial;
      const isLedBucket = vcKey.startsWith('vc-led|');
      const hasInstanceColors = entries.some(
        ({ mesh }) => mesh instanceof THREE.InstancedMesh && Boolean(mesh.instanceColor),
      );
      const hasDistinctMaterials = entries.some(({ mesh }) => mesh.material !== firstMat);
      if (!hasDistinctMaterials && !hasInstanceColors && !isLedBucket) {
        finalizeMergedBucket(entries, firstMat, false, false, false);
        continue;
      }

      if (isLedBucket) {
        const sharedLedMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            vertexColors: true,
            fog: firstMat.fog,
            toneMapped: firstMat.toneMapped,
          }),
        );
        finalizeMergedBucket(entries, sharedLedMat, false, true, true);
        continue;
      }

      let roughnessSum = 0;
      let metalnessSum = 0;
      for (const { mesh } of entries) {
        const m = mesh.material as THREE.MeshStandardMaterial;
        roughnessSum += m.roughness;
        metalnessSum += m.metalness;
      }
      const sharedVcMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: roughnessSum / entries.length,
          metalness: metalnessSum / entries.length,
          emissive: firstMat.emissive.clone(),
          emissiveIntensity: firstMat.emissiveIntensity,
          side: firstMat.side,
          envMapIntensity: firstMat.envMapIntensity,
          polygonOffset: firstMat.polygonOffset,
          polygonOffsetFactor: firstMat.polygonOffsetFactor,
          polygonOffsetUnits: firstMat.polygonOffsetUnits,
          fog: firstMat.fog,
          toneMapped: firstMat.toneMapped,
          dithering: firstMat.dithering,
        }),
      );
      finalizeMergedBucket(entries, sharedVcMat, false, true, false);
    }

    // 6b. Merge remaining exact-material buckets (textured, transparent, emissive-animated, etc.)
    for (const [mat, byState] of bucketsByMat.entries()) {
      for (const entries of byState.values()) {
        if (entries.length < 2) continue;
        const includeUv = entries.some(({ mesh }) =>
          Boolean(mesh.geometry.getAttribute('uv')),
        );
        finalizeMergedBucket(entries, mat, includeUv, false);
      }
    }

    // Remove unnamed sub-groups whose static meshes were all merged into the container
    for (let i = visitedUnnamedGroups.length - 1; i >= 0; i--) {
      const grp = visitedUnnamedGroups[i];
      if (grp.children.length === 0 && grp.parent) {
        grp.parent.remove(grp);
      }
    }
  };

  // Merge procedural fallback groups internally (preserving independent GLB visibility swaps)
  const emptyExcluded = new Set<THREE.Object3D>();
  mergeStaticMeshesByMaterial(proceduralFloorPlantsGroup, emptyExcluded);
  mergeStaticMeshesByMaterial(proceduralDividerPlantsGroup, emptyExcluded);
  mergeStaticMeshesByMaterial(proceduralMeetingChairsGroup, emptyExcluded);
  mergeStaticMeshesByMaterial(proceduralSofaGroup, emptyExcluded);

  // Merge all remaining static meshes (including named architectural/desk meshes) across root
  mergeStaticMeshesByMaterial(root);

  // Freeze static world transforms so Three.js skips per-frame matrix recomputation on static nodes,
  // while keeping matrixAutoUpdate = true on actively animated subtrees.
  freezeStaticMatrices(root, new Set<THREE.Object3D>([
    holoRingMesh,
    serverLeds,
    environmentalLife.root,
  ]));

  const tempColor = new THREE.Color();
  const LED_UPDATE_INTERVAL_SEC = 1 / 12; // Throttled to ~12 Hz to keep RAF loop lean
  let lastLedUpdateSec = -1;

  return {
    root,
    serverLeds,
    serverLedColors,
    entranceGlowMat,
    holoRingMesh,
    environmentalLife,
    proceduralPlants,
    proceduralKeyboards,
    interactivePropMeshes,
    updateAmbient(
      elapsedSec: number,
      isEntranceActive: boolean,
      isHoloActive: boolean,
      reducedMotion = false,
    ) {
      // Gentle, flicker-free status breathing on server rack LEDs (throttled to ~12 Hz; uploaded once under reducedMotion)
      if (
        lastLedUpdateSec < 0 ||
        (!reducedMotion &&
          Math.abs(elapsedSec - lastLedUpdateSec) >= LED_UPDATE_INTERVAL_SEC)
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

      // Subtle warm desk-lamp, lounge reading-lamp & New Year fairy-light breathing glow (0 extra draw calls)
      amberLedMat.emissiveIntensity = reducedMotion
        ? 1.85
        : 1.85 + Math.sin(elapsedSec * 0.85) * 0.12;
      fairyBulbMat.emissiveIntensity = reducedMotion
        ? 1.55
        : 1.55 + Math.sin(elapsedSec * 1.35) * 0.2;
      festiveCrimsonMat.emissiveIntensity = reducedMotion
        ? 0.78
        : 0.78 + Math.sin(elapsedSec * 0.95) * 0.08;

      holoRingMesh.visible = isHoloActive;
      if (isHoloActive) {
        const s = 1 + Math.sin(elapsedSec * 2.5) * 0.08;
        holoRingMesh.scale.set(s, s, 1);
      }

      // Update coffee steam wisps, sunlit dust motes & real-time local wall clock (zero-alloc)
      environmentalLife.update(elapsedSec, reducedMotion);
    },
    async upgradeFurnitureWithGlbs(signal?: AbortSignal): Promise<FurnitureGlbUpgradeResult> {
      return upgradeFurnitureWithGlbs({
        glbUpgradeRoot,
        proceduralSofaGroup,
        proceduralPlants,
        proceduralMeetingChairs,
        proceduralKeyboards,
        isDisposed: () => isDisposed,
        signal,
      });
    },
    dispose() {
      isDisposed = true;
      environmentalLife.dispose();
      disposeObject3DResources(glbUpgradeRoot);
      slatInstanced.dispose();
      canopyInstanced.dispose();
      claraFlutes.dispose();
      serverLeds.dispose();
      ownedInstancedMeshes.forEach((im) => im.dispose());
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      ownedTextures.forEach((t) => t.dispose());
    },
  };
}
