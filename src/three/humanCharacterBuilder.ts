import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { HumanRoleKey } from '../components/HumanCharacter3D';
import type { CharacterPoseType } from './officeLayout';

/**
 * Strict physiological joint limits (radians) ensuring zero joint distortion,
 * inversion, detachment, or unnatural twisting.
 */
export const JOINT_LIMITS = {
  hipPitchMin: -1.55,
  hipPitchMax: 0.9,
  kneePitchMin: 0.0,
  kneePitchMax: 1.62,
  shoulderPitchMin: -1.45,
  shoulderPitchMax: 0.9,
  elbowPitchMin: -2.05,
  elbowPitchMax: 0.0,
  spinePitchMin: -0.22,
  spinePitchMax: 0.22,
} as const;

export function clampJoint(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Frame-rate-independent exponential damping: converges smoothly regardless of FPS (30/60/120Hz).
 */
export function expDamp(current: number, target: number, lambda: number, dt: number): number {
  const clampedDt = Math.max(0, Math.min(dt, 0.1));
  if (clampedDt === 0 || lambda <= 0) return current;
  const alpha = 1 - Math.exp(-lambda * clampedDt);
  return current + (target - current) * alpha;
}

/**
 * Hermite cubic smoothstep easing in [0, 1].
 */
export function smoothstep(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

function hashCharacterSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

interface RoleAppearance {
  skinColor: number;
  hairColor: number;
  topColor: number;
  sleeveColor?: number;
  underShirtColor?: number;
  cuffColor?: number;
  trimColor?: number;
  bottomColor: number;
  shoeColor: number;
  midsoleColor?: number;
  accentColor: number;
  heightScale: number;
  build: 'slim' | 'standard' | 'athletic';
  fabricRoughness: number;
  hairStyle:
    | 'wavy_long'
    | 'chic_artist_waves'
    | 'short_neat'
    | 'bob'
    | 'curly'
    | 'ponytail'
    | 'reception_updo'
    | 'cap'
    | 'hardhat';
  outfitLayer?: 'blazer' | 'cropped_jacket' | 'hoodie' | 'vest' | 'blouse' | 'tactical' | 'sweater';
  prop: 'tablet' | 'headset' | 'clipboard' | 'scarf' | 'badge' | 'magnifier' | 'none';
  hasGlasses?: boolean;
  isSkirt?: boolean;
  isStylizedFeminine?: boolean;
}

const ROLE_APPEARANCES: Record<HumanRoleKey, RoleAppearance> = {
  clara: {
    skinColor: 0xf1c6a8,
    hairColor: 0x6b4226,
    topColor: 0xf6f8fc, // Crisp tailored white collared blouse
    cuffColor: 0xe2e8f0,
    trimColor: 0xcbd5e1,
    bottomColor: 0x18253a, // Tailored navy pencil skirt
    shoeColor: 0x111827,
    midsoleColor: 0x1e293b,
    accentColor: 0x22d3ee,
    heightScale: 0.97,
    build: 'slim',
    fabricRoughness: 0.66,
    hairStyle: 'wavy_long',
    outfitLayer: 'blouse',
    prop: 'tablet',
    isSkirt: true,
  },
  pm: {
    skinColor: 0xecc0a0,
    hairColor: 0x1c1e26,
    topColor: 0x1c3a63, // Smart tailored navy blazer
    underShirtColor: 0xf4f7fb, // Crisp white crew-neck tee
    cuffColor: 0x162f52,
    trimColor: 0xe2e8f0, // Subtle pocket square / lapel highlight
    bottomColor: 0x222a38,
    shoeColor: 0xe8edf4,
    midsoleColor: 0xf8fafc,
    accentColor: 0x8b5cf6,
    heightScale: 1.02,
    build: 'standard',
    fabricRoughness: 0.7,
    hairStyle: 'short_neat',
    outfitLayer: 'blazer',
    prop: 'tablet',
  },
  'dev-lead': {
    skinColor: 0xe8b996,
    hairColor: 0x181a20,
    topColor: 0x1d354f, // Tech zip hoodie
    underShirtColor: 0x334155,
    cuffColor: 0x15283d,
    trimColor: 0x38bdf8,
    bottomColor: 0x1b222e,
    shoeColor: 0x2d3748,
    midsoleColor: 0xcbd5e1,
    accentColor: 0x22d3ee,
    heightScale: 1.03,
    build: 'athletic',
    fabricRoughness: 0.84,
    hairStyle: 'short_neat',
    outfitLayer: 'hoodie',
    prop: 'headset',
    hasGlasses: true,
  },
  'qa-lead': {
    skinColor: 0xebc1a2,
    hairColor: 0x23252c,
    topColor: 0x29364a, // Textured slate knit vest
    sleeveColor: 0xf1f5f9, // Crisp white dress shirt sleeves
    underShirtColor: 0xf1f5f9,
    cuffColor: 0xe2e8f0,
    trimColor: 0x1e293b,
    bottomColor: 0x1b2430,
    shoeColor: 0x1f2937,
    midsoleColor: 0x334155,
    accentColor: 0x34d399,
    heightScale: 1.0,
    build: 'standard',
    fabricRoughness: 0.85,
    hairStyle: 'hardhat', // Iconic yellow QA safety helmet matching reference
    outfitLayer: 'vest',
    prop: 'clipboard',
    hasGlasses: true,
  },
  artist: {
    skinColor: 0xf6d1b8, // Warm radiant porcelain complexion
    hairColor: 0x7d452a, // Warm caramel-chestnut layered waves
    topColor: 0xd9467a, // Chic dusty-rose / magenta-coral cropped studio jacket
    sleeveColor: 0xd9467a,
    underShirtColor: 0xfff5ec, // Soft cream ribbed knit top
    cuffColor: 0xbe3466,
    trimColor: 0xf9a8d4, // Rose-gold / soft blush trim
    bottomColor: 0x261d34, // High-waisted plum-charcoal tailored skirt
    shoeColor: 0x271e30, // Sleek dark plum ankle boots
    midsoleColor: 0xf8fafc,
    accentColor: 0xf472b6, // Creative rose-magenta studio accent
    heightScale: 0.96,
    build: 'slim',
    fabricRoughness: 0.62,
    hairStyle: 'chic_artist_waves',
    outfitLayer: 'cropped_jacket',
    prop: 'none',
    isSkirt: true,
    isStylizedFeminine: true,
  },
  a11y: {
    skinColor: 0xe6b594,
    hairColor: 0x2a1f1a,
    topColor: 0x136369, // Cozy matte deep-teal knit sweater
    cuffColor: 0x0f5157,
    trimColor: 0x22a6b3,
    bottomColor: 0x1d2532,
    shoeColor: 0x1e293b,
    midsoleColor: 0x94a3b8,
    accentColor: 0x22d3ee,
    heightScale: 0.99,
    build: 'standard',
    fabricRoughness: 0.88,
    hairStyle: 'curly',
    outfitLayer: 'sweater',
    prop: 'scarf',
    hasGlasses: true,
  },
  perf: {
    skinColor: 0xf2c8aa,
    hairColor: 0x1b1d24,
    topColor: 0x232e3f, // Tailored charcoal blazer
    underShirtColor: 0x0f172a, // Sleek dark mock-neck
    cuffColor: 0x1b2433,
    trimColor: 0x94a3b8,
    bottomColor: 0x94a3b8, // Light grey tailored trousers
    shoeColor: 0xe2e8f0,
    midsoleColor: 0xf8fafc,
    accentColor: 0x22d3ee,
    heightScale: 0.96,
    build: 'slim',
    fabricRoughness: 0.68,
    hairStyle: 'bob',
    outfitLayer: 'blazer',
    prop: 'none',
  },
  sec: {
    skinColor: 0xf4ccb2, // Warm natural fair complexion
    hairColor: 0x3b2316, // Rich chestnut-espresso hair
    topColor: 0x1e3352, // Tailored front-desk navy blazer
    underShirtColor: 0xf8fafc, // Crisp ivory silk blouse underneath
    cuffColor: 0x162742,
    trimColor: 0xf59e0b, // Refined warm gold lapel & scarf trim
    bottomColor: 0x152238, // Tailored navy pencil skirt
    shoeColor: 0x111827,
    midsoleColor: 0x1e293b,
    accentColor: 0xf59e0b,
    heightScale: 0.96,
    build: 'slim',
    fabricRoughness: 0.62,
    hairStyle: 'reception_updo',
    outfitLayer: 'blazer',
    prop: 'badge',
    isSkirt: true,
  },
  'dev-eng': {
    skinColor: 0xf0c7aa,
    hairColor: 0x3b2a20,
    topColor: 0x64748b, // Casual heather-grey pullover hoodie
    cuffColor: 0x475569,
    trimColor: 0x94a3b8,
    bottomColor: 0x1e293b,
    shoeColor: 0xdbeafe,
    midsoleColor: 0xf8fafc,
    accentColor: 0x38bdf8,
    heightScale: 0.96,
    build: 'slim',
    fabricRoughness: 0.86,
    hairStyle: 'ponytail',
    outfitLayer: 'hoodie',
    prop: 'none',
  },
  'qa-eng': {
    skinColor: 0xe8b896,
    hairColor: 0x1e1f26,
    topColor: 0x333d4d, // Dark charcoal crew pullover
    underShirtColor: 0xe2e8f0, // Subtle crisp shirt collar peeking at neckline
    cuffColor: 0x262f3d,
    trimColor: 0x475569,
    bottomColor: 0x1c2430,
    shoeColor: 0x111827,
    midsoleColor: 0x475569,
    accentColor: 0x34d399,
    heightScale: 1.0,
    build: 'standard',
    fabricRoughness: 0.84,
    hairStyle: 'short_neat',
    outfitLayer: 'sweater',
    prop: 'magnifier', // Held magnifying glass matching reference
    hasGlasses: true,
  },
  ops: {
    skinColor: 0xe4b595,
    hairColor: 0x202229,
    topColor: 0x384152, // Utility dark zip jacket/hoodie
    underShirtColor: 0x1e293b,
    cuffColor: 0x272e3b,
    trimColor: 0xf59e0b, // Warm amber utility trim
    bottomColor: 0x1c222e,
    shoeColor: 0x292524,
    midsoleColor: 0x44403c,
    accentColor: 0xf59e0b,
    heightScale: 1.02,
    build: 'athletic',
    fabricRoughness: 0.78,
    hairStyle: 'short_neat',
    outfitLayer: 'hoodie',
    prop: 'headset',
  },
};

export interface ArticulatedHumanRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  spine: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  selectionRing: THREE.Mesh;
  syncPulseRing: THREE.Mesh | null;
  headWorldAnchor: THREE.Object3D;
  coffeeMug: THREE.Group;
  /** Runtime animation state */
  stridePhase: number;
  microSeed: number;
  walkWeight: number;
  sitWeight: number;
  standingPelvisY: number;
  role: HumanRoleKey;
  dispose: () => void;
}

// ============================================================================
// Module-Level Shared Resource Pool (Never Disposed by Individual Rigs)
// ============================================================================

interface SharedProceduralCharResources {
  shadowDiscGeo: THREE.CircleGeometry;
  shadowDiscMat: THREE.MeshBasicMaterial;
  selectionRingGeo: THREE.RingGeometry;
  syncPulseRingGeo: THREE.RingGeometry;
  matteMergedMat: THREE.MeshStandardMaterial;
  metallicMergedMat: THREE.MeshStandardMaterial;
  coffeeMugGeo: THREE.BufferGeometry;
  coffeeMugMat: THREE.MeshStandardMaterial;
}

let sharedCharPool: SharedProceduralCharResources | null = null;

function prepareGeometryForMerge(
  source: THREE.BufferGeometry,
  localMatrix: THREE.Matrix4,
  vertexColor: THREE.Color | null,
): THREE.BufferGeometry {
  const geo = source.index ? source.toNonIndexed() : source.clone();
  geo.applyMatrix4(localMatrix);

  // Normalize attributes so all primitives (Box, Cylinder, Sphere, Capsule, Torus, Cone, Dodecahedron)
  // have matching position + normal (+ optional color) attributes and never fail mergeGeometries.
  for (const attrName of Object.keys(geo.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal') {
      geo.deleteAttribute(attrName);
    }
  }
  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }

  if (vertexColor) {
    const posAttr = geo.getAttribute('position');
    const colors = new Float32Array(posAttr.count * 3);
    const r = vertexColor.r;
    const g = vertexColor.g;
    const b = vertexColor.b;
    for (let i = 0; i < posAttr.count; i++) {
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  return geo;
}

function getSharedCharPool(): SharedProceduralCharResources {
  if (sharedCharPool) return sharedCharPool;

  // Build one shared unit-scale merged coffee mug geometry (body + coffee + handle)
  const mugBodyRaw = new THREE.CylinderGeometry(0.036, 0.032, 0.082, 12);
  const mugCoffeeRaw = new THREE.CylinderGeometry(0.031, 0.031, 0.008, 10);
  const mugHandleRaw = new THREE.TorusGeometry(0.022, 0.006, 6, 10, Math.PI);
  const mIdent = new THREE.Matrix4();
  const mCoffee = new THREE.Matrix4().makeTranslation(0, 0.036, 0);
  const mHandle = new THREE.Matrix4()
    .makeTranslation(0.036, 0, 0)
    .multiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 2));

  const mugParts = [
    prepareGeometryForMerge(mugBodyRaw, mIdent, new THREE.Color(0xf1f5f9)),
    prepareGeometryForMerge(mugCoffeeRaw, mCoffee, new THREE.Color(0x3b2314)),
    prepareGeometryForMerge(mugHandleRaw, mHandle, new THREE.Color(0xe2e8f0)),
  ];
  const mergedMug = mergeGeometries(mugParts, false);
  mugBodyRaw.dispose();
  mugCoffeeRaw.dispose();
  mugHandleRaw.dispose();
  mugParts.forEach((g) => g.dispose());

  sharedCharPool = {
    shadowDiscGeo: new THREE.CircleGeometry(0.32, 20),
    shadowDiscMat: new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    selectionRingGeo: new THREE.RingGeometry(0.36, 0.44, 28),
    syncPulseRingGeo: new THREE.RingGeometry(0.42, 0.49, 32),
    matteMergedMat: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.68,
      metalness: 0.05,
    }),
    metallicMergedMat: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.25,
      metalness: 0.8,
    }),
    coffeeMugGeo: mergedMug ?? new THREE.CylinderGeometry(0.036, 0.032, 0.082, 12),
    coffeeMugMat: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.32,
      metalness: 0.08,
    }),
  };

  return sharedCharPool;
}

