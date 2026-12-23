import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { HumanRoleKey } from '../../components/HumanCharacter3D';

export interface RoleAppearance {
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

export const ROLE_APPEARANCES: Record<HumanRoleKey, RoleAppearance> = {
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

// ============================================================================
// Module-Level Shared Resource Pool (Never Disposed by Individual Rigs)
// ============================================================================

export interface SharedProceduralCharResources {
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

export function prepareGeometryForMerge(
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

export function getSharedCharPool(): SharedProceduralCharResources {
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
export function mergeStaticBoneGroup(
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