/**
 * Merges all static direct-child `THREE.Mesh` objects inside an articulated bone group
 * into 1–2 vertex-colored draw calls (matte + optional metallic, plus any transparent/emissive
 * detail bucket) while leaving child bone groups and runtime-toggled props untouched.
 */
function mergeStaticBoneGroup(
  group: THREE.Group,
  pool: SharedProceduralCharResources,
  ownedGeometries: THREE.BufferGeometry[],
  ownedMaterials: THREE.Material[],
  userData: Record<string, unknown>,
  shadowOpts: { castShadow: boolean; receiveShadow?: boolean },
): void {
  const staticMeshes: THREE.Mesh[] = [];
  for (const child of group.children) {
    if (child instanceof THREE.Mesh) {
      staticMeshes.push(child);
    }
  }
  if (staticMeshes.length === 0) return;

  const matteGeos: THREE.BufferGeometry[] = [];
  const metallicGeos: THREE.BufferGeometry[] = [];
  const specialBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>();

  for (const mesh of staticMeshes) {
    mesh.updateMatrix();
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!mat) continue;

    const isTransparent = Boolean(mat.transparent);
    const isEmissive =
      mat instanceof THREE.MeshStandardMaterial &&
      mat.emissiveIntensity > 0.01 &&
      (mat.emissive.r > 0 || mat.emissive.g > 0 || mat.emissive.b > 0);

    if (isTransparent || isEmissive) {
      let list = specialBuckets.get(mat);
      if (!list) {
        list = [];
        specialBuckets.set(mat, list);
      }
      list.push(prepareGeometryForMerge(mesh.geometry, mesh.matrix, null));
    } else if (mat instanceof THREE.MeshStandardMaterial && mat.metalness >= 0.5) {
      metallicGeos.push(prepareGeometryForMerge(mesh.geometry, mesh.matrix, mat.color));
    } else {
      const color =
        mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshBasicMaterial
          ? mat.color
          : new THREE.Color(0xffffff);
      matteGeos.push(prepareGeometryForMerge(mesh.geometry, mesh.matrix, color));
    }

    group.remove(mesh);
  }

  if (matteGeos.length > 0) {
    const merged = mergeGeometries(matteGeos, false);
    matteGeos.forEach((g) => g.dispose());
    if (merged) {
      ownedGeometries.push(merged);
      const mergedMesh = new THREE.Mesh(merged, pool.matteMergedMat);
      mergedMesh.castShadow = shadowOpts.castShadow;
      mergedMesh.receiveShadow = Boolean(shadowOpts.receiveShadow);
      mergedMesh.userData = { ...userData };
      group.add(mergedMesh);
    }
  }

  if (metallicGeos.length > 0) {
    const merged = mergeGeometries(metallicGeos, false);
    metallicGeos.forEach((g) => g.dispose());
    if (merged) {
      ownedGeometries.push(merged);
      const mergedMesh = new THREE.Mesh(merged, pool.metallicMergedMat);
      mergedMesh.castShadow = false;
      mergedMesh.receiveShadow = false;
      mergedMesh.userData = { ...userData };
      group.add(mergedMesh);
    }
  }

  for (const [mat, geos] of specialBuckets.entries()) {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (merged) {
      ownedGeometries.push(merged);
      ownedMaterials.push(mat);
      const mergedMesh = new THREE.Mesh(merged, mat);
      mergedMesh.castShadow = false;
      mergedMesh.receiveShadow = false;
      mergedMesh.userData = { ...userData };
      group.add(mergedMesh);
    }
  }
}

/**
 * Builds a semi-realistic 3D articulated human character with 7–7.5 head-to-body ratio,
 * clean anatomical silhouettes, spherical joint caps (zero detachment), and feet grounded at y = 0.
 */
export function buildArticulatedHuman(
  characterId: string,
  kind: 'permanent' | 'temp' | 'ambient',
  role: HumanRoleKey,
): ArticulatedHumanRig {
  const cfg = ROLE_APPEARANCES[role];
  const s = cfg.heightScale;
  const pool = getSharedCharPool();

  // Temporary unmerged geometries & materials disposed immediately after bone-group merging
  const tempGeometries: THREE.BufferGeometry[] = [];
  const tempMaterials: THREE.Material[] = [];
  // Character-owned merged geometries & ring/special materials disposed on rig.dispose()
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    tempGeometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    tempMaterials.push(m);
    return m;
  };
  const trackOwnedMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m);
    return m;
  };

  const skinMat = trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.skinColor, roughness: 0.62, metalness: 0.02 }),
  );
  const hairMat = trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.hairColor, roughness: 0.58, metalness: 0.08 }),
  );
  const topMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: cfg.topColor,
      roughness: cfg.fabricRoughness,
      metalness: 0.05,
    }),
  );
  const sleeveMat = cfg.sleeveColor
    ? trackMat(
        new THREE.MeshStandardMaterial({
          color: cfg.sleeveColor,
          roughness: 0.66,
          metalness: 0.04,
        }),
      )
    : topMat;
  const cuffMat = cfg.cuffColor
    ? trackMat(
        new THREE.MeshStandardMaterial({
          color: cfg.cuffColor,
          roughness: Math.min(0.92, cfg.fabricRoughness + 0.06),
          metalness: 0.05,
        }),
      )
    : sleeveMat;
  const underShirtMat = cfg.underShirtColor
    ? trackMat(
        new THREE.MeshStandardMaterial({
          color: cfg.underShirtColor,
          roughness: 0.66,
          metalness: 0.04,
        }),
      )
    : null;
  const trimMat = cfg.trimColor
    ? trackMat(
        new THREE.MeshStandardMaterial({
          color: cfg.trimColor,
          roughness: 0.52,
          metalness: 0.14,
        }),
      )
    : topMat;
  const bottomMat = trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.bottomColor, roughness: 0.78, metalness: 0.05 }),
  );
  const shoeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.shoeColor, roughness: 0.42, metalness: 0.14 }),
  );
  const midsoleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: cfg.midsoleColor ?? 0x1e293b,
      roughness: 0.62,
      metalness: 0.06,
    }),
  );
  const soleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.84, metalness: 0.08 }),
  );
  const accentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: cfg.accentColor,
      emissive: cfg.accentColor,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    }),
  );

  // Subtle build tailoring multipliers (slim / standard / athletic) for natural human variety
  const shoulderWScale =
    cfg.build === 'athletic' ? 1.06 : cfg.build === 'slim' ? 0.92 : 1.0;
  const waistWScale =
    cfg.build === 'athletic' ? 1.02 : cfg.build === 'slim' ? 0.89 : 0.98;
  const hipWScale =
    cfg.build === 'slim' ? 0.96 : cfg.build === 'athletic' ? 1.02 : 1.0;

  // Dimensions (standing height ~1.72m * s, head height ~0.23m * s -> 7.47 head-to-body ratio)
  const thighLen = 0.43 * s;
  const shinLen = 0.43 * s;
  const footH = 0.06 * s;
  const standingPelvisY = thighLen + shinLen + footH; // ~0.92m * s

  const root = new THREE.Group();
  root.name = `human-${characterId}`;
  root.userData = { characterId, kind, role };

  // Soft contact shadow disc grounded cleanly above floor (0.00) and rugs (0.014) — pooled across all rigs
  const shadowDisc = new THREE.Mesh(pool.shadowDiscGeo, pool.shadowDiscMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.02;
  shadowDisc.renderOrder = 1;
  root.add(shadowDisc);

  // Selection ring on floor (shared ring geometry, character-owned accent material)
  const selectionRing = new THREE.Mesh(
    pool.selectionRingGeo,
    trackOwnedMat(
      new THREE.MeshBasicMaterial({
        color: cfg.accentColor,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    ),
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.026;
  selectionRing.renderOrder = 2;
  selectionRing.visible = false;
  root.add(selectionRing);

  // Clara sync pulse ring (shared ring geometry, Clara-owned animated-opacity material)
  let syncPulseRing: THREE.Mesh | null = null;
  if (role === 'clara') {
    syncPulseRing = new THREE.Mesh(
      pool.syncPulseRingGeo,
      trackOwnedMat(
        new THREE.MeshBasicMaterial({
          color: 0x22d3ee,
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
        }),
      ),
    );
    syncPulseRing.rotation.x = -Math.PI / 2;
    syncPulseRing.position.y = 0.03;
    syncPulseRing.renderOrder = 3;
    root.add(syncPulseRing);
  }

  // Pelvis root (contoured waist-to-hip silhouette)
  const pelvis = new THREE.Group();
  pelvis.position.y = standingPelvisY;
  root.add(pelvis);

  const pelvisMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.146 * s * waistWScale, 0.164 * s * hipWScale, 0.175 * s, 16)),
    bottomMat,
  );
  pelvisMesh.scale.set(1.14, 1, 0.8);
  pelvisMesh.castShadow = true;
  pelvis.add(pelvisMesh);

  // Subtle belt / waistband detail + metallic buckle
  const beltMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.15 * s * waistWScale, 0.152 * s * waistWScale, 0.036 * s, 16)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.38, metalness: 0.38 })),
  );
  beltMesh.scale.set(1.15, 1, 0.82);
  beltMesh.position.y = 0.072 * s;
  pelvis.add(beltMesh);

  if (cfg.outfitLayer === 'tactical' || cfg.outfitLayer === 'blouse' || cfg.outfitLayer === 'blazer') {
    const buckle = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.044 * s, 0.03 * s, 0.016 * s)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xdbe4f0, roughness: 0.22, metalness: 0.88 })),
    );
    buckle.position.set(0, 0.072 * s, 0.128 * s * waistWScale);
    pelvis.add(buckle);
  }

  // Subtle tailored blazer / tactical jacket hem draping over upper hips
  if (cfg.outfitLayer === 'blazer' || cfg.outfitLayer === 'tactical') {
    const jacketHem = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.154 * s * waistWScale, 0.17 * s * hipWScale, 0.125 * s, 16, 1, true)),
      topMat,
    );
    jacketHem.scale.set(1.16, 1, 0.83);
    jacketHem.position.y = 0.025 * s;
    jacketHem.castShadow = true;
    pelvis.add(jacketHem);
  }

  // Tactical side radio pouch on Security utility belt
  if (cfg.outfitLayer === 'tactical') {
    const pouch = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.042 * s, 0.072 * s, 0.056 * s)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.55, metalness: 0.2 })),
    );
    pouch.position.set(-0.175 * s * hipWScale, 0.055 * s, 0.02 * s);
    pelvis.add(pouch);
  }

  // Optional tailored high-waist pencil skirt for Clara
  if (cfg.isSkirt) {
    const skirt = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.156 * s * hipWScale, 0.148 * s * hipWScale, 0.37 * s, 16)),
      bottomMat,
    );
    skirt.scale.set(1.12, 1, 0.82);
    skirt.position.y = -0.155 * s;
    skirt.castShadow = true;
    pelvis.add(skirt);
    const skirtHem = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.146 * s * hipWScale, 0.008 * s, 6, 18)),
      bottomMat,
    );
    skirtHem.rotation.x = Math.PI / 2;
    skirtHem.scale.set(1.12, 0.82, 1);
    skirtHem.position.y = -0.335 * s;
    pelvis.add(skirtHem);
  }

  // Spine & Sculpted Chest (two-tier waist-to-chest taper + rounded clavicle/shoulder yoke)
  const spine = new THREE.Group();
  spine.position.y = 0.08 * s;
  pelvis.add(spine);

  const lowerTorso = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.16 * s * waistWScale, 0.144 * s * waistWScale, 0.21 * s, 16)),
    topMat,
  );
  lowerTorso.scale.set(1.14, 1, 0.77);
  lowerTorso.position.y = 0.105 * s;
  lowerTorso.castShadow = true;
  lowerTorso.receiveShadow = true;
  spine.add(lowerTorso);

  const upperChest = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.184 * s * shoulderWScale, 0.158 * s * waistWScale, 0.24 * s, 16)),
    topMat,
  );
  upperChest.scale.set(1.16, 1, 0.78);
  upperChest.position.y = 0.315 * s;
  upperChest.castShadow = true;
  upperChest.receiveShadow = true;
  spine.add(upperChest);

  // Smooth rounded shoulder/clavicle yoke bridging neck to shoulders (eliminates boxy flat top)
  const shoulderYoke = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.182 * s * shoulderWScale, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55)),
    role === 'ops' ? trimMat : topMat,
  );
  shoulderYoke.scale.set(1.18, 0.38, 0.78);
  shoulderYoke.position.y = 0.415 * s;
  shoulderYoke.castShadow = true;
  spine.add(shoulderYoke);

  // Ribbed hem band for hoodies & knit sweaters
  if (cfg.outfitLayer === 'hoodie' || cfg.outfitLayer === 'sweater') {
    const ribHem = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.148 * s * waistWScale, 0.146 * s * waistWScale, 0.045 * s, 16)),
      cuffMat,
    );
    ribHem.scale.set(1.15, 1, 0.79);
    ribHem.position.y = 0.02 * s;
    spine.add(ribHem);
  }

  // Clean shirt collar / neckline ring
  const collarMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.076 * s, 0.096 * s, 0.052 * s, 14)),
    underShirtMat ?? cuffMat,
  );
  collarMesh.position.y = 0.45 * s;
  spine.add(collarMesh);

  // Layered garment tailoring details by outfitLayer
  if (cfg.outfitLayer === 'blazer' && underShirtMat) {
    // Inner tee/mock-neck front panel + sculpted notched blazer lapels + pocket welt
    const innerFront = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.074 * s, 0.048 * s, 0.36 * s, 10, 1, false, -Math.PI * 0.38, Math.PI * 0.76)),
      underShirtMat,
    );
    innerFront.scale.set(1.25, 1, 0.9);
    innerFront.position.set(0, 0.25 * s, 0.088 * s);
    spine.add(innerFront);

    const lapelGeo = trackGeo(new THREE.BoxGeometry(0.044 * s, 0.25 * s, 0.018 * s));
    for (const side of [-1, 1]) {
      const lapel = new THREE.Mesh(lapelGeo, topMat);
      lapel.position.set(side * 0.068 * s * shoulderWScale, 0.315 * s, 0.136 * s);
      lapel.rotation.z = side * 0.18;
      lapel.rotation.y = side * -0.18;
      spine.add(lapel);
    }
    // Subtle chest pocket welt / pocket square trim
    const pocketWelt = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.046 * s, 0.014 * s, 0.01 * s)),
      trimMat,
    );
    pocketWelt.position.set(0.098 * s * shoulderWScale, 0.32 * s, 0.134 * s);
    spine.add(pocketWelt);
  } else if (cfg.outfitLayer === 'cropped_jacket' && underShirtMat) {
    // Stylish tailored cropped studio jacket over cream ribbed knit top + delicate rose-gold pendant
    const innerTop = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.145 * s * waistWScale, 0.35 * s, 0.022 * s)),
      underShirtMat,
    );
    innerTop.position.set(0, 0.245 * s, 0.126 * s);
    spine.add(innerTop);

    // Cropped open-front jacket lapels framing the cream knit top
    const lapelGeo = trackGeo(new THREE.BoxGeometry(0.068 * s, 0.29 * s, 0.024 * s));
    for (const side of [-1, 1]) {
      const lapel = new THREE.Mesh(lapelGeo, topMat);
      lapel.position.set(side * 0.088 * s * shoulderWScale, 0.275 * s, 0.128 * s);
      lapel.rotation.z = side * -0.09;
      spine.add(lapel);
    }

    // Subtle rose-gold waist belt accent separating cropped jacket & high-waisted skirt
    const roseGoldMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf5b895, roughness: 0.26, metalness: 0.82 }),
    );
    const beltBuckle = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.044 * s, 0.024 * s, 0.016 * s)),
      roseGoldMat,
    );
    beltBuckle.position.set(0, 0.042 * s, 0.126 * s);
    spine.add(beltBuckle);

    // Delicate necklace chain + pearl-rose pendant
    const chain = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.064 * s, 0.0038 * s, 6, 16, Math.PI)),
      roseGoldMat,
    );
    chain.rotation.x = Math.PI * 0.62;
    chain.rotation.z = Math.PI;
    chain.position.set(0, 0.432 * s, 0.072 * s);
    spine.add(chain);

    const pendant = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.01 * s, 8, 8)),
      roseGoldMat,
    );
    pendant.position.set(0, 0.382 * s, 0.135 * s);
    spine.add(pendant);
  } else if (cfg.outfitLayer === 'blouse') {
    // Crisp folded blouse collar flaps + subtle front button placket
    const flapGeo = trackGeo(new THREE.BoxGeometry(0.054 * s, 0.036 * s, 0.014 * s));
    for (const side of [-1, 1]) {
      const flap = new THREE.Mesh(flapGeo, topMat);
      flap.position.set(side * 0.046 * s, 0.432 * s, 0.118 * s);
      flap.rotation.z = side * -0.42;
      flap.rotation.y = side * -0.22;
      spine.add(flap);
    }
    const placket = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.022 * s, 0.34 * s, 0.01 * s)),
      trimMat,
    );
    placket.position.set(0, 0.23 * s, 0.128 * s);
    spine.add(placket);
  } else if (cfg.outfitLayer === 'hoodie') {
    // Plush draped hood resting around upper back collar + drawstrings + kangaroo pocket
    const hoodMesh = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.108 * s, 0.036 * s, 10, 18, Math.PI * 1.2)),
      topMat,
    );
    hoodMesh.rotation.x = Math.PI / 2 + 0.24;
    hoodMesh.rotation.z = Math.PI * 0.9;
    hoodMesh.position.set(0, 0.438 * s, -0.046 * s);
    spine.add(hoodMesh);

    const drawCordGeo = trackGeo(new THREE.CylinderGeometry(0.004 * s, 0.004 * s, 0.11 * s, 6));
    const cordMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.72 }),
    );
    for (const side of [-1, 1]) {
      const cord = new THREE.Mesh(drawCordGeo, cordMat);
      cord.position.set(side * 0.028 * s, 0.365 * s, 0.14 * s);
      cord.rotation.z = side * 0.06;
      spine.add(cord);
    }

    if (role === 'dev-lead' || role === 'ops') {
      const zipLine = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.012 * s, 0.39 * s, 0.012 * s)),
        trackMat(
          new THREE.MeshStandardMaterial({
            color: role === 'ops' ? 0xf59e0b : 0x0f172a,
            roughness: 0.35,
            metalness: 0.65,
          }),
        ),
      );
      zipLine.position.set(0, 0.22 * s, 0.142 * s);
      spine.add(zipLine);
    } else {
      // Pullover kangaroo pocket
      const pocket = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.18 * s * waistWScale, 0.1 * s, 0.018 * s)),
        cuffMat,
      );
      pocket.position.set(0, 0.115 * s, 0.126 * s);
      spine.add(pocket);
    }
  } else if (cfg.outfitLayer === 'vest' && underShirtMat) {
    // Crisp white shirt V-neck + folded collar points over textured knit vest
    const vNeck = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.065 * s, 0.145 * s, 4)),
      underShirtMat,
    );
    vNeck.rotation.x = Math.PI;
    vNeck.scale.set(1.1, 1, 0.35);
    vNeck.position.set(0, 0.375 * s, 0.132 * s);
    spine.add(vNeck);
    const shirtFlapGeo = trackGeo(new THREE.BoxGeometry(0.048 * s, 0.034 * s, 0.014 * s));
    for (const side of [-1, 1]) {
      const sf = new THREE.Mesh(shirtFlapGeo, underShirtMat);
      sf.position.set(side * 0.044 * s, 0.435 * s, 0.12 * s);
      sf.rotation.z = side * -0.38;
      spine.add(sf);
    }
  } else if (cfg.outfitLayer === 'sweater' && underShirtMat) {
    // Subtle crisp shirt collar peeking above crew-neck sweater (QA Eng)
    const peekCollar = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.08 * s, 0.012 * s, 6, 16)),
      underShirtMat,
    );
    peekCollar.rotation.x = Math.PI / 2;
    peekCollar.position.y = 0.468 * s;
    spine.add(peekCollar);
  } else if (cfg.outfitLayer === 'tactical') {
    // Tactical shoulder epaulets + dual chest pocket flaps
    const epauletGeo = trackGeo(new THREE.BoxGeometry(0.082 * s, 0.016 * s, 0.044 * s));
    const pocketFlapGeo = trackGeo(new THREE.BoxGeometry(0.062 * s, 0.022 * s, 0.012 * s));
    for (const side of [-1, 1]) {
      const ep = new THREE.Mesh(epauletGeo, trimMat);
      ep.position.set(side * 0.155 * s * shoulderWScale, 0.45 * s, 0);
      ep.rotation.z = side * -0.1;
      spine.add(ep);

      const pf = new THREE.Mesh(pocketFlapGeo, trimMat);
      pf.position.set(side * 0.088 * s * shoulderWScale, 0.305 * s, 0.138 * s);
      spine.add(pf);
    }
  }

  // Role-specific chest accent / scarf / badge
  if (cfg.prop === 'scarf') {
    const scarfMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x22a6b3, roughness: 0.86, metalness: 0.03 }),
    );
    const scarf = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.104 * s, 0.034 * s, 10, 18)),
      scarfMat,
    );
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 0.44 * s;
    spine.add(scarf);
    // Layered draped front scarf tail
    const scarfTail = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.032 * s, 0.18 * s, 6, 10)),
      scarfMat,
    );
    scarfTail.scale.set(1.05, 1, 0.42);
    scarfTail.position.set(0.058 * s, 0.315 * s, 0.142 * s);
    scarfTail.rotation.z = -0.12;
    spine.add(scarfTail);
  } else if (cfg.prop === 'badge') {
    const badge = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.026 * s, 0.022 * s, 0.012 * s, 6)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.88, roughness: 0.2 })),
    );
    badge.rotation.x = Math.PI / 2;
    badge.position.set(0.092 * s * shoulderWScale, 0.345 * s, 0.142 * s);
    spine.add(badge);
  }

  // Neck & Head (smooth tapered neck + sculpted oval head + subtle facial contour)
  const neck = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.048 * s, 0.058 * s, 0.095 * s, 12)),
    skinMat,
  );
  neck.position.y = 0.478 * s;
  spine.add(neck);

  const head = new THREE.Group();
  head.position.y = 0.525 * s;
  spine.add(head);

  const skull = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.11 * s, 18, 16)),
    skinMat,
  );
  skull.scale.set(0.91, 1.07, 0.96);
  skull.position.y = 0.1 * s;
  skull.castShadow = true;
  head.add(skull);

  // Subtle sculpted facial features (eyes + catchlights, brows, sculpted nose, curved mouth, ears)
  const eyeGeo = trackGeo(new THREE.SphereGeometry(0.012 * s, 8, 8));
  const eyeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x162032, roughness: 0.18, metalness: 0.1 }));
  const catchlightGeo = trackGeo(new THREE.SphereGeometry(0.0038 * s, 6, 6));
  const catchlightMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
  const browGeo = trackGeo(new THREE.CapsuleGeometry(0.0036 * s, 0.022 * s, 4, 6));
  const earGeo = trackGeo(new THREE.SphereGeometry(0.021 * s, 8, 8));
  for (const side of [-1, 1]) {
    const ex = side * 0.034 * s;
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(ex, 0.108 * s, 0.097 * s);
    head.add(eye);

    const catchlight = new THREE.Mesh(catchlightGeo, catchlightMat);
    catchlight.position.set(ex + 0.004 * s, 0.112 * s, 0.107 * s);
    head.add(catchlight);

    const brow = new THREE.Mesh(browGeo, hairMat);
    brow.rotation.z = Math.PI / 2 + side * -0.08;
    brow.position.set(ex, 0.128 * s, 0.097 * s);
    head.add(brow);

    const ear = new THREE.Mesh(earGeo, skinMat);
    ear.scale.set(0.52, 1.0, 0.72);
    ear.position.set(side * 0.1 * s, 0.096 * s, 0.002 * s);
    head.add(ear);
  }

  const nose = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.0065 * s, 0.018 * s, 4, 8)),
    skinMat,
  );
  nose.rotation.x = -0.14;
  nose.position.set(0, 0.088 * s, 0.102 * s);
  head.add(nose);

  const mouth = new THREE.Mesh(
    trackGeo(new THREE.CapsuleGeometry(0.004 * s, 0.024 * s, 4, 8)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: cfg.isStylizedFeminine ? 0xe06c7e : cfg.isSkirt ? 0xd27a72 : 0xb97b68,
        roughness: cfg.isStylizedFeminine ? 0.38 : cfg.isSkirt ? 0.48 : 0.65,
      }),
    ),
  );
  mouth.rotation.z = Math.PI / 2;
  mouth.position.set(0, 0.056 * s, 0.097 * s);
  head.add(mouth);

  // Delicate feminine accents for the female designer/artist (subtle cheek blush + pearl stud earrings)
  if (cfg.isStylizedFeminine) {
    const blushMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf497a3,
        roughness: 0.78,
        transparent: true,
        opacity: 0.34,
      }),
    );
    const blushGeo = trackGeo(new THREE.SphereGeometry(0.017 * s, 8, 8));
    const earringMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.2, metalness: 0.85 }),
    );
    const earringGeo = trackGeo(new THREE.SphereGeometry(0.0075 * s, 8, 8));
    for (const side of [-1, 1]) {
      const blush = new THREE.Mesh(blushGeo, blushMat);
      blush.scale.set(1.15, 0.65, 0.35);
      blush.position.set(side * 0.054 * s, 0.084 * s, 0.086 * s);
      head.add(blush);

      const earring = new THREE.Mesh(earringGeo, earringMat);
      earring.position.set(side * 0.104 * s, 0.078 * s, 0.01 * s);
      head.add(earring);
    }
  }

  // Glasses for Dev Lead / Test Lead / A11y / QA Eng (frames + bridge + snug temple arms to ears)
  if (cfg.hasGlasses) {
    const glassRimMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.22, metalness: 0.8 }),
    );
    const lensGeo = trackGeo(new THREE.TorusGeometry(0.022 * s, 0.0038 * s, 6, 14));
    const templeGeo = trackGeo(new THREE.BoxGeometry(0.004 * s, 0.004 * s, 0.098 * s));
    for (const side of [-1, 1]) {
      const lens = new THREE.Mesh(lensGeo, glassRimMat);
      lens.position.set(side * 0.034 * s, 0.108 * s, 0.105 * s);
      head.add(lens);

      const temple = new THREE.Mesh(templeGeo, glassRimMat);
      temple.position.set(side * 0.086 * s, 0.108 * s, 0.055 * s);
      temple.rotation.y = side * 0.24;
      head.add(temple);
    }
    const bridge = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.022 * s, 0.0038 * s, 0.004 * s)),
      glassRimMat,
    );
    bridge.position.set(0, 0.11 * s, 0.106 * s);
    head.add(bridge);
  }

  // Sculptural multi-part hairstyles & snug headwear (zero floating, zero skull clipping)
  const hairCap = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.117 * s, 16, 14, 0, Math.PI * 2, 0, Math.PI * 0.62)),
    hairMat,
  );
  hairCap.scale.set(0.95, 1.08, 1.0);
  hairCap.position.set(0, 0.11 * s, -0.006 * s);
  hairCap.castShadow = true;
  head.add(hairCap);

  if (cfg.hairStyle === 'wavy_long') {
    // Layered wavy back hair + parted side-swept bangs + curved cheek-framing locks
    const backHairUpper = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.104 * s, 0.122 * s, 0.2 * s, 14)),
      hairMat,
    );
    backHairUpper.position.set(0, 0.015 * s, -0.044 * s);
    backHairUpper.scale.set(1.06, 1, 0.68);
    backHairUpper.castShadow = true;
    head.add(backHairUpper);

    const backHairWave = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.12 * s, 0.098 * s, 0.14 * s, 14)),
      hairMat,
    );
    backHairWave.position.set(0, -0.115 * s, -0.052 * s);
    backHairWave.scale.set(1.1, 1, 0.6);
    head.add(backHairWave);

    // Soft parted front bangs
    const bangGeo = trackGeo(new THREE.CapsuleGeometry(0.024 * s, 0.068 * s, 6, 10));
    for (const side of [-1, 1]) {
      const bang = new THREE.Mesh(bangGeo, hairMat);
      bang.position.set(side * 0.052 * s, 0.172 * s, 0.072 * s);
      bang.rotation.z = side * -0.58;
      bang.rotation.x = 0.25;
      head.add(bang);
    }

    // Layered front side locks framing face
    const lockGeo = trackGeo(new THREE.CapsuleGeometry(0.026 * s, 0.155 * s, 6, 10));
    for (const side of [-1, 1]) {
      const lock = new THREE.Mesh(lockGeo, hairMat);
      lock.position.set(side * 0.092 * s, 0.03 * s, 0.034 * s);
      lock.rotation.z = side * -0.14;
      head.add(lock);
    }
  } else if (cfg.hairStyle === 'chic_artist_waves') {
    // Tilt hairCap slightly backward so the hairline sits cleanly above the brows, keeping eyes & face 100% clear
    hairCap.rotation.x = -0.52;
    hairCap.position.set(0, 0.124 * s, -0.016 * s);

    // Stylish soft layered waves with warm honey-caramel highlights, curtain bangs & rose-gold hairpin
    const highlightHairMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xa6633d, roughness: 0.54, metalness: 0.08 }),
    );
    const clipMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.24, metalness: 0.78 }),
    );

    const backUpper = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.106 * s, 0.128 * s, 0.21 * s, 16)),
      hairMat,
    );
    backUpper.position.set(0, 0.01 * s, -0.044 * s);
    backUpper.scale.set(1.08, 1, 0.7);
    backUpper.castShadow = true;
    head.add(backUpper);

    const backWave = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.126 * s, 0.104 * s, 0.16 * s, 16)),
      hairMat,
    );
    backWave.position.set(0, -0.125 * s, -0.052 * s);
    backWave.scale.set(1.12, 1, 0.62);
    head.add(backWave);

    // Soft airy curtain bangs parting delicately above the brows to frame the temples
    const curtainGeo = trackGeo(new THREE.CapsuleGeometry(0.02 * s, 0.068 * s, 6, 10));
    for (const side of [-1, 1]) {
      const bang = new THREE.Mesh(curtainGeo, side === 1 ? highlightHairMat : hairMat);
      bang.position.set(side * 0.062 * s, 0.168 * s, 0.066 * s);
      bang.rotation.z = side * -0.62;
      bang.rotation.x = 0.16;
      head.add(bang);
    }

    // Layered cheek-framing front waves with subtle warm caramel highlights
    const waveLockGeo = trackGeo(new THREE.CapsuleGeometry(0.024 * s, 0.17 * s, 6, 10));
    for (const side of [-1, 1]) {
      const outerLock = new THREE.Mesh(waveLockGeo, hairMat);
      outerLock.position.set(side * 0.102 * s, 0.02 * s, 0.022 * s);
      outerLock.rotation.z = side * -0.1;
      head.add(outerLock);

      const innerHighlight = new THREE.Mesh(
        trackGeo(new THREE.CapsuleGeometry(0.014 * s, 0.14 * s, 5, 8)),
        highlightHairMat,
      );
      innerHighlight.position.set(side * 0.095 * s, 0.028 * s, 0.038 * s);
      innerHighlight.rotation.z = side * -0.14;
      head.add(innerHighlight);
    }

    // Chic rose-gold designer hair clip tucked on the left temple
    const hairClip = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.032 * s, 0.01 * s, 0.009 * s)),
      clipMat,
    );
    hairClip.position.set(-0.084 * s, 0.158 * s, 0.062 * s);
    hairClip.rotation.y = -0.45;
    hairClip.rotation.z = 0.25;
    head.add(hairClip);
  } else if (cfg.hairStyle === 'short_neat') {
    // Sculpted curved multi-part side-swept quiff & tapered temple hair (zero boxy blocks)
    const crownVolume = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.094 * s, 14, 10)),
      hairMat,
    );
    crownVolume.scale.set(1.08, 0.54, 1.05);
    crownVolume.position.set(0.008 * s, 0.194 * s, 0.012 * s);
    head.add(crownVolume);

    const sweepFringe = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.026 * s, 0.095 * s, 6, 10)),
      hairMat,
    );
    sweepFringe.rotation.z = Math.PI / 2 - 0.18;
    sweepFringe.rotation.y = 0.12;
    sweepFringe.position.set(0.014 * s, 0.182 * s, 0.068 * s);
    head.add(sweepFringe);

    const sideTaperGeo = trackGeo(new THREE.CapsuleGeometry(0.018 * s, 0.055 * s, 5, 8));
    for (const side of [-1, 1]) {
      const taper = new THREE.Mesh(sideTaperGeo, hairMat);
      taper.position.set(side * 0.096 * s, 0.128 * s, 0.004 * s);
      head.add(taper);
    }
  } else if (cfg.hairStyle === 'curly') {
    // Organic clustered curly crown hugging skull cleanly (A11y)
    const curlGeo = trackGeo(new THREE.DodecahedronGeometry(0.048 * s, 1));
    const curlOffsets: [number, number, number, number][] = [
      [0, 0.212, 0.01, 1.08],
      [-0.062, 0.196, 0.022, 1.0],
      [0.062, 0.196, 0.022, 1.0],
      [-0.088, 0.152, -0.018, 0.94],
      [0.088, 0.152, -0.018, 0.94],
      [-0.045, 0.184, -0.068, 0.96],
      [0.045, 0.184, -0.068, 0.96],
      [0, 0.155, -0.088, 0.92],
    ];
    for (const [cx, cy, cz, cs] of curlOffsets) {
      const curl = new THREE.Mesh(curlGeo, hairMat);
      curl.position.set(cx * s, cy * s, cz * s);
      curl.scale.setScalar(cs);
      head.add(curl);
    }
  } else if (cfg.hairStyle === 'bob') {
    // Sleek curved bob with rounded nape + cheek-hugging side panels + parted bangs
    const bobBack = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.116 * s, 14, 12)),
      hairMat,
    );
    bobBack.scale.set(1.0, 0.96, 0.88);
    bobBack.position.set(0, 0.072 * s, -0.022 * s);
    head.add(bobBack);

    const sideBobGeo = trackGeo(new THREE.CapsuleGeometry(0.026 * s, 0.105 * s, 6, 10));
    for (const side of [-1, 1]) {
      const sb = new THREE.Mesh(sideBobGeo, hairMat);
      sb.position.set(side * 0.092 * s, 0.068 * s, 0.026 * s);
      sb.rotation.z = side * 0.1;
      head.add(sb);
    }
    const bobBang = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.02 * s, 0.086 * s, 5, 8)),
      hairMat,
    );
    bobBang.rotation.z = Math.PI / 2 - 0.14;
    bobBang.position.set(-0.012 * s, 0.176 * s, 0.072 * s);
    head.add(bobBang);
  } else if (cfg.hairStyle === 'ponytail') {
    // Swept-back crown + soft side wisps + sleek accent tie + curved flowing two-part ponytail
    const wispGeo = trackGeo(new THREE.CapsuleGeometry(0.016 * s, 0.065 * s, 5, 8));
    for (const side of [-1, 1]) {
      const wisp = new THREE.Mesh(wispGeo, hairMat);
      wisp.position.set(side * 0.086 * s, 0.105 * s, 0.052 * s);
      wisp.rotation.z = side * -0.18;
      head.add(wisp);
    }
    const tie = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.03 * s, 0.008 * s, 6, 12)),
      accentMat,
    );
    tie.position.set(0, 0.122 * s, -0.106 * s);
    head.add(tie);

    const ponyUpper = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.036 * s, 0.11 * s, 6, 10)),
      hairMat,
    );
    ponyUpper.position.set(0, 0.075 * s, -0.132 * s);
    ponyUpper.rotation.x = 0.44;
    head.add(ponyUpper);

    const ponyTip = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.034 * s, 0.1 * s, 10)),
      hairMat,
    );
    ponyTip.rotation.x = Math.PI + 0.16;
    ponyTip.position.set(0, -0.025 * s, -0.164 * s);
    head.add(ponyTip);
  } else if (cfg.hairStyle === 'reception_updo') {
    // Elegant front-desk chignon updo with soft side-swept bangs, cheek-framing strands, and gold hair pin accent
    const backSweep = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.114 * s, 16, 12)),
      hairMat,
    );
    backSweep.scale.set(0.98, 0.96, 0.92);
    backSweep.position.set(0, 0.088 * s, -0.022 * s);
    head.add(backSweep);

    // Sculpted low chignon bun at nape
    const chignon = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.062 * s, 14, 12)),
      hairMat,
    );
    chignon.scale.set(1.08, 0.88, 0.92);
    chignon.position.set(0, 0.062 * s, -0.116 * s);
    chignon.castShadow = true;
    head.add(chignon);

    // Refined gold hairband / chignon ring accent
    const chignonRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.056 * s, 0.007 * s, 8, 16)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.24, metalness: 0.86 })),
    );
    chignonRing.position.set(0, 0.072 * s, -0.104 * s);
    head.add(chignonRing);

    // Soft side-swept bangs
    const sideBang = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.022 * s, 0.082 * s, 6, 10)),
      hairMat,
    );
    sideBang.rotation.z = Math.PI / 2 - 0.24;
    sideBang.rotation.y = 0.18;
    sideBang.position.set(0.018 * s, 0.175 * s, 0.074 * s);
    head.add(sideBang);

    // Delicate face-framing side wisps
    const wispGeo = trackGeo(new THREE.CapsuleGeometry(0.018 * s, 0.085 * s, 6, 8));
    for (const side of [-1, 1]) {
      const wisp = new THREE.Mesh(wispGeo, hairMat);
      wisp.position.set(side * 0.09 * s, 0.086 * s, 0.044 * s);
      wisp.rotation.z = side * -0.14;
      head.add(wisp);
    }
  } else if (cfg.hairStyle === 'cap') {
    // Snug security cap with domed crown, curved visor & metallic gold emblem
    const capMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0f1c33, roughness: 0.58, metalness: 0.14 }),
    );
    const capCrown = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.119 * s, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56)),
      capMat,
    );
    capCrown.scale.set(0.98, 0.88, 1.02);
    capCrown.position.set(0, 0.148 * s, 0);
    head.add(capCrown);

    const capBand = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.116 * s, 0.118 * s, 0.032 * s, 16)),
      capMat,
    );
    capBand.position.set(0, 0.156 * s, 0);
    head.add(capBand);

    const visor = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.115 * s, 0.118 * s, 0.014 * s, 16, 1, false, -Math.PI * 0.42, Math.PI * 0.84)),
      capMat,
    );
    visor.scale.set(0.95, 1, 1.15);
    visor.position.set(0, 0.144 * s, 0.068 * s);
    visor.rotation.x = 0.1;
    head.add(visor);

    const capEmblem = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.015 * s, 0.013 * s, 0.008 * s, 6)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.88, roughness: 0.2 })),
    );
    capEmblem.rotation.x = Math.PI / 2;
    capEmblem.position.set(0, 0.184 * s, 0.114 * s);
    head.add(capEmblem);
  } else if (cfg.hairStyle === 'hardhat') {
    // Snug contoured QA safety helmet with rounded brim & sculpted reinforcement ridge
    const helmetMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.32, metalness: 0.14 }),
    );
    const dome = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.13 * s, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.56)),
      helmetMat,
    );
    dome.position.set(0, 0.144 * s, 0);
    dome.castShadow = true;
    head.add(dome);
    const brim = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.14 * s, 0.148 * s, 0.016 * s, 18)),
      helmetMat,
    );
    brim.scale.set(1.0, 1.0, 1.16);
    brim.position.set(0, 0.148 * s, 0.02 * s);
    head.add(brim);
    const ridge = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.015 * s, 0.14 * s, 6, 8)),
      helmetMat,
    );
    ridge.rotation.x = Math.PI / 2;
    ridge.position.set(0, 0.27 * s, 0);
    head.add(ridge);
  }

  // Headset prop
  if (cfg.prop === 'headset') {
    const hsMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.3, metalness: 0.7 }),
    );
    const band = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.122 * s, 0.012 * s, 6, 16, Math.PI)),
      hsMat,
    );
    band.position.set(0, 0.12 * s, 0);
    head.add(band);
    for (const side of [-1, 1]) {
      const cup = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.035 * s, 0.035 * s, 0.025 * s, 10)), hsMat);
      cup.rotation.z = Math.PI / 2;
      cup.position.set(side * 0.118 * s, 0.1 * s, 0);
      head.add(cup);
    }
  }

  // Head anchor for 2D nameplate/bubble projection (clears tall headwear cleanly)
  const headWorldAnchor = new THREE.Object3D();
  headWorldAnchor.position.set(0, 0.34 * s, 0);
  head.add(headWorldAnchor);

  // Arms helper (tapered tailored sleeves + wrist cuffs + spherical shoulder & elbow caps)
  const upperArmLen = 0.28 * s;
  const forearmLen = 0.25 * s;
  const jointCapGeo = trackGeo(new THREE.SphereGeometry(0.056 * s, 12, 10));
  const upperArmGeo = trackGeo(new THREE.CylinderGeometry(0.055 * s, 0.046 * s, upperArmLen, 12));
  const forearmGeo = trackGeo(new THREE.CylinderGeometry(0.045 * s, 0.035 * s, forearmLen, 12));
  const wristCuffGeo = trackGeo(new THREE.CylinderGeometry(0.039 * s, 0.037 * s, 0.034 * s, 12));
  const handGeo = trackGeo(new THREE.SphereGeometry(0.035 * s, 10, 8));

  function buildArm(side: -1 | 1): { shoulder: THREE.Group; elbow: THREE.Group } {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.216 * s * shoulderWScale, 0.402 * s, 0);
    spine.add(shoulder);

    const sCap = new THREE.Mesh(jointCapGeo, sleeveMat);
    shoulder.add(sCap);

    const uArm = new THREE.Mesh(upperArmGeo, sleeveMat);
    uArm.position.y = -upperArmLen / 2;
    uArm.castShadow = true;
    shoulder.add(uArm);

    const elbow = new THREE.Group();
    elbow.position.y = -upperArmLen;
    shoulder.add(elbow);

    const eCap = new THREE.Mesh(jointCapGeo, sleeveMat);
    eCap.scale.setScalar(0.8);
    elbow.add(eCap);

    const fArm = new THREE.Mesh(forearmGeo, sleeveMat);
    fArm.position.y = -forearmLen / 2;
    fArm.castShadow = true;
    elbow.add(fArm);

    const cuff = new THREE.Mesh(wristCuffGeo, cuffMat);
    cuff.position.y = -forearmLen + 0.017 * s;
    elbow.add(cuff);

    const hand = new THREE.Mesh(handGeo, skinMat);
    hand.scale.set(0.82, 1.15, 0.65);
    hand.position.y = -forearmLen - 0.018 * s;
    elbow.add(hand);

    // Held props on right hand
    if (side === 1 && cfg.prop === 'tablet') {
      const tab = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.18 * s, 0.015 * s, 0.24 * s)),
        trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x0f172a,
            emissive: cfg.accentColor,
            emissiveIntensity: 0.55,
            roughness: 0.22,
          }),
        ),
      );
      tab.position.set(-0.04 * s, -forearmLen - 0.03 * s, 0.08 * s);
      tab.rotation.x = 0.3;
      elbow.add(tab);
    } else if (side === 1 && cfg.prop === 'clipboard') {
      const board = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.18 * s, 0.016 * s, 0.24 * s)),
        trackMat(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45 })),
      );
      board.position.set(-0.04 * s, -forearmLen - 0.03 * s, 0.08 * s);
      board.rotation.x = 0.25;
      elbow.add(board);
      // Clip + checklist accent bar on clipboard
      const clip = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.065 * s, 0.02 * s, 0.028 * s)),
        trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.3 })),
      );
      clip.position.set(-0.04 * s, -forearmLen - 0.018 * s, 0.18 * s);
      elbow.add(clip);
    } else if (side === 1 && cfg.prop === 'magnifier') {
      const handle = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.011 * s, 0.013 * s, 0.11 * s, 8)),
        trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.6 })),
      );
      handle.position.set(0, -forearmLen - 0.04 * s, 0.055 * s);
      handle.rotation.x = 0.85;
      elbow.add(handle);
      const rim = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(0.052 * s, 0.008 * s, 8, 16)),
        trackMat(new THREE.MeshStandardMaterial({ color: 0xd9a05b, roughness: 0.28, metalness: 0.75 })),
      );
      rim.position.set(0, -forearmLen - 0.005 * s, 0.135 * s);
      rim.rotation.x = 0.25;
      elbow.add(rim);
    }

    return { shoulder, elbow };
  }

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Subtle held ceramic coffee mug prop on right hand (shared pooled geometry & material across all rigs)
  const coffeeMug = new THREE.Group();
  coffeeMug.position.set(0.01 * s, -forearmLen - 0.035 * s, 0.055 * s);
  coffeeMug.rotation.x = 0.25;
  coffeeMug.scale.setScalar(s);
  const mugMesh = new THREE.Mesh(pool.coffeeMugGeo, pool.coffeeMugMat);
  mugMesh.userData = { characterId, kind, role };
  coffeeMug.add(mugMesh);
  coffeeMug.visible = false;
  rightArm.elbow.add(coffeeMug);

  // Legs helper (tapered trouser silhouette + spherical hip & knee caps + sculpted rounded footwear)
  const hipCapGeo = trackGeo(new THREE.SphereGeometry(0.074 * s, 12, 10));
  const kneeCapGeo = trackGeo(new THREE.SphereGeometry(0.058 * s, 12, 10));
  const thighGeo = trackGeo(new THREE.CylinderGeometry(0.076 * s, 0.06 * s, thighLen, 12));
  const shinGeo = trackGeo(new THREE.CylinderGeometry(0.058 * s, 0.044 * s, shinLen, 12));
  const ankleHemGeo = trackGeo(new THREE.CylinderGeometry(0.049 * s, 0.048 * s, 0.026 * s, 12));
  const shoeUpperGeo = trackGeo(new THREE.CapsuleGeometry(0.044 * s, 0.1 * s, 6, 10));
  const shoeHeelGeo = trackGeo(new THREE.CylinderGeometry(0.042 * s, 0.045 * s, footH * 0.72, 12));
  const shoeMidsoleGeo = trackGeo(new THREE.CapsuleGeometry(0.046 * s, 0.105 * s, 5, 10));

  function buildLeg(side: -1 | 1): { hip: THREE.Group; knee: THREE.Group } {
    const hip = new THREE.Group();
    hip.position.set(side * 0.096 * s * hipWScale, -0.04 * s, 0);
    pelvis.add(hip);

    const hCap = new THREE.Mesh(hipCapGeo, bottomMat);
    hip.add(hCap);

    const thigh = new THREE.Mesh(thighGeo, bottomMat);
    thigh.position.y = -thighLen / 2;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -thighLen;
    hip.add(knee);

    const legLowerMat = cfg.isSkirt
      ? trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 })) // dark tights
      : bottomMat;

    const kCap = new THREE.Mesh(kneeCapGeo, legLowerMat);
    knee.add(kCap);

    const shin = new THREE.Mesh(shinGeo, legLowerMat);
    shin.position.y = -shinLen / 2;
    shin.castShadow = true;
    knee.add(shin);

    if (!cfg.isSkirt) {
      const ankleHem = new THREE.Mesh(ankleHemGeo, bottomMat);
      ankleHem.position.y = -shinLen + 0.018 * s;
      knee.add(ankleHem);
    }

    // Sculpted rounded footwear (toe-box + heel counter + contrast midsole + grounded outsole)
    const shoeUpper = new THREE.Mesh(shoeUpperGeo, shoeMat);
    shoeUpper.rotation.x = Math.PI / 2;
    shoeUpper.scale.set(1.02, 1.0, 0.62);
    shoeUpper.position.set(0, -shinLen - footH * 0.44 + 0.01 * s, 0.048 * s);
    shoeUpper.castShadow = true;
    knee.add(shoeUpper);

    const shoeHeel = new THREE.Mesh(shoeHeelGeo, shoeMat);
    shoeHeel.position.set(0, -shinLen - footH * 0.36 + 0.01 * s, -0.008 * s);
    knee.add(shoeHeel);

    const midsole = new THREE.Mesh(shoeMidsoleGeo, midsoleMat);
    midsole.rotation.x = Math.PI / 2;
    midsole.scale.set(1.06, 1.04, 0.24);
    midsole.position.set(0, -shinLen - footH * 0.78 + 0.01 * s, 0.044 * s);
    knee.add(midsole);

    const sole = new THREE.Mesh(shoeMidsoleGeo, soleMat);
    sole.rotation.x = Math.PI / 2;
    sole.scale.set(1.08, 1.05, 0.14);
    sole.position.set(0, -shinLen - footH * 0.92 + 0.01 * s, 0.044 * s);
    knee.add(sole);

    return { hip, knee };
  }

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // Merge static sub-meshes within each of the 11 articulated bone groups to slash draw calls
  // while preserving every role's silhouette, hair, facial details, and joint hierarchy.
  // Restrict shadow casting to the 5 primary coarse body groups (pelvis, spine, head, left/right thighs).
  const charMeta = { characterId, kind, role };
  mergeStaticBoneGroup(pelvis, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: true,
    receiveShadow: true,
  });
  mergeStaticBoneGroup(spine, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: true,
    receiveShadow: true,
  });
  mergeStaticBoneGroup(head, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: true,
  });
  mergeStaticBoneGroup(leftArm.shoulder, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: false,
  });
  mergeStaticBoneGroup(leftArm.elbow, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: false,
  });
  mergeStaticBoneGroup(rightArm.shoulder, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: false,
  });
  mergeStaticBoneGroup(rightArm.elbow, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: false,
  });
  mergeStaticBoneGroup(leftLeg.hip, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: true,
  });
  mergeStaticBoneGroup(leftLeg.knee, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: false,
  });
  mergeStaticBoneGroup(rightLeg.hip, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: true,
  });
  mergeStaticBoneGroup(rightLeg.knee, pool, ownedGeometries, ownedMaterials, charMeta, {
    castShadow: false,
  });

  // Dispose temporary unmerged geometries and unused temporary materials immediately
  const retainedMaterials = new Set(ownedMaterials);
  tempGeometries.forEach((g) => g.dispose());
  tempMaterials.forEach((m) => {
    if (!retainedMaterials.has(m)) {
      m.dispose();
    }
  });

  return {
    root,
    pelvis,
    spine,
    head,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    selectionRing,
    syncPulseRing,
    headWorldAnchor,
    coffeeMug,
    stridePhase: hashCharacterSeed(characterId) * Math.PI * 2,
    microSeed: hashCharacterSeed(characterId),
    walkWeight: 0,
    sitWeight: 0,
    standingPelvisY,
    role,
    dispose() {
      // Only dispose character-owned merged geometries and materials; never dispose shared pool resources
      ownedGeometries.forEach((g) => g.dispose());
      ownedMaterials.forEach((m) => m.dispose());
    },
  };
}

export interface HumanPoseOptions {
  hasCoffeeCup?: boolean;
  reducedMotion?: boolean;
  /** Keep seated leg posture during seated celebration/wrap-up beats */
  isSeated?: boolean;
}

/**
 * Updates a character's hierarchical pose with frame-rate-independent exponential damping,
 * smoothstep micro-behavior transitions, and strict physiological joint clamps.
 * Walking stride frequency is synchronized directly to world-space `moveSpeed` (zero foot sliding).
 */
export function updateArticulatedHumanPose(
  rig: ArticulatedHumanRig,
  pose: CharacterPoseType,
  moveSpeed: number,
  elapsedSec: number,
  dt: number,
  isSelected: boolean,
  isSyncPulsing: boolean,
  options?: HumanPoseOptions,
): void {
  const reducedMotion = Boolean(options?.reducedMotion);
  const baseHasCoffee = Boolean(options?.hasCoffeeCup);
  const keepSeated = Boolean(options?.isSeated);
  const blendRate = reducedMotion ? 18 : 9.2;
  const targetWalkWeight = moveSpeed > 0.05 ? Math.min(1, moveSpeed / 0.65) : 0;
  rig.walkWeight = expDamp(rig.walkWeight, targetWalkWeight, 11, dt);
  const isWalking = rig.walkWeight > 0.06;
  const targetSitWeight =
    !isWalking && (pose === 'sit_type' || pose === 'sip_coffee' || (pose === 'celebrate' && keepSeated))
      ? 1
      : 0;
  rig.sitWeight = expDamp(rig.sitWeight, targetSitWeight, 8.5, dt);

  // Per-character phase-offset time so no two people animate in robotic lockstep
  const phase = rig.microSeed * Math.PI * 2;
  const t = reducedMotion ? 0 : elapsedSec;

  // Target joint angles
  let pelvisY = rig.standingPelvisY;
  let pelvisZ = 0;
  let spinePitch = 0;
  let spineRoll = 0;
  let headYaw = 0;
  let headPitch = 0;
  let headRoll = 0;
  let lHip = 0;
  let rHip = 0;
  let lKnee = 0;
  let rKnee = 0;
  let lShoulder = 0;
  let rShoulder = 0;
  let lShoulderZ = 0;
  let rShoulderZ = 0;
  let lShoulderY = 0;
  let rShoulderY = 0;
  let lElbow = -0.15;
  let rElbow = -0.15;
  let showCoffeeMug = baseHasCoffee && !isWalking;

  if (isWalking) {
    // Synchronize stride frequency directly to world velocity (stride cycle = ~1.18m per full 2*PI cycle)
    const effectiveSpeed = Math.max(0.15, moveSpeed);
    const strideFreq = (effectiveSpeed / 1.18) * Math.PI * 2;
    rig.stridePhase += strideFreq * dt;
    const w = smoothstep(rig.walkWeight);
    const amp = Math.min(0.54, effectiveSpeed * 0.27) * w;

    const sinP = Math.sin(rig.stridePhase);
    const cosP = Math.cos(rig.stridePhase);

    lHip = -sinP * amp;
    rHip = sinP * amp;
    // Knees bend naturally during swing phase (never negative/inverted!)
    lKnee = Math.max(0.04, (cosP * amp * 1.15 + 0.1) * w);
    rKnee = Math.max(0.04, (-cosP * amp * 1.15 + 0.1) * w);

    // Opposite arm swing (Clara keeps right arm steadier holding tablet)
    lShoulder = sinP * amp * 0.72;
    rShoulder = rig.role === 'clara' ? -0.34 - sinP * amp * 0.18 : -sinP * amp * 0.72;
    lElbow = -0.28 - Math.max(0, sinP) * 0.24 * w;
    rElbow = rig.role === 'clara' ? -0.82 : -0.28 - Math.max(0, -sinP) * 0.24 * w;

    // Subtle vertical gait bob & torso counter-sway
    pelvisY = rig.standingPelvisY + Math.abs(sinP) * 0.02 * w;
    spinePitch = 0.045 * w;
    spineRoll = -sinP * 0.025 * w;
    headYaw = Math.sin(t * 0.7 + phase) * 0.06 * w;
  } else if (pose === 'sit_type' || pose === 'sip_coffee') {
    // Clean seated posture on chair cushion (y = 0.515), feet planted at y = 0, hands aligned above keyboard (~0.81 m)
    const breathe = Math.sin(t * 1.65 + phase) * 0.006;
    pelvisY = 0.515 + breathe;
    pelvisZ = 0.12;
    lHip = -1.48;
    rHip = -1.48;
    lKnee = 1.48;
    rKnee = 1.48;
    spineRoll = Math.sin(t * 0.42 + phase) * 0.032;

    // 20-second organic per-character workstation micro-behavior cycle
    const cyclePos = (t + rig.microSeed * 19.3) % 20;
    const isChillDesk = pose === 'sip_coffee';

    if (isChillDesk && cyclePos < 10) {
      // Relaxed break desk mode: sipping coffee & leaning back comfortably
      const sipArc = smoothstep(Math.sin(((cyclePos % 5) / 5) * Math.PI));
      spinePitch = 0.02 - sipArc * 0.05;
      lShoulder = -0.58;
      lElbow = -1.16;
      lShoulderZ = 0.05;
      lShoulderY = 0.12;
      rShoulder = -0.56 - sipArc * 0.42;
      rElbow = -1.16 - sipArc * 0.48;
      rShoulderZ = -0.04;
      rShoulderY = -0.18;
      headYaw = Math.sin(t * 0.5 + phase) * 0.14;
      headPitch = -0.04 - sipArc * 0.08;
      showCoffeeMug = true;
    } else if (cyclePos < 9.0) {
      // Phase 1: Organic typing bursts with natural micro-pauses (hands poised cleanly above keyboard at y ~ 0.81 m)
      const burstEnvelope = smoothstep(Math.sin((cyclePos / 9.0) * Math.PI * 3) * 0.5 + 0.5);
      const typeWave = Math.sin(t * 8.2 + phase * 3) * 0.028 * burstEnvelope;
      spinePitch = 0.075 + Math.sin(t * 0.9 + phase) * 0.015;
      lShoulder = -0.64 + typeWave;
      rShoulder = -0.64 - typeWave;
      lElbow = -1.22 - typeWave * 0.9;
      rElbow = -1.22 + typeWave * 0.9;
      lShoulderZ = 0.06;
      rShoulderZ = -0.06;
      lShoulderY = 0.16;
      rShoulderY = -0.16;
      headYaw = Math.sin(t * 0.65 + phase) * 0.09;
      headPitch = 0.05 + Math.sin(t * 1.4 + phase) * 0.025;
    } else if (cyclePos < 13.0) {
      // Phase 2: Glance toward secondary monitor + subtle thoughtful nod (hands resting cleanly above keyboard)
      const sub = (cyclePos - 9.0) / 4.0;
      const glanceWeight = smoothstep(Math.sin(sub * Math.PI));
      const glanceDir = rig.microSeed > 0.5 ? 1 : -1;
      spinePitch = 0.05;
      lShoulder = -0.62;
      rShoulder = -0.58;
      lElbow = -1.2;
      rElbow = -1.16;
      lShoulderZ = 0.05;
      rShoulderZ = -0.05;
      lShoulderY = 0.14;
      rShoulderY = -0.12;
      headYaw = glanceDir * 0.34 * glanceWeight;
      headPitch = 0.02 + Math.sin(sub * Math.PI * 4) * 0.055 * glanceWeight;
      headRoll = glanceDir * -0.05 * glanceWeight;
    } else if (cyclePos < 16.5) {
      // Phase 3: Reach for & sip coffee mug
      const sub = (cyclePos - 13.0) / 3.5;
      const sipWeight = smoothstep(Math.sin(sub * Math.PI));
      spinePitch = 0.04 - sipWeight * 0.04;
      lShoulder = -0.62;
      lElbow = -1.2;
      lShoulderZ = 0.06;
      lShoulderY = 0.14;
      rShoulder = -0.6 - sipWeight * 0.42;
      rElbow = -1.18 - sipWeight * 0.5;
      rShoulderZ = -0.04;
      rShoulderY = -0.22 * sipWeight - 0.12;
      headPitch = -0.06 * sipWeight;
      headYaw = -0.08 * sipWeight;
      showCoffeeMug = !reducedMotion;
    } else {
      // Phase 4: Lean back slightly & loosen shoulders / neck stretch
      const sub = (cyclePos - 16.5) / 3.5;
      const stretchWeight = smoothstep(Math.sin(sub * Math.PI));
      spinePitch = 0.05 - 0.14 * stretchWeight;
      lShoulder = -0.62 - 0.52 * stretchWeight;
      rShoulder = -0.62 - 0.52 * stretchWeight;
      lElbow = -1.2 + 0.48 * stretchWeight;
      rElbow = -1.2 + 0.48 * stretchWeight;
      lShoulderZ = 0.06 + 0.24 * stretchWeight;
      rShoulderZ = -0.06 - 0.24 * stretchWeight;
      headRoll = Math.sin(sub * Math.PI * 2) * 0.16 * stretchWeight;
      headPitch = -0.09 * stretchWeight;
    }
  } else if (pose === 'chat_talk') {
    // Expressive conversational speaking with alternating hand gestures, head tilts & torso sway
    const breathe = Math.sin(t * 1.9 + phase) * 0.008;
    pelvisY = rig.standingPelvisY + breathe;
    spinePitch = 0.025 + Math.sin(t * 1.1 + phase) * 0.018;
    spineRoll = Math.sin(t * 0.75 + phase) * 0.035;

    const gestureA = Math.sin(t * 2.5 + phase);
    const gestureB = Math.cos(t * 1.9 + phase * 1.3);

    if (baseHasCoffee) {
      // Hold coffee calmly in right hand while gesturing expressively with left hand
      rShoulder = -0.48;
      rElbow = -1.12;
      rShoulderY = -0.14;
      lShoulder = -0.56 + gestureA * 0.22;
      lElbow = -0.84 + gestureB * 0.18;
      lShoulderZ = 0.08 + Math.max(0, gestureA) * 0.08;
    } else {
      rShoulder = -0.62 + gestureA * 0.22;
      rElbow = -0.86 + gestureB * 0.18;
      rShoulderZ = -0.06 - Math.max(0, gestureA) * 0.06;
      lShoulder = -0.42 - gestureB * 0.16;
      lElbow = -0.78 + gestureA * 0.14;
      lShoulderZ = 0.06;
    }

    headYaw = Math.sin(t * 1.15 + phase) * 0.15;
    headPitch = Math.sin(t * 2.2 + phase) * 0.055;
    headRoll = Math.sin(t * 0.9 + phase) * 0.075;
  } else if (pose === 'chat_listen') {
    // Engaged listener: relaxed weight shift, periodic listening nods, optional coffee mug sip
    const breathe = Math.sin(t * 1.7 + phase) * 0.007;
    pelvisY = rig.standingPelvisY + breathe;
    spineRoll = Math.sin(t * 0.55 + phase) * 0.03;
    spinePitch = 0.015;

    if (baseHasCoffee) {
      const sipCycle = (t + rig.microSeed * 11) % 9;
      const sip = sipCycle > 6.5 ? smoothstep(Math.sin(((sipCycle - 6.5) / 2.5) * Math.PI)) : 0;
      rShoulder = -0.46 - sip * 0.42;
      rElbow = -1.1 - sip * 0.46;
      rShoulderY = -0.16;
      lShoulder = -0.08;
      lElbow = -0.26;
    } else {
      lShoulder = -0.12;
      rShoulder = -0.14;
      lElbow = -0.42;
      rElbow = -0.46;
      lShoulderY = 0.1;
      rShoulderY = -0.1;
    }

    // Periodic natural listening nods
    const nodCycle = (t + rig.microSeed * 7) % 4.5;
    const nod = nodCycle < 1.2 ? Math.sin((nodCycle / 1.2) * Math.PI * 2) * 0.095 : 0;
    headPitch = nod;
    headYaw = Math.sin(t * 0.6 + phase) * 0.11;
    headRoll = Math.sin(t * 0.45 + phase) * 0.055;
  } else if (pose === 'stretch') {
    // Standing full-body shoulder/arm stretch & deep breath
    const cycle = (t + rig.microSeed * 8) % 6.0;
    const stretchW = cycle < 3.4 ? smoothstep(Math.sin((cycle / 3.4) * Math.PI)) : 0;
    const breathe = Math.sin(t * 1.6 + phase) * 0.008;
    pelvisY = rig.standingPelvisY + breathe + stretchW * 0.014;
    spinePitch = -0.11 * stretchW;
    lShoulder = -0.15 - 1.15 * stretchW;
    rShoulder = -0.15 - 1.15 * stretchW;
    lElbow = -0.28 - 0.18 * stretchW;
    rElbow = -0.28 - 0.18 * stretchW;
    lShoulderZ = 0.26 * stretchW;
    rShoulderZ = -0.26 * stretchW;
    headPitch = -0.12 * stretchW;
    headRoll = Math.sin(t * 1.4 + phase) * 0.12 * stretchW;
    showCoffeeMug = false;
  } else if (pose === 'present_discuss') {
    // Expressive gesturing / presenting at dashboard or meeting table
    const breathe = Math.sin(t * 2.0 + phase) * 0.009;
    pelvisY = rig.standingPelvisY + breathe;
    spineRoll = Math.sin(t * 0.7 + phase) * 0.025;
    const gesture = Math.sin(t * 2.4 + phase);
    rShoulder = -0.68 + gesture * 0.18;
    rElbow = -0.78 + gesture * 0.15;
    lShoulder = -0.28 - gesture * 0.08;
    lElbow = -0.58;
    headYaw = Math.sin(t * 1.05 + phase) * 0.18;
    headPitch = Math.sin(t * 1.7 + phase) * 0.04;
    headRoll = Math.sin(t * 0.8 + phase) * 0.05;
  } else if (pose === 'patrol') {
    // Clara holding tablet: periodically glances down at tablet, then looks up to engage warmly
    const breathe = Math.sin(t * 2.1 + phase) * 0.009;
    pelvisY = rig.standingPelvisY + breathe;
    const patrolCycle = (t + rig.microSeed * 5) % 7.5;
    const tabletGlance = patrolCycle < 2.8 ? smoothstep(Math.sin((patrolCycle / 2.8) * Math.PI)) : 0;
    const engageGesture = patrolCycle >= 3.0 ? smoothstep(Math.sin(((patrolCycle - 3.0) / 4.5) * Math.PI)) : 0;

    rShoulder = -0.44 - tabletGlance * 0.18;
    rElbow = -0.94 - tabletGlance * 0.24;
    rShoulderY = -0.1 * tabletGlance;
    lShoulder = -0.18 - engageGesture * 0.28;
    lElbow = -0.35 - engageGesture * 0.42;
    spinePitch = 0.04 * tabletGlance;
    headPitch = 0.28 * tabletGlance - 0.03 * engageGesture + Math.sin(t * 2.1) * 0.03 * engageGesture;
    headYaw = (1 - tabletGlance) * Math.sin(t * 1.15) * 0.22;
    headRoll = Math.sin(t * 0.85) * 0.045 * engageGesture;
  } else if (pose === 'celebrate') {
    // Subtle, lifelike Release / Live wrap-up beat: fist-pump, relieved nod, or satisfied stretch
    const breathe = Math.sin(t * 2.1 + phase) * 0.008;
    if (keepSeated) {
      pelvisY = 0.5 + breathe;
      pelvisZ = 0.12;
      lHip = -1.48;
      rHip = -1.48;
      lKnee = 1.48;
      rKnee = 1.48;
    } else {
      pelvisY = rig.standingPelvisY + breathe;
    }

    const cycle = (t + rig.microSeed * 4.5) % 4.2;
    const beat = cycle < 2.2 ? smoothstep(Math.sin((cycle / 2.2) * Math.PI)) : 0;

    if (rig.microSeed < 0.38) {
      // Variant A: Brief confident fist-pump + appreciative nod
      const pumpPulse = Math.sin(cycle * Math.PI * 2.4) * 0.12 * beat;
      spinePitch = -0.04 * beat;
      spineRoll = Math.sin(t * 1.2 + phase) * 0.03;
      rShoulder = -0.35 - 0.82 * beat + pumpPulse;
      rElbow = -0.75 - 0.65 * beat;
      rShoulderZ = -0.12 * beat;
      lShoulder = keepSeated ? -0.34 : -0.14;
      lElbow = keepSeated ? -0.92 : -0.32;
      headPitch = -0.05 * beat + Math.sin(cycle * Math.PI * 3) * 0.06 * beat;
      headYaw = Math.sin(t * 0.9 + phase) * 0.14;
    } else if (rig.microSeed < 0.72) {
      // Variant B: Relieved double nod + subtle open-hand approval gesture
      spinePitch = -0.02 * beat;
      spineRoll = Math.sin(t * 0.9 + phase) * 0.032;
      rShoulder = -0.45 - 0.28 * beat;
      rElbow = -0.82 - 0.22 * beat;
      lShoulder = -0.38 - 0.24 * beat;
      lElbow = -0.78 - 0.2 * beat;
      lShoulderZ = 0.1 * beat;
      rShoulderZ = -0.1 * beat;
      headPitch = Math.sin(cycle * Math.PI * 3.5) * 0.1 * beat;
      headYaw = Math.sin(t * 0.8 + phase) * 0.12;
      headRoll = Math.sin(t * 1.1 + phase) * 0.05 * beat;
    } else {
      // Variant C: Satisfied wrap-up stretch & deep relief breath
      spinePitch = -0.1 * beat;
      lShoulder = -0.22 - 0.96 * beat;
      rShoulder = -0.22 - 0.96 * beat;
      lElbow = -0.34 - 0.26 * beat;
      rElbow = -0.34 - 0.26 * beat;
      lShoulderZ = 0.22 * beat;
      rShoulderZ = -0.22 * beat;
      headPitch = -0.09 * beat;
      headRoll = Math.sin(t * 1.3 + phase) * 0.09 * beat;
    }
    showCoffeeMug = false;
  } else {
    // Relaxed natural idle breathing + subtle weight shift
    const breathe = Math.sin(t * 1.75 + phase) * 0.008;
    pelvisY = rig.standingPelvisY + breathe;
    spineRoll = Math.sin(t * 0.5 + phase) * 0.026;
    lShoulder = 0.03 + Math.sin(t * 0.9 + phase) * 0.025;
    rShoulder = -0.03 - Math.sin(t * 0.9 + phase) * 0.025;
    lElbow = -0.18;
    rElbow = -0.18;
    headYaw = Math.sin(t * 0.65 + phase) * 0.14;
    headRoll = Math.sin(t * 0.45 + phase) * 0.04;
  }

  // Toggle held coffee mug visibility cleanly
  rig.coffeeMug.visible = showCoffeeMug;

  // Apply strict physiological joint clamps + frame-rate-independent exponential damping
  rig.pelvis.position.y = expDamp(rig.pelvis.position.y, pelvisY, blendRate, dt);
  rig.pelvis.position.z = expDamp(rig.pelvis.position.z, pelvisZ, blendRate, dt);
  rig.spine.rotation.x = expDamp(
    rig.spine.rotation.x,
    clampJoint(spinePitch, JOINT_LIMITS.spinePitchMin, JOINT_LIMITS.spinePitchMax),
    blendRate,
    dt,
  );
  rig.spine.rotation.z = expDamp(
    rig.spine.rotation.z,
    clampJoint(spineRoll, -0.12, 0.12),
    blendRate,
    dt,
  );
  rig.head.rotation.y = expDamp(rig.head.rotation.y, clampJoint(headYaw, -0.6, 0.6), blendRate, dt);
  rig.head.rotation.x = expDamp(rig.head.rotation.x, clampJoint(headPitch, -0.28, 0.36), blendRate, dt);
  rig.head.rotation.z = expDamp(rig.head.rotation.z, clampJoint(headRoll, -0.22, 0.22), blendRate, dt);

  rig.leftHip.rotation.x = expDamp(
    rig.leftHip.rotation.x,
    clampJoint(lHip, JOINT_LIMITS.hipPitchMin, JOINT_LIMITS.hipPitchMax),
    blendRate,
    dt,
  );
  rig.rightHip.rotation.x = expDamp(
    rig.rightHip.rotation.x,
    clampJoint(rHip, JOINT_LIMITS.hipPitchMin, JOINT_LIMITS.hipPitchMax),
    blendRate,
    dt,
  );
  rig.leftKnee.rotation.x = expDamp(
    rig.leftKnee.rotation.x,
    clampJoint(lKnee, JOINT_LIMITS.kneePitchMin, JOINT_LIMITS.kneePitchMax),
    blendRate,
    dt,
  );
  rig.rightKnee.rotation.x = expDamp(
    rig.rightKnee.rotation.x,
    clampJoint(rKnee, JOINT_LIMITS.kneePitchMin, JOINT_LIMITS.kneePitchMax),
    blendRate,
    dt,
  );

  rig.leftShoulder.rotation.x = expDamp(
    rig.leftShoulder.rotation.x,
    clampJoint(lShoulder, JOINT_LIMITS.shoulderPitchMin, JOINT_LIMITS.shoulderPitchMax),
    blendRate,
    dt,
  );
  rig.rightShoulder.rotation.x = expDamp(
    rig.rightShoulder.rotation.x,
    clampJoint(rShoulder, JOINT_LIMITS.shoulderPitchMin, JOINT_LIMITS.shoulderPitchMax),
    blendRate,
    dt,
  );
  rig.leftShoulder.rotation.z = expDamp(
    rig.leftShoulder.rotation.z,
    clampJoint(lShoulderZ, -0.1, 0.42),
    blendRate,
    dt,
  );
  rig.rightShoulder.rotation.z = expDamp(
    rig.rightShoulder.rotation.z,
    clampJoint(rShoulderZ, -0.42, 0.1),
    blendRate,
    dt,
  );
  rig.leftShoulder.rotation.y = expDamp(
    rig.leftShoulder.rotation.y,
    clampJoint(lShoulderY, -0.35, 0.35),
    blendRate,
    dt,
  );
  rig.rightShoulder.rotation.y = expDamp(
    rig.rightShoulder.rotation.y,
    clampJoint(rShoulderY, -0.35, 0.35),
    blendRate,
    dt,
  );
  rig.leftElbow.rotation.x = expDamp(
    rig.leftElbow.rotation.x,
    clampJoint(lElbow, JOINT_LIMITS.elbowPitchMin, JOINT_LIMITS.elbowPitchMax),
    blendRate,
    dt,
  );
  rig.rightElbow.rotation.x = expDamp(
    rig.rightElbow.rotation.x,
    clampJoint(rElbow, JOINT_LIMITS.elbowPitchMin, JOINT_LIMITS.elbowPitchMax),
    blendRate,
    dt,
  );

  // Selection & Clara Sync Pulse rings
  rig.selectionRing.visible = isSelected;
  if (isSelected) {
    const pulse = reducedMotion ? 1.02 : 1 + Math.sin(t * 4.5) * 0.08;
    rig.selectionRing.scale.set(pulse, pulse, 1);
  }

  if (rig.syncPulseRing) {
    rig.syncPulseRing.visible = isSyncPulsing || isSelected;
    if (rig.syncPulseRing.visible) {
      const wave = reducedMotion ? 0.35 : (t * 0.9) % 1;
      const scale = 0.9 + wave * 1.15;
      rig.syncPulseRing.scale.set(scale, scale, 1);
      (rig.syncPulseRing.material as THREE.MeshBasicMaterial).opacity =
        (1 - wave) * 0.65;
    }
  }
}
